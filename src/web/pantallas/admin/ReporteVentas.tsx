// R-026 — Reportes: ventas por usuario por día, semana o mes (pedido del dueño, 2026-09-10).
// Solo ventas completadas; las anuladas se cuentan aparte y no suman. Fechas en hora Chile.
// Rediseño v2, R-047: encabezado con acciones, filtros fluidos, cifras del rango en tarjetas y la
// matriz período × usuario en una `Tabla` (última fila = total del rango). Si las columnas de los
// usuarios no caben en el ancho, cada período pasa a tarjeta: nunca scroll horizontal ni datos ocultos.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, descargar } from '../../api.js';
import { Boton, Campo, Cargando, Segmentado, Vacio } from '../../components/base.js';
import { Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { useAncho } from '../../pantalla.js';
import { clp, fecha } from '../../utils/formato.js';
import { Encabezado, Filtro, Filtros, TarjetaCifra } from './util.js';

type Agrupar = 'dia' | 'semana' | 'mes';

interface Fila {
  periodo: string;
  etiqueta: string;
  usuarioId: string;
  ventas: number;
  total: number;
  anuladas: number;
}

interface Reporte {
  agrupar: Agrupar;
  desde: string;
  hasta: string;
  usuarios: { id: string; nombre: string }[];
  filas: Fila[];
  totales: { ventas: number; total: number; anuladas: number };
}

/** Fila de la matriz ya pivoteada: un período (o el total del rango) con una celda por usuario. */
interface FilaMatriz {
  clave: string;
  etiqueta: string;
  esTotal: boolean;
  porUsuario: Record<string, { ventas: number; total: number; anuladas: number }>;
  ventas: number;
  total: number;
  anuladas: number;
}

const TITULO_PERIODO: Record<Agrupar, string> = { dia: 'Día', semana: 'Semana', mes: 'Mes' };

function iso(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }); // YYYY-MM-DD
}

