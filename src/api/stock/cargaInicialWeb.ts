// R-048 — Carga inicial de stock desde el espejo de las tiendas web. A cada producto que NO
// controla stock (y nunca lo controló) y cuya tienda informa una cantidad > 0 se le enciende el
// control con esa cantidad (`recuento_inicial`, referencia = canal). La decide `decidirCargaInicial`
// del dominio; aquí están la consulta y la transacción por producto. No escribe en las tiendas.
// La usan el botón de Stock (`POST /stock/carga-inicial-web`) y, desde R-049, cada lectura real
// del catálogo (`cargarStockTrasLectura`).
import { decidirCargaInicial, resumirCarga, type DecisionCarga, type ResumenCarga } from '@onplay/dominio';
import { prisma } from '../db.js';
import { entorno } from '../entorno.js';
import { usuarioSistemaId } from '../sync/corridas.js';
import { ErrorStock, bloquearStock, registrarMovimiento } from './libro.js';

type ACargar = Extract<DecisionCarga, { cargar: true }>;

export interface OpcionesCargaWeb {
  dryRun: boolean;
  usuarioId: string;
  /** Sin canal: todas las tiendas web. */
  canalId?: string | null;
  /** Sin ubicación: la de venta (de donde descuenta el mostrador). */
  ubicacionId?: string | null;
  /** Texto del origen para la auditoría: «botón de Stock» o «lectura del catálogo». */
  origen: string;
  log?: { error: (o: unknown, m?: string) => void };
}

export interface ResultadoCargaWeb {
  dryRun: boolean;
  ubicacion: { id: string; codigo: string; nombre: string };
  resumen: ResumenCarga;
  canales: { canalId: string; nombre: string; cargar: number; unidades: number; lecturaMasAntigua: Date | null; lecturaMasReciente: Date | null }[];
  muestra: { productoId: string; sku: string; nombre: string; cantidad: number; canalId: string }[];
  conflictos: { sku: string; nombre: string; detalle: string }[];
  aplicados?: number;
  unidadesAplicadas?: number;
  fallidos?: { sku: string; nombre: string; detalle: string }[];
  totalFallidos?: number;
}

