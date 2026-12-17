// R-051 — Pizarra de la tienda (docs/15-SDD-pizarra.md).
// · Público (la TV no inicia sesión): GET /pizarra/estado y GET /pizarra/imagenes/:id.
// · Cronómetros y poner una escena al aire: vendedor+ (cualquiera que esté de turno).
// · Escenas, juegos, formatos, diapositivas, imágenes, calendario, huincha y ajustes: encargado+.
// La TV consulta /estado cada pocos segundos (Hostinger no acepta WebSockets entrantes) y calcula
// el reloj con `terminaEn` y la hora del servidor, así que sigue fluida entre consultas.
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Prisma } from '@prisma/client';
import {
  aplicarAccion,
  armarCalendario,
  duracionValida,
  esFecha,
  esHora,
  minutosFormato,
  normalizarAjustes,
  validarBloques,
  vigenteEn,
  type AccionCronometro,
  type AjustesPizarra,
  type Bloque,
  type EventoParaCalendario,
} from '@onplay/dominio';
import { prisma } from '../db.js';
import { fechaChile, sumarDias, ZONA_CHILE } from '../fechas.js';
import { leerPlugin, ErrorOrigen } from './eventos.js';
import { mapearEvento, type EventoPlugin, type EventoResumen } from '../eventos/origen.js';

const ID_AJUSTES = 'unica';
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGEN = 8 * 1024 * 1024;

// ---------- ajustes ----------

async function leerAjustes(): Promise<AjustesPizarra> {
  const fila = await prisma.pizarraAjustes.findUnique({ where: { id: ID_AJUSTES } });
  return normalizarAjustes(fila?.datos ?? null);
}

// ---------- eventos de onplay.cl (para calendario y afiches automáticos) ----------

let cacheEventos: { en: number; eventos: EventoResumen[] } | null = null;
const VIGENCIA_EVENTOS_MS = 5 * 60 * 1000;

/** Próximos eventos del plugin, 5 min en memoria. Si la tienda no responde se usa lo último bueno. */
async function eventosWeb(log: FastifyInstance['log']): Promise<EventoResumen[]> {
  if (cacheEventos && Date.now() - cacheEventos.en < VIGENCIA_EVENTOS_MS) return cacheEventos.eventos;
  try {
    const eventos: EventoResumen[] = [];
    for (let pagina = 1; pagina <= 3; pagina++) {
      const r = await leerPlugin<{ data: EventoPlugin[]; meta?: { pages?: number } }>('events', { status: 'upcoming', page: String(pagina) });
      eventos.push(...r.data.map(mapearEvento));
      if ((r.meta?.pages ?? 1) <= pagina) break;
    }
    cacheEventos = { en: Date.now(), eventos };
  } catch (e) {
    log.warn({ err: e instanceof ErrorOrigen ? e.message : e }, 'pizarra: no se pudieron leer los eventos de onplay.cl');
    // Reintenta en 1 minuto, no en cada consulta de la TV.
    cacheEventos = { en: Date.now() - VIGENCIA_EVENTOS_MS + 60_000, eventos: cacheEventos?.eventos ?? [] };
  }
  return cacheEventos.eventos;
}

const horaChile = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { timeZone: ZONA_CHILE, hour: '2-digit', minute: '2-digit', hour12: false });

/** Cada fecha programada de cada evento como un ítem de calendario (día y hora de Chile). */
function eventosParaCalendario(eventos: EventoResumen[]): (EventoParaCalendario & { imagen: string | null })[] {
  return eventos.flatMap((e) =>
    e.fechas
      .filter((f) => f.inicia && f.estado !== 'cancelled')
      .map((f) => ({
        titulo: e.titulo,
        juegos: e.juegos,
        fecha: fechaChile(new Date(f.inicia!)),
        hora: horaChile(f.inicia!),
        agotado: f.agotado,
        cupos: f.disponibles,
        imagen: e.imagen,
      })),
  );
}

// ---------- validación del cuerpo ----------

type Cuerpo = Record<string, unknown>;
const cuerpo = (b: unknown): Cuerpo => (b && typeof b === 'object' ? (b as Cuerpo) : {});
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const fechaOpcional = (v: unknown): string | null | undefined | false =>
  v === undefined ? undefined : v === null || v === '' ? null : typeof v === 'string' && esFecha(v) ? v : false;
const idOpcional = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

function malo(reply: FastifyReply, error: string, detalle?: string) {
  return reply.code(422).send({ error, ...(detalle ? { detalle } : {}) });
}
const noHay = (reply: FastifyReply) => reply.code(404).send({ error: 'NO_ENCONTRADO' });

const urlImagen = (id: string | null) => (id ? `/api/v1/pizarra/imagenes/${id}` : null);
const POR_ORDEN = [{ orden: 'asc' as const }, { creadoEn: 'asc' as const }];

const SELECT_CRONO = {
  id: true,
  juegoId: true,
  formatoId: true,
  juegoNombre: true,
  formatoNombre: true,
  aviso: true,
  sinLimite: true,
  titulo: true,
  duracionSeg: true,
  estado: true,
  terminaEn: true,
  restanteSeg: true,
  visible: true,
  orden: true,
  juego: { select: { logoImagenId: true } },
} as const;

