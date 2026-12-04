// R-042 — Eventos de onplay.cl: forma de los datos del plugin «Onplay Eventos» (API pública
// `onplay-eventos/v1`) y de los pedidos Woo de sus entradas, traducidos al vocabulario de Core.
// Solo reglas puras: nada aquí toca la red ni la base.

// ---------- lo que entrega el plugin ----------

export interface FechaPlugin {
  event_date_id: number;
  status: string; // scheduled | cancelled | …
  capacity: number | null;
  available: number | null;
  sales_open: boolean;
  price_from: number | null;
  sold_out: boolean;
  starts_utc: string | null;
  ends_utc: string | null;
  availability?: DisponibilidadPlugin;
}

export interface EntradaPlugin {
  ticket_type_id: number;
  product_id: number;
  name: string;
  price: number | null;
  available: number | null;
  purchasable: boolean;
  sold_out: boolean;
}

export interface DisponibilidadPlugin {
  sales_close?: string | null;
  tickets: EntradaPlugin[];
}

export interface EventoPlugin {
  event_id: number;
  title: string;
  url: string;
  image: string | null;
  games?: { name: string }[];
  venue?: { name?: string } | null;
  dates: FechaPlugin[];
}

// ---------- lo que entrega Core ----------

export interface FechaEvento {
  fechaId: number;
  inicia: string | null; // ISO UTC
  termina: string | null;
  estado: string;
  cupo: number | null;
  disponibles: number | null;
  ventaWebAbierta: boolean;
  precioDesde: number | null;
  agotado: boolean;
}

export interface EventoResumen {
  eventoId: number;
  titulo: string;
  url: string;
  imagen: string | null;
  juegos: string[];
  lugar: string | null;
  fechas: FechaEvento[];
}

export function mapearFecha(f: FechaPlugin): FechaEvento {
  return {
    fechaId: f.event_date_id,
    inicia: f.starts_utc ?? null,
    termina: f.ends_utc ?? null,
    estado: f.status,
    cupo: f.capacity ?? null,
    disponibles: f.available ?? null,
    ventaWebAbierta: f.sales_open === true,
    precioDesde: f.price_from ?? null,
    agotado: f.sold_out === true,
  };
}

export function mapearEvento(e: EventoPlugin): EventoResumen {
  return {
    eventoId: e.event_id,
    titulo: e.title,
    url: e.url,
    imagen: e.image || null,
    juegos: (e.games ?? []).map((g) => g.name).filter(Boolean),
    lugar: e.venue?.name ?? null,
    fechas: (e.dates ?? []).map(mapearFecha),
  };
}

// ---------- pedidos de la página ----------

interface MetaWoo {
  key: string;
  value: unknown;
}

export interface PedidoEntradaWoo {
  id: number;
  number: string;
  status: string;
  total: string;
  payment_method_title?: string;
  date_created_gmt: string;
  date_paid_gmt?: string | null;
  billing?: { first_name?: string; last_name?: string };
  line_items: { product_id: number; quantity: number; total: string; total_tax?: string; meta_data?: MetaWoo[] }[];
}

export type GrupoPedido = 'pagado' | 'pendiente' | 'anulado';

export interface VentaWeb {
  pedidoId: number;
  numero: string;
  estado: string;
  grupo: GrupoPedido;
  creadoEn: string; // ISO UTC
  pagadoEn: string | null;
  medio: string | null;
  cantidad: number;
  total: number;
  jugadores: string[];
}

/** processing/completed = pagado (06 §8); pending/on-hold = espera el pago; el resto no cuenta. */
export function grupoDePedido(status: string): GrupoPedido {
  if (status === 'processing' || status === 'completed') return 'pagado';
  if (status === 'pending' || status === 'on-hold') return 'pendiente';
  return 'anulado';
}

/** Woo entrega las fechas GMT sin zona («2026-12-02T21:34:16»): se les pone la Z. */
export function isoUtc(fecha: string | null | undefined): string | null {
  if (!fecha) return null;
  return /[zZ]|[+-]\d\d:?\d\d$/.test(fecha) ? fecha : `${fecha}Z`;
}

/** `_onp_players` es un JSON (texto o ya arreglo) de jugadores; solo se saca el nombre. */
export function nombresDeJugadores(valor: unknown): string[] {
  let lista: unknown = valor;
  if (typeof valor === 'string') {
    try {
      lista = JSON.parse(valor);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(lista)) return [];
  return lista
    .map((j) => (j && typeof j === 'object' ? String((j as { full_name?: unknown }).full_name ?? '').trim() : ''))
    .filter(Boolean);
}

/**
 * Pedidos de la página que llevan alguna de las entradas, sin repetir y del más nuevo al más
 * viejo. La cantidad y el importe son solo los de las líneas de entrada (el pedido puede traer más cosas).
 */
export function ventasWebDe(pedidos: PedidoEntradaWoo[], productoIds: Set<number>): VentaWeb[] {
  const vistos = new Set<number>();
  const salida: VentaWeb[] = [];
  for (const p of pedidos) {
    if (vistos.has(p.id)) continue;
    vistos.add(p.id);
    const lineas = p.line_items.filter((l) => productoIds.has(l.product_id));
    if (lineas.length === 0) continue;
    const jugadores = lineas.flatMap((l) =>
      nombresDeJugadores(l.meta_data?.find((m) => m.key === '_onp_players')?.value),
    );
    const comprador = [p.billing?.first_name, p.billing?.last_name].filter(Boolean).join(' ').trim();
    salida.push({
      pedidoId: p.id,
      numero: p.number,
      estado: p.status,
      grupo: grupoDePedido(p.status),
      creadoEn: isoUtc(p.date_created_gmt)!,
      pagadoEn: isoUtc(p.date_paid_gmt),
      medio: p.payment_method_title || null,
      cantidad: lineas.reduce((s, l) => s + l.quantity, 0),
      total: Math.round(lineas.reduce((s, l) => s + Number(l.total || 0) + Number(l.total_tax || 0), 0)),
      jugadores: jugadores.length > 0 ? jugadores : comprador ? [comprador] : [],
    });
  }
  return salida.sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
}

/** Cupos que quedan de verdad: lo que la página cree disponible menos lo cobrado en el mesón. */
export function cuposReales(disponiblesWeb: number | null, cobradasMeson: number): number | null {
  if (disponiblesWeb === null) return null;
  return Math.max(0, disponiblesWeb - cobradasMeson);
}
