// R-051 — Pestañas de contenido (encargado+): Pantallas (las diapositivas de la rotación), Calendario
// (actividades semanales o de una fecha) y Huincha (los textos que corren abajo).
import { useId, useState } from 'react';
import { Boton, Campo, Dialogo, Insignia, PieDialogo, Segmentado } from '../../../components/base.js';
import { useConfirmar } from '../../../components/Confirmar.js';
import { CeldaDoble, Tabla, type Columna } from '../../../components/Tabla.js';
import { useAvisos } from '../../../components/Toast.js';
import type { ActividadPizarra, AvisoPizarra, DiapositivaPizarra, PanelPizarra } from '../../../tiposPizarra.js';
import { Selecto } from '../util.js';
import {
  aEntero,
  AreaTexto,
  CampoImagen,
  Casilla,
  enviar,
  errorFechas,
  estadoVigencia,
  ETIQUETA_VIGENCIA,
  fechaCorta,
  mensajeError,
  moverId,
  subirImagen,
  textoVigencia,
  useGuardado,
  type PropsPestana,
} from './comun.js';

/** Acciones de lista que comparten las tres pestañas: cambio directo con aviso si falla, y recarga. */
function useCambios(recargar: () => Promise<void>) {
  const { avisar } = useAvisos();
  return async (fn: () => Promise<unknown>, exito?: string) => {
    try {
      await fn();
      if (exito) avisar({ tono: 'ok', titulo: exito });
    } catch (e) {
      avisar({ tono: 'error', titulo: 'No se pudo hacer el cambio.', detalle: mensajeError(e) });
    }
    await recargar();
  };
}

function CamposVigencia({ desde, hasta, onDesde, onHasta, error }: { desde: string; hasta: string; onDesde: (v: string) => void; onHasta: (v: string) => void; error?: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo etiqueta="Desde (opcional)" type="date" value={desde} onChange={(e) => onDesde(e.target.value)} />
      <Campo etiqueta="Hasta (opcional)" type="date" value={hasta} onChange={(e) => onHasta(e.target.value)} error={error} ayuda="Ambos días incluidos." />
    </div>
  );
}

// =====================================================================================
// Pantallas: las diapositivas de la rotación
// =====================================================================================

const TIPO_DIAPOSITIVA: Record<DiapositivaPizarra['tipo'], string> = { afiche: 'Afiche', info: 'Información', calendario: 'Calendario' };

type DialogoDiapositiva = { tipo: DiapositivaPizarra['tipo']; actual: DiapositivaPizarra | null };

