// R-051 — Pizarra de la tienda (docs/15-SDD-pizarra.md). Reglas puras: cronómetros de ronda,
// vigencia de diapositivas, armado del calendario y ajustes por defecto. Nada toca red ni base.

// ---------- cronómetros ----------

export type EstadoCronometro = 'detenido' | 'corriendo' | 'pausado';

export interface Cronometro {
  /** Sin límite: el reloj cuenta hacia arriba desde cero y `duracionSeg` vale 0. */
  sinLimite: boolean;
  duracionSeg: number;
  estado: EstadoCronometro;
  /** Corriendo: instante (ms epoch) en que llega a cero. Sin límite: instante en que partió. */
  terminaEnMs: number | null;
  /** Detenido/pausado: segundos que quedan (negativo = tiempo extra). Sin límite: los transcurridos. */
  restanteSeg: number;
}

export type AccionCronometro =
  | { tipo: 'iniciar' }
  | { tipo: 'pausar' }
  | { tipo: 'reiniciar' }
  | { tipo: 'ajustar'; segundos: number }
  | { tipo: 'duracion'; segundos: number };

export type ErrorCronometro = 'YA_CORRIENDO' | 'NO_CORRIENDO' | 'DURACION_INVALIDA' | 'AJUSTE_INVALIDO' | 'SIN_LIMITE';

/** Tope de una ronda: 4 horas. Un ajuste no puede mover más de 1 hora de una vez. */
export const DURACION_MAXIMA_SEG = 4 * 60 * 60;
const AJUSTE_MAXIMO_SEG = 60 * 60;

/**
 * El número que muestra el reloj ahora. Con límite: segundos que quedan (negativo = tiempo extra).
 * Sin límite: segundos transcurridos.
 */
export function restanteAhora(c: Cronometro, ahoraMs: number): number {
  if (c.estado === 'corriendo' && c.terminaEnMs !== null) {
    return c.sinLimite ? Math.max(0, Math.floor((ahoraMs - c.terminaEnMs) / 1000)) : Math.ceil((c.terminaEnMs - ahoraMs) / 1000);
  }
  return c.restanteSeg;
}

export type FaseReloj = 'espera' | 'normal' | 'final' | 'fin';

/** Últimos minutos en ámbar: 5. */
export const SEGUNDOS_FINAL = 5 * 60;

/** Cómo se pinta: `final` = ámbar (últimos 5 min), `fin` = rojo (llegó a cero y sigue en negativo). */
export function faseReloj(c: Pick<Cronometro, 'sinLimite' | 'estado'>, valor: number): FaseReloj {
  if (c.estado === 'detenido') return 'espera';
  if (c.sinLimite) return 'normal';
  return valor <= 0 ? 'fin' : valor <= SEGUNDOS_FINAL ? 'final' : 'normal';
}

