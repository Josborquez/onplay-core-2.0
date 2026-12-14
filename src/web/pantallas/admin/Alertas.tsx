// V22 — Alertas de stock (03-SDD §8, C6; rediseño v2, R-047): Negativos, Sin stock, Bajo mínimo y Web
// («último en la web» / «reservado para pedido web pagado», §6.9) en una sola `Tabla`, con pestañas
// por grupo que llevan los conteos del servidor. Cada fila tiene su menú «⋯»: Recontar (nuevo
// recuento con ese producto), Ajustar o Ingresar (V21). El resultado llega como toast.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import { Banner, Boton, Cargando, Insignia, Segmentado, Vacio } from '../../components/base.js';
import { DialogoMovimientoStock, type MotivoManual } from '../../components/DialogoMovimientoStock.js';
import { Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { fecha } from '../../utils/formato.js';
import { Encabezado, Filtros } from './util.js';

interface Fila {
  id: string;
  sku: string;
  nombre: string;
  stockMinimo: number;
  stockTotal: number | null;
  stockVenta: number | null;
  stockCanalMin: number | null;
}

interface FilaWeb extends Fila {
  canalId: string;
  stockCanal: number | null;
  stockCanalEn: string | null;
  nivel: 'reservado' | 'ultimo';
}

interface Respuesta {
  conteos: { negativos: number; quiebres: number; bajos: number; web: number };
  negativos: Fila[];
  quiebres: Fila[];
  bajos: Fila[];
  web: FilaWeb[];
}

type Grupo = 'negativos' | 'quiebres' | 'bajos' | 'web';
type FiltroGrupo = Grupo | 'todas';

/** Una alerta de la tabla: el producto más el grupo en que cayó (un producto puede estar en dos). */
interface FilaAlerta {
  clave: string;
  grupo: Grupo;
  producto: Fila;
  web: FilaWeb | null;
}

const VACIO_GRUPO: Record<FiltroGrupo, string> = {
  todas: 'Sin alertas. Todo lo que controla stock está en orden.',
  negativos: 'Ningún producto en negativo.',
  quiebres: 'Ningún quiebre.',
  bajos: 'Nada bajo el mínimo.',
  web: 'La web no marca últimas unidades.',
};

const NOMBRE_GRUPO: Record<Grupo, string> = {
  negativos: 'en negativo',
  quiebres: 'sin stock',
  bajos: 'bajo el mínimo',
  web: 'en la web',
};

function insigniaDe(f: FilaAlerta): { texto: string; tono: 'peligro' | 'alerta' } {
  if (f.grupo === 'negativos') return { texto: 'Negativo', tono: 'peligro' };
  if (f.grupo === 'quiebres') return { texto: 'Sin stock', tono: 'peligro' };
  if (f.grupo === 'bajos') return { texto: 'Bajo mínimo', tono: 'alerta' };
  return f.web?.nivel === 'reservado' ? { texto: 'Reservado web', tono: 'peligro' } : { texto: 'Último en la web', tono: 'alerta' };
}

export function Alertas() {
  const navigate = useNavigate();
  const { avisar } = useAvisos();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [grupo, setGrupo] = useState<FiltroGrupo>('todas');
  const [dialogo, setDialogo] = useState<{ producto: Fila; motivo: MotivoManual } | null>(null);
  const [ubicacionVentaId, setUbicacionVentaId] = useState<string | null>(null);

  const cargar = useCallback(() => {
    setError(false);
    setCargando(true);
    api<Respuesta>('/stock/alertas')
      .then(setDatos)
      .catch(() => setError(true))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    cargar();
    void api<{ ubicaciones: { id: string; esVenta: boolean }[] }>('/ubicaciones')
      .then((r) => setUbicacionVentaId(r.ubicaciones.find((u) => u.esVenta)?.id ?? null))
      .catch(() => {});
  }, [cargar]);

  // Recontar: crea un recuento en la ubicación de venta con solo ese producto y abre el detalle.
  const recontar = async (p: Fila) => {
    if (!ubicacionVentaId) return;
    try {
      const r = await api<{ id: string }>('/recuentos', {
        method: 'POST',
        body: JSON.stringify({ nombre: `Recuento ${p.sku} ${new Date().toISOString().slice(0, 10)}`, ubicacionId: ubicacionVentaId, productoIds: [p.id] }),
      });
      navigate(`/admin/recuentos/${r.id}`);
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudo crear el recuento.',
        detalle: `«${p.nombre}» quedó igual. Revisa la conexión y vuelve a intentar.`,
        accion: { etiqueta: 'Reintentar', onClick: () => void recontar(p) },
      });
    }
  };

  const porGrupo = (g: Grupo): FilaAlerta[] =>
    !datos
      ? []
      : g === 'web'
        ? datos.web.map((w) => ({ clave: `web-${w.id}-${w.canalId}`, grupo: g, producto: w, web: w }))
        : datos[g].map((p) => ({ clave: `${g}-${p.id}`, grupo: g, producto: p, web: null }));
  const filas = grupo === 'todas' ? [...porGrupo('negativos'), ...porGrupo('quiebres'), ...porGrupo('bajos'), ...porGrupo('web')] : porGrupo(grupo);
  const total = datos ? datos.conteos.negativos + datos.conteos.quiebres + datos.conteos.bajos + datos.conteos.web : null;

  const columnas: Columna<FilaAlerta>[] = [
    {
      clave: 'producto',
      titulo: 'Producto',
      ancho: 'minmax(0,1fr)',
      render: (f) => {
        const w = f.web;
        return (
          <span className="flex min-w-0 flex-col gap-[2px]">
            <Link to={`/admin/productos?q=${encodeURIComponent(f.producto.nombre)}`} className="truncate text-cuerpo text-lab underline-offset-2 hover:underline">
              {f.producto.nombre}
            </Link>
            <span className="truncate font-mono text-chico text-lab3">{f.producto.sku}</span>
            {w ? (
              <span className={`text-chico ${w.nivel === 'reservado' ? 'text-peligro' : 'text-alerta'}`}>
                {w.nivel === 'reservado' ? `Agotado en ${w.canalId} con ${w.stockVenta} en tienda: reservado para un pedido web pagado` : `Último en ${w.canalId}`}
                {w.stockCanalEn ? ` (${fecha(w.stockCanalEn)})` : ''}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      clave: 'stock',
      titulo: 'Stock',
      ancho: '80px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (f) => {
        const n = f.producto.stockTotal;
        return <span className={`num text-[16px] font-semibold ${n != null && n < 0 ? 'text-peligro' : 'text-lab'}`}>{n ?? '—'}</span>;
      },
    },
    {
      clave: 'minimo',
      titulo: 'Mínimo',
      ancho: '80px',
      alinear: 'derecha',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (f) => <span className="num text-lab3">{f.producto.stockMinimo > 0 ? f.producto.stockMinimo : '—'}</span>,
    },
    {
      clave: 'alerta',
      titulo: 'Alerta',
      ancho: '152px',
      enTarjeta: 'cifra',
      render: (f) => {
        const i = insigniaDe(f);
        return <Insignia tono={i.tono}>{i.texto}</Insignia>;
      },
    },
  ];

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        migas={[{ a: '/admin/stock', etiqueta: 'Stock' }]}
        titulo="Alertas de stock"
        subtitulo={total === null ? 'Inventario' : total === 0 ? 'Inventario · sin alertas' : `Inventario · ${total} alerta${total === 1 ? '' : 's'} por revisar`}
      />

      {error ? (
        <div className="mb-4">
          <Banner
            tono="peligro"
            accion={
              <Boton ajustado onClick={cargar}>
                Reintentar
              </Boton>
            }
          >
            No se pudieron cargar las alertas.
          </Banner>
        </div>
      ) : null}

      {!datos ? (
        error ? null : (
          <Cargando />
        )
      ) : (
        <>
          <Filtros>
            <Segmentado<FiltroGrupo>
              fijo
              valor={grupo}
              onChange={(v) => setGrupo(v ?? 'todas')}
              opciones={[
                { valor: 'todas', etiqueta: 'Todas', conteo: total },
                { valor: 'negativos', etiqueta: 'Negativos', conteo: datos.conteos.negativos },
                { valor: 'quiebres', etiqueta: 'Sin stock', conteo: datos.conteos.quiebres },
                { valor: 'bajos', etiqueta: 'Bajo mínimo', conteo: datos.conteos.bajos },
                { valor: 'web', etiqueta: 'En la web', conteo: datos.conteos.web },
              ]}
            />
          </Filtros>

          <Tabla
            columnas={columnas}
            filas={filas}
            clave={(f) => f.clave}
            cargando={cargando}
            resumen={
              <>
                <strong className="num font-semibold text-lab">{filas.length}</strong> alerta{filas.length === 1 ? '' : 's'}
                {grupo !== 'todas' ? ` · ${NOMBRE_GRUPO[grupo]}` : ' · un producto puede aparecer en más de un grupo'}
              </>
            }
            vacio={<Vacio mensaje={VACIO_GRUPO[grupo]} />}
            menu={(f) => [
              { etiqueta: 'Recontar', onClick: () => void recontar(f.producto), deshabilitado: !ubicacionVentaId, motivo: 'Falta la ubicación de venta.' },
              { etiqueta: 'Ajustar', onClick: () => setDialogo({ producto: f.producto, motivo: 'ajuste' }) },
              { etiqueta: 'Ingresar', onClick: () => setDialogo({ producto: f.producto, motivo: 'compra' }) },
              { etiqueta: 'Ver en productos', onClick: () => navigate(`/admin/productos?q=${encodeURIComponent(f.producto.nombre)}`), separadorAntes: true },
            ]}
          />
        </>
      )}

      <DialogoMovimientoStock
        abierto={dialogo !== null}
        producto={dialogo?.producto ?? null}
        motivoInicial={dialogo?.motivo ?? 'ajuste'}
        ubicacionInicialId={ubicacionVentaId}
        onCerrar={() => setDialogo(null)}
        onHecho={(m) => {
          avisar({ tono: 'ok', titulo: 'Movimiento guardado.', detalle: m });
          cargar();
        }}
      />
    </div>
  );
}