export function Diapositivas({ panel, recargar }: PropsPestana) {
  const confirmar = useConfirmar();
  const cambiar = useCambios(recargar);
  const [dialogo, setDialogo] = useState<DialogoDiapositiva | null>(null);
  const filas = panel.diapositivas;
  const ids = filas.map((d) => d.id);

  const mover = (d: DiapositivaPizarra, delta: -1 | 1) => {
    const nuevo = moverId(ids, d.id, delta);
    if (nuevo) void cambiar(() => enviar('POST', '/pizarra/diapositivas/orden', { ids: nuevo }));
  };

  const borrar = async (d: DiapositivaPizarra) => {
    const si = await confirmar({
      titulo: '¿Borrar la diapositiva?',
      cuerpo: `Se borra «${d.titulo}»${d.tipo === 'afiche' ? ' con su imagen' : ''}. Sale de la rotación en unos segundos.`,
      accion: 'Borrar',
    });
    if (si) void cambiar(() => enviar('DELETE', `/pizarra/diapositivas/${d.id}`), 'Diapositiva borrada.');
  };

  const columnas: Columna<DiapositivaPizarra>[] = [
    {
      clave: 'miniatura',
      titulo: '',
      ancho: '88px',
      enTarjeta: 'oculto',
      render: (d) => (
        <span className="flex h-[40px] w-[72px] items-center justify-center overflow-hidden rounded-menor border border-sep bg-bg2 text-rot text-lab3">
          {d.imagenUrl ? <img src={d.imagenUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : TIPO_DIAPOSITIVA[d.tipo]}
        </span>
      ),
    },
    {
      clave: 'titulo',
      titulo: 'Diapositiva',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'titulo',
      render: (d) => (
        <CeldaDoble
          mono={false}
          principal={d.titulo}
          secundaria={`${ids.indexOf(d.id) + 1}.ª · ${TIPO_DIAPOSITIVA[d.tipo]}${d.tipo === 'info' && d.texto ? ` · ${d.texto.split('\n')[0] ?? ''}` : ''}`}
        />
      ),
    },
    { clave: 'duracion', titulo: 'Duración', ancho: '96px', alinear: 'derecha', enTarjeta: 'cifra', render: (d) => <span className="num text-lab2">{d.duracionSeg} s</span> },
    { clave: 'vigencia', titulo: 'Fechas', ancho: '200px', prioridad: 2, enTarjeta: 'cifra', render: (d) => <span className="num text-chico text-lab2">{textoVigencia(d.desde, d.hasta)}</span> },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '128px',
      enTarjeta: 'cifra',
      render: (d) => {
        const e = ETIQUETA_VIGENCIA[estadoVigencia(d.activa, d.desde, d.hasta, panel.hoy)];
        return <Insignia tono={e.tono}>{e.texto}</Insignia>;
      },
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-[220px] flex-1 text-chico text-lab3">
          La rotación pasa estas diapositivas en este orden.
          {panel.ajustes.afichesWeb ? ` Al final se suman solos los afiches de los eventos de onplay.cl de los próximos ${panel.ajustes.diasAfichesWeb} días (se cambia en Ajustes).` : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Boton ajustado onClick={() => setDialogo({ tipo: 'calendario', actual: null })}>
            Agregar calendario
          </Boton>
          <Boton ajustado onClick={() => setDialogo({ tipo: 'info', actual: null })}>
            Agregar información
          </Boton>
          <Boton ajustado variante="principal" icono="plus" onClick={() => setDialogo({ tipo: 'afiche', actual: null })}>
            Subir afiche
          </Boton>
        </div>
      </div>

      <Tabla
        columnas={columnas}
        filas={filas}
        clave={(d) => d.id}
        atenuada={(d) => estadoVigencia(d.activa, d.desde, d.hasta, panel.hoy) !== 'vigente'}
        resumen={`${filas.length} diapositiva${filas.length === 1 ? '' : 's'}`}
        vacio="Aún no hay diapositivas. Sube un afiche o agrega la información de la tienda."
        menu={(d) => [
          { etiqueta: 'Editar…', onClick: () => setDialogo({ tipo: d.tipo, actual: d }) },
          { etiqueta: d.activa ? 'Apagar' : 'Encender', onClick: () => void cambiar(() => enviar('PATCH', `/pizarra/diapositivas/${d.id}`, { activa: !d.activa })) },
          { etiqueta: 'Subir', onClick: () => mover(d, -1), deshabilitado: ids[0] === d.id, separadorAntes: true },
          { etiqueta: 'Bajar', onClick: () => mover(d, 1), deshabilitado: ids[ids.length - 1] === d.id },
          { etiqueta: 'Borrar', onClick: () => void borrar(d), tono: 'peligro', separadorAntes: true },
        ]}
      />

      {dialogo ? (
        <DialogoDiapositivaForm
          tipo={dialogo.tipo}
          actual={dialogo.actual}
          onCerrar={() => setDialogo(null)}
          onListo={async () => {
            setDialogo(null);
            await recargar();
          }}
        />
      ) : null}
    </div>
  );
}

function DialogoDiapositivaForm({ tipo, actual, onCerrar, onListo }: { tipo: DiapositivaPizarra['tipo']; actual: DiapositivaPizarra | null; onCerrar: () => void; onListo: () => Promise<void> }) {
  const [titulo, setTitulo] = useState(actual?.titulo ?? (tipo === 'calendario' ? 'Calendario' : ''));
  const [texto, setTexto] = useState(actual?.texto ?? '');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [duracion, setDuracion] = useState(String(actual?.duracionSeg ?? (tipo === 'afiche' ? 12 : 15)));
  const [activa, setActiva] = useState(actual?.activa ?? true);
  const [desde, setDesde] = useState(actual?.desde ?? '');
  const [hasta, setHasta] = useState(actual?.hasta ?? '');
  const [errores, setErrores] = useState<{ titulo?: string; imagen?: string; duracion?: string; fechas?: string }>({});
  const { guardando, error, guardar } = useGuardado();

  const enviarlo = async () => {
    const seg = aEntero(duracion, 4, 300);
    const e: typeof errores = {};
    if (!titulo.trim()) e.titulo = 'Escribe el título.';
    if (tipo === 'afiche' && !archivo && !actual?.imagenId) e.imagen = 'Elige la imagen del afiche.';
    if (seg === null) e.duracion = 'Entre 4 y 300 segundos.';
    const fechas = errorFechas(desde, hasta);
    if (fechas) e.fechas = fechas;
    setErrores(e);
    if (Object.keys(e).length > 0) return;
    const ok = await guardar(async () => {
      const cuerpo: Record<string, unknown> = { titulo: titulo.trim(), duracionSeg: seg, activa, desde: desde || null, hasta: hasta || null };
      if (tipo === 'info') cuerpo.texto = texto;
      // La imagen se sube recién al guardar: cancelar no deja imágenes sueltas.
      if (tipo === 'afiche' && archivo) cuerpo.imagenId = (await subirImagen(archivo, 'afiche')).id;
      if (actual) await enviar('PATCH', `/pizarra/diapositivas/${actual.id}`, cuerpo);
      else await enviar('POST', '/pizarra/diapositivas', { ...cuerpo, tipo });
    });
    if (ok) await onListo();
  };

  return (
    <Dialogo abierto titulo={`${actual ? 'Editar' : tipo === 'afiche' ? 'Subir' : 'Agregar'} ${tipo === 'afiche' ? 'afiche' : tipo === 'info' ? 'información' : 'calendario'}`} ancho={560} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        {tipo === 'afiche' ? (
          <CampoImagen
            etiqueta="Imagen del afiche"
            urlActual={actual?.imagenUrl ?? null}
            archivo={archivo}
            error={errores.imagen}
            ayuda="JPG, PNG o WebP. Se achica a 1920 px antes de subir."
            onArchivo={(f) => {
              setArchivo(f);
              if (!titulo.trim()) setTitulo(f.name.replace(/\.[^.]+$/, '').slice(0, 120));
            }}
          />
        ) : null}
        <Campo etiqueta="Título" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} error={errores.titulo} ayuda={tipo === 'afiche' ? 'Para reconocerlo en esta lista; la TV muestra solo la imagen.' : undefined} />
        {tipo === 'info' ? (
          <AreaTexto etiqueta="Texto" valor={texto} onValor={setTexto} filas={7} maximo={2000} ayuda="Una línea por renglón: horarios, clave wifi, medios de pago…" placeholder={'Lunes a sábado 11:00 a 20:00\nWifi: …'} />
        ) : null}
        {tipo === 'calendario' ? <p className="text-chico text-lab3">Muestra los próximos días con las actividades de la pestaña Calendario y los eventos de onplay.cl. Cuántos días: en Ajustes.</p> : null}
        <Campo etiqueta="Segundos en pantalla" value={duracion} onChange={(e) => setDuracion(e.target.value)} inputMode="numeric" error={errores.duracion} />
        <CamposVigencia desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} error={errores.fechas} />
        <Casilla marcada={activa} onCambio={setActiva}>
          Encendida: entra en la rotación
        </Casilla>
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            {actual ? 'Guardar' : 'Agregar'}
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}

// =====================================================================================
// Calendario: actividades de la tienda
// =====================================================================================

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
/** La semana se lista partiendo el lunes. */
const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0];
const posicionDia = (d: number | null) => (d === null ? 7 : ORDEN_DIAS.indexOf(d));