function primerDiaDelMes(): string {
  const hoy = iso(new Date());
  return `${hoy.slice(0, 7)}-01`;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function ReporteVentas() {
  const { avisar } = useAvisos();
  const { ancho } = useAncho();
  const [agrupar, setAgrupar] = useState<Agrupar>('dia');
  const [desde, setDesde] = useState(primerDiaDelMes());
  const [hasta, setHasta] = useState(iso(new Date()));
  const [reporte, setReporte] = useState<Reporte | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      setReporte(await api<Reporte>(`/ventas/resumen-usuarios?desde=${desde}&hasta=${hasta}&agrupar=${agrupar}`));
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudo cargar el reporte.',
        detalle: 'Revisa las fechas y la conexión, y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta, agrupar]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const exportar = () =>
    void descargar(`/ventas/resumen-usuarios.csv?desde=${desde}&hasta=${hasta}&agrupar=${agrupar}`, `ventas-por-usuario_${desde}_${hasta}_${agrupar}.csv`)
      .then(() => avisar({ tono: 'ok', titulo: 'CSV descargado.' }))
      .catch(() => avisar({ tono: 'error', titulo: 'No se pudo exportar el CSV.', detalle: 'Revisa la conexión y vuelve a intentar.' }));

  // Matriz período × usuario; la última fila es el total del rango (lo que antes era el pie de la tabla).
  const matriz: FilaMatriz[] = useMemo(() => {
    if (!reporte || reporte.filas.length === 0) return [];
    const porPeriodo = new Map<string, FilaMatriz>();
    const total: FilaMatriz = {
      clave: 'total',
      etiqueta: 'Total del rango',
      esTotal: true,
      porUsuario: {},
      ventas: reporte.totales.ventas,
      total: reporte.totales.total,
      anuladas: reporte.totales.anuladas,
    };
    for (const f of reporte.filas) {
      const fila = porPeriodo.get(f.periodo) ?? { clave: f.periodo, etiqueta: f.etiqueta, esTotal: false, porUsuario: {}, ventas: 0, total: 0, anuladas: 0 };
      fila.porUsuario[f.usuarioId] = { ventas: f.ventas, total: f.total, anuladas: f.anuladas };
      fila.ventas += f.ventas;
      fila.total += f.total;
      fila.anuladas += f.anuladas;
      porPeriodo.set(f.periodo, fila);
      const acumulado = total.porUsuario[f.usuarioId] ?? { ventas: 0, total: 0, anuladas: 0 };
      total.porUsuario[f.usuarioId] = { ventas: acumulado.ventas + f.ventas, total: acumulado.total + f.total, anuladas: acumulado.anuladas + f.anuladas };
    }
    return [...[...porPeriodo.values()].sort((a, b) => a.clave.localeCompare(b.clave)), total];
  }, [reporte]);

  const usuarios = reporte?.usuarios ?? [];
  const sinVentas = !reporte || reporte.filas.length === 0;

  const columnas: Columna<FilaMatriz>[] = [
    {
      clave: 'periodo',
      titulo: TITULO_PERIODO[agrupar],
      ancho: 'minmax(140px,1fr)',
      enTarjeta: 'titulo',
      render: (f) => <span className={`text-cuerpo text-lab ${f.esTotal ? 'font-semibold' : ''}`}>{f.etiqueta}</span>,
    },
    ...usuarios.map<Columna<FilaMatriz>>((u) => ({
      clave: u.id,
      titulo: u.nombre,
      ancho: 'minmax(0,1fr)',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (f) => {
        const c = f.porUsuario[u.id];
        if (!c) return <span className="text-lab3">—</span>;
        return (
          <span className={`num text-lab ${f.esTotal ? 'font-semibold' : ''}`}>
            {clp(c.total)}
            <span className="block text-chico font-normal text-lab3">
              {plural(c.ventas, 'venta', 'ventas')}
              {!f.esTotal && c.anuladas > 0 ? ` · ${plural(c.anuladas, 'anulada', 'anuladas')}` : ''}
            </span>
          </span>
        );
      },
    })),
    {
      clave: 'total',
      titulo: 'Total',
      ancho: '140px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (f) => (
        <span className="num font-semibold text-lab">
          {clp(f.total)}
          <span className="block text-chico font-normal text-lab3">
            {f.ventas} ventas{f.esTotal && f.anuladas > 0 ? ` · ${f.anuladas} anuladas` : ''}
          </span>
        </span>
      ),
    },
  ];

  // Cada usuario necesita ~130 px para su monto; si no caben (más la barra lateral), tarjetas.
  const anchoNecesario = 260 + 140 + 140 + usuarios.length * 130;
  const enTarjetas = ancho < anchoNecesario;

  const rango = reporte ? `${fecha(`${reporte.desde.slice(0, 10)}T12:00:00`)} a ${fecha(`${reporte.hasta.slice(0, 10)}T12:00:00`)}` : '';

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Reportes"
        subtitulo="Ventas completadas por usuario en el mostrador. Las anuladas no suman y se cuentan aparte. Fechas en hora de Chile."
        acciones={
          <Boton ajustado deshabilitado={sinVentas} onClick={exportar}>
            Exportar CSV
          </Boton>
        }
      />

      <Filtros>
        <Filtro ancho="0 1 170px" minimo={150}>
          <Campo etiqueta="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Filtro>
        <Filtro ancho="0 1 170px" minimo={150}>
          <Campo etiqueta="Hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Filtro>
        <Segmentado<Agrupar>
          fijo
          valor={agrupar}
          onChange={(v) => setAgrupar(v ?? 'dia')}
          opciones={[
            { valor: 'dia', etiqueta: 'Por día' },
            { valor: 'semana', etiqueta: 'Por semana' },
            { valor: 'mes', etiqueta: 'Por mes' },
          ]}
        />
      </Filtros>

      <p className="mb-4 text-chico text-lab3">
        <Link to="/admin/reportes/canales" className="text-lab2 underline underline-offset-2">
          Ver ventas por canal (incluye las tiendas web)
        </Link>
      </p>

      {reporte === null && cargando ? (
        <Cargando />
      ) : (
        <>
          {reporte && !sinVentas ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <TarjetaCifra rotulo="Total vendido" valor={clp(reporte.totales.total)} detalle={rango} grande />
              <TarjetaCifra
                rotulo="Ventas completadas"
                valor={String(reporte.totales.ventas)}
                detalle="sin contar las anuladas"
                grande
              />
              <TarjetaCifra rotulo="Anuladas" valor={String(reporte.totales.anuladas)} detalle="no suman al total" grande />
            </div>
          ) : null}

          <Tabla
            columnas={columnas}
            filas={matriz}
            clave={(f) => f.clave}
            cargando={cargando}
            tarjetas={enTarjetas}
            resumen={
              reporte ? (
                <>
                  <strong className="num font-semibold text-lab">{Math.max(0, matriz.length - 1)}</strong>{' '}
                  {agrupar === 'dia' ? 'día(s)' : agrupar === 'semana' ? 'semana(s)' : 'mes(es)'} con ventas · {rango}
                </>
              ) : (
                'Sin datos'
              )
            }
            vacio={<Vacio mensaje="No hay ventas en ese rango." />}
          />
        </>
      )}
    </div>
  );
}
