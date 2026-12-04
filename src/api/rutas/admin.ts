// Tareas administrativas como endpoints (10-SDD §5.5, P12): en la Web App no hay shell, así que
// lo que antes era un comando (seed, crear-admin, renumerar-ind, migrate status, mysqldump) es
// un endpoint con rol admin, dryRun donde tiene sentido y rastro en Auditoria.
import { createReadStream } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { prisma } from '../db.js';
import { entorno } from '../entorno.js';
import { correoBienvenida, correoDisponible, describirErrorSmtp, enviarCorreo } from '../correo.js';
import { estadoMigraciones } from '../arranque/migrador.js';
import { sembrar } from '../arranque/semillas.js';
import { aplicarRenumeracion, planRenumeracion } from '../arranque/renumerar.js';
import { generarRespaldo, listarRespaldos, rutaRespaldo } from '../arranque/respaldo.js';

const ROLES = ['vendedor', 'encargado', 'admin'] as const;
type Rol = (typeof ROLES)[number];
/** Firma los movimientos de las corridas automáticas (semilla); no es una cuenta de persona. */
const EMAIL_SISTEMA = 'sistema@onplay.cl';
/** R-040: el enlace de bienvenida dura más que el de recuperación (60 min): la persona puede no leerlo hoy. */
const VIGENCIA_INVITACION_H = 48;
const ETIQUETA_ROL: Record<Rol, string> = { vendedor: 'Vendedor', encargado: 'Encargado', admin: 'Administrador' };
type EstadoCorreo = 'enviado' | 'fallo' | 'sin_configurar';

/**
 * R-040: enlace de un solo uso (misma tabla y pantalla que R-032) para que la persona elija su
 * clave. Espera al SMTP para poder decirle al admin, con verdad, si el correo salió.
 */
async function invitar(u: { id: string; nombre: string; email: string; rol: Rol }, ip: string, log: FastifyBaseLogger): Promise<EstadoCorreo> {
  if (!correoDisponible()) return 'sin_configurar';
  const token = randomBytes(32).toString('base64url');
  await prisma.recuperacionClave.create({
    data: {
      usuarioId: u.id,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiraEn: new Date(Date.now() + VIGENCIA_INVITACION_H * 60 * 60 * 1000),
      ip,
    },
  });
  const { texto, html } = correoBienvenida(u.nombre, u.email, ETIQUETA_ROL[u.rol], `${entorno.urlPublica}/restablecer?token=${token}`, VIGENCIA_INVITACION_H);
  try {
    await enviarCorreo(u.email, 'Tu cuenta en OnPlay Core', texto, html);
    return 'enviado';
  } catch (e) {
    // El motivo va en el mensaje: el visor de logs del panel solo muestra `msg`.
    log.error(e, `no se pudo enviar el correo de bienvenida: ${describirErrorSmtp(e)}`);
    return 'fallo';
  }
}

