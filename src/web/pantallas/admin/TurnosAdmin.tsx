// V8 — Turnos (05-SDD §7; rediseño v2, R-047): Fecha · Vendedor · Estado · Apertura · Esperado ·
// Declarado · Diferencia en una `Tabla`. Al desplegar una fila, el resumen por medio de pago, las
// cifras del turno y la nota del cierre. Un turno abierto muestra Esperado en vivo y Declarado y
// Diferencia vacíos.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { ETIQUETA_MEDIO, type ResumenTurno, type TurnoConUsuario } from '../../tipos.js';
import { clp, fecha, hora } from '../../utils/formato.js';
import { Cargando, Insignia, Vacio } from '../../components/base.js';
import { Icono } from '../../components/iconos.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { Encabezado, Paginacion, TarjetaCifra } from './util.js';

interface Respuesta {
  total: number;
  porPagina: number;
  turnos: TurnoConUsuario[];
}

function CeldaDiferencia({ diferencia }: { diferencia: number | null }) {
  if (diferencia === null) return <span className="text-lab3">—</span>;
  if (diferencia === 0) return <Insignia tono="ok">$0</Insignia>;
  return (
    <Insignia tono="alerta">
      {clp(diferencia)} ({diferencia < 0 ? 'falta' : 'sobra'})
    </Insignia>
  );
}