export function Calendario({ panel, recargar }: PropsPestana) {
  const confirmar = useConfirmar();
  const cambiar = useCambios(recargar);
  const [dialogo, setDialogo] = useState<{ actual: ActividadPizarra | null } | null>(null);

  // Primero las de cada semana (lunes a domingo), después las de una fecha; dentro, por hora.
  const filas = [...panel.actividades].sort((a, b) => {
    const semanalA = a.fecha === null;
    const semanalB = b.fecha === null;
    if (semanalA !== semanalB) return semanalA ? -1 : 1;
    if (semanalA) return posicionDia(a.diaSemana) - posicionDia(b.diaSemana) || a.hora.localeCompare(b.hora);
    return (a.fecha ?? '').localeCompare(b.fecha ?? '') || a.hora.localeCompare(b.hora);
  });
  const pasada = (a: ActividadPizarra) => a.fecha !== null && a.fecha < panel.hoy;

  const borrar = async (a: ActividadPizarra) => {
    const si = await confirmar({ titulo: '¿Borrar la actividad?', cuerpo: `Se borra «${a.titulo}» del calendario de la TV.`, accion: 'Borrar' });
    if (si) void cambiar(() => enviar('DELETE', `/pizarra/actividades/${a.id}`), 'Actividad borrada.');
  };

  const columnas: Columna<ActividadPizarra>[] = [
    {
      clave: 'cuando',
      titulo: 'Cuándo',
      ancho: '200px',
      enTarjeta: 'cifra',
      render: (a) => <span className="text-lab">{a.fecha ? fechaCorta(a.fecha) : a.diaSemana !== null ? `Cada ${(DIAS[a.diaSemana] ?? '').toLowerCase()}` : '—'}</span>,
    },
    { clave: 'hora', titulo: 'Hora', ancho: '80px', enTarjeta: 'cifra', render: (a) => <span className="num text-lab">{a.hora}</span> },
    { clave: 'titulo', titulo: 'Actividad', ancho: 'minmax(0,1fr)', enTarjeta: 'titulo', render: (a) => <CeldaDoble mono={false} principal={a.titulo} secundaria={a.juego ?? undefined} /> },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '128px',
      enTarjeta: 'cifra',
      render: (a) => (!a.activa ? <Insignia>Apagada</Insignia> : pasada(a) ? <Insignia tono="alerta">Ya pasó</Insignia> : <Insignia tono="ok">Vigente</Insignia>),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-[220px] flex-1 text-chico text-lab3">
          Actividades de la tienda que no están en onplay.cl. Los eventos publicados en onplay.cl aparecen solos en el calendario, con sus cupos.
        </p>
        <Boton ajustado variante="principal" icono="plus" onClick={() => setDialogo({ actual: null })}>
          Nueva actividad
        </Boton>
      </div>

      <Tabla
        columnas={columnas}
        filas={filas}
        clave={(a) => a.id}
        atenuada={(a) => !a.activa || pasada(a)}
        resumen={`${filas.length} actividad${filas.length === 1 ? '' : 'es'}`}
        vacio="Aún no hay actividades. Agrega, por ejemplo, «Commander» todos los jueves a las 18:00."
        menu={(a) => [
          { etiqueta: 'Editar…', onClick: () => setDialogo({ actual: a }) },
          { etiqueta: a.activa ? 'Apagar' : 'Encender', onClick: () => void cambiar(() => enviar('PATCH', `/pizarra/actividades/${a.id}`, { activa: !a.activa })) },
          { etiqueta: 'Borrar', onClick: () => void borrar(a), tono: 'peligro', separadorAntes: true },
        ]}
      />

      {dialogo ? (
        <DialogoActividad
          panel={panel}
          actual={dialogo.actual}
          onCerrar={() => setDialogo(null)}
          onListo={async () => {
            setDialogo(null);
            await recargar();
          }}
        />
      ) : null}
    </div>
  );
}