export default async function rutasAdmin(app: FastifyInstance) {
  const soloAdmin = app.requiereRol('admin');

  // `prisma migrate status` sin shell: aplicadas, pendientes, fallidas, conflictos de checksum.
  app.get('/admin/migraciones', { preHandler: soloAdmin }, async () => {
    const e = await estadoMigraciones(prisma);
    return { ...e, alDia: e.pendientes.length === 0 && e.fallidas.length === 0 && e.conflictos.length === 0 };
  });

  // Re-sembrar tras agregar una semilla nueva sin reiniciar. Idempotente.
  app.post('/admin/sembrar', { preHandler: soloAdmin }, async (req) => {
    const r = await sembrar(prisma);
    await prisma.auditoria.create({
      data: { usuarioId: req.user.sub, entidad: 'sistema', entidadId: 'semillas', accion: 'editar', valorNuevo: { ...r } },
    });
    return r;
  });

  // R-010. dryRun por defecto (S1): responde el plan; con dryRun=false renombra y audita.
  app.post<{ Querystring: { dryRun?: string } }>('/admin/renumerar-ind', { preHandler: soloAdmin }, async (req) => {
    const dryRun = req.query.dryRun !== 'false';
    const plan = await planRenumeracion(prisma);
    const resumen = {
      dryRun,
      totalInd: plan.totalInd,
      renombrables: plan.renombrar.length,
      sinForma: plan.sinForma.length,
      colisiones: plan.colisiones.length,
      muestra: plan.renombrar.slice(0, 20),
      sinFormaMuestra: plan.sinForma.slice(0, 20),
      colisionesMuestra: plan.colisiones.slice(0, 20),
    };
    if (dryRun) return { ...resumen, aplicados: 0 };
    const aplicados = await aplicarRenumeracion(prisma, plan, req.user.sub);
    return { ...resumen, aplicados };
  });

  // ─── Usuarios (cierra H1 solo en lo mínimo: listar, crear, activar/desactivar) ───
  app.get('/admin/usuarios', { preHandler: soloAdmin }, async () => {
    const usuarios = await prisma.usuario.findMany({
      where: { eliminadoEn: null },
      orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
      select: { id: true, nombre: true, email: true, rol: true, activo: true, debeCambiarClave: true, creadoEn: true },
    });
    return { usuarios };
  });

  app.post<{ Body: { email: string; nombre: string; rol: Rol; password?: string } }>(
    '/admin/usuarios',
    {
      preHandler: soloAdmin,
      schema: {
        body: {
          type: 'object',
          required: ['email', 'nombre', 'rol'],
          properties: {
            email: { type: 'string', format: 'email' },
            nombre: { type: 'string', minLength: 1, maxLength: 120 },
            rol: { type: 'string', enum: [...ROLES] },
            password: { type: 'string', minLength: 8, maxLength: 200 },
          },
        },
      },
    },
    async (req, reply) => {
      const { rol } = req.body;
      const email = req.body.email.trim().toLowerCase();
      const nombre = req.body.nombre.trim();
      const existente = await prisma.usuario.findUnique({ where: { email } });
      if (existente) return reply.code(409).send({ error: 'EMAIL_YA_EXISTE' });
      const generada = !req.body.password;
      const password = req.body.password ?? randomBytes(9).toString('base64url');
      const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
      const creado = await prisma.$transaction(async (tx) => {
        // Clave de un solo uso: quien entra debe cambiarla (misma regla que el admin inicial).
        const u = await tx.usuario.create({ data: { email, nombre, rol, passwordHash, activo: true, debeCambiarClave: true } });
        await tx.auditoria.create({
          data: { usuarioId: req.user.sub, entidad: 'usuario', entidadId: u.id, accion: 'crear', valorNuevo: { email, nombre, rol } },
        });
        return u;
      });
      // R-040: correo de bienvenida con el enlace para elegir la clave. Si falla, la cuenta queda
      // creada igual y el admin entrega la clave temporal.
      const correo = await invitar({ id: creado.id, nombre, email, rol }, req.ip, req.log);
      return reply.code(201).send({
        usuario: { id: creado.id, nombre, email, rol, activo: true, debeCambiarClave: true },
        // Solo se muestra una vez, aquí. No se guarda en ningún lado.
        passwordInicial: generada ? password : null,
        correo,
      });
    },
  );

  // R-039: ficha de un usuario para el diálogo de Sistema → Usuarios. Solo lectura: la cuenta,
  // sus últimos ingresos (Auditoria `entrar`, R-026) y lo que ha vendido.
  app.get<{ Params: { id: string } }>('/admin/usuarios/:id', { preHandler: soloAdmin }, async (req, reply) => {
    const u = await prisma.usuario.findUnique({
      where: { id: req.params.id },
      select: { id: true, nombre: true, email: true, rol: true, activo: true, debeCambiarClave: true, creadoEn: true, eliminadoEn: true },
    });
    if (!u || u.eliminadoEn) return reply.code(404).send({ error: 'USUARIO_NO_ENCONTRADO' });
    const hace30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [entradas, completadas, ultimos30, anuladas, ultimas] = await Promise.all([
      prisma.auditoria.findMany({
        where: { usuarioId: u.id, entidad: 'usuario', entidadId: u.id, accion: 'entrar' },
        orderBy: { creadoEn: 'desc' },
        take: 30,
        select: { id: true, creadoEn: true, valorNuevo: true },
      }),
      prisma.venta.aggregate({ where: { usuarioId: u.id, estado: 'completada' }, _count: true, _sum: { total: true }, _min: { creadoEn: true }, _max: { creadoEn: true } }),
      prisma.venta.aggregate({ where: { usuarioId: u.id, estado: 'completada', creadoEn: { gte: hace30 } }, _count: true, _sum: { total: true } }),
      prisma.venta.count({ where: { usuarioId: u.id, estado: 'anulada' } }),
      prisma.venta.findMany({
        where: { usuarioId: u.id },
        orderBy: { creadoEn: 'desc' },
        take: 20,
        select: { id: true, folio: true, creadoEn: true, total: true, estado: true, clienteNombre: true, cliente: { select: { nombre: true } } },
      }),
    ]);
    const ingresos = entradas.map((e) => {
      const v = (e.valorNuevo ?? {}) as { exito?: boolean; ip?: string; agente?: string };
      return { id: e.id, creadoEn: e.creadoEn, exito: v.exito === true, ip: v.ip ?? null, agente: v.agente ?? null };
    });
    return {
      usuario: { id: u.id, nombre: u.nombre, email: u.email, rol: u.rol, activo: u.activo, debeCambiarClave: u.debeCambiarClave, creadoEn: u.creadoEn, esSistema: u.email === EMAIL_SISTEMA },
      ingresos,
      ultimoIngreso: ingresos.find((i) => i.exito)?.creadoEn ?? null,
      ventas: {
        cantidad: completadas._count,
        total: completadas._sum.total ?? 0,
        cantidad30: ultimos30._count,
        total30: ultimos30._sum.total ?? 0,
        anuladas,
        primera: completadas._min.creadoEn,
        ultima: completadas._max.creadoEn,
        ultimas: ultimas.map((v) => ({ id: v.id, folio: v.folio, creadoEn: v.creadoEn, total: v.total, estado: v.estado, cliente: v.cliente?.nombre ?? v.clienteNombre ?? null })),
      },
    };
  });

  // R-039: clave olvidada sin depender del correo. Genera una clave de un solo uso que se muestra
  // UNA vez al admin; el usuario debe cambiarla al entrar. Los enlaces de recuperación abiertos mueren.
  app.post<{ Params: { id: string } }>('/admin/usuarios/:id/reiniciar-clave', { preHandler: soloAdmin }, async (req, reply) => {
    const u = await prisma.usuario.findUnique({ where: { id: req.params.id } });
    if (!u || u.eliminadoEn) return reply.code(404).send({ error: 'USUARIO_NO_ENCONTRADO' });
    if (u.email === EMAIL_SISTEMA) return reply.code(422).send({ error: 'USUARIO_SISTEMA' });
    const password = randomBytes(9).toString('base64url');
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await prisma.$transaction(async (tx) => {
      await tx.usuario.update({ where: { id: u.id }, data: { passwordHash, debeCambiarClave: true } });
      await tx.recuperacionClave.updateMany({ where: { usuarioId: u.id, usadoEn: null }, data: { usadoEn: new Date() } });
      await tx.auditoria.create({
        data: {
          usuarioId: req.user.sub,
          entidad: 'usuario',
          entidadId: u.id,
          accion: 'editar',
          valorAnterior: { debeCambiarClave: u.debeCambiarClave },
          valorNuevo: { clave: 'reiniciada por un administrador', debeCambiarClave: true },
        },
      });
    });
    // Solo se muestra una vez, aquí. No se guarda en ningún lado.
    return { usuario: { id: u.id, nombre: u.nombre, email: u.email }, passwordTemporal: password };
  });

  app.patch<{ Params: { id: string }; Body: { activo?: boolean; rol?: Rol; nombre?: string; email?: string } }>(
    '/admin/usuarios/:id',
    {
      preHandler: soloAdmin,
      schema: {
        body: {
          type: 'object',
          properties: {
            activo: { type: 'boolean' },
            rol: { type: 'string', enum: [...ROLES] },
            nombre: { type: 'string', minLength: 1, maxLength: 120 },
            email: { type: 'string', format: 'email' },
          },
        },
      },
    },
    async (req, reply) => {
      const u = await prisma.usuario.findUnique({ where: { id: req.params.id } });
      if (!u || u.eliminadoEn) return reply.code(404).send({ error: 'USUARIO_NO_ENCONTRADO' });
      if (u.email === EMAIL_SISTEMA) return reply.code(422).send({ error: 'USUARIO_SISTEMA' });
      if (u.id === req.user.sub && (req.body.activo === false || (req.body.rol && req.body.rol !== 'admin'))) {
        return reply.code(422).send({ error: 'NO_PUEDES_DEGRADARTE' });
      }
      const email = req.body.email?.trim().toLowerCase();
      if (email && email !== u.email) {
        const otro = await prisma.usuario.findUnique({ where: { email } });
        if (otro) return reply.code(409).send({ error: 'EMAIL_YA_EXISTE' });
      }
      const data = { activo: req.body.activo, rol: req.body.rol, nombre: req.body.nombre?.trim(), email };
      const actualizado = await prisma.$transaction(async (tx) => {
        const r = await tx.usuario.update({ where: { id: u.id }, data });
        await tx.auditoria.create({
          data: {
            usuarioId: req.user.sub,
            entidad: 'usuario',
            entidadId: u.id,
            accion: 'editar',
            valorAnterior: { activo: u.activo, rol: u.rol, nombre: u.nombre, email: u.email },
            valorNuevo: { activo: r.activo, rol: r.rol, nombre: r.nombre, email: r.email },
          },
        });
        return r;
      });
      return { id: actualizado.id, nombre: actualizado.nombre, email: actualizado.email, rol: actualizado.rol, activo: actualizado.activo };
    },
  );

  // R-040: reenviar el correo de bienvenida (enlace nuevo; los anteriores siguen hasta vencer o usarse).
  app.post<{ Params: { id: string } }>('/admin/usuarios/:id/invitar', { preHandler: soloAdmin }, async (req, reply) => {
    const u = await prisma.usuario.findUnique({ where: { id: req.params.id } });
    if (!u || u.eliminadoEn) return reply.code(404).send({ error: 'USUARIO_NO_ENCONTRADO' });
    if (u.email === EMAIL_SISTEMA) return reply.code(422).send({ error: 'USUARIO_SISTEMA' });
    if (!u.activo) return reply.code(422).send({ error: 'USUARIO_INACTIVO' });
    if (!correoDisponible()) return reply.code(503).send({ error: 'CORREO_NO_CONFIGURADO' });
    const correo = await invitar(u, req.ip, req.log);
    if (correo !== 'enviado') return reply.code(502).send({ error: 'CORREO_NO_ENVIADO' });
    await prisma.auditoria.create({
      data: { usuarioId: req.user.sub, entidad: 'usuario', entidadId: u.id, accion: 'editar', valorNuevo: { invitacion: 'enlace enviado por correo', email: u.email } },
    });
    return { ok: true, email: u.email };
  });

  // R-040: «Eliminar» = baja lógica (P9: nada se borra). La fila queda para las ventas, los turnos
  // y la auditoría; deja de listarse, no puede entrar y su correo queda libre para otra cuenta.
  app.delete<{ Params: { id: string } }>('/admin/usuarios/:id', { preHandler: soloAdmin }, async (req, reply) => {
    const u = await prisma.usuario.findUnique({ where: { id: req.params.id } });
    if (!u || u.eliminadoEn) return reply.code(404).send({ error: 'USUARIO_NO_ENCONTRADO' });
    if (u.email === EMAIL_SISTEMA) return reply.code(422).send({ error: 'USUARIO_SISTEMA' });
    if (u.id === req.user.sub) return reply.code(422).send({ error: 'NO_PUEDES_ELIMINARTE' });
    const turnoAbierto = await prisma.turnoCaja.count({ where: { usuarioId: u.id, estado: 'abierto' } });
    if (turnoAbierto > 0) return reply.code(409).send({ error: 'TURNO_ABIERTO' });
    await prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id: u.id },
        data: { activo: false, eliminadoEn: new Date(), email: `eliminado-${u.id}:${u.email}`.slice(0, 191) },
      });
      await tx.recuperacionClave.updateMany({ where: { usuarioId: u.id, usadoEn: null }, data: { usadoEn: new Date() } });
      await tx.auditoria.create({
        data: {
          usuarioId: req.user.sub,
          entidad: 'usuario',
          entidadId: u.id,
          accion: 'editar',
          valorAnterior: { activo: u.activo, rol: u.rol, nombre: u.nombre, email: u.email },
          valorNuevo: { eliminado: true, activo: false },
        },
      });
    });
    return { ok: true };
  });

  // ─── Respaldo lógico (§5.6) ───
  app.get('/admin/respaldos', { preHandler: soloAdmin }, async () => ({
    directorio: entorno.respaldoDir,
    retencion: entorno.respaldoRetencion,
    cron: entorno.respaldoCron,
    respaldos: listarRespaldos(),
  }));

  app.post('/admin/respaldo', { preHandler: soloAdmin }, async (req) => {
    const r = await generarRespaldo({ motivo: 'manual', log: app.log });
    await prisma.auditoria.create({
      data: { usuarioId: req.user.sub, entidad: 'respaldo', entidadId: r.id, accion: 'crear', valorNuevo: { bytes: r.bytes, tablas: r.tablas, filas: r.filas } },
    });
    return r;
  });

  // Descarga: contiene TODOS los datos del negocio. Solo admin, con Bearer (descargar() de api.ts).
  app.get<{ Params: { id: string } }>('/admin/respaldos/:id', { preHandler: soloAdmin }, async (req, reply) => {
    const ruta = rutaRespaldo(req.params.id);
    if (!ruta) return reply.code(404).send({ error: 'RESPALDO_NO_ENCONTRADO' });
    return reply
      .header('Content-Type', 'application/gzip')
      .header('Content-Disposition', `attachment; filename="${req.params.id}"`)
      .send(createReadStream(ruta));
  });
}
