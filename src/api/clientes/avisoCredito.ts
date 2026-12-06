// R-046: aviso por correo al cliente de cada movimiento de su crédito de tienda (el «monedero» de
// E4, que en pantalla y en los correos se llama «crédito de tienda»). Se dispara DESPUÉS de que la
// transacción confirmó y nunca la bloquea ni la hace fallar: sin SMTP, sin correo del cliente o con
// un error del servidor de correo, la venta o la carga quedan igual y solo se registra en el log.
import type { FastifyBaseLogger } from 'fastify';
import type { MotivoMonedero } from '@prisma/client';
import { prisma } from '../db.js';
import { correoDisponible, describirErrorSmtp, enviarCorreo } from '../correo.js';
import { ZONA_CHILE } from '../fechas.js';

/** Nombre de cada motivo tal como lo lee el cliente. */
export const MOTIVO_CLIENTE: Record<MotivoMonedero, string> = {
  carga: 'Carga de crédito',
  consumo: 'Compra con crédito',
  devolucion: 'Devolución a tu crédito',
  premio_evento: 'Premio de evento',
  ajuste: 'Ajuste',
  reverso_carga: 'Reverso de carga',
};

export interface MovimientoAviso {
  motivo: MotivoMonedero;
  monto: number;
  creadoEn: Date;
  /** Folio de la venta o devolución que lo originó, si hay. */
  folio: string | null;
  /** Solo se muestra en premios: en ajustes y reversos la nota es interna. */
  nota: string | null;
}

