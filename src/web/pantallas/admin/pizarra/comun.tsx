// R-051 — Piezas compartidas del panel de la pizarra: mensajes de error en castellano, envío a la
// API, achicado de imágenes en el navegador y campos chicos que las pestañas repiten.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, ErrorApi } from '../../../api.js';
import { Boton } from '../../../components/base.js';
import type { PanelPizarra } from '../../../tiposPizarra.js';

/** Lo que recibe cada pestaña. */
export interface PropsPestana {
  panel: PanelPizarra;
  /** Vuelve a pedir el panel completo. */
  recargar: () => Promise<void>;
  /** Encargado o admin: puede editar todo. El vendedor solo maneja tiempos y pone escenas al aire. */
  editar: boolean;
}

// ---------- errores ----------

const MENSAJES: Record<string, string> = {
  YA_CORRIENDO: 'El cronómetro ya está corriendo.',
  NO_CORRIENDO: 'El cronómetro no está corriendo.',
  AJUSTE_INVALIDO: 'Ese ajuste no es válido: se puede mover hasta 1 hora de una vez.',
  DURACION_INVALIDA: 'La duración no es válida.',
  SIN_LIMITE: 'Un cronómetro sin límite no tiene duración que cambiar.',
  ACCION_INVALIDA: 'Esa acción no existe.',
  FORMATO_REQUERIDO: 'Elige un formato.',
  TITULO_REQUERIDO: 'Falta el título.',
  NOMBRE_REQUERIDO: 'Falta el nombre.',
  TEXTO_REQUERIDO: 'Falta el texto.',
  JUEGO_REPETIDO: 'Ya hay un juego con ese nombre.',
  JUEGO_REQUERIDO: 'El juego ya no existe. Recarga y vuelve a intentar.',
  MINUTOS_INVALIDOS: 'Los minutos deben ser un número entero entre 1 y 240.',
  IMAGEN_NO_ENCONTRADA: 'La imagen ya no existe. Súbela de nuevo.',
  IMAGEN_REQUERIDA: 'Falta la imagen.',
  IMAGEN_MUY_GRANDE: 'La imagen pesa más de 8 MB.',
  FORMATO_NO_SOPORTADO: 'Usa una imagen JPG, PNG o WebP.',
  TIPO_INVALIDO: 'Ese tipo no existe.',
  FECHA_INVALIDA: 'Una de las fechas no es válida.',
  HORA_INVALIDA: 'La hora no es válida.',
  DIA_REQUERIDO: 'Elige el día de la semana o la fecha.',
  IDS_REQUERIDOS: 'No se pudo guardar el orden.',
  ESCENA_AL_AIRE: 'Esa escena está al aire. Pon otra al aire antes de borrarla.',
  ESCENA_REQUERIDA: 'La escena ya no existe. Recarga y vuelve a intentar.',
  BLOQUES_INVALIDOS: 'Hay un bloque con datos que no se entienden.',
  DEMASIADOS_BLOQUES: 'La escena tiene demasiados bloques.',
  FUERA_DE_LA_GRILLA: 'Hay un bloque que se sale del lienzo.',
  BLOQUES_SOLAPADOS: 'Hay bloques montados uno sobre otro.',
  ID_REPETIDO: 'Hay dos bloques con el mismo identificador.',
  NO_ENCONTRADO: 'Ya no existe: alguien lo borró. Se recargó la lista.',
  SESION_VENCIDA: 'La sesión venció. Vuelve a entrar.',
};

/** Fallo al preparar una imagen en el navegador (antes de llegar a la API). */
export class ErrorImagen extends Error {}

export function mensajeError(e: unknown): string {
  if (e instanceof ErrorImagen) return e.message;
  if (e instanceof ErrorApi) {
    const propio = MENSAJES[e.codigo];
    if (propio) return propio;
    if (e.estado === 403) return 'Tu rol no permite hacer esto.';
    return typeof e.cuerpo.detalle === 'string' ? e.cuerpo.detalle : `No se pudo completar (${e.codigo}).`;
  }
  return 'No hay conexión con el servidor. Revisa la red y vuelve a intentar.';
}

/** Mensaje de un código de error de `validarBloques`. */
export const mensajeDeCodigo = (codigo: string) => MENSAJES[codigo] ?? codigo;

// ---------- API ----------

/** Escritura a la API. Siempre manda cuerpo JSON (Fastify rechaza un POST con cuerpo vacío). */
export function enviar<T = unknown>(metodo: 'POST' | 'PATCH' | 'PUT' | 'DELETE', ruta: string, cuerpo: unknown = {}): Promise<T> {
  return api<T>(ruta, { method: metodo, body: JSON.stringify(cuerpo) });
}

