// V7 — /admin/ventas (05-SDD §7; rediseño v2, R-047): filtros de día y estado, tabla con el
// detalle de cada venta desplegado bajo su fila y las acciones «Devolver…» / «Anular…» en el
// menú «⋯». Sin filtro por vendedor (§14 H3) ni total agregado del rango (§14 H5). Anuladas
// tachadas y atenuadas, nunca ocultas (P9). Anular exige motivo y solo con el turno abierto.
import { useCallback, useEffect, useState } from 'react';
import { api, ErrorApi } from '../../api.js';
import { useEnLinea } from '../../tema.js';
import { ETIQUETA_MEDIO, type TurnoConUsuario, type VentaCreada } from '../../tipos.js';
import { clp, fecha, hora } from '../../utils/formato.js';
import { Banner, Boton, Cargando, Dialogo, Insignia, PieDialogo, Segmentado, Vacio } from '../../components/base.js';
import { DialogoDevolucion } from '../../components/DialogoDevolucion.js';
import { Icono } from '../../components/iconos.js';
import type { ItemMenu } from '../../components/MenuAcciones.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { Encabezado, Filtro, Filtros, Paginacion } from './util.js';

const MENSAJE_TURNO_CERRADO =
  'No se puede anular una venta de un turno cerrado. Usa «Devolver…»: el dinero sale de tu caja abierta.';

type FiltroEstado = 'todas' | 'completada' | 'anulada';

interface Respuesta {
  total: number;
  porPagina: number;
  ventas: VentaCreada[];
}

