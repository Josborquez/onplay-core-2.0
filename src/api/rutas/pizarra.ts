// R-051 — Pizarra de la tienda (docs/15-SDD-pizarra.md).
// · Público (la TV no inicia sesión): GET /pizarra/estado y GET /pizarra/imagenes/:id.
// · Cronómetros: vendedor+ (el que lleva el torneo en el mesón los maneja).
// · Diapositivas, imágenes, calendario y ajustes: encargado+.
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
  normalizarAjustes,
  vigenteEn,
  type AccionCronometro,
  type AjustesPizarra,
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

function malo(reply: FastifyReply, error: string, detalle?: string) {
  return reply.code(422).send({ error, ...(detalle ? { detalle } : {}) });
}

const SELECT_CRONO = {
  id: true,
  juego: true,
  titulo: true,
  duracionSeg: true,
  estado: true,
  terminaEn: true,
  restanteSeg: true,
  visible: true,
  orden: true,
} as const;

type FilaCrono = Prisma.PizarraCronometroGetPayload<{ select: typeof SELECT_CRONO }>;

function cronoPublico(c: FilaCrono, ajustes: AjustesPizarra) {
  return {
    ...c,
    terminaEn: c.terminaEn ? c.terminaEn.getTime() : null,
    color: ajustes.juegos.find((j) => j.nombre === c.juego)?.color ?? '#ff3d8b',
  };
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

const urlImagen = (id: string | null) => (id ? `/api/v1/pizarra/imagenes/${id}` : null);

export default async function rutasPizarra(app: FastifyInstance) {
  const vendedor = { preHandler: app.requiereRol('vendedor') };
  const encargado = { preHandler: app.requiereRol('encargado') };

  // ---------- público: lo que muestra la TV ----------

  app.get('/pizarra/estado', async (req, reply) => {
    const ahora = new Date();
    const hoy = fechaChile(ahora);
    const [ajustes, diapositivas, actividades, cronometros] = await Promise.all([
      leerAjustes(),
      prisma.pizarraDiapositiva.findMany({ where: { activa: true }, select: SELECT_DIAPO, orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] }),
      prisma.pizarraActividad.findMany({ where: { activa: true } }),
      prisma.pizarraCronometro.findMany({ where: { visible: true }, select: SELECT_CRONO, orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] }),
    ]);

    const necesitaWeb = ajustes.afichesWeb || diapositivas.some((d) => d.tipo === 'calendario');
    const web = necesitaWeb ? eventosParaCalendario(await eventosWeb(req.log)) : [];

    const salida: unknown[] = [];
    for (const d of diapositivas.filter((x) => vigenteEn(x, hoy))) {
      if (d.tipo === 'calendario') {
        salida.push({
          id: d.id,
          tipo: 'calendario',
          titulo: d.titulo,
          duracionSeg: d.duracionSeg,
          dias: armarCalendario(hoy, ajustes.diasCalendario, actividades, web),
        });
      } else {
        salida.push({ id: d.id, tipo: d.tipo, titulo: d.titulo, texto: d.texto, imagenUrl: urlImagen(d.imagenId), duracionSeg: d.duracionSeg });
      }
    }
    if (ajustes.afichesWeb) {
      // Un afiche por evento (aunque tenga varias fechas) que ocurra en los próximos N días.
      const limite = sumarDias(hoy, ajustes.diasAfichesWeb);
      const vistos = new Set<string>();
      for (const e of web.sort((a, b) => a.fecha.localeCompare(b.fecha))) {
        if (!e.imagen || e.fecha < hoy || e.fecha > limite || vistos.has(e.imagen)) continue;
        vistos.add(e.imagen);
        salida.push({ id: `web:${e.imagen}`, tipo: 'afiche', titulo: e.titulo, texto: null, imagenUrl: e.imagen, duracionSeg: ajustes.duracionAutoSeg });
      }
    }

    reply.header('Cache-Control', 'no-store');
    return {
      ahora: ahora.getTime(),
      hoy,
      ajustes: { nombreTienda: ajustes.nombreTienda, pie: ajustes.pie, modoCronometros: ajustes.modoCronometros },
      diapositivas: salida,
      cronometros: cronometros.map((c) => cronoPublico(c, ajustes)),
    };
  });

  app.get<{ Params: { id: string } }>('/pizarra/imagenes/:id', async (req, reply) => {
    const img = await prisma.pizarraImagen.findUnique({ where: { id: req.params.id }, select: { tipoMime: true, datos: true } });
    if (!img) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    // El id cambia si cambia la imagen: el navegador de la TV la guarda para siempre.
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.type(img.tipoMime);
    return reply.send(Buffer.from(img.datos));
  });

  // ---------- panel: todo junto ----------

  app.get('/pizarra/panel', vendedor, async () => {
    const [ajustes, diapositivas, actividades, cronometros] = await Promise.all([
      leerAjustes(),
      prisma.pizarraDiapositiva.findMany({ select: SELECT_DIAPO, orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] }),
      prisma.pizarraActividad.findMany({ orderBy: [{ fecha: 'asc' }, { diaSemana: 'asc' }, { hora: 'asc' }] }),
      prisma.pizarraCronometro.findMany({ select: SELECT_CRONO, orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] }),
    ]);
    return {
      ahora: Date.now(),
      hoy: fechaChile(new Date()),
      ajustes,
      diapositivas: diapositivas.map((d) => ({ ...d, imagenUrl: urlImagen(d.imagenId) })),
      actividades,
      cronometros: cronometros.map((c) => cronoPublico(c, ajustes)),
    };
  });

  // ---------- ajustes ----------

  app.put('/pizarra/ajustes', encargado, async (req) => {
    const ajustes = normalizarAjustes(req.body);
    await prisma.pizarraAjustes.upsert({
      where: { id: ID_AJUSTES },
      create: { id: ID_AJUSTES, datos: ajustes as unknown as Prisma.InputJsonValue },
      update: { datos: ajustes as unknown as Prisma.InputJsonValue },
    });
    return ajustes;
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

  // ---------- diapositivas ----------

  function leerDiapositiva(b: Cuerpo, parcial: boolean) {
    const datos: Prisma.PizarraDiapositivaUncheckedUpdateInput = {};
    if (b.titulo !== undefined || !parcial) {
      const t = txt(b.titulo, 120);
      if (!t) return 'TITULO_REQUERIDO' as const;
      datos.titulo = t;
    }
    if (b.texto !== undefined) datos.texto = txt(b.texto, 2000) || null;
    if (b.imagenId !== undefined) datos.imagenId = typeof b.imagenId === 'string' && b.imagenId ? b.imagenId : null;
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
    const datos = leerDiapositiva(b, false);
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
    const datos = leerDiapositiva(cuerpo(req.body), true);
    if (typeof datos === 'string') return malo(reply, datos);
    const existe = await prisma.pizarraDiapositiva.findUnique({ where: { id: req.params.id }, select: { imagenId: true } });
    if (!existe) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    const d = await prisma.pizarraDiapositiva.update({ where: { id: req.params.id }, data: datos, select: SELECT_DIAPO });
    if (existe.imagenId && existe.imagenId !== d.imagenId) await borrarImagenHuerfana(existe.imagenId);
    return { ...d, imagenUrl: urlImagen(d.imagenId) };
  });

  app.delete<{ Params: { id: string } }>('/pizarra/diapositivas/:id', encargado, async (req, reply) => {
    const d = await prisma.pizarraDiapositiva.findUnique({ where: { id: req.params.id }, select: { imagenId: true } });
    if (!d) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    await prisma.pizarraDiapositiva.delete({ where: { id: req.params.id } });
    if (d.imagenId) await borrarImagenHuerfana(d.imagenId);
    return { ok: true };
  });

  /** Nuevo orden de la rotación: la lista completa de ids en el orden deseado. */
  app.post('/pizarra/diapositivas/orden', encargado, async (req, reply) => {
    const ids = cuerpo(req.body).ids;
    if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) return malo(reply, 'IDS_REQUERIDOS');
    await prisma.$transaction(ids.map((id, i) => prisma.pizarraDiapositiva.updateMany({ where: { id: id as string }, data: { orden: i + 1 } })));
    return { ok: true };
  });

  async function borrarImagenHuerfana(imagenId: string) {
    const enUso = await prisma.pizarraDiapositiva.count({ where: { imagenId } });
    if (enUso === 0) await prisma.pizarraImagen.deleteMany({ where: { id: imagenId } });
  }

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
    if (r.count === 0) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    return prisma.pizarraActividad.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/pizarra/actividades/:id', encargado, async (req, reply) => {
    const r = await prisma.pizarraActividad.deleteMany({ where: { id: req.params.id } });
    if (r.count === 0) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    return { ok: true };
  });

  // ---------- cronómetros (vendedor+) ----------

  app.post('/pizarra/cronometros', vendedor, async (req, reply) => {
    const b = cuerpo(req.body);
    const juego = txt(b.juego, 60);
    if (!juego) return malo(reply, 'JUEGO_REQUERIDO');
    const titulo = txt(b.titulo, 80) || 'Ronda 1';
    const duracionSeg = b.duracionSeg;
    if (typeof duracionSeg !== 'number' || !duracionValida(duracionSeg)) return malo(reply, 'DURACION_INVALIDA');
    const ultimo = await prisma.pizarraCronometro.aggregate({ _max: { orden: true } });
    const c = await prisma.pizarraCronometro.create({
      data: { juego, titulo, duracionSeg, restanteSeg: duracionSeg, orden: (ultimo._max.orden ?? 0) + 1 },
      select: SELECT_CRONO,
    });
    return reply.code(201).send(cronoPublico(c, await leerAjustes()));
  });

  app.patch<{ Params: { id: string } }>('/pizarra/cronometros/:id', vendedor, async (req, reply) => {
    const b = cuerpo(req.body);
    const datos: Prisma.PizarraCronometroUpdateInput = {};
    if (b.titulo !== undefined) {
      const t = txt(b.titulo, 80);
      if (!t) return malo(reply, 'TITULO_REQUERIDO');
      datos.titulo = t;
    }
    if (b.juego !== undefined) {
      const j = txt(b.juego, 60);
      if (!j) return malo(reply, 'JUEGO_REQUERIDO');
      datos.juego = j;
    }
    if (b.visible !== undefined) datos.visible = b.visible === true;
    const r = await prisma.pizarraCronometro.updateMany({ where: { id: req.params.id }, data: datos });
    if (r.count === 0) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
    const c = await prisma.pizarraCronometro.findUniqueOrThrow({ where: { id: req.params.id }, select: SELECT_CRONO });
    return cronoPublico(c, await leerAjustes());
  });

  app.delete<{ Params: { id: string } }>('/pizarra/cronometros/:id', vendedor, async (req, reply) => {
    const r = await prisma.pizarraCronometro.deleteMany({ where: { id: req.params.id } });
    if (r.count === 0) return reply.code(404).send({ error: 'NO_ENCONTRADO' });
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
      const ahora = Date.now();
      const nuevo = aplicarAccion(
        { duracionSeg: c.duracionSeg, estado: c.estado, terminaEnMs: c.terminaEn?.getTime() ?? null, restanteSeg: c.restanteSeg },
        accion,
        ahora,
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
      return resultado.error === 'NO_ENCONTRADO' ? reply.code(404).send({ error: 'NO_ENCONTRADO' }) : reply.code(409).send({ error: resultado.error });
    }
    return { ...cronoPublico(resultado.fila, await leerAjustes()), ahora: Date.now() };
  });
}