function DialogoActividad({ panel, actual, onCerrar, onListo }: { panel: PanelPizarra; actual: ActividadPizarra | null; onCerrar: () => void; onListo: () => Promise<void> }) {
  const idLista = useId();
  const [modo, setModo] = useState<'semanal' | 'fecha'>(actual?.fecha ? 'fecha' : 'semanal');
  const [diaSemana, setDiaSemana] = useState(String(actual?.diaSemana ?? 4));
  const [fecha, setFecha] = useState(actual?.fecha ?? '');
  const [hora, setHora] = useState(actual?.hora ?? '18:00');
  const [titulo, setTitulo] = useState(actual?.titulo ?? '');
  const [juego, setJuego] = useState(actual?.juego ?? '');
  const [activa, setActiva] = useState(actual?.activa ?? true);
  const [errores, setErrores] = useState<{ titulo?: string; fecha?: string; hora?: string }>({});
  const { guardando, error, guardar } = useGuardado();

  const enviarlo = async () => {
    const e: typeof errores = {};
    if (!titulo.trim()) e.titulo = 'Escribe el título.';
    if (modo === 'fecha' && !fecha) e.fecha = 'Elige la fecha.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) e.hora = 'Elige la hora.';
    setErrores(e);
    if (Object.keys(e).length > 0) return;
    const cuerpo = {
      titulo: titulo.trim(),
      juego: juego.trim(),
      hora,
      activa,
      ...(modo === 'fecha' ? { fecha, diaSemana: null } : { diaSemana: Number(diaSemana), fecha: null }),
    };
    const ok = await guardar(() => (actual ? enviar('PATCH', `/pizarra/actividades/${actual.id}`, cuerpo) : enviar('POST', '/pizarra/actividades', cuerpo)));
    if (ok) await onListo();
  };

  return (
    <Dialogo abierto titulo={actual ? 'Editar actividad' : 'Nueva actividad'} ancho={560} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <div>
          <Segmentado<'semanal' | 'fecha'>
            fijo
            valor={modo}
            onChange={(v) => v && setModo(v)}
            opciones={[
              { valor: 'semanal', etiqueta: 'Todas las semanas' },
              { valor: 'fecha', etiqueta: 'Una fecha' },
            ]}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {modo === 'semanal' ? (
            <Selecto etiqueta="Día" valor={diaSemana} onValor={setDiaSemana} opciones={ORDEN_DIAS.map((d) => ({ valor: String(d), etiqueta: DIAS[d] ?? '' }))} />
          ) : (
            <Campo etiqueta="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} error={errores.fecha} />
          )}
          <Campo etiqueta="Hora" type="time" value={hora} onChange={(e) => setHora(e.target.value)} error={errores.hora} />
        </div>
        <Campo etiqueta="Título" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} error={errores.titulo} placeholder="Commander casual" />
        <Campo etiqueta="Juego (opcional)" value={juego} onChange={(e) => setJuego(e.target.value)} maxLength={60} list={idLista} />
        <datalist id={idLista}>
          {panel.juegos.map((j) => (
            <option key={j.id} value={j.nombre} />
          ))}
        </datalist>
        <Casilla marcada={activa} onCambio={setActiva}>
          Encendida: aparece en el calendario
        </Casilla>
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            {actual ? 'Guardar' : 'Agregar'}
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}