function hoyIso(): string {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

/** Lo que se despliega bajo la fila: líneas, descuento, pagos y, si corresponde, el motivo de la anulación. */
function DetalleVenta({ venta }: { venta: VentaCreada }) {
  return (
    <div>
      <ul className="flex flex-col gap-1">
        {venta.lineas.map((l) => (
          <li key={l.id} className="num flex justify-between gap-3 text-cuerpo text-lab">
            <span className="min-w-0 truncate text-lab2">
              {l.cantidad} × {l.descripcion}
            </span>
            <span>{clp(l.totalLinea)}</span>
          </li>
        ))}
        {venta.descuento > 0 ? (
          <li className="num flex justify-between gap-3 text-cuerpo text-lab2">
            <span>Descuento</span>
            <span>−{clp(venta.descuento)}</span>
          </li>
        ) : null}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-sep pt-2">
        {venta.pagos.map((p) => (
          <Insignia key={p.id}>
            {ETIQUETA_MEDIO[p.medio]} · {clp(p.monto)}
            {p.referencia ? ` · ${p.referencia}` : ''}
          </Insignia>
        ))}
      </div>
      {venta.estado === 'anulada' && venta.motivoAnulacion ? (
        <p className="mt-2 text-chico text-lab2">Motivo de la anulación: {venta.motivoAnulacion}</p>
      ) : null}
    </div>
  );
}

export function VentasAdmin() {
  const { avisar } = useAvisos();
  const [dia, setDia] = useState(hoyIso());
  const [estado, setEstado] = useState<FiltroEstado>('todas');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [turnosAbiertos, setTurnosAbiertos] = useState<Set<string>>(new Set());
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [anulando, setAnulando] = useState<VentaCreada | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorAnular, setErrorAnular] = useState<string | null>(null);
  const [devolviendo, setDevolviendo] = useState<VentaCreada | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enLinea = useEnLinea();

  const cargar = useCallback(async () => {
    setCargando(true);
    const p = new URLSearchParams({ pagina: String(pagina) });
    p.set('desde', new Date(`${dia}T00:00:00`).toISOString());
    p.set('hasta', new Date(`${dia}T23:59:59.999`).toISOString());
    if (estado !== 'todas') p.set('estado', estado);
    try {
      const [r, t] = await Promise.all([
        api<Respuesta>(`/ventas?${p}`),
        // Los turnos abiertos determinan qué ventas se pueden anular (§5.3).
        api<{ turnos: TurnoConUsuario[] }>('/turnos?pagina=1'),
      ]);
      setDatos(r);
      setTurnosAbiertos(new Set(t.turnos.filter((x) => x.estado === 'abierto').map((x) => x.id)));
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudieron cargar las ventas.',
        detalle: 'Revisa la conexión y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dia, estado, pagina]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const conmutar = (id: string) =>
    setAbiertas((prev) => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id);
      else sig.add(id);
      return sig;
    });

  const pedirAnulacion = (venta: VentaCreada) => {
    setAnulando(venta);
    setMotivo('');
    setErrorAnular(null);
  };

  const confirmarAnulacion = async () => {
    if (!anulando || !motivo.trim()) return;
    setEnviando(true);
    setErrorAnular(null);
    try {
      const anulada = await api<VentaCreada>(`/ventas/${anulando.id}/anular`, {
        method: 'POST',
        body: JSON.stringify({ motivo: motivo.trim() }),
      });
      setDatos((prev) =>
        prev ? { ...prev, ventas: prev.ventas.map((v) => (v.id === anulada.id ? anulada : v)) } : prev,
      );
      setAnulando(null);
      setMotivo('');
      avisar({ tono: 'ok', titulo: `Venta ${anulada.folio} anulada.`, detalle: 'No devuelve el dinero ni repone stock.' });
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'TURNO_CERRADO') {
        setErrorAnular('Este turno ya se cerró. No se pueden anular sus ventas; corresponde una devolución, que llega en la Etapa 2.');
      } else if (e instanceof ErrorApi && e.codigo === 'VENTA_YA_ANULADA') {
        setErrorAnular('Esta venta ya estaba anulada.');
      } else if (e instanceof ErrorApi && e.codigo === 'VENTA_CON_DEVOLUCIONES') {
        setErrorAnular('Esta venta ya tiene devoluciones: devuelve el resto en vez de anular.');
        void cargar();
      } else {
        setErrorAnular('Algo salió mal. Si vuelve a pasar, anota la hora y avisa.');
      }
    } finally {
      setEnviando(false);
    }
  };

  const columnas: Columna<VentaCreada>[] = [
    {
      clave: 'venta',
      titulo: 'Venta',
      ancho: 'minmax(0,1.2fr)',
      enTarjeta: 'titulo',
      render: (v) => {
        const abierta = abiertas.has(v.id);
        const unidades = v.lineas.reduce((a, l) => a + l.cantidad, 0);
        return (
          <button
            type="button"
            onClick={() => conmutar(v.id)}
            aria-expanded={abierta}
            aria-label={`${abierta ? 'Ocultar' : 'Ver'} el detalle de ${v.folio}`}
            className="flex min-h-tactil w-full min-w-0 items-center gap-3 text-left"
          >
            <Icono nombre={abierta ? 'chevronAbajo' : 'chevronDerecha'} tamano={16} clase="shrink-0 text-lab3" />
            <CeldaDoble
              principal={<span className={`font-mono ${v.estado === 'anulada' ? 'text-lab3 line-through' : ''}`}>{v.folio}</span>}
              secundaria={`${hora(v.creadoEn)} · ${unidades} unidad${unidades === 1 ? '' : 'es'}`}
              mono={false}
            />
          </button>
        );
      },
    },
    {
      clave: 'pago',
      titulo: 'Pago',
      ancho: 'minmax(0,1fr)',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (v) => <span className="text-chico text-lab2">{[...new Set(v.pagos.map((p) => ETIQUETA_MEDIO[p.medio]))].join(' · ') || '—'}</span>,
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '120px',
      enTarjeta: 'cifra',
      render: (v) => (v.estado === 'anulada' ? <Insignia tono="peligro">Anulada</Insignia> : <Insignia tono="ok">Completada</Insignia>),
    },
    {
      clave: 'total',
      titulo: 'Total',
      ancho: '120px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (v) => <span className={`num text-[16px] font-semibold ${v.estado === 'anulada' ? 'text-lab3 line-through' : 'text-lab'}`}>{clp(v.total)}</span>,
    },
  ];

  const menu = (v: VentaCreada): ItemMenu[] => {
    const items: ItemMenu[] = [{ etiqueta: abiertas.has(v.id) ? 'Ocultar detalle' : 'Ver detalle', onClick: () => conmutar(v.id) }];
    if (v.estado !== 'anulada') {
      const turnoAbierto = turnosAbiertos.has(v.turnoCajaId);
      items.push(
        { etiqueta: 'Devolver…', onClick: () => setDevolviendo(v), separadorAntes: true },
        {
          etiqueta: 'Anular…',
          tono: 'peligro',
          deshabilitado: !turnoAbierto,
          motivo: !turnoAbierto ? MENSAJE_TURNO_CERRADO : undefined,
          onClick: () => pedirAnulacion(v),
        },
      );
    }
    return items;
  };

  const etiquetaDia = fecha(`${dia}T12:00:00`);

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Ventas"
        subtitulo={
          datos
            ? `${dia === hoyIso() ? 'Hoy' : etiquetaDia} · ${datos.total} venta${datos.total === 1 ? '' : 's'}${estado === 'completada' ? ' completadas' : estado === 'anulada' ? ' anuladas' : ''}`
            : 'Ventas del mostrador por día'
        }
      />

      <Filtros>
        <Filtro ancho="0 1 180px" minimo={150}>
          <div>
            <label className="mb-1 block text-chico text-lab2" htmlFor="dia-ventas">
              Día
            </label>
            <input
              id="dia-ventas"
              type="date"
              value={dia}
              onChange={(e) => {
                setDia(e.target.value || hoyIso());
                setPagina(1);
              }}
              className="num h-tactil w-full rounded-campo border border-sep bg-bg px-3 text-cuerpo text-lab outline-none"
            />
          </div>
        </Filtro>
        <Segmentado<FiltroEstado>
          fijo
          valor={estado}
          onChange={(v) => {
            setEstado(v ?? 'todas');
            setPagina(1);
          }}
          opciones={[
            { valor: 'todas', etiqueta: 'Todas' },
            { valor: 'completada', etiqueta: 'Completadas' },
            { valor: 'anulada', etiqueta: 'Anuladas' },
          ]}
        />
      </Filtros>

      {datos === null && cargando ? (
        <Cargando />
      ) : (
        <Tabla
          columnas={columnas}
          filas={datos?.ventas ?? []}
          clave={(v) => v.id}
          cargando={cargando}
          atenuada={(v) => v.estado === 'anulada'}
          resumen={
            datos ? (
              <>
                <strong className="num font-semibold text-lab">{datos.total}</strong> venta{datos.total === 1 ? '' : 's'} · {etiquetaDia}
                {estado === 'completada' ? ' · completadas' : estado === 'anulada' ? ' · anuladas' : ''}
              </>
            ) : (
              'Sin datos'
            )
          }
          resumenDerecha="Toca una venta para ver su detalle."
          vacio={<Vacio mensaje="No hay ventas ese día con estos filtros. Cambia el día o el estado." />}
          menu={menu}
          detalle={(v) => (abiertas.has(v.id) ? <DetalleVenta venta={v} /> : null)}
          pie={
            datos && datos.total > datos.porPagina ? (
              <Paginacion pagina={pagina} porPagina={datos.porPagina} total={datos.total} onPagina={setPagina} sustantivo="ventas" />
            ) : undefined
          }
        />
      )}

      <DialogoDevolucion
        abierto={devolviendo !== null}
        venta={devolviendo}
        turnoCerrado={devolviendo ? !turnosAbiertos.has(devolviendo.turnoCajaId) : false}
        onCerrar={() => setDevolviendo(null)}
        onHecha={(d) => avisar({ tono: 'ok', titulo: `Devolución ${d.folio} registrada.`, detalle: `Por ${clp(d.monto)}.` })}
      />

      <Dialogo
        abierto={anulando !== null}
        titulo="Anular la venta"
        subtitulo={
          anulando ? (
            <>
              <span className="font-mono">{anulando.folio}</span> · <span className="num">{clp(anulando.total)}</span>
            </>
          ) : undefined
        }
        onCerrar={() => setAnulando(null)}
        cerrable={!enviando}
        ancho={480}
      >
        {anulando ? (
          <div className="flex flex-col gap-4">
            <Banner tono="alerta">Esto no devuelve el dinero ni repone stock. Solo marca la venta como anulada.</Banner>
            <div>
              <label htmlFor="motivo-anulacion" className="mb-1 block text-chico text-lab2">
                Motivo
              </label>
              <textarea
                id="motivo-anulacion"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                rows={3}
                className="w-full rounded-campo border border-sep bg-bg p-3 text-cuerpo text-lab outline-none"
              />
            </div>
            <PieDialogo
              error={
                errorAnular ??
                (!enLinea ? 'Necesitas conexión para esto.' : motivo.trim() === '' ? 'Escribe el motivo de la anulación.' : undefined)
              }
            >
              <Boton ajustado onClick={() => setAnulando(null)} deshabilitado={enviando}>
                Cancelar
              </Boton>
              <Boton ajustado variante="peligro" cargando={enviando} deshabilitado={motivo.trim() === '' || !enLinea} onClick={() => void confirmarAnulacion()}>
                Anular la venta
              </Boton>
            </PieDialogo>
          </div>
        ) : null}
      </Dialogo>
    </div>
  );
}