type FilaCrono = Prisma.PizarraCronometroGetPayload<{ select: typeof SELECT_CRONO }>;

function cronoPublico({ juego, ...c }: FilaCrono) {
  return { ...c, terminaEn: c.terminaEn ? c.terminaEn.getTime() : null, logoUrl: urlImagen(juego?.logoImagenId ?? null) };
}

const SELECT_DIAPO = {
  id: true,
  tipo: true,
  titulo: true,
  texto: true,
  imagenId: true,
  duracionSeg: true,
  orden: true,
  activa: true,
  desde: true,
  hasta: true,
} as const;

const SELECT_ESCENA = { id: true, nombre: true, bloques: true, orden: true } as const;

/** Los bloques guardados, vueltos a validar al leer (si alguien dañó el JSON, la TV recibe una escena vacía). */
function bloquesDe(crudo: unknown): Bloque[] {
  const b = validarBloques(crudo);
  return typeof b === 'string' ? [] : b;
}

const lineasDe = (texto: string | null) => (texto ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

/** Días de calendario que se mandan a la TV: cada bloque corta los que necesita. */
const DIAS_CALENDARIO_TV = 14;

export default async function rutasPizarra(app: FastifyInstance) {
  const vendedor = { preHandler: app.requiereRol('vendedor') };
  const encargado = { preHandler: app.requiereRol('encargado') };

  // ---------- público: lo que muestra la TV ----------

  app.get<{ Querystring: { pantalla?: string } }>('/pizarra/estado', async (req, reply) => {
    const ahora = new Date();
    const hoy = fechaChile(ahora);
    const clave = typeof req.query.pantalla === 'string' && req.query.pantalla ? req.query.pantalla : 'principal';
    const [ajustes, pantalla, diapositivas, actividades, cronometros, avisos] = await Promise.all([
      leerAjustes(),
      prisma.pizarraPantalla.findUnique({ where: { clave }, select: { id: true, clave: true, nombre: true, escena: { select: SELECT_ESCENA } } }),
      prisma.pizarraDiapositiva.findMany({ where: { activa: true }, select: SELECT_DIAPO, orderBy: POR_ORDEN }),
      prisma.pizarraActividad.findMany({ where: { activa: true } }),
      prisma.pizarraCronometro.findMany({ where: { visible: true }, select: SELECT_CRONO, orderBy: POR_ORDEN }),
      prisma.pizarraAviso.findMany({ where: { activo: true }, orderBy: POR_ORDEN }),
    ]);
    if (!pantalla) return noHay(reply);

    // Los eventos de onplay.cl alimentan el calendario, la huincha y los afiches automáticos.
    const web = eventosParaCalendario(await eventosWeb(req.log));
    const vigentes = diapositivas.filter((x) => vigenteEn(x, hoy));

    const salida: unknown[] = vigentes.map((d) =>
      d.tipo === 'calendario'
        ? { id: d.id, tipo: 'calendario', titulo: d.titulo, duracionSeg: d.duracionSeg, dias: ajustes.diasCalendario }
        : { id: d.id, tipo: d.tipo, titulo: d.titulo, texto: d.texto, imagenUrl: urlImagen(d.imagenId), duracionSeg: d.duracionSeg },
    );
    if (ajustes.afichesWeb) {
      // Un afiche por evento (aunque tenga varias fechas) que ocurra en los próximos N días.
      const limite = sumarDias(hoy, ajustes.diasAfichesWeb);
      const vistos = new Set<string>();
      for (const e of [...web].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
        if (!e.imagen || e.fecha < hoy || e.fecha > limite || vistos.has(e.imagen)) continue;
        vistos.add(e.imagen);
        salida.push({ id: `web:${e.imagen}`, tipo: 'afiche', titulo: e.titulo, texto: null, imagenUrl: e.imagen, duracionSeg: ajustes.duracionAutoSeg, automatico: true });
      }
    }

    reply.header('Cache-Control', 'no-store');
    return {
      ahora: ahora.getTime(),
      hoy,
      ajustes: { nombreTienda: ajustes.nombreTienda, logoUrl: urlImagen(ajustes.logoImagenId), pitido: ajustes.pitido },
      pantalla: { id: pantalla.id, clave: pantalla.clave, nombre: pantalla.nombre },
      escena: pantalla.escena ? { id: pantalla.escena.id, nombre: pantalla.escena.nombre, bloques: bloquesDe(pantalla.escena.bloques) } : null,
      diapositivas: salida,
      calendario: armarCalendario(hoy, DIAS_CALENDARIO_TV, actividades, web),
      cronometros: cronometros.map(cronoPublico),
      huincha: {
        avisos: avisos.filter((a) => vigenteEn({ activa: a.activo, desde: a.desde, hasta: a.hasta }, hoy)).map((a) => a.texto),
        info: vigentes.filter((d) => d.tipo === 'info').flatMap((d) => lineasDe(d.texto)),
      },
    };
  });

  app.get<{ Params: { id: string } }>('/pizarra/imagenes/:id', async (req, reply) => {
    const img = await prisma.pizarraImagen.findUnique({ where: { id: req.params.id }, select: { tipoMime: true, datos: true } });
    if (!img) return noHay(reply);
    // El id cambia si cambia la imagen: el navegador de la TV la guarda para siempre.
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.type(img.tipoMime);
    return reply.send(Buffer.from(img.datos));
  });

  // ---------- panel: todo junto ----------

  app.get('/pizarra/panel', vendedor, async () => {
    const [ajustes, juegos, cronometros, escenas, pantallas, diapositivas, actividades, avisos] = await Promise.all([
      leerAjustes(),
      prisma.pizarraJuego.findMany({ orderBy: POR_ORDEN, include: { formatos: { orderBy: { orden: 'asc' } } } }),
      prisma.pizarraCronometro.findMany({ select: SELECT_CRONO, orderBy: POR_ORDEN }),
      prisma.pizarraEscena.findMany({ select: SELECT_ESCENA, orderBy: POR_ORDEN }),
      prisma.pizarraPantalla.findMany({ select: { id: true, clave: true, nombre: true, escenaId: true }, orderBy: { clave: 'asc' } }),
      prisma.pizarraDiapositiva.findMany({ select: SELECT_DIAPO, orderBy: POR_ORDEN }),
      prisma.pizarraActividad.findMany({ orderBy: [{ fecha: 'asc' }, { diaSemana: 'asc' }, { hora: 'asc' }] }),
      prisma.pizarraAviso.findMany({ orderBy: POR_ORDEN }),
    ]);
    return {
      ahora: Date.now(),
      hoy: fechaChile(new Date()),
      ajustes: { ...ajustes, logoUrl: urlImagen(ajustes.logoImagenId) },
      juegos: juegos.map(juegoPublico),
      cronometros: cronometros.map(cronoPublico),
      escenas: escenas.map((e) => ({ ...e, bloques: bloquesDe(e.bloques) })),
      pantallas,
      diapositivas: diapositivas.map((d) => ({ ...d, imagenUrl: urlImagen(d.imagenId) })),
      actividades,
      avisos,
    };
  });

  // ---------- ajustes ----------

  app.put('/pizarra/ajustes', encargado, async (req, reply) => {
    const ajustes = normalizarAjustes(req.body);
    if (ajustes.logoImagenId && !(await existeImagen(ajustes.logoImagenId))) return malo(reply, 'IMAGEN_NO_ENCONTRADA');
    const anterior = await leerAjustes();
    await prisma.pizarraAjustes.upsert({
      where: { id: ID_AJUSTES },
      create: { id: ID_AJUSTES, datos: ajustes as unknown as Prisma.InputJsonValue },
      update: { datos: ajustes as unknown as Prisma.InputJsonValue },
    });
    if (anterior.logoImagenId && anterior.logoImagenId !== ajustes.logoImagenId) await borrarImagenHuerfana(anterior.logoImagenId);
    return { ...ajustes, logoUrl: urlImagen(ajustes.logoImagenId) };
  });

  // ---------- imágenes ----------

  app.post('/pizarra/imagenes', { ...encargado, bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
    const b = cuerpo(req.body);
    const tipoMime = txt(b.tipoMime, 40);
    if (!tipoMime || !MIMES.has(tipoMime)) return malo(reply, 'FORMATO_NO_SOPORTADO', 'Usa JPG, PNG o WebP.');
    if (typeof b.base64 !== 'string' || b.base64.length === 0) return malo(reply, 'IMAGEN_REQUERIDA');
    const datos = Buffer.from(b.base64, 'base64');
    if (datos.length === 0) return malo(reply, 'IMAGEN_REQUERIDA');
    if (datos.length > MAX_IMAGEN) return malo(reply, 'IMAGEN_MUY_GRANDE', 'Máximo 8 MB.');
    const img = await prisma.pizarraImagen.create({ data: { tipoMime, datos, bytes: datos.length }, select: { id: true } });
    return reply.code(201).send({ id: img.id, imagenUrl: urlImagen(img.id) });
  });

  const existeImagen = async (id: string) => (await prisma.pizarraImagen.count({ where: { id } })) > 0;

  /** Borra la imagen si ya nadie la usa: diapositivas, logos de juegos, logo de la tienda ni bloques de escena. */
  async function borrarImagenHuerfana(imagenId: string) {
    const [diapos, juegos, ajustes, escenas] = await Promise.all([
      prisma.pizarraDiapositiva.count({ where: { imagenId } }),
      prisma.pizarraJuego.count({ where: { logoImagenId: imagenId } }),
      leerAjustes(),
      prisma.pizarraEscena.findMany({ select: { bloques: true } }),
    ]);
    const enEscena = escenas.some((e) => bloquesDe(e.bloques).some((b) => b.opciones.imagenId === imagenId));
    if (diapos === 0 && juegos === 0 && ajustes.logoImagenId !== imagenId && !enEscena) {
      await prisma.pizarraImagen.deleteMany({ where: { id: imagenId } });
    }
  }

  /** Nuevo orden: la lista completa de ids en el orden deseado. */
  const reordenar = (ids: string[], mover: (id: string, orden: number) => Prisma.PrismaPromise<unknown>) =>
    prisma.$transaction(ids.map((id, i) => mover(id, i + 1)));
  const idsDe = (b: unknown): string[] | null => {
    const ids = cuerpo(b).ids;
    return Array.isArray(ids) && ids.every((x) => typeof x === 'string') ? (ids as string[]) : null;
  };

  // ---------- juegos y formatos ----------

  type FilaJuego = Prisma.PizarraJuegoGetPayload<{ include: { formatos: true } }>;
  function juegoPublico(j: FilaJuego) {
    return {
      id: j.id,
      nombre: j.nombre,
      logoImagenId: j.logoImagenId,
      logoUrl: urlImagen(j.logoImagenId),
      activo: j.activo,
      orden: j.orden,
      formatos: j.formatos.map((f) => ({ id: f.id, juegoId: f.juegoId, nombre: f.nombre, minutos: f.minutos, aviso: f.aviso, orden: f.orden })),
    };
  }
  const juegoCompleto = (id: string) =>
    prisma.pizarraJuego.findUniqueOrThrow({ where: { id }, include: { formatos: { orderBy: { orden: 'asc' } } } }).then(juegoPublico);

  async function leerJuego(b: Cuerpo, parcial: boolean, propioId?: string) {
    const datos: Prisma.PizarraJuegoUncheckedUpdateInput = {};
    if (b.nombre !== undefined || !parcial) {
      const n = txt(b.nombre, 60);
      if (!n) return 'NOMBRE_REQUERIDO' as const;
      const otro = await prisma.pizarraJuego.findUnique({ where: { nombre: n }, select: { id: true } });
      if (otro && otro.id !== propioId) return 'JUEGO_REPETIDO' as const;
      datos.nombre = n;
    }
    if (b.logoImagenId !== undefined) {
      const id = idOpcional(b.logoImagenId);
      if (id && !(await existeImagen(id))) return 'IMAGEN_NO_ENCONTRADA' as const;
      datos.logoImagenId = id;
    }
    if (b.activo !== undefined) datos.activo = b.activo === true;
    return datos;
  }

  app.post('/pizarra/juegos', encargado, async (req, reply) => {
    const datos = await leerJuego(cuerpo(req.body), false);
    if (typeof datos === 'string') return malo(reply, datos);
    const ultimo = await prisma.pizarraJuego.aggregate({ _max: { orden: true } });
    // Todo juego nace con su «Sin límite», como los de partida.
    const j = await prisma.pizarraJuego.create({
      data: {
        ...(datos as Prisma.PizarraJuegoUncheckedCreateInput),
        orden: (ultimo._max.orden ?? 0) + 1,
        formatos: { create: [{ nombre: 'Sin límite', minutos: null, aviso: null, orden: 1 }] },
      },
      select: { id: true },
    });
    return reply.code(201).send(await juegoCompleto(j.id));
  });

  app.patch<{ Params: { id: string } }>('/pizarra/juegos/:id', encargado, async (req, reply) => {
    const existe = await prisma.pizarraJuego.findUnique({ where: { id: req.params.id }, select: { logoImagenId: true } });
    if (!existe) return noHay(reply);
    const datos = await leerJuego(cuerpo(req.body), true, req.params.id);
    if (typeof datos === 'string') return malo(reply, datos);
    await prisma.pizarraJuego.update({ where: { id: req.params.id }, data: datos });
    const j = await juegoCompleto(req.params.id);
    if (existe.logoImagenId && existe.logoImagenId !== j.logoImagenId) await borrarImagenHuerfana(existe.logoImagenId);
    return j;
  });

  /** Borra el juego con sus formatos. Los cronómetros ya creados siguen: guardan su propia copia. */
  app.delete<{ Params: { id: string } }>('/pizarra/juegos/:id', encargado, async (req, reply) => {
    const j = await prisma.pizarraJuego.findUnique({ where: { id: req.params.id }, select: { logoImagenId: true } });
    if (!j) return noHay(reply);
    await prisma.pizarraJuego.delete({ where: { id: req.params.id } });
    if (j.logoImagenId) await borrarImagenHuerfana(j.logoImagenId);
    return { ok: true };
  });

  app.post('/pizarra/juegos/orden', encargado, async (req, reply) => {
    const ids = idsDe(req.body);
    if (!ids) return malo(reply, 'IDS_REQUERIDOS');
    await reordenar(ids, (id, orden) => prisma.pizarraJuego.updateMany({ where: { id }, data: { orden } }));
    return { ok: true };
  });

  function leerFormato(b: Cuerpo, parcial: boolean) {
    const datos: Prisma.PizarraFormatoUncheckedUpdateInput = {};
    if (b.nombre !== undefined || !parcial) {
      const n = txt(b.nombre, 60);
      if (!n) return 'NOMBRE_REQUERIDO' as const;
      datos.nombre = n;
    }
    if (b.minutos !== undefined || !parcial) {
      const m = minutosFormato(b.minutos);
      if (m === false) return 'MINUTOS_INVALIDOS' as const;
      datos.minutos = m;
    }
    if (b.aviso !== undefined) datos.aviso = txt(b.aviso, 120) || null;
    return datos;
  }

  app.post('/pizarra/formatos', encargado, async (req, reply) => {
    const b = cuerpo(req.body);
    const juegoId = idOpcional(b.juegoId);
    if (!juegoId || (await prisma.pizarraJuego.count({ where: { id: juegoId } })) === 0) return malo(reply, 'JUEGO_REQUERIDO');
    const datos = leerFormato(b, false);
    if (typeof datos === 'string') return malo(reply, datos);
    const ultimo = await prisma.pizarraFormato.aggregate({ where: { juegoId }, _max: { orden: true } });
    await prisma.pizarraFormato.create({ data: { ...(datos as Prisma.PizarraFormatoUncheckedCreateInput), juegoId, orden: (ultimo._max.orden ?? 0) + 1 } });
    return reply.code(201).send(await juegoCompleto(juegoId));
  });

  app.patch<{ Params: { id: string } }>('/pizarra/formatos/:id', encargado, async (req, reply) => {
    const f = await prisma.pizarraFormato.findUnique({ where: { id: req.params.id }, select: { juegoId: true } });
    if (!f) return noHay(reply);
    const datos = leerFormato(cuerpo(req.body), true);
    if (typeof datos === 'string') return malo(reply, datos);
    await prisma.pizarraFormato.update({ where: { id: req.params.id }, data: datos });
    return juegoCompleto(f.juegoId);
  });

  app.delete<{ Params: { id: string } }>('/pizarra/formatos/:id', encargado, async (req, reply) => {
    const f = await prisma.pizarraFormato.findUnique({ where: { id: req.params.id }, select: { juegoId: true } });
    if (!f) return noHay(reply);
    await prisma.pizarraFormato.delete({ where: { id: req.params.id } });
    return juegoCompleto(f.juegoId);
  });

  // ---------- escenas y pantallas ----------

  function leerEscena(b: Cuerpo, parcial: boolean) {
    const datos: { nombre?: string; bloques?: Prisma.InputJsonValue } = {};
    if (b.nombre !== undefined || !parcial) {
      const n = txt(b.nombre, 60);
      if (!n) return 'NOMBRE_REQUERIDO' as const;
      datos.nombre = n;
    }
    if (b.bloques !== undefined || !parcial) {
      const bloques = validarBloques(b.bloques ?? []);
      if (typeof bloques === 'string') return bloques;
      datos.bloques = bloques as unknown as Prisma.InputJsonValue;
    }
    return datos;
  }
  const escenaPublica = (e: Prisma.PizarraEscenaGetPayload<{ select: typeof SELECT_ESCENA }>) => ({ ...e, bloques: bloquesDe(e.bloques) });
  const imagenesDe = (crudo: unknown) => bloquesDe(crudo).map((b) => b.opciones.imagenId).filter((x): x is string => !!x);

  app.post('/pizarra/escenas', encargado, async (req, reply) => {
    const datos = leerEscena(cuerpo(req.body), false);
    if (typeof datos === 'string') return malo(reply, datos);
    const ultimo = await prisma.pizarraEscena.aggregate({ _max: { orden: true } });
    const e = await prisma.pizarraEscena.create({
      data: { nombre: datos.nombre!, bloques: datos.bloques!, orden: (ultimo._max.orden ?? 0) + 1 },
      select: SELECT_ESCENA,
    });
    return reply.code(201).send(escenaPublica(e));
  });

  app.patch<{ Params: { id: string } }>('/pizarra/escenas/:id', encargado, async (req, reply) => {
    const antes = await prisma.pizarraEscena.findUnique({ where: { id: req.params.id }, select: { bloques: true } });
    if (!antes) return noHay(reply);
    const datos = leerEscena(cuerpo(req.body), true);
    if (typeof datos === 'string') return malo(reply, datos);
    const e = await prisma.pizarraEscena.update({ where: { id: req.params.id }, data: datos, select: SELECT_ESCENA });
    const siguen = new Set(imagenesDe(e.bloques));
    for (const id of imagenesDe(antes.bloques)) if (!siguen.has(id)) await borrarImagenHuerfana(id);
    return escenaPublica(e);
  });

  app.delete<{ Params: { id: string } }>('/pizarra/escenas/:id', encargado, async (req, reply) => {
    const e = await prisma.pizarraEscena.findUnique({ where: { id: req.params.id }, select: { bloques: true, pantallas: { select: { nombre: true } } } });
    if (!e) return noHay(reply);
    if (e.pantallas.length > 0) return reply.code(409).send({ error: 'ESCENA_AL_AIRE', detalle: 'Pon otra escena al aire antes de borrar esta.' });
    await prisma.pizarraEscena.delete({ where: { id: req.params.id } });
    for (const id of imagenesDe(e.bloques)) await borrarImagenHuerfana(id);
    return { ok: true };
  });

  /** Poner una escena al aire: cualquiera que esté de turno. `:id` acepta el id o la clave («principal»). */
  app.put<{ Params: { id: string } }>('/pizarra/pantallas/:id', vendedor, async (req, reply) => {
    const escenaId = idOpcional(cuerpo(req.body).escenaId);
    if (!escenaId || (await prisma.pizarraEscena.count({ where: { id: escenaId } })) === 0) return malo(reply, 'ESCENA_REQUERIDA');
    const pantalla = await prisma.pizarraPantalla.findFirst({ where: { OR: [{ id: req.params.id }, { clave: req.params.id }] }, select: { id: true } });
    if (!pantalla) return noHay(reply);
    return prisma.pizarraPantalla.update({ where: { id: pantalla.id }, data: { escenaId }, select: { id: true, clave: true, nombre: true, escenaId: true } });
  });

  // ---------- diapositivas ----------

  async function leerDiapositiva(b: Cuerpo, parcial: boolean) {
    const datos: Prisma.PizarraDiapositivaUncheckedUpdateInput = {};
    if (b.titulo !== undefined || !parcial) {
      const t = txt(b.titulo, 120);
      if (!t) return 'TITULO_REQUERIDO' as const;
      datos.titulo = t;
    }
    if (b.texto !== undefined) datos.texto = txt(b.texto, 2000) || null;
    if (b.imagenId !== undefined) {
      const id = idOpcional(b.imagenId);
      if (id && !(await existeImagen(id))) return 'IMAGEN_NO_ENCONTRADA' as const;
      datos.imagenId = id;
    }
    if (b.duracionSeg !== undefined) {
      if (typeof b.duracionSeg !== 'number' || !Number.isInteger(b.duracionSeg) || b.duracionSeg < 4 || b.duracionSeg > 300) {
        return 'DURACION_INVALIDA' as const;
      }
      datos.duracionSeg = b.duracionSeg;
    }
    if (b.activa !== undefined) datos.activa = b.activa === true;
    for (const campo of ['desde', 'hasta'] as const) {
      const f = fechaOpcional(b[campo]);
      if (f === false) return 'FECHA_INVALIDA' as const;
      if (f !== undefined) datos[campo] = f;
    }
    return datos;
  }

  app.post('/pizarra/diapositivas', encargado, async (req, reply) => {
    const b = cuerpo(req.body);
    const tipo = b.tipo;
    if (tipo !== 'afiche' && tipo !== 'info' && tipo !== 'calendario') return malo(reply, 'TIPO_INVALIDO');
    const datos = await leerDiapositiva(b, false);
    if (typeof datos === 'string') return malo(reply, datos);
    if (tipo === 'afiche' && !datos.imagenId) return malo(reply, 'IMAGEN_REQUERIDA', 'Un afiche necesita su imagen.');
    const ultimo = await prisma.pizarraDiapositiva.aggregate({ _max: { orden: true } });
    const d = await prisma.pizarraDiapositiva.create({
      data: { ...(datos as Prisma.PizarraDiapositivaUncheckedCreateInput), tipo, orden: (ultimo._max.orden ?? 0) + 1 },
      select: SELECT_DIAPO,
    });
    return reply.code(201).send({ ...d, imagenUrl: urlImagen(d.imagenId) });
  });

  app.patch<{ Params: { id: string } }>('/pizarra/diapositivas/:id', encargado, async (req, reply) => {
    const existe = await prisma.pizarraDiapositiva.findUnique({ where: { id: req.params.id }, select: { imagenId: true, tipo: true } });
    if (!existe) return noHay(reply);
    const datos = await leerDiapositiva(cuerpo(req.body), true);
    if (typeof datos === 'string') return malo(reply, datos);
    if (existe.tipo === 'afiche' && datos.imagenId === null) return malo(reply, 'IMAGEN_REQUERIDA', 'Un afiche necesita su imagen.');
    const d = await prisma.pizarraDiapositiva.update({ where: { id: req.params.id }, data: datos, select: SELECT_DIAPO });
    if (existe.imagenId && existe.imagenId !== d.imagenId) await borrarImagenHuerfana(existe.imagenId);
    return { ...d, imagenUrl: urlImagen(d.imagenId) };
  });

  app.delete<{ Params: { id: string } }>('/pizarra/diapositivas/:id', encargado, async (req, reply) => {
    const d = await prisma.pizarraDiapositiva.findUnique({ where: { id: req.params.id }, select: { imagenId: true } });
    if (!d) return noHay(reply);
    await prisma.pizarraDiapositiva.delete({ where: { id: req.params.id } });
    if (d.imagenId) await borrarImagenHuerfana(d.imagenId);
    return { ok: true };
  });

  app.post('/pizarra/diapositivas/orden', encargado, async (req, reply) => {
    const ids = idsDe(req.body);
    if (!ids) return malo(reply, 'IDS_REQUERIDOS');
    await reordenar(ids, (id, orden) => prisma.pizarraDiapositiva.updateMany({ where: { id }, data: { orden } }));
    return { ok: true };
  });

  // ---------- huincha ----------

  function leerAviso(b: Cuerpo, parcial: boolean) {
    const datos: Prisma.PizarraAvisoUncheckedUpdateInput = {};
    if (b.texto !== undefined || !parcial) {
      const t = txt(b.texto, 300);
      if (!t) return 'TEXTO_REQUERIDO' as const;
      datos.texto = t.replace(/\s+/g, ' ');
    }
    if (b.activo !== undefined) datos.activo = b.activo === true;
    for (const campo of ['desde', 'hasta'] as const) {
      const f = fechaOpcional(b[campo]);
      if (f === false) return 'FECHA_INVALIDA' as const;
      if (f !== undefined) datos[campo] = f;
    }
    return datos;
  }

  app.post('/pizarra/avisos', encargado, async (req, reply) => {
    const datos = leerAviso(cuerpo(req.body), false);
    if (typeof datos === 'string') return malo(reply, datos);
    const ultimo = await prisma.pizarraAviso.aggregate({ _max: { orden: true } });
    const a = await prisma.pizarraAviso.create({ data: { ...(datos as Prisma.PizarraAvisoUncheckedCreateInput), orden: (ultimo._max.orden ?? 0) + 1 } });
    return reply.code(201).send(a);
  });

  app.patch<{ Params: { id: string } }>('/pizarra/avisos/:id', encargado, async (req, reply) => {
    const datos = leerAviso(cuerpo(req.body), true);
    if (typeof datos === 'string') return malo(reply, datos);
    const r = await prisma.pizarraAviso.updateMany({ where: { id: req.params.id }, data: datos });
    if (r.count === 0) return noHay(reply);
    return prisma.pizarraAviso.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/pizarra/avisos/:id', encargado, async (req, reply) => {
    const r = await prisma.pizarraAviso.deleteMany({ where: { id: req.params.id } });
    if (r.count === 0) return noHay(reply);
    return { ok: true };
  });

  app.post('/pizarra/avisos/orden', encargado, async (req, reply) => {
    const ids = idsDe(req.body);
    if (!ids) return malo(reply, 'IDS_REQUERIDOS');
    await reordenar(ids, (id, orden) => prisma.pizarraAviso.updateMany({ where: { id }, data: { orden } }));
    return { ok: true };
  });

  // ---------- actividades del calendario ----------

  function leerActividad(b: Cuerpo, parcial: boolean) {
    const datos: Prisma.PizarraActividadUncheckedUpdateInput = {};
    if (b.titulo !== undefined || !parcial) {
      const t = txt(b.titulo, 120);
      if (!t) return 'TITULO_REQUERIDO' as const;
      datos.titulo = t;
    }
    if (b.juego !== undefined) datos.juego = txt(b.juego, 60) || null;
    if (b.hora !== undefined || !parcial) {
      if (typeof b.hora !== 'string' || !esHora(b.hora)) return 'HORA_INVALIDA' as const;
      datos.hora = b.hora;
    }
    if (b.activa !== undefined) datos.activa = b.activa === true;
    if (b.diaSemana !== undefined || b.fecha !== undefined || !parcial) {
      const dia = b.diaSemana;
      const f = fechaOpcional(b.fecha);
      if (f === false) return 'FECHA_INVALIDA' as const;
      const diaOk = typeof dia === 'number' && Number.isInteger(dia) && dia >= 0 && dia <= 6;
      // Una de las dos: semanal o en una fecha.
      if (f) {
        datos.fecha = f;
        datos.diaSemana = null;
      } else if (diaOk) {
        datos.diaSemana = dia;
        datos.fecha = null;
      } else {
        return 'DIA_REQUERIDO' as const;
      }
    }
    return datos;
  }

  app.post('/pizarra/actividades', encargado, async (req, reply) => {
    const datos = leerActividad(cuerpo(req.body), false);
    if (typeof datos === 'string') return malo(reply, datos);
    const a = await prisma.pizarraActividad.create({ data: datos as Prisma.PizarraActividadUncheckedCreateInput });
    return reply.code(201).send(a);
  });

  app.patch<{ Params: { id: string } }>('/pizarra/actividades/:id', encargado, async (req, reply) => {
    const datos = leerActividad(cuerpo(req.body), true);
    if (typeof datos === 'string') return malo(reply, datos);
    const r = await prisma.pizarraActividad.updateMany({ where: { id: req.params.id }, data: datos });
    if (r.count === 0) return noHay(reply);
    return prisma.pizarraActividad.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/pizarra/actividades/:id', encargado, async (req, reply) => {
    const r = await prisma.pizarraActividad.deleteMany({ where: { id: req.params.id } });
    if (r.count === 0) return noHay(reply);
    return { ok: true };
  });

  // ---------- cronómetros (vendedor+) ----------

  /** Crea un cronómetro eligiendo el formato: parte con su tiempo oficial (o sin límite). */
  app.post('/pizarra/cronometros', vendedor, async (req, reply) => {
    const b = cuerpo(req.body);
    const formatoId = idOpcional(b.formatoId);
    const formato = formatoId ? await prisma.pizarraFormato.findUnique({ where: { id: formatoId }, include: { juego: { select: { id: true, nombre: true } } } }) : null;
    if (!formato) return malo(reply, 'FORMATO_REQUERIDO');
    const sinLimite = formato.minutos === null;
    let duracionSeg = sinLimite ? 0 : formato.minutos! * 60;
    if (!sinLimite && b.duracionSeg !== undefined) {
      if (typeof b.duracionSeg !== 'number' || !duracionValida(b.duracionSeg)) return malo(reply, 'DURACION_INVALIDA');
      duracionSeg = b.duracionSeg;
    }
    const ultimo = await prisma.pizarraCronometro.aggregate({ _max: { orden: true } });
    const c = await prisma.pizarraCronometro.create({
      data: {
        juegoId: formato.juego.id,
        formatoId: formato.id,
        juegoNombre: formato.juego.nombre,
        formatoNombre: formato.nombre,
        aviso: formato.aviso,
        sinLimite,
        titulo: txt(b.titulo, 80) || 'Ronda 1',
        duracionSeg,
        restanteSeg: duracionSeg,
        orden: (ultimo._max.orden ?? 0) + 1,
      },
      select: SELECT_CRONO,
    });
    return reply.code(201).send(cronoPublico(c));
  });

  app.patch<{ Params: { id: string } }>('/pizarra/cronometros/:id', vendedor, async (req, reply) => {
    const b = cuerpo(req.body);
    const datos: Prisma.PizarraCronometroUpdateInput = {};
    if (b.titulo !== undefined) {
      const t = txt(b.titulo, 80);
      if (!t) return malo(reply, 'TITULO_REQUERIDO');
      datos.titulo = t;
    }
    if (b.visible !== undefined) datos.visible = b.visible === true;
    const r = await prisma.pizarraCronometro.updateMany({ where: { id: req.params.id }, data: datos });
    if (r.count === 0) return noHay(reply);
    return cronoPublico(await prisma.pizarraCronometro.findUniqueOrThrow({ where: { id: req.params.id }, select: SELECT_CRONO }));
  });

  app.delete<{ Params: { id: string } }>('/pizarra/cronometros/:id', vendedor, async (req, reply) => {
    const r = await prisma.pizarraCronometro.deleteMany({ where: { id: req.params.id } });
    if (r.count === 0) return noHay(reply);
    return { ok: true };
  });

  /** El puesto de cada cronómetro en las escenas sale de este orden. */
  app.post('/pizarra/cronometros/orden', vendedor, async (req, reply) => {
    const ids = idsDe(req.body);
    if (!ids) return malo(reply, 'IDS_REQUERIDOS');
    await reordenar(ids, (id, orden) => prisma.pizarraCronometro.updateMany({ where: { id }, data: { orden } }));
    return { ok: true };
  });

  /** iniciar | pausar | reiniciar | ajustar {segundos} | duracion {segundos}. */
  app.post<{ Params: { id: string } }>('/pizarra/cronometros/:id/accion', vendedor, async (req, reply) => {
    const b = cuerpo(req.body);
    const tipo = b.tipo;
    let accion: AccionCronometro;
    if (tipo === 'iniciar' || tipo === 'pausar' || tipo === 'reiniciar') accion = { tipo };
    else if ((tipo === 'ajustar' || tipo === 'duracion') && typeof b.segundos === 'number') accion = { tipo, segundos: b.segundos };
    else return malo(reply, 'ACCION_INVALIDA');

    // Transacción con candado: dos personas tocando el mismo reloj no se pisan.
    const resultado = await prisma.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM PizarraCronometro WHERE id = ${req.params.id} FOR UPDATE`;
      if (filas.length === 0) return { error: 'NO_ENCONTRADO' as const };
      const c = await tx.pizarraCronometro.findUniqueOrThrow({ where: { id: req.params.id }, select: SELECT_CRONO });
      const nuevo = aplicarAccion(
        { sinLimite: c.sinLimite, duracionSeg: c.duracionSeg, estado: c.estado, terminaEnMs: c.terminaEn?.getTime() ?? null, restanteSeg: c.restanteSeg },
        accion,
        Date.now(),
      );
      if (typeof nuevo === 'string') return { error: nuevo };
      const fila = await tx.pizarraCronometro.update({
        where: { id: c.id },
        data: {
          duracionSeg: nuevo.duracionSeg,
          estado: nuevo.estado,
          terminaEn: nuevo.terminaEnMs === null ? null : new Date(nuevo.terminaEnMs),
          restanteSeg: nuevo.restanteSeg,
        },
        select: SELECT_CRONO,
      });
      return { fila };
    });
    if ('error' in resultado) {
      return resultado.error === 'NO_ENCONTRADO' ? noHay(reply) : reply.code(409).send({ error: resultado.error });
    }
    return { ...cronoPublico(resultado.fila), ahora: Date.now() };
  });
}
