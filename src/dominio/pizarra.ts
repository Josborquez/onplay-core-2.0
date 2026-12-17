// R-051 — Pizarra de la tienda (docs/15-SDD-pizarra.md). Reglas puras: cronómetros de ronda,
// vigencia de diapositivas, armado del calendario y ajustes por defecto. Nada toca red ni base.

// ---------- cronómetros ----------

export type EstadoCronometro = 'detenido' | 'corriendo' | 'pausado';

export interface Cronometro {
  duracionSeg: number;
  estado: EstadoCronometro;
  /** Corriendo: instante (ms epoch) en que llega a cero. */
  terminaEnMs: number | null;
  /** Detenido/pausado: segundos que quedan (negativo = tiempo extra). */
  restanteSeg: number;
}

export type AccionCronometro =
  | { tipo: 'iniciar' }
  | { tipo: 'pausar' }
  | { tipo: 'reiniciar' }
  | { tipo: 'ajustar'; segundos: number }
  | { tipo: 'duracion'; segundos: number };

export type ErrorCronometro = 'YA_CORRIENDO' | 'NO_CORRIENDO' | 'DURACION_INVALIDA' | 'AJUSTE_INVALIDO';

/** Tope de una ronda: 4 horas. Un ajuste no puede mover más de 1 hora de una vez. */
export const DURACION_MAXIMA_SEG = 4 * 60 * 60;
const AJUSTE_MAXIMO_SEG = 60 * 60;

/** Segundos que quedan ahora (negativo = la ronda está en tiempo extra). */
export function restanteAhora(c: Cronometro, ahoraMs: number): number {
  if (c.estado === 'corriendo' && c.terminaEnMs !== null) return Math.ceil((c.terminaEnMs - ahoraMs) / 1000);
  return c.restanteSeg;
}

/** Aplica una acción del panel. Devuelve el cronómetro nuevo o el código de error. */
export function aplicarAccion(c: Cronometro, accion: AccionCronometro, ahoraMs: number): Cronometro | ErrorCronometro {
  switch (accion.tipo) {
    case 'iniciar': {
      if (c.estado === 'corriendo') return 'YA_CORRIENDO';
      // Desde detenido parte la ronda completa; desde pausado sigue donde quedó.
      const desde = c.estado === 'detenido' ? c.duracionSeg : c.restanteSeg;
      return { ...c, estado: 'corriendo', terminaEnMs: ahoraMs + desde * 1000, restanteSeg: desde };
    }
    case 'pausar': {
      if (c.estado !== 'corriendo') return 'NO_CORRIENDO';
      return { ...c, estado: 'pausado', terminaEnMs: null, restanteSeg: restanteAhora(c, ahoraMs) };
    }
    case 'reiniciar':
      return { ...c, estado: 'detenido', terminaEnMs: null, restanteSeg: c.duracionSeg };
    case 'ajustar': {
      if (!Number.isInteger(accion.segundos) || accion.segundos === 0 || Math.abs(accion.segundos) > AJUSTE_MAXIMO_SEG) {
        return 'AJUSTE_INVALIDO';
      }
      if (c.estado === 'corriendo' && c.terminaEnMs !== null) {
        return { ...c, terminaEnMs: c.terminaEnMs + accion.segundos * 1000 };
      }
      return { ...c, restanteSeg: c.restanteSeg + accion.segundos };
    }
    case 'duracion': {
      if (!duracionValida(accion.segundos)) return 'DURACION_INVALIDA';
      // Cambiar la duración solo mueve lo que queda si la ronda no ha partido.
      return c.estado === 'detenido'
        ? { ...c, duracionSeg: accion.segundos, restanteSeg: accion.segundos }
        : { ...c, duracionSeg: accion.segundos };
    }
  }
}

export function duracionValida(seg: number): boolean {
  return Number.isInteger(seg) && seg > 0 && seg <= DURACION_MAXIMA_SEG;
}

