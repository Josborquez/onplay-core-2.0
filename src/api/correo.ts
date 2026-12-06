// R-032: correo saliente por SMTP. onplaygames.cl usa Titan (smtp.titan.email:465), no smtp.hostinger.com.
// Un solo transporte perezoso; sin configuración, `correoDisponible()` es false y nadie envía.
import nodemailer, { type Transporter } from 'nodemailer';
import { entorno } from './entorno.js';

let transporte: Transporter | null = null;

export function correoDisponible(): boolean {
  return !!(entorno.smtp.host && entorno.smtp.usuario && entorno.smtp.clave && entorno.urlPublica);
}

function obtenerTransporte(): Transporter {
  transporte ??= nodemailer.createTransport({
    host: entorno.smtp.host,
    port: entorno.smtp.puerto,
    secure: entorno.smtp.puerto === 465,
    auth: { user: entorno.smtp.usuario, pass: entorno.smtp.clave },
  });
  return transporte;
}

export async function enviarCorreo(
  para: string,
  asunto: string,
  texto: string,
  html: string,
  nombreRemitente = 'OnPlay Core', // R-046: los correos a clientes salen como «OnPlay»
): Promise<void> {
  await obtenerTransporte().sendMail({
    from: `${nombreRemitente} <${entorno.smtp.remitente}>`,
    to: para,
    subject: asunto,
    text: texto,
    html,
  });
}

/** «EAUTH 535 5.7.8 Error: authentication failed» — código de nodemailer + respuesta del servidor, sin secretos. */
export function describirErrorSmtp(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; response?: string; message?: string };
  return [err.code, err.responseCode, err.response ?? err.message].filter(Boolean).join(' ').slice(0, 300);
}

const escaparHtml = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** R-040: correo de bienvenida de una cuenta nueva, con el enlace de un solo uso para elegir la clave. */
export function correoBienvenida(nombre: string, email: string, rol: string, enlace: string, horas: number) {
  const texto =
    `Hola ${nombre}:\n\nTe crearon una cuenta de ${rol} en OnPlay Core. Tu usuario es ${email}.\n\n` +
    `Abre este enlace para elegir tu contraseña (vence en ${horas} horas y sirve una sola vez):\n\n${enlace}\n\n` +
    `Después entra en ${entorno.urlPublica} con tu correo y esa contraseña.\n\n` +
    `Si no esperabas este correo, ignóralo.`;
  const html =
    `<p>Hola ${escaparHtml(nombre)}:</p>` +
    `<p>Te crearon una cuenta de <strong>${escaparHtml(rol)}</strong> en OnPlay Core. Tu usuario es <strong>${escaparHtml(email)}</strong>.</p>` +
    `<p>Elige tu contraseña con este enlace; vence en ${horas} horas y sirve una sola vez.</p>` +
    `<p><a href="${escaparHtml(enlace)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none">Elegir mi contraseña</a></p>` +
    `<p style="color:#666;font-size:13px">Si el botón no funciona, copia esta dirección:<br>${escaparHtml(enlace)}</p>` +
    `<p style="color:#666;font-size:13px">Si no esperabas este correo, ignóralo.</p>`;
  return { texto, html };
}