// =====================================================================================
// Huincha: los textos que corren
// =====================================================================================

export function Huincha({ panel, recargar }: PropsPestana) {
  const confirmar = useConfirmar();
  const cambiar = useCambios(recargar);
  const [dialogo, setDialogo] = useState<{ actual: AvisoPizarra | null } | null>(null);
  const filas = panel.avisos;
  const ids = filas.map((a) => a.id);

  const mover = (a: AvisoPizarra, delta: -1 | 1) => {
    const nuevo = moverId(ids, a.id, delta);
    if (nuevo) void cambiar(() => enviar('POST', '/pizarra/avisos/orden', { ids: nuevo }));
  };

  const borrar = async (a: AvisoPizarra) => {
    const si = await confirmar({ titulo: '¿Borrar el texto?', cuerpo: `Se borra «${a.texto.slice(0, 80)}${a.texto.length > 80 ? '…' : ''}» de la huincha.`, accion: 'Borrar' });
    if (si) void cambiar(() => enviar('DELETE', `/pizarra/avisos/${a.id}`), 'Texto borrado.');
  };

  const columnas: Columna<AvisoPizarra>[] = [
    { clave: 'orden', titulo: 'N.º', ancho: '56px', enTarjeta: 'oculto', render: (a) => <span className="num text-lab3">{ids.indexOf(a.id) + 1}</span> },
    { clave: 'texto', titulo: 'Texto', ancho: 'minmax(0,1fr)', enTarjeta: 'titulo', render: (a) => <span className="block truncate text-lab">{a.texto}</span> },
    { clave: 'vigencia', titulo: 'Fechas', ancho: '200px', prioridad: 2, enTarjeta: 'cifra', render: (a) => <span className="num text-chico text-lab2">{textoVigencia(a.desde, a.hasta)}</span> },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '128px',
      enTarjeta: 'cifra',
      render: (a) => {
        const e = ETIQUETA_VIGENCIA[estadoVigencia(a.activo, a.desde, a.hasta, panel.hoy)];
        return <Insignia tono={e.tono}>{e.texto}</Insignia>;
      },
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-[220px] flex-1 text-chico text-lab3">
          Corren uno tras otro, en este orden, separados por un punto. Cada bloque de huincha de una escena elige si muestra estos textos, los próximos eventos o la información de la tienda.
        </p>
        <Boton ajustado variante="principal" icono="plus" onClick={() => setDialogo({ actual: null })}>
          Nuevo texto
        </Boton>
      </div>

      <Tabla
        columnas={columnas}
        filas={filas}
        clave={(a) => a.id}
        atenuada={(a) => estadoVigencia(a.activo, a.desde, a.hasta, panel.hoy) !== 'vigente'}
        resumen={`${filas.length} texto${filas.length === 1 ? '' : 's'}`}
        vacio="Aún no hay textos para la huincha."
        menu={(a) => [
          { etiqueta: 'Editar…', onClick: () => setDialogo({ actual: a }) },
          { etiqueta: a.activo ? 'Apagar' : 'Encender', onClick: () => void cambiar(() => enviar('PATCH', `/pizarra/avisos/${a.id}`, { activo: !a.activo })) },
          { etiqueta: 'Subir', onClick: () => mover(a, -1), deshabilitado: ids[0] === a.id, separadorAntes: true },
          { etiqueta: 'Bajar', onClick: () => mover(a, 1), deshabilitado: ids[ids.length - 1] === a.id },
          { etiqueta: 'Borrar', onClick: () => void borrar(a), tono: 'peligro', separadorAntes: true },
        ]}
      />

      {dialogo ? (
        <DialogoAviso
          actual={dialogo.actual}
          onCerrar={() => setDialogo(null)}
          onListo={async () => {
            setDialogo(null);
            await recargar();
          }}
        />
      ) : null}
    </div>
  );
}

