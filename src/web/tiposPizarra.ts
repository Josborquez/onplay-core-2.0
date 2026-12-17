// R-051 — Pizarra (docs/15). Formas de la API de `/pizarra/*` y las reglas puras que la TV y el
// panel comparten con el servidor (el reloj, la huincha y la validación de bloques son las mismas).
import type { AjustesPizarra, Bloque, DiaCalendario } from '../dominio/pizarra.js';

export {
  restanteAhora,
  faseReloj,
  formatearReloj,
  armarHuincha,
  validarBloques,
  GRILLA_COLUMNAS,
  GRILLA_FILAS,
  MAX_BLOQUES,
  TIPOS_BLOQUE,
  FUENTES_HUINCHA,
} from '../dominio/pizarra.js';
export type {
  AjustesPizarra,
  Bloque,
  OpcionesBloque,
  TipoBloque,
  FuenteHuincha,
  VelocidadHuincha,
  DiaCalendario,
  ItemCalendario,
  FaseReloj,
  ErrorBloques,
} from '../dominio/pizarra.js';

export type EstadoCronometro = 'detenido' | 'corriendo' | 'pausado';

/** Un cronómetro tal como lo manda la API (`terminaEn` en ms epoch). */
export interface CronometroPizarra {
  id: string;
  juegoId: string | null;
  formatoId: string | null;
  juegoNombre: string;
  formatoNombre: string;
  /** Lo que la TV avisa al llegar a cero («5 turnos extra»). */
  aviso: string | null;
  /** Sin límite: cuenta hacia arriba; `restanteSeg` son los segundos transcurridos. */
  sinLimite: boolean;
  titulo: string;
  duracionSeg: number;
  estado: EstadoCronometro;
  terminaEn: number | null;
  restanteSeg: number;
  visible: boolean;
  orden: number;
  /** Logo del juego, si lo subieron. */
  logoUrl: string | null;
}

/** Lo que el dominio necesita de un cronómetro de la API para calcular el reloj. */
export const comoReloj = (c: CronometroPizarra) => ({
  sinLimite: c.sinLimite,
  duracionSeg: c.duracionSeg,
  estado: c.estado,
  terminaEnMs: c.terminaEn,
  restanteSeg: c.restanteSeg,
});

// ---------- GET /pizarra/estado (pública, la TV) ----------

export type DiapositivaTv =
  | { id: string; tipo: 'afiche' | 'info'; titulo: string; texto: string | null; imagenUrl: string | null; duracionSeg: number; automatico?: boolean }
  /** `dias` = cuántos días del `calendario` del estado muestra. */
  | { id: string; tipo: 'calendario'; titulo: string; duracionSeg: number; dias: number };

export interface EstadoPizarra {
  /** Hora del servidor (ms epoch): la TV calcula su desfase con ella. */
  ahora: number;
  /** Día de Chile «AAAA-MM-DD». */
  hoy: string;
  ajustes: { nombreTienda: string; logoUrl: string | null; pitido: boolean };
  pantalla: { id: string; clave: string; nombre: string };
  escena: { id: string; nombre: string; bloques: Bloque[] } | null;
  /** Todas las vigentes, en orden; cada bloque de rotación filtra las suyas. */
  diapositivas: DiapositivaTv[];
  /** 14 días desde hoy; cada bloque corta los que necesita. */
  calendario: DiaCalendario[];
  /** Solo los visibles, en orden: el bloque con `puesto` N muestra el N-ésimo. */
  cronometros: CronometroPizarra[];
  huincha: { avisos: string[]; info: string[] };
}

// ---------- GET /pizarra/panel (vendedor+) ----------

export interface FormatoPizarra {
  id: string;
  juegoId: string;
  nombre: string;
  /** null = sin límite. */
  minutos: number | null;
  aviso: string | null;
  orden: number;
}

export interface JuegoPizarra {
  id: string;
  nombre: string;
  logoImagenId: string | null;
  logoUrl: string | null;
  activo: boolean;
  orden: number;
  formatos: FormatoPizarra[];
}

export interface EscenaPizarra {
  id: string;
  nombre: string;
  bloques: Bloque[];
  orden: number;
}

export interface PantallaPizarra {
  id: string;
  clave: string;
  nombre: string;
  escenaId: string | null;
}

export interface DiapositivaPizarra {
  id: string;
  tipo: 'afiche' | 'info' | 'calendario';
  titulo: string;
  texto: string | null;
  imagenId: string | null;
  imagenUrl: string | null;
  duracionSeg: number;
  orden: number;
  activa: boolean;
  desde: string | null;
  hasta: string | null;
}

export interface ActividadPizarra {
  id: string;
  titulo: string;
  juego: string | null;
  /** 0 = domingo … 6 = sábado; null si es de una fecha. */
  diaSemana: number | null;
  fecha: string | null;
  hora: string;
  activa: boolean;
}

export interface AvisoPizarra {
  id: string;
  texto: string;
  activo: boolean;
  orden: number;
  desde: string | null;
  hasta: string | null;
}

export interface PanelPizarra {
  ahora: number;
  hoy: string;
  ajustes: AjustesPizarra & { logoUrl: string | null };
  juegos: JuegoPizarra[];
  cronometros: CronometroPizarra[];
  escenas: EscenaPizarra[];
  pantallas: PantallaPizarra[];
  diapositivas: DiapositivaPizarra[];
  actividades: ActividadPizarra[];
  avisos: AvisoPizarra[];
}

export const ETIQUETA_BLOQUE: Record<Bloque['tipo'], string> = {
  rotacion: 'Rotación',
  imagen: 'Imagen',
  cronometro: 'Cronómetro',
  calendario: 'Calendario',
  info: 'Información',
  huincha: 'Huincha',
  horaLogo: 'Hora y logo',
};