/** Lo que se despliega bajo la fila: cifras del turno, totales por medio y la nota del cierre. */
function DetalleTurno({ turno, resumen }: { turno: TurnoConUsuario; resumen: ResumenTurno | 'cargando' }) {
  if (resumen === 'cargando') return <Cargando texto="Cargando el resumen…" />;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <TarjetaCifra rotulo="Ventas" valor={String(resumen.cantidadVentas)} detalle={`venta${resumen.cantidadVentas === 1 ? '' : 's'} en el turno`} />
        <TarjetaCifra rotulo="Total vendido" valor={clp(resumen.totalVendido)} />
        <TarjetaCifra rotulo="Ticket promedio" valor={clp(resumen.ticketPromedio)} />
      </div>
      <div className="flex flex-wrap gap-2">
        {resumen.totalesPorMedio.map((m) => (
          <Insignia key={m.medio}>
            {ETIQUETA_MEDIO[m.medio]} · {clp(m.total)}
          </Insignia>
        ))}
        {resumen.totalesPorMedio.length === 0 ? <span className="text-cuerpo text-lab3">Sin ventas.</span> : null}
      </div>
      {resumen.devolucionesEfectivo || resumen.ingresosCaja || resumen.retirosCaja ? (
        <p className="num text-chico text-lab2">
          {[
            resumen.devolucionesEfectivo ? `Devoluciones en efectivo −${clp(resumen.devolucionesEfectivo)}` : '',
            resumen.ingresosCaja ? `Ingresos de caja +${clp(resumen.ingresosCaja)}` : '',
            resumen.retirosCaja ? `Retiros de caja −${clp(resumen.retirosCaja)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      ) : null}
      {turno.notas ? <p className="text-chico text-lab2">Nota del cierre: {turno.notas}</p> : null}
    </div>
  );
}

export function TurnosAdmin() {
  const { avisar } = useAvisos();
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [esperadosVivos, setEsperadosVivos] = useState<Record<string, number>>({});
  /** Filas desplegadas: el resumen de cada una se pide al abrirla. */
  const [resumenes, setResumenes] = useState<Record<string, ResumenTurno | 'cargando'>>({});

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await api<Respuesta>(`/turnos?pagina=${pagina}`);
      setDatos(r);
      // Esperado en vivo de los turnos abiertos: apertura + efectivo del resumen.
      const abiertos = r.turnos.filter((t) => t.estado === 'abierto');
      const pares = await Promise.all(
        abiertos.map(async (t) => {
          try {
            const resumen = await api<ResumenTurno>(`/turnos/${t.id}/resumen`);
            // E2 §6.7: el servidor ya descuenta devoluciones y aplica ingresos/retiros.
            return [t.id, resumen.montoEsperado] as const;
          } catch {
            return null;
          }
        }),
      );
      setEsperadosVivos(Object.fromEntries(pares.filter((p): p is readonly [string, number] => p !== null)));
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudieron cargar los turnos.',
        detalle: 'Revisa la conexión y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagina]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const quitar = (id: string) =>
    setResumenes((prev) => {
      const sig = { ...prev };
      delete sig[id];
      return sig;
    });

  const conmutar = async (turno: TurnoConUsuario) => {
    if (resumenes[turno.id] !== undefined) {
      quitar(turno.id);
      return;
    }
    setResumenes((prev) => ({ ...prev, [turno.id]: 'cargando' }));
    try {
      const resumen = await api<ResumenTurno>(`/turnos/${turno.id}/resumen`);
      // Si la fila se plegó mientras llegaba la respuesta, no se vuelve a abrir.
      setResumenes((prev) => (prev[turno.id] === undefined ? prev : { ...prev, [turno.id]: resumen }));
    } catch {
      quitar(turno.id);
      avisar({ tono: 'error', titulo: 'No se pudo cargar el resumen del turno.', detalle: 'Revisa la conexión y vuelve a intentar.' });
    }
  };

  const columnas: Columna<TurnoConUsuario>[] = [
    {
      clave: 'turno',
      titulo: 'Fecha · Vendedor',
      ancho: 'minmax(0,1.2fr)',
      enTarjeta: 'titulo',
      render: (t) => {
        const abierta = resumenes[t.id] !== undefined;
        return (
          <button
            type="button"
            onClick={() => void conmutar(t)}
            aria-expanded={abierta}
            aria-label={`${abierta ? 'Ocultar' : 'Ver'} el resumen del turno del ${fecha(t.abiertoEn)}`}
            className="flex min-h-tactil w-full min-w-0 items-center gap-3 text-left"
          >
            <Icono nombre={abierta ? 'chevronAbajo' : 'chevronDerecha'} tamano={16} clase="shrink-0 text-lab3" />
            <CeldaDoble
              principal={
                <>
                  {fecha(t.abiertoEn)} <span className="text-chico text-lab3">{hora(t.abiertoEn)}</span>
                </>
              }
              secundaria={t.usuario.nombre}
              mono={false}
            />
          </button>
        );
      },
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '100px',
      enTarjeta: 'cifra',
      render: (t) => (t.estado === 'abierto' ? <Insignia tono="ok">Abierto</Insignia> : <Insignia>Cerrado</Insignia>),
    },
    {
      clave: 'apertura',
      titulo: 'Apertura',
      ancho: '100px',
      alinear: 'derecha',
      prioridad: 3,
      enTarjeta: 'cifra',
      render: (t) => <span className="num text-lab2">{clp(t.montoApertura)}</span>,
    },
    {
      clave: 'esperado',
      titulo: 'Esperado',
      ancho: '110px',
      alinear: 'derecha',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (t) => {
        const esperado = t.estado === 'abierto' ? (esperadosVivos[t.id] ?? null) : t.montoEsperado;
        return esperado === null ? <span className="text-lab3">…</span> : <span className="num text-lab2">{clp(esperado)}</span>;
      },
    },
    {
      clave: 'declarado',
      titulo: 'Declarado',
      ancho: '110px',
      alinear: 'derecha',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (t) => (t.montoDeclarado === null ? <span className="text-lab3">—</span> : <span className="num text-lab2">{clp(t.montoDeclarado)}</span>),
    },
    {
      clave: 'diferencia',
      titulo: 'Diferencia',
      ancho: '150px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (t) => <CeldaDiferencia diferencia={t.diferencia} />,
    },
  ];

  const abiertosAhora = datos ? datos.turnos.filter((t) => t.estado === 'abierto').length : 0;

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Turnos"
        subtitulo={
          datos
            ? `Caja · ${datos.total} turno${datos.total === 1 ? '' : 's'}${abiertosAhora > 0 ? ` · ${abiertosAhora} abierto${abiertosAhora === 1 ? '' : 's'} en esta página` : ''}`
            : 'Caja · aperturas, cierres y arqueos'
        }
      />

      {datos === null && cargando ? (
        <Cargando />
      ) : (
        <Tabla
          columnas={columnas}
          filas={datos?.turnos ?? []}
          clave={(t) => t.id}
          cargando={cargando}
          resumen={
            datos ? (
              <>
                <strong className="num font-semibold text-lab">{datos.total}</strong> turno{datos.total === 1 ? '' : 's'} · esperado, declarado y diferencia del arqueo
              </>
            ) : (
              'Sin datos'
            )
          }
          resumenDerecha="Toca un turno para ver su resumen."
          vacio={<Vacio mensaje="Todavía no hay turnos registrados." />}
          menu={(t) => [{ etiqueta: resumenes[t.id] !== undefined ? 'Ocultar resumen' : 'Ver resumen', onClick: () => void conmutar(t) }]}
          detalle={(t) => {
            const resumen = resumenes[t.id];
            return resumen === undefined ? null : <DetalleTurno turno={t} resumen={resumen} />;
          }}
          pie={
            datos && datos.total > datos.porPagina ? (
              <Paginacion pagina={pagina} porPagina={datos.porPagina} total={datos.total} onPagina={setPagina} sustantivo="turnos" />
            ) : undefined
          }
        />
      )}
    </div>
  );
}