/** Aplica una acción del panel. Devuelve el cronómetro nuevo o el código de error. */
export function aplicarAccion(c: Cronometro, accion: AccionCronometro, ahoraMs: number): Cronometro | ErrorCronometro {
  switch (accion.tipo) {
    case 'iniciar': {
      if (c.estado === 'corriendo') return 'YA_CORRIENDO';
      if (c.sinLimite) {
        // Cuenta hacia arriba: se guarda el instante en que (virtualmente) partió.
        const llevados = c.estado === 'detenido' ? 0 : c.restanteSeg;
        return { ...c, estado: 'corriendo', terminaEnMs: ahoraMs - llevados * 1000, restanteSeg: llevados };
      }
      // Desde detenido parte la ronda completa; desde pausado sigue donde quedó.
      const desde = c.estado === 'detenido' ? c.duracionSeg : c.restanteSeg;
      return { ...c, estado: 'corriendo', terminaEnMs: ahoraMs + desde * 1000, restanteSeg: desde };
    }
    case 'pausar': {
      if (c.estado !== 'corriendo') return 'NO_CORRIENDO';
      return { ...c, estado: 'pausado', terminaEnMs: null, restanteSeg: restanteAhora(c, ahoraMs) };
    }
    case 'reiniciar':
      return { ...c, estado: 'detenido', terminaEnMs: null, restanteSeg: c.sinLimite ? 0 : c.duracionSeg };
    case 'ajustar': {
      if (!Number.isInteger(accion.segundos) || accion.segundos === 0 || Math.abs(accion.segundos) > AJUSTE_MAXIMO_SEG) {
        return 'AJUSTE_INVALIDO';
      }
      if (c.sinLimite) {
        // Sumar minutos adelanta lo transcurrido; nunca baja de cero.
        if (c.estado === 'corriendo' && c.terminaEnMs !== null) {
          return { ...c, terminaEnMs: Math.min(ahoraMs, c.terminaEnMs - accion.segundos * 1000) };
        }
        return { ...c, restanteSeg: Math.max(0, c.restanteSeg + accion.segundos) };
      }
      if (c.estado === 'corriendo' && c.terminaEnMs !== null) {
        return { ...c, terminaEnMs: c.terminaEnMs + accion.segundos * 1000 };
      }
      if (c.estado === 'detenido') {
        // Antes de partir, sumar o restar minutos cambia la duración de la ronda (iniciar parte de ella).
        const nueva = c.duracionSeg + accion.segundos;
        if (!duracionValida(nueva)) return 'AJUSTE_INVALIDO';
        return { ...c, duracionSeg: nueva, restanteSeg: nueva };
      }
      return { ...c, restanteSeg: c.restanteSeg + accion.segundos };
    }
    case 'duracion': {
      if (c.sinLimite) return 'SIN_LIMITE';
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

export interface AjustesPizarra {
  nombreTienda: string;
  /** Logo de la tienda para el bloque «Hora y logo» (id de PizarraImagen). Sin logo se escribe el nombre. */
  logoImagenId: string | null;
  /** Días que muestra la diapositiva de calendario dentro de la rotación. */
  diasCalendario: number;
  /** Suma a la rotación los afiches de los eventos de onplay.cl de los próximos días. */
  afichesWeb: boolean;
  diasAfichesWeb: number;
  /** Segundos que dura cada afiche automático. */
  duracionAutoSeg: number;
  /** Pitido en la TV cuando un cronómetro llega a cero (la TV pide activarlo con un toque). */
  pitido: boolean;
}

export const AJUSTES_POR_DEFECTO: AjustesPizarra = {
  nombreTienda: 'OnPlay Games',
  logoImagenId: null,
  diasCalendario: 7,
  afichesWeb: true,
  diasAfichesWeb: 14,
  duracionAutoSeg: 12,
  pitido: false,
};

const entero = (v: unknown, min: number, max: number, def: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : def;
const texto = (v: unknown, max: number, def: string) => (typeof v === 'string' ? v.trim().slice(0, max) : def);
const idONulo = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 40 ? v : null);

/** Lo guardado (o lo que manda el panel) completado con los valores por defecto y saneado. */
export function normalizarAjustes(crudo: unknown): AjustesPizarra {
  const a = (crudo && typeof crudo === 'object' ? crudo : {}) as Record<string, unknown>;
  const d = AJUSTES_POR_DEFECTO;
  return {
    nombreTienda: texto(a.nombreTienda, 80, d.nombreTienda) || d.nombreTienda,
    logoImagenId: idONulo(a.logoImagenId),
    diasCalendario: entero(a.diasCalendario, 1, 14, d.diasCalendario),
    afichesWeb: typeof a.afichesWeb === 'boolean' ? a.afichesWeb : d.afichesWeb,
    diasAfichesWeb: entero(a.diasAfichesWeb, 1, 60, d.diasAfichesWeb),
    duracionAutoSeg: entero(a.duracionAutoSeg, 4, 120, d.duracionAutoSeg),
    pitido: typeof a.pitido === 'boolean' ? a.pitido : d.pitido,
  };
}

// ---------- juegos y formatos de partida ----------

export interface FormatoDePartida {
  nombre: string;
  /** null = sin límite (el reloj cuenta hacia arriba). */
  minutos: number | null;
  /** Lo que la TV avisa al llegar a cero. */
  aviso: string | null;
}

export interface JuegoDePartida {
  nombre: string;
  formatos: FormatoDePartida[];
}

const juego = (nombre: string, aviso: string, formatos: [string, number][]): JuegoDePartida => ({
  nombre,
  formatos: [...formatos.map(([n, minutos]) => ({ nombre: n, minutos, aviso })), { nombre: 'Sin límite', minutos: null, aviso: null }],
});

/** Tiempos oficiales de ronda (fuentes en docs/15 §3). Editables después en el panel. */
export const JUEGOS_DE_PARTIDA: JuegoDePartida[] = [
  juego('Magic: The Gathering', '5 turnos extra', [
    ['Ronda suiza', 50],
    ['Cuartos y semifinal', 90],
  ]),
  juego('Pokémon TCG', '+3 turnos', [
    ['Suizo al mejor de 1', 30],
    ['Al mejor de 3', 50],
  ]),
  juego('One Piece', '+3 turnos', [['Al mejor de 1', 35]]),
  juego('Gundam', '+3 turnos si es del jugador 1, +2 si es del jugador 2', [['Al mejor de 1', 30]]),
  juego('Flesh and Blood', 'Termina el turno en curso y se juega 1 turno más', [
    ['Classic Constructed', 55],
    ['Blitz, Sealed y Draft', 35],
  ]),
];

/** Minutos de un formato: entero de 1 a 240, o null (sin límite). `false` = inválido. */
export function minutosFormato(v: unknown): number | null | false {
  if (v === null || v === undefined || v === '') return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= DURACION_MAXIMA_SEG / 60 ? v : false;
}

// ---------- escenas ----------

export const GRILLA_COLUMNAS = 16;
export const GRILLA_FILAS = 9;
export const MAX_BLOQUES = 24;

export const TIPOS_BLOQUE = ['rotacion', 'imagen', 'cronometro', 'calendario', 'info', 'huincha', 'horaLogo'] as const;
export type TipoBloque = (typeof TIPOS_BLOQUE)[number];

export const FUENTES_HUINCHA = ['avisos', 'eventos', 'info'] as const;
export type FuenteHuincha = (typeof FUENTES_HUINCHA)[number];
export type VelocidadHuincha = 'lenta' | 'normal' | 'rapida';

export interface OpcionesBloque {
  /** rotacion: ids de las diapositivas que entran; null = todas (incluye los afiches automáticos). */
  diapositivas?: string[] | null;
  /** imagen */
  imagenId?: string | null;
  ajuste?: 'llenar' | 'ajustar';
  /** cronometro: 1 = el primer cronómetro visible, 2 = el segundo… */
  puesto?: number;
  /** calendario */
  dias?: number;
  /** info: la diapositiva de información; null = la primera vigente. */
  diapositivaId?: string | null;
  /** huincha */
  fuentes?: FuenteHuincha[];
  velocidad?: VelocidadHuincha;
}

export interface Bloque {
  id: string;
  tipo: TipoBloque;
  x: number;
  y: number;
  w: number;
  h: number;
  opciones: OpcionesBloque;
}

export type ErrorBloques = 'BLOQUES_INVALIDOS' | 'DEMASIADOS_BLOQUES' | 'TIPO_INVALIDO' | 'FUERA_DE_LA_GRILLA' | 'BLOQUES_SOLAPADOS' | 'ID_REPETIDO';

function opcionesDe(tipo: TipoBloque, crudo: unknown): OpcionesBloque {
  const o = (crudo && typeof crudo === 'object' ? crudo : {}) as Record<string, unknown>;
  switch (tipo) {
    case 'rotacion':
      return {
        diapositivas: Array.isArray(o.diapositivas)
          ? (o.diapositivas as unknown[]).filter((x): x is string => typeof x === 'string' && x.length <= 200).slice(0, 100)
          : null,
      };
    case 'imagen':
      return { imagenId: idONulo(o.imagenId), ajuste: o.ajuste === 'llenar' ? 'llenar' : 'ajustar' };
    case 'cronometro':
      return { puesto: entero(o.puesto, 1, 12, 1) };
    case 'calendario':
      return { dias: entero(o.dias, 1, 14, 7) };
    case 'info':
      return { diapositivaId: idONulo(o.diapositivaId) };
    case 'huincha': {
      const fuentes = Array.isArray(o.fuentes) ? FUENTES_HUINCHA.filter((f) => (o.fuentes as unknown[]).includes(f)) : [];
      return {
        fuentes: fuentes.length > 0 ? fuentes : ['avisos'],
        velocidad: o.velocidad === 'lenta' || o.velocidad === 'rapida' ? o.velocidad : 'normal',
      };
    }
    case 'horaLogo':
      return {};
  }
}

/**
 * Valida y sanea los bloques de una escena: dentro de la grilla de 16 × 9, enteros, sin solaparse,
 * ids únicos y opciones propias de cada tipo. Devuelve los bloques limpios o el código de error.
 */
export function validarBloques(crudo: unknown): Bloque[] | ErrorBloques {
  if (!Array.isArray(crudo)) return 'BLOQUES_INVALIDOS';
  if (crudo.length > MAX_BLOQUES) return 'DEMASIADOS_BLOQUES';
  const salida: Bloque[] = [];
  const ids = new Set<string>();
  for (const item of crudo as unknown[]) {
    if (!item || typeof item !== 'object') return 'BLOQUES_INVALIDOS';
    const b = item as Record<string, unknown>;
    if (typeof b.id !== 'string' || b.id === '' || b.id.length > 40) return 'BLOQUES_INVALIDOS';
    if (ids.has(b.id)) return 'ID_REPETIDO';
    ids.add(b.id);
    if (!TIPOS_BLOQUE.includes(b.tipo as TipoBloque)) return 'TIPO_INVALIDO';
    const { x, y, w, h } = b as { x: unknown; y: unknown; w: unknown; h: unknown };
    if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isInteger(n))) return 'BLOQUES_INVALIDOS';
    const [bx, by, bw, bh] = [x, y, w, h] as number[] as [number, number, number, number];
    if (bx < 0 || by < 0 || bw < 1 || bh < 1 || bx + bw > GRILLA_COLUMNAS || by + bh > GRILLA_FILAS) return 'FUERA_DE_LA_GRILLA';
    const tipo = b.tipo as TipoBloque;
    salida.push({ id: b.id, tipo, x: bx, y: by, w: bw, h: bh, opciones: opcionesDe(tipo, b.opciones) });
  }
  for (let i = 0; i < salida.length; i++) {
    for (let j = i + 1; j < salida.length; j++) {
      const a = salida[i]!;
      const b = salida[j]!;
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return 'BLOQUES_SOLAPADOS';
    }
  }
  return salida;
}

const huinchaAbajo: Bloque = { id: 'huincha', tipo: 'huincha', x: 0, y: 8, w: 16, h: 1, opciones: { fuentes: ['avisos', 'eventos'], velocidad: 'normal' } };
const crono = (puesto: number, x: number, y: number, w: number, h: number): Bloque => ({
  id: `crono${puesto}`,
  tipo: 'cronometro',
  x,
  y,
  w,
  h,
  opciones: { puesto },
});

/** Las cuatro distribuciones de partida; se pueden copiar y modificar en el panel. */
export const ESCENAS_DE_PARTIDA: { nombre: string; bloques: Bloque[] }[] = [
  {
    nombre: 'Rotación completa',
    bloques: [{ id: 'rotacion', tipo: 'rotacion', x: 0, y: 0, w: 16, h: 8, opciones: { diapositivas: null } }, huinchaAbajo],
  },
  {
    nombre: 'Mitad + 2 tiempos',
    bloques: [{ id: 'rotacion', tipo: 'rotacion', x: 0, y: 0, w: 8, h: 8, opciones: { diapositivas: null } }, crono(1, 8, 0, 8, 4), crono(2, 8, 4, 8, 4), huinchaAbajo],
  },
  {
    nombre: 'Mitad + 4 tiempos',
    bloques: [
      { id: 'rotacion', tipo: 'rotacion', x: 0, y: 0, w: 8, h: 8, opciones: { diapositivas: null } },
      crono(1, 8, 0, 4, 4),
      crono(2, 12, 0, 4, 4),
      crono(3, 8, 4, 4, 4),
      crono(4, 12, 4, 4, 4),
      huinchaAbajo,
    ],
  },
  {
    nombre: 'Premier',
    bloques: [{ id: 'imagen', tipo: 'imagen', x: 0, y: 0, w: 8, h: 8, opciones: { imagenId: null, ajuste: 'ajustar' } }, crono(1, 8, 0, 8, 8), huinchaAbajo],
  },
];

// ---------- huincha ----------

export interface FuentesHuincha {
  /** Textos escritos a mano, ya filtrados por vigencia y en orden. */
  avisos: string[];
  /** Próximos días del calendario. */
  calendario: DiaCalendario[];
  /** Líneas de las diapositivas de información vigentes. */
  info: string[];
}

const DIA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Los textos de un bloque de huincha, en el orden avisos → eventos → información. La TV los une con «·». */
export function armarHuincha(fuentes: FuenteHuincha[], datos: FuentesHuincha, hoy: string): string[] {
  const salida: string[] = [];
  if (fuentes.includes('avisos')) salida.push(...datos.avisos);
  if (fuentes.includes('eventos')) {
    for (const d of datos.calendario) {
      const dia = d.fecha === hoy ? 'Hoy' : `${DIA_CORTO[d.diaSemana]} ${Number(d.fecha.slice(8))}`;
      for (const it of d.items) salida.push(`${dia} ${it.hora} ${it.titulo}${it.detalle ? ` (${it.detalle})` : ''}`);
    }
  }
  if (fuentes.includes('info')) salida.push(...datos.info);
  return salida.map((t) => t.trim()).filter(Boolean);
}