/** Estado de un formulario que guarda: en curso y error para `PieDialogo`. */
export function useGuardado() {
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  /** Corre `fn`; devuelve su resultado o null si falló (el error queda en `error`). */
  const obtener = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setGuardando(true);
    setError('');
    try {
      return await fn();
    } catch (e) {
      setError(mensajeError(e));
      return null;
    } finally {
      setGuardando(false);
    }
  };
  const guardar = async (fn: () => Promise<unknown>): Promise<boolean> => (await obtener(async () => (await fn(), true))) === true;
  return { guardando, error, setError, guardar, obtener };
}

// ---------- imágenes ----------

/** `afiche`: foto o afiche, JPEG de hasta 1920 px. `logo`: hasta 600 px, PNG si puede traer transparencia. */
export type ModoImagen = 'afiche' | 'logo';

const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'];

function leerImagen(url: string): Promise<HTMLImageElement> {
  return new Promise((listo, fallo) => {
    const img = new Image();
    img.onload = () => listo(img);
    img.onerror = () => fallo(new ErrorImagen('No se pudo leer la imagen.'));
    img.src = url;
  });
}

/** Achica la imagen en el navegador y la deja lista para `POST /pizarra/imagenes` (base64 sin prefijo). */
export async function achicarImagen(archivo: File, modo: ModoImagen): Promise<{ tipoMime: string; base64: string }> {
  if (!TIPOS_IMAGEN.includes(archivo.type)) throw new ErrorImagen('Usa una imagen JPG, PNG o WebP.');
  const url = URL.createObjectURL(archivo);
  try {
    const img = await leerImagen(url);
    const maximo = modo === 'logo' ? 600 : 1920;
    const escala = Math.min(1, maximo / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const ancho = Math.max(1, Math.round(img.naturalWidth * escala));
    const alto = Math.max(1, Math.round(img.naturalHeight * escala));
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext('2d');
    if (!ctx) throw new ErrorImagen('Este navegador no puede preparar la imagen.');
    // Un logo que no viene en JPG puede traer transparencia: se conserva en PNG.
    const comoPng = modo === 'logo' && archivo.type !== 'image/jpeg';
    if (!comoPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, ancho, alto);
    }
    ctx.drawImage(img, 0, 0, ancho, alto);
    const tipoMime = comoPng ? 'image/png' : 'image/jpeg';
    const datos = lienzo.toDataURL(tipoMime, 0.85);
    return { tipoMime, base64: datos.slice(datos.indexOf(',') + 1) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Achica y sube. Devuelve el id de la imagen guardada. */
export async function subirImagen(archivo: File, modo: ModoImagen): Promise<{ id: string; imagenUrl: string }> {
  return enviar<{ id: string; imagenUrl: string }>('POST', '/pizarra/imagenes', await achicarImagen(archivo, modo));
}

/**
 * Elegir una imagen. No sube nada: entrega el archivo y muestra su vista previa; quien llama la
 * sube al guardar (así cancelar el diálogo no deja imágenes sueltas en la base).
 */
export function CampoImagen({
  etiqueta,
  urlActual,
  archivo,
  onArchivo,
  onQuitar,
  ayuda,
  error,
  ocupado,
}: {
  etiqueta: string;
  urlActual: string | null;
  archivo: File | null;
  onArchivo: (f: File) => void;
  /** Sin él, la imagen no se puede quitar (solo cambiar). */
  onQuitar?: () => void;
  ayuda?: string;
  error?: string;
  ocupado?: boolean;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [vista, setVista] = useState<string | null>(null);
  useEffect(() => {
    if (!archivo) {
      setVista(null);
      return;
    }
    const url = URL.createObjectURL(archivo);
    setVista(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);
  const url = vista ?? urlActual;
  return (
    <div>
      <span className="mb-1 block text-chico text-lab2">{etiqueta}</span>
      <div className="flex flex-wrap items-center gap-3">
        <div className={`flex h-[72px] w-[128px] shrink-0 items-center justify-center overflow-hidden rounded border bg-bg2 ${error ? 'border-peligro' : 'border-sep'}`}>
          {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-chico text-lab3">Sin imagen</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Boton ajustado cargando={ocupado} onClick={() => entrada.current?.click()}>
            {url ? 'Cambiar imagen' : 'Elegir imagen'}
          </Boton>
          {url && onQuitar ? (
            <Boton ajustado variante="fantasma" deshabilitado={ocupado} onClick={onQuitar}>
              Quitar
            </Boton>
          ) : null}
        </div>
        <input
          ref={entrada}
          type="file"
          accept={TIPOS_IMAGEN.join(',')}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onArchivo(f);
          }}
        />
      </div>
      {error ? (
        <p className="mt-1 text-chico font-medium text-peligro" role="alert">
          {error}
        </p>
      ) : ayuda ? (
        <p className="mt-1 text-chico text-lab3">{ayuda}</p>
      ) : null}
    </div>
  );
}

// ---------- campos chicos ----------

export function AreaTexto({
  etiqueta,
  valor,
  onValor,
  filas = 4,
  maximo,
  error,
  ayuda,
  placeholder,
}: {
  etiqueta: string;
  valor: string;
  onValor: (v: string) => void;
  filas?: number;
  maximo?: number;
  error?: string;
  ayuda?: string;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-chico text-lab2">
        {etiqueta}
      </label>
      <textarea
        id={id}
        value={valor}
        onChange={(e) => onValor(e.target.value)}
        rows={filas}
        maxLength={maximo}
        placeholder={placeholder}
        aria-invalid={!!error}
        className={`w-full rounded-campo border bg-bg p-3 text-cuerpo text-lab outline-none ${error ? 'border-peligro' : 'border-sep'}`}
      />
      {error ? (
        <p className="mt-1 text-chico font-medium text-peligro" role="alert">
          {error}
        </p>
      ) : ayuda ? (
        <p className="mt-1 text-chico text-lab3">{ayuda}</p>
      ) : null}
    </div>
  );
}

export function Casilla({ marcada, onCambio, children, ayuda, deshabilitada }: { marcada: boolean; onCambio: (v: boolean) => void; children: ReactNode; ayuda?: string; deshabilitada?: boolean }) {
  return (
    <label className={`flex min-h-tactil items-start gap-3 py-2 text-cuerpo text-lab ${deshabilitada ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" checked={marcada} disabled={deshabilitada} onChange={(e) => onCambio(e.target.checked)} className="mt-[3px] h-4 w-4 shrink-0" />
      <span className="flex min-w-0 flex-col">
        <span>{children}</span>
        {ayuda ? <span className="text-chico text-lab3">{ayuda}</span> : null}
      </span>
    </label>
  );
}

// ---------- utilidades ----------

/** Entero dentro de un rango, o null si el texto no lo es. */
export function aEntero(texto: string, minimo: number, maximo: number): number | null {
  const limpio = texto.trim();
  if (!/^\d+$/.test(limpio)) return null;
  const n = Number(limpio);
  return n >= minimo && n <= maximo ? n : null;
}

/** La lista de ids con `id` movido un lugar (−1 sube, +1 baja); null si ya está en el borde. */
export function moverId(ids: string[], id: string, delta: -1 | 1): string[] | null {
  const i = ids.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const copia = [...ids];
  copia[i] = ids[j]!;
  copia[j] = id;
  return copia;
}

/** «2026-12-20» → «20-12-2026». */
export const fechaCorta = (ymd: string) => ymd.split('-').reverse().join('-');

export function textoVigencia(desde: string | null, hasta: string | null): string {
  if (desde && hasta) return `${fechaCorta(desde)} a ${fechaCorta(hasta)}`;
  if (desde) return `Desde el ${fechaCorta(desde)}`;
  if (hasta) return `Hasta el ${fechaCorta(hasta)}`;
  return 'Siempre';
}

export type EstadoVigencia = 'vigente' | 'inactiva' | 'pendiente' | 'vencida';

export function estadoVigencia(activa: boolean, desde: string | null, hasta: string | null, hoy: string): EstadoVigencia {
  if (!activa) return 'inactiva';
  if (desde && hoy < desde) return 'pendiente';
  if (hasta && hoy > hasta) return 'vencida';
  return 'vigente';
}

export const ETIQUETA_VIGENCIA: Record<EstadoVigencia, { texto: string; tono: 'ok' | 'neutro' | 'alerta' }> = {
  vigente: { texto: 'Vigente', tono: 'ok' },
  inactiva: { texto: 'Apagada', tono: 'neutro' },
  pendiente: { texto: 'Aún no parte', tono: 'alerta' },
  vencida: { texto: 'Ya pasó', tono: 'alerta' },
};

/** Las fechas «desde/hasta» de un formulario: error si están al revés. */
export function errorFechas(desde: string, hasta: string): string {
  return desde && hasta && desde > hasta ? 'La fecha «hasta» es anterior a la fecha «desde».' : '';
}