function DialogoAviso({ actual, onCerrar, onListo }: { actual: AvisoPizarra | null; onCerrar: () => void; onListo: () => Promise<void> }) {
  const [texto, setTexto] = useState(actual?.texto ?? '');
  const [activo, setActivo] = useState(actual?.activo ?? true);
  const [desde, setDesde] = useState(actual?.desde ?? '');
  const [hasta, setHasta] = useState(actual?.hasta ?? '');
  const [errores, setErrores] = useState<{ texto?: string; fechas?: string }>({});
  const { guardando, error, guardar } = useGuardado();

  const enviarlo = async () => {
    const e: typeof errores = {};
    if (!texto.trim()) e.texto = 'Escribe el texto.';
    const fechas = errorFechas(desde, hasta);
    if (fechas) e.fechas = fechas;
    setErrores(e);
    if (Object.keys(e).length > 0) return;
    const cuerpo = { texto: texto.trim(), activo, desde: desde || null, hasta: hasta || null };
    const ok = await guardar(() => (actual ? enviar('PATCH', `/pizarra/avisos/${actual.id}`, cuerpo) : enviar('POST', '/pizarra/avisos', cuerpo)));
    if (ok) await onListo();
  };

  return (
    <Dialogo abierto titulo={actual ? 'Editar texto de la huincha' : 'Nuevo texto de la huincha'} ancho={560} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <AreaTexto etiqueta="Texto" valor={texto} onValor={setTexto} filas={3} maximo={300} error={errores.texto} ayuda="Hasta 300 caracteres. Corre en una sola línea." />
        <CamposVigencia desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} error={errores.fechas} />
        <Casilla marcada={activo} onCambio={setActivo}>
          Encendido: corre en la huincha
        </Casilla>
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            {actual ? 'Guardar' : 'Agregar'}
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}