/** «49:05», «1:02:03» o «−2:13» (tiempo extra). */
export function formatearReloj(seg: number): string {
  const signo = seg < 0 ? '−' : '';
  const s = Math.abs(seg);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${signo}${h > 0 ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

// ---------- diapositivas ----------

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const esFecha = (s: string) => FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
export const esHora = (s: string) => HORA.test(s);

/** ¿Se muestra hoy? `desde`/`hasta` son días de Chile inclusivos; null = sin límite. */
export function vigenteEn(d: { activa: boolean; desde: string | null; hasta: string | null }, hoy: string): boolean {
  if (!d.activa) return false;
  if (d.desde && hoy < d.desde) return false;
  if (d.hasta && hoy > d.hasta) return false;
  return true;
}

// ---------- calendario ----------

export interface ActividadCalendario {
  titulo: string;
  juego: string | null;
  diaSemana: number | null;
  fecha: string | null;
  hora: string;
  activa: boolean;
}

export interface EventoParaCalendario {
  titulo: string;
  juegos: string[];
  /** Día y hora de Chile del inicio. */
  fecha: string;
  hora: string;
  agotado: boolean;
  cupos: number | null;
}

export interface ItemCalendario {
  hora: string;
  titulo: string;
  juego: string | null;
  origen: 'tienda' | 'web';
  detalle: string | null;
}

export interface DiaCalendario {
  fecha: string;
  diaSemana: number;
  items: ItemCalendario[];
}

export function sumarDiasFecha(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10);
}

export function diaSemanaDe(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

/**
 * `dias` días desde `hoy` (incluido). Cada día junta las actividades semanales de ese día de la
 * semana, las de esa fecha y los eventos de onplay.cl, ordenados por hora. Un evento web y una
 * actividad con la misma hora y título se muestran una vez (gana el evento web, que trae cupos).
 */
export function armarCalendario(
  hoy: string,
  dias: number,
  actividades: ActividadCalendario[],
  eventos: EventoParaCalendario[],
): DiaCalendario[] {
  const salida: DiaCalendario[] = [];
  for (let i = 0; i < dias; i++) {
    const fecha = sumarDiasFecha(hoy, i);
    const diaSemana = diaSemanaDe(fecha);
    const web: ItemCalendario[] = eventos
      .filter((e) => e.fecha === fecha)
      .map((e) => ({
        hora: e.hora,
        titulo: e.titulo,
        juego: e.juegos[0] ?? null,
        origen: 'web' as const,
        detalle: e.agotado ? 'Agotado' : e.cupos !== null ? `${e.cupos} cupos` : null,
      }));
    const clave = (x: { hora: string; titulo: string }) => `${x.hora}|${x.titulo.trim().toLowerCase()}`;
    const yaEnWeb = new Set(web.map(clave));
    const tienda: ItemCalendario[] = actividades
      .filter((a) => a.activa && (a.fecha === fecha || (a.fecha === null && a.diaSemana === diaSemana)))
      .map((a) => ({ hora: a.hora, titulo: a.titulo, juego: a.juego, origen: 'tienda' as const, detalle: null }))
      .filter((a) => !yaEnWeb.has(clave(a)));
    const items = [...tienda, ...web].sort((a, b) => a.hora.localeCompare(b.hora) || a.titulo.localeCompare(b.titulo));
    salida.push({ fecha, diaSemana, items });
  }
  return salida;
}

// ---------- ajustes ----------

export interface JuegoPizarra {
  nombre: string;
  minutosRonda: number;
  color: string; // #rrggbb
}

export interface AjustesPizarra {
  nombreTienda: string;
  /** Pie de la pantalla: dirección, redes… */
  pie: string;
  juegos: JuegoPizarra[];
  diasCalendario: number;
  /** Suma a la rotación los afiches de los eventos de onplay.cl de los próximos días. */
  afichesWeb: boolean;
  diasAfichesWeb: number;
  /** Con cronómetros visibles: «lateral» los pone a la derecha y sigue la rotación; «completa» los muestra solos. */
  modoCronometros: 'lateral' | 'completa';
  /** Segundos que dura cada afiche automático y el calendario. */
  duracionAutoSeg: number;
}

export const AJUSTES_POR_DEFECTO: AjustesPizarra = {
  nombreTienda: 'OnPlay Games',
  pie: 'Merced #832, Local 54 · Santiago Centro',
  juegos: [
    { nombre: 'Magic: The Gathering', minutosRonda: 50, color: '#ff3d8b' },
    { nombre: 'Pokémon TCG', minutosRonda: 50, color: '#ffcb05' },
    { nombre: 'One Piece', minutosRonda: 35, color: '#e63946' },
    { nombre: 'Yu-Gi-Oh!', minutosRonda: 40, color: '#a970ff' },
    { nombre: 'Lorcana', minutosRonda: 50, color: '#4cc9f0' },
    { nombre: 'Digimon', minutosRonda: 35, color: '#2ec4b6' },
  ],
  diasCalendario: 7,
  afichesWeb: true,
  diasAfichesWeb: 14,
  modoCronometros: 'lateral',
  duracionAutoSeg: 12,
};

const COLOR = /^#[0-9a-fA-F]{6}$/;

const entero = (v: unknown, min: number, max: number, def: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : def;
const texto = (v: unknown, max: number, def: string) => (typeof v === 'string' ? v.trim().slice(0, max) : def);

/** Lo guardado (o lo que manda el panel) completado con los valores por defecto y saneado. */
export function normalizarAjustes(crudo: unknown): AjustesPizarra {
  const a = (crudo && typeof crudo === 'object' ? crudo : {}) as Record<string, unknown>;
  const d = AJUSTES_POR_DEFECTO;
  const juegos = Array.isArray(a.juegos)
    ? (a.juegos as unknown[])
        .map((j) => (j && typeof j === 'object' ? (j as Record<string, unknown>) : {}))
        .map((j) => ({
          nombre: texto(j.nombre, 60, ''),
          minutosRonda: entero(j.minutosRonda, 1, DURACION_MAXIMA_SEG / 60, 50),
          color: typeof j.color === 'string' && COLOR.test(j.color) ? j.color.toLowerCase() : '#ff3d8b',
        }))
        .filter((j) => j.nombre !== '')
        .slice(0, 30)
    : d.juegos;
  return {
    nombreTienda: texto(a.nombreTienda, 80, d.nombreTienda) || d.nombreTienda,
    pie: texto(a.pie, 200, d.pie),
    juegos,
    diasCalendario: entero(a.diasCalendario, 1, 14, d.diasCalendario),
    afichesWeb: typeof a.afichesWeb === 'boolean' ? a.afichesWeb : d.afichesWeb,
    diasAfichesWeb: entero(a.diasAfichesWeb, 1, 60, d.diasAfichesWeb),
    modoCronometros: a.modoCronometros === 'completa' ? 'completa' : a.modoCronometros === 'lateral' ? 'lateral' : d.modoCronometros,
    duracionAutoSeg: entero(a.duracionAutoSeg, 4, 120, d.duracionAutoSeg),
  };
}
