import { describe, expect, it } from 'vitest';
import { cuposReales, grupoDePedido, isoUtc, mapearEvento, nombresDeJugadores, ventasWebDe, type PedidoEntradaWoo } from './origen.js';

const pedido = (id: number, status: string, extra: Partial<PedidoEntradaWoo> = {}): PedidoEntradaWoo => ({
  id,
  number: String(id),
  status,
  total: '8000',
  payment_method_title: 'Webpay',
  date_created_gmt: `2026-12-02T21:0${id % 10}:00`,
  date_paid_gmt: status === 'completed' ? '2026-12-02T21:41:44' : null,
  billing: { first_name: 'Ana', last_name: 'Rojas' },
  line_items: [
    {
      product_id: 29216,
      quantity: 1,
      total: '8000',
      meta_data: [{ key: '_onp_players', value: JSON.stringify([{ full_name: ' Pedro Soto ', email: 'x@y.cl', rut: '1-9' }]) }],
    },
  ],
  ...extra,
});

describe('eventos de onplay.cl (R-042)', () => {
  it('traduce el evento del plugin', () => {
    const e = mapearEvento({
      event_id: 7,
      title: 'Torneo',
      url: 'https://onplay.cl/evento/torneo/',
      image: '',
      games: [{ name: 'Magic' }],
      venue: { name: 'Tienda' },
      dates: [
        { event_date_id: 14, status: 'scheduled', capacity: 24, available: 9, sales_open: false, price_from: null, sold_out: false, starts_utc: '2026-12-02T22:00:00Z', ends_utc: null },
      ],
    });
    expect(e).toMatchObject({ eventoId: 7, imagen: null, juegos: ['Magic'], lugar: 'Tienda' });
    expect(e.fechas[0]).toMatchObject({ fechaId: 14, cupo: 24, disponibles: 9, ventaWebAbierta: false, inicia: '2026-12-02T22:00:00Z' });
  });

  it('agrupa los estados del pedido', () => {
    expect(grupoDePedido('completed')).toBe('pagado');
    expect(grupoDePedido('processing')).toBe('pagado');
    expect(grupoDePedido('on-hold')).toBe('pendiente');
    expect(grupoDePedido('cancelled')).toBe('anulado');
    expect(grupoDePedido('refunded')).toBe('anulado');
  });

  it('marca como UTC las fechas GMT de Woo', () => {
    expect(isoUtc('2026-12-02T21:34:16')).toBe('2026-12-02T21:34:16Z');
    expect(isoUtc('2026-12-02T21:34:16Z')).toBe('2026-12-02T21:34:16Z');
    expect(isoUtc(null)).toBeNull();
  });

  it('saca solo el nombre de los jugadores', () => {
    expect(nombresDeJugadores('[{"full_name":"A B","email":"a@b.cl"},{"full_name":""}]')).toEqual(['A B']);
    expect(nombresDeJugadores([{ full_name: 'C D' }])).toEqual(['C D']);
    expect(nombresDeJugadores('no es json')).toEqual([]);
    expect(nombresDeJugadores(null)).toEqual([]);
  });

  it('lista las ventas de la página sin repetir, solo con las líneas de entrada', () => {
    const otro = pedido(3, 'completed', {
      line_items: [
        { product_id: 29216, quantity: 2, total: '16000', meta_data: [] },
        { product_id: 555, quantity: 1, total: '990' },
      ],
    });
    const ventas = ventasWebDe([pedido(1, 'completed'), pedido(1, 'completed'), pedido(2, 'cancelled'), otro, pedido(4, 'completed', { line_items: [{ product_id: 555, quantity: 1, total: '1' }] })], new Set([29216]));
    expect(ventas.map((v) => v.pedidoId)).toEqual([3, 2, 1]);
    expect(ventas[0]).toMatchObject({ cantidad: 2, total: 16000, jugadores: ['Ana Rojas'], grupo: 'pagado' });
    expect(ventas[2]).toMatchObject({ jugadores: ['Pedro Soto'], pagadoEn: '2026-12-02T21:41:44Z', medio: 'Webpay' });
    expect(ventas[1]!.grupo).toBe('anulado');
  });

  it('descuenta del cupo de la página lo cobrado en el mesón', () => {
    expect(cuposReales(9, 3)).toBe(6);
    expect(cuposReales(2, 5)).toBe(0);
    expect(cuposReales(null, 1)).toBeNull();
  });
});