const clpTexto = (n: number) => `$${Math.abs(n).toLocaleString('es-CL')}`;
const conSigno = (n: number) => `${n < 0 ? '−' : '+'}${clpTexto(n)}`;
const cuando = (d: Date) =>
  d.toLocaleString('es-CL', { timeZone: ZONA_CHILE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const escaparHtml = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function describir(m: MovimientoAviso): string {
  const partes = [MOTIVO_CLIENTE[m.motivo]];
  if (m.folio) partes.push(m.folio);
  if (m.motivo === 'premio_evento' && m.nota) partes.push(m.nota);
  return partes.join(' · ');
}

/** Arma asunto, texto y HTML del aviso. Pura: la prueban los tests. */
export function correoMovimientoCredito(
  nombre: string,
  nuevos: MovimientoAviso[],
  saldo: number,
  ultimos: MovimientoAviso[],
) {
  const total = nuevos.reduce((s, m) => s + m.monto, 0);
  const soloConsumo = nuevos.every((m) => m.motivo === 'consumo');
  const asunto = soloConsumo
    ? `Usaste ${clpTexto(total)} de tu crédito de tienda OnPlay`
    : `Movimiento en tu crédito de tienda OnPlay: ${conSigno(total)}`;
  const lineaSaldo = saldo < 0 ? `Saldo: debes ${clpTexto(saldo)}` : `Crédito disponible: ${clpTexto(saldo)}`;

  const texto =
    `Hola ${nombre}:\n\nRegistramos este movimiento en tu crédito de tienda OnPlay:\n\n` +
    nuevos.map((m) => `  ${conSigno(m.monto)}  ${describir(m)}  (${cuando(m.creadoEn)})`).join('\n') +
    `\n\n${lineaSaldo}\n\nÚltimos movimientos:\n` +
    ultimos.map((m) => `  ${cuando(m.creadoEn)}  ${conSigno(m.monto)}  ${describir(m)}`).join('\n') +
    `\n\nGuarda este correo como registro. Si no reconoces este movimiento, escríbenos o acércate a la tienda.\n\nOnPlay`;

  const fila = (m: MovimientoAviso, conFecha: boolean) =>
    `<tr>` +
    (conFecha ? `<td style="padding:6px 8px;color:#666;white-space:nowrap">${cuando(m.creadoEn)}</td>` : '') +
    `<td style="padding:6px 8px">${escaparHtml(describir(m))}</td>` +
    `<td style="padding:6px 8px;text-align:right;white-space:nowrap;font-weight:600;color:${m.monto < 0 ? '#b42318' : '#067647'}">${conSigno(m.monto)}</td>` +
    `</tr>`;
  const html =
    `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:520px;color:#111">` +
    `<p>Hola ${escaparHtml(nombre)}:</p>` +
    `<p>Registramos este movimiento en tu <strong>crédito de tienda OnPlay</strong>:</p>` +
    `<table style="border-collapse:collapse;width:100%;font-size:14px">${nuevos.map((m) => fila(m, false)).join('')}</table>` +
    `<p style="margin:20px 0;padding:14px 16px;background:#f4f4f5;border-radius:10px;font-size:18px">` +
    (saldo < 0
      ? `Saldo: <strong style="color:#b42318">debes ${clpTexto(saldo)}</strong>`
      : `Crédito disponible: <strong>${clpTexto(saldo)}</strong>`) +
    `</p>` +
    `<p style="margin-bottom:4px;color:#666;font-size:13px">Últimos movimientos</p>` +
    `<table style="border-collapse:collapse;width:100%;font-size:13px">${ultimos.map((m) => fila(m, true)).join('')}</table>` +
    `<p style="color:#666;font-size:13px;margin-top:20px">Guarda este correo como registro. Si no reconoces este movimiento, escríbenos o acércate a la tienda.</p>` +
    `<p>OnPlay</p></div>`;
  return { asunto, texto, html };
}

/**
 * Envía el aviso por cada cliente involucrado en `movimientoIds`. Fire-and-forget: llamarla con
 * `void` después del `$transaction`. Nunca lanza.
 */
export async function avisarMovimientosCredito(log: FastifyBaseLogger, movimientoIds: string[]): Promise<void> {
  if (movimientoIds.length === 0 || !correoDisponible()) return;
  try {
    const movimientos = await prisma.movimientoMonedero.findMany({
      where: { id: { in: movimientoIds } },
      orderBy: { creadoEn: 'asc' },
    });
    const porCliente = new Map<string, typeof movimientos>();
    for (const m of movimientos) porCliente.set(m.clienteId, [...(porCliente.get(m.clienteId) ?? []), m]);

    for (const [clienteId, nuevos] of porCliente) {
      const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { nombre: true, email: true } });
      const email = cliente?.email?.trim();
      if (!cliente || !email) continue;
      const [suma, ultimos] = await Promise.all([
        prisma.movimientoMonedero.aggregate({ where: { clienteId }, _sum: { monto: true } }),
        prisma.movimientoMonedero.findMany({ where: { clienteId }, orderBy: { creadoEn: 'desc' }, take: 5 }),
      ]);
      const folios = await foliosDe([...nuevos, ...ultimos]);
      const aAviso = (m: (typeof nuevos)[number]): MovimientoAviso => ({
        motivo: m.motivo,
        monto: m.monto,
        creadoEn: m.creadoEn,
        folio: m.referenciaId ? folios.get(m.referenciaId) ?? null : null,
        nota: m.nota,
      });
      const { asunto, texto, html } = correoMovimientoCredito(
        cliente.nombre,
        nuevos.map(aAviso),
        suma._sum.monto ?? 0,
        ultimos.map(aAviso),
      );
      try {
        await enviarCorreo(email, asunto, texto, html, 'OnPlay');
        log.info({ clienteId, movimientos: nuevos.length }, 'aviso de crédito de tienda enviado');
      } catch (e) {
        log.warn({ clienteId, error: describirErrorSmtp(e) }, 'no se pudo enviar el aviso de crédito de tienda');
      }
    }
  } catch (e) {
    log.warn({ err: e }, 'aviso de crédito de tienda: error al preparar el correo');
  }
}

async function foliosDe(movs: { referenciaTipo: string | null; referenciaId: string | null }[]): Promise<Map<string, string>> {
  const ids = (tipo: string) => [...new Set(movs.filter((m) => m.referenciaTipo === tipo && m.referenciaId).map((m) => m.referenciaId!))];
  const [ventas, devoluciones] = await Promise.all([
    prisma.venta.findMany({ where: { id: { in: ids('venta') } }, select: { id: true, folio: true } }),
    prisma.devolucion.findMany({ where: { id: { in: ids('devolucion') } }, select: { id: true, folio: true } }),
  ]);
  return new Map([...ventas, ...devoluciones].map((r) => [r.id, r.folio]));
}