export async function cargaInicialWeb(o: OpcionesCargaWeb): Promise<ResultadoCargaWeb> {
  const ubicacion = o.ubicacionId
    ? await prisma.ubicacion.findFirst({ where: { id: o.ubicacionId, activa: true } })
    : await prisma.ubicacion.findFirst({ where: { esVenta: true, activa: true } });
  if (!ubicacion) throw new ErrorStock({ error: 'UBICACION_NO_ENCONTRADA' }, 422);

  const canales = await prisma.canal.findMany({ where: { tipo: 'woocommerce', ...(o.canalId ? { id: o.canalId } : {}) }, select: { id: true, nombre: true } });
  if (canales.length === 0) throw new ErrorStock({ error: 'CANAL_NO_ENCONTRADO' }, 422);
  const idsCanal = canales.map((c) => c.id);

  const productos = await prisma.producto.findMany({
    where: { activo: true, canales: { some: { canalId: { in: idsCanal }, stockCanal: { not: null } } } },
    select: {
      id: true,
      sku: true,
      nombre: true,
      tipo: true,
      activo: true,
      controlaStock: true,
      // TODAS las tiendas del producto, no solo la pedida: un desacuerdo con otra tienda es conflicto.
      canales: { select: { canalId: true, stockCanal: true, publicado: true, stockCanalEn: true } },
    },
    orderBy: { id: 'asc' },
  });
  // Solo interesa la historia de los que hoy no controlan: son pocos frente al libro entero.
  const sinControl = productos.filter((p) => !p.controlaStock).map((p) => p.id);
  const conHistoria = new Set<string>();
  for (let i = 0; i < sinControl.length; i += 1000) {
    const grupo = await prisma.movimientoStock.groupBy({ by: ['productoId'], where: { productoId: { in: sinControl.slice(i, i + 1000) } } });
    for (const g of grupo) conHistoria.add(g.productoId);
  }

  const porId = new Map(productos.map((p) => [p.id, p]));
  const decisiones: DecisionCarga[] = productos.map((p) => decidirCargaInicial({ ...p, tuvoMovimientos: conHistoria.has(p.id) }));
  const aCargar = decisiones.filter((d): d is ACargar => d.cargar);

  const base: ResultadoCargaWeb = {
    dryRun: o.dryRun,
    ubicacion: { id: ubicacion.id, codigo: ubicacion.codigo, nombre: ubicacion.nombre },
    resumen: resumirCarga(decisiones),
    canales: canales.map((c) => {
      const suyas = aCargar.filter((d) => d.canalId === c.id);
      const lecturas = suyas.map((d) => d.leidoEn?.getTime()).filter((t): t is number => typeof t === 'number');
      return {
        canalId: c.id,
        nombre: c.nombre,
        cargar: suyas.length,
        unidades: suyas.reduce((n, d) => n + d.cantidad, 0),
        lecturaMasAntigua: lecturas.length ? new Date(Math.min(...lecturas)) : null,
        lecturaMasReciente: lecturas.length ? new Date(Math.max(...lecturas)) : null,
      };
    }),
    muestra: aCargar.slice(0, 50).map((d) => {
      const p = porId.get(d.productoId)!;
      return { productoId: p.id, sku: p.sku, nombre: p.nombre, cantidad: d.cantidad, canalId: d.canalId };
    }),
    conflictos: decisiones
      .filter((d): d is Extract<DecisionCarga, { cargar: false }> => !d.cargar && d.motivo === 'conflicto')
      .slice(0, 50)
      .map((d) => ({ sku: porId.get(d.productoId)!.sku, nombre: porId.get(d.productoId)!.nombre, detalle: d.detalle ?? '' })),
  };
  if (o.dryRun) return base;

  let aplicados = 0;
  let unidades = 0;
  const fallidos: { sku: string; nombre: string; detalle: string }[] = [];
  for (const d of aCargar) {
    const p = porId.get(d.productoId)!;
    try {
      const hecho = await prisma.$transaction(async (tx) => {
        const vigente = await bloquearStock(tx, p.id, ubicacion.id);
        // Con el candado tomado: otro proceso pudo encender el control entretanto.
        const actual = await tx.producto.findUnique({ where: { id: p.id }, select: { controlaStock: true, activo: true } });
        if (!actual || !actual.activo || actual.controlaStock) return 'ya_controla';
        if (vigente !== 0) return `tiene ${vigente} en ${ubicacion.nombre} de un control anterior`;
        const mov = await registrarMovimiento(tx, {
          productoId: p.id,
          ubicacionId: ubicacion.id,
          cantidad: d.cantidad,
          motivo: 'recuento_inicial',
          referenciaTipo: 'canal',
          referenciaId: d.canalId,
          nota: `Carga inicial desde ${d.canalId}: la tienda informaba ${d.cantidad}`,
          usuarioId: o.usuarioId,
        });
        await tx.producto.update({ where: { id: p.id }, data: { controlaStock: true } });
        await tx.auditoria.create({
          data: {
            usuarioId: o.usuarioId,
            entidad: 'producto',
            entidadId: p.id,
            accion: 'ajustar_stock',
            valorAnterior: { controlaStock: false },
            valorNuevo: {
              controlaStock: true,
              motivo: 'carga inicial desde la tienda web',
              origen: o.origen,
              canalId: d.canalId,
              cantidad: d.cantidad,
              ubicacion: ubicacion.codigo,
              leidoEn: d.leidoEn?.toISOString() ?? null,
              movimientoId: mov.movimientoId,
            },
          },
        });
        return 'ok';
      });
      if (hecho === 'ok') {
        aplicados += 1;
        unidades += d.cantidad;
      } else if (hecho !== 'ya_controla') fallidos.push({ sku: p.sku, nombre: p.nombre, detalle: hecho });
    } catch (e) {
      // Un error por producto nunca aborta el lote.
      fallidos.push({ sku: p.sku, nombre: p.nombre, detalle: e instanceof ErrorStock ? String(e.message) : 'error al registrar' });
      o.log?.error({ err: e, productoId: p.id }, 'carga inicial web: producto fallido');
    }
  }
  return { ...base, aplicados, unidadesAplicadas: unidades, fallidos: fallidos.slice(0, 50), totalFallidos: fallidos.length };
}

export interface StockCargado {
  productos: number;
  unidades: number;
  fallidos: number;
}

/**
 * R-049: tras una lectura REAL del catálogo de `canalId`, enciende el control de stock de los
 * productos que todavía no controlan, con la cantidad recién leída. Nunca hace fallar la lectura:
 * cualquier error devuelve `null`. Se apaga con `STOCK_CARGA_AL_LEER=false`.
 */
export async function cargarStockTrasLectura(canalId: string): Promise<StockCargado | null> {
  if (!entorno.stockCargaAlLeer) return null;
  try {
    const r = await cargaInicialWeb({ dryRun: false, canalId, usuarioId: await usuarioSistemaId(), origen: 'lectura del catálogo' });
    return { productos: r.aplicados ?? 0, unidades: r.unidadesAplicadas ?? 0, fallidos: r.totalFallidos ?? 0 };
  } catch {
    return null;
  }
}
