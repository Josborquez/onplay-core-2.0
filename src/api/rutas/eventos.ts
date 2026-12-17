// R-042 — Eventos de onplay.cl (corte mínimo de E5, SOLO LECTURA hacia la tienda).
// La lista y los cupos salen de la API pública del plugin «Onplay Eventos»; las ventas de la
// página, de los pedidos Woo de cada entrada (claves ck_/cs_ del canal); lo cobrado en el mesón,
// de las ventas de Core con el producto de la entrada. Nada se escribe en onplay.cl.
import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { entorno } from '../entorno.js';
import { clienteDelCanal, ErrorCorrida } from '../sync/corridas.js';
import { importarProductosPorIds } from '../sync/importador.js';
import {
  cuposReales,
  mapearEvento,
  mapearFecha,
  ventasWebDe,
  type EventoPlugin,
  type PedidoEntradaWoo,
} from '../eventos/origen.js';

const CANAL = 'onplay_cl' as const;

export class ErrorOrigen extends Error {}

/** GET a la API pública del plugin. Sin credenciales: son los mismos datos que ve un visitante. */
export async function leerPlugin<T>(ruta: string, query: Record<string, string> = {}): Promise<T> {
  const base = entorno.canales[CANAL].url;
  if (!base) throw new ErrorOrigen('WOO_ONPLAY_URL no está configurada');
  const url = new URL(`/wp-json/onplay-eventos/v1/${ruta}`, base);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  } catch {
    throw new ErrorOrigen('onplay.cl no respondió');
  }
  if (res.status === 404) throw new ErrorOrigen('NO_ENCONTRADO');
  if (!res.ok) throw new ErrorOrigen(`onplay.cl respondió HTTP ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new ErrorOrigen('onplay.cl no devolvió JSON');
  }
}

// La lista la piden todos los mesones a la vez: 30 s de caché bastan y no cargan la tienda.
const cacheLista = new Map<string, { en: number; valor: unknown }>();

const SELECT_PRODUCTO = {
  id: true,
  sku: true,
  nombre: true,
  precioVenta: true,
  categoriaId: true,
  codigoBarras: true,
  cardNumber: true,
  activo: true,
  imagenUrl: true,
  controlaStock: true,
} as const;

async function productoDeEntrada(externoId: number) {
  const pc = await prisma.productoCanal.findUnique({
    where: { canalId_externoId: { canalId: CANAL, externoId } },
    select: { producto: { select: SELECT_PRODUCTO } },
  });
  return pc?.producto ?? null;
}

export default async function rutasEventos(app: FastifyInstance) {
  const vendedor = { preHandler: app.requiereRol('vendedor') };

  // Lista de eventos con sus fechas y cupos. `estado`: proximos (default) | pasados.
  app.get<{ Querystring: { estado?: string; pagina?: string } }>('/eventos', vendedor, async (req, reply) => {
    const estado = req.query.estado === 'pasados' ? 'past' : 'upcoming';
    const pagina = Math.max(1, Number(req.query.pagina) || 1);
    const clave = `${estado}:${pagina}`;
    const cache = cacheLista.get(clave);
    if (cache && Date.now() - cache.en < 30_000) return cache.valor;
    try {
      const r = await leerPlugin<{ data: EventoPlugin[]; meta: { total: number; page: number; pages: number } }>('events', {
        status: estado,
        page: String(pagina),
      });
      const valor = {
        eventos: r.data.map(mapearEvento),
        total: r.meta?.total ?? r.data.length,
        pagina: r.meta?.page ?? pagina,
        paginas: r.meta?.pages ?? 1,
      };
      cacheLista.set(clave, { en: Date.now(), valor });
      return valor;
    } catch (e) {
      if (e instanceof ErrorOrigen) return reply.code(502).send({ error: 'TIENDA_NO_RESPONDE', detalle: e.message });
      throw e;
    }
  });

  // Una fecha de un evento: entradas, ventas de la página y cobros del mesón.
  app.get<{ Params: { eventoId: string; fechaId: string } }>('/eventos/:eventoId/fechas/:fechaId', vendedor, async (req, reply) => {
    const eventoId = Number(req.params.eventoId);
    const fechaId = Number(req.params.fechaId);
    if (!Number.isInteger(eventoId) || !Number.isInteger(fechaId)) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    try {
      const { data: evento } = await leerPlugin<{ data: EventoPlugin }>(`events/${eventoId}`);
      const fecha = evento.dates.find((d) => d.event_date_id === fechaId);
      if (!fecha) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
      const entradasPlugin = fecha.availability?.tickets ?? [];
      const externos = entradasPlugin.map((t) => t.product_id);

      // Producto de Core de cada entrada (si el importador ya la vio).
      const vinculos = await prisma.productoCanal.findMany({
        where: { canalId: CANAL, externoId: { in: externos } },
        select: { externoId: true, producto: { select: { id: true, activo: true, precioVenta: true } } },
      });
      const porExterno = new Map(vinculos.map((v) => [v.externoId, v.producto]));
      const productoIds = vinculos.map((v) => v.producto.id);

      // Ventas de la página: pedidos Woo que llevan la entrada. Si las claves fallan, la vista
      // sigue sirviendo para cobrar; solo se avisa que esa parte no se pudo leer.
      let ventasWeb: ReturnType<typeof ventasWebDe> = [];
      let avisoWeb: string | null = null;
      try {
        const cliente = clienteDelCanal(CANAL);
        const pedidos: PedidoEntradaWoo[] = [];
        for (const externoId of externos) {
          for (let pagina = 1; pagina <= 5; pagina += 1) {
            const lote = await cliente.solicitar<PedidoEntradaWoo[]>('GET', 'orders', {
              product: String(externoId),
              status: 'any',
              per_page: '100',
              page: String(pagina),
            });
            pedidos.push(...lote);
            if (lote.length < 100) break;
          }
        }
        ventasWeb = ventasWebDe(pedidos, new Set(externos));
      } catch (e) {
        avisoWeb = e instanceof ErrorCorrida ? 'Faltan las claves de onplay.cl en el servidor.' : 'No se pudieron leer los pedidos de onplay.cl.';
        req.log.warn({ err: e }, 'eventos: lectura de pedidos');
      }

      // Cobros del mesón: líneas de venta de Core con el producto de la entrada (anuladas fuera).
      const lineas = productoIds.length
        ? await prisma.ventaLinea.findMany({
            where: { productoId: { in: productoIds }, venta: { estado: 'completada' } },
            select: {
              cantidad: true,
              totalLinea: true,
              venta: {
                select: {
                  folio: true,
                  creadoEn: true,
                  clienteNombre: true,
                  cliente: { select: { nombre: true } },
                  usuario: { select: { nombre: true } },
                },
              },
            },
            orderBy: { venta: { creadoEn: 'desc' } },
          })
        : [];
      const cobradasMeson = lineas.reduce((s, l) => s + l.cantidad, 0);
      const base = mapearFecha(fecha);

      return {
        eventoId: evento.event_id,
        titulo: evento.title,
        url: evento.url,
        imagen: evento.image || null,
        fecha: { ...base, cierreVentaWeb: fecha.availability?.sales_close ?? null },
        entradas: entradasPlugin.map((t) => {
          const p = porExterno.get(t.product_id);
          return {
            entradaId: t.ticket_type_id,
            productoExternoId: t.product_id,
            nombre: t.name,
            precio: t.price ?? null,
            disponibles: t.available ?? null,
            productoId: p?.id ?? null,
            precioCore: p?.precioVenta ?? null,
          };
        }),
        web: {
          aviso: avisoWeb,
          pagadas: ventasWeb.filter((v) => v.grupo === 'pagado').reduce((s, v) => s + v.cantidad, 0),
          pendientes: ventasWeb.filter((v) => v.grupo === 'pendiente').reduce((s, v) => s + v.cantidad, 0),
          ultimaPagadaEn: ventasWeb.filter((v) => v.grupo === 'pagado' && v.pagadoEn).map((v) => v.pagadoEn!).sort().at(-1) ?? null,
          ventas: ventasWeb,
        },
        meson: {
          cantidad: cobradasMeson,
          ventas: lineas.map((l) => ({
            folio: l.venta.folio,
            creadoEn: l.venta.creadoEn,
            cantidad: l.cantidad,
            total: l.totalLinea,
            vendedor: l.venta.usuario.nombre,
            cliente: l.venta.cliente?.nombre ?? l.venta.clienteNombre ?? null,
          })),
        },
        quedan: cuposReales(base.disponibles, cobradasMeson),
      };
    } catch (e) {
      if (e instanceof ErrorOrigen) {
        if (e.message === 'NO_ENCONTRADO') return reply.code(404).send({ error: 'NO_ENCONTRADO' });
        return reply.code(502).send({ error: 'TIENDA_NO_RESPONDE', detalle: e.message });
      }
      throw e;
    }
  });

  // Deja la entrada lista para cobrar: devuelve su producto de Core y, si el importador aún no
  // la vio, la trae en el momento (mismas reglas del importador). Solo entradas del plugin.
  app.post<{ Params: { externoId: string } }>('/eventos/entradas/:externoId/preparar', vendedor, async (req, reply) => {
    const externoId = Number(req.params.externoId);
    if (!Number.isInteger(externoId) || externoId <= 0) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    let producto = await productoDeEntrada(externoId);
    if (!producto) {
      try {
        const woo = await clienteDelCanal(CANAL).obtenerProducto(externoId);
        const esEntrada =
          (woo.categories ?? []).some((c) => c.slug === 'entradas') ||
          (woo.meta_data ?? []).some((m) => m.key === '_onp_event_date_id');
        if (!esEntrada) return reply.code(422).send({ error: 'NO_ES_ENTRADA' });
        const r = await importarProductosPorIds(CANAL, [externoId]);
        if (r.errores.length > 0) return reply.code(422).send({ error: 'ENTRADA_NO_IMPORTABLE', detalle: r.errores[0] });
      } catch (e) {
        if (e instanceof ErrorCorrida) return reply.code(e.status).send(e.cuerpo);
        req.log.warn({ err: e }, 'eventos: preparar entrada');
        return reply.code(502).send({ error: 'TIENDA_NO_RESPONDE' });
      }
      producto = await productoDeEntrada(externoId);
    }
    if (!producto) return reply.code(422).send({ error: 'ENTRADA_NO_IMPORTABLE' });
    if (!producto.activo) return reply.code(422).send({ error: 'ENTRADA_INACTIVA', detalle: 'El producto de la entrada está inactivo (sin precio o desactivado).' });
    return { producto };
  });
}
