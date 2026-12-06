import { describe, expect, it } from 'vitest';
import { correoMovimientoCredito, type MovimientoAviso } from './avisoCredito.js';

const mov = (p: Partial<MovimientoAviso>): MovimientoAviso => ({
  motivo: 'carga',
  monto: 10000,
  creadoEn: new Date('2026-12-06T18:30:00Z'),
  folio: null,
  nota: null,
  ...p,
});

describe('correoMovimientoCredito (R-046)', () => {
  it('carga: asunto con el monto, saldo disponible y folio de la venta', () => {
    const c = correoMovimientoCredito('Pedro', [mov({ folio: 'V-2026-00031' })], 15000, [mov({ folio: 'V-2026-00031' })]);
    expect(c.asunto).toBe('Movimiento en tu crédito de tienda OnPlay: +$10.000');
    expect(c.texto).toContain('Crédito disponible: $15.000');
    expect(c.texto).toContain('Carga de crédito · V-2026-00031');
    expect(c.texto).toContain('15:30'); // hora de Chile, no UTC
    expect(c.html).toContain('crédito de tienda OnPlay');
  });

  it('compra con crédito: asunto «Usaste» y monto negativo', () => {
    const c = correoMovimientoCredito('Pedro', [mov({ motivo: 'consumo', monto: -4500, folio: 'V-2026-00032' })], 10500, []);
    expect(c.asunto).toBe('Usaste $4.500 de tu crédito de tienda OnPlay');
    expect(c.texto).toContain('−$4.500  Compra con crédito · V-2026-00032');
  });

  it('la nota se muestra solo en premios, nunca en ajustes (es interna)', () => {
    const premio = correoMovimientoCredito('Ana', [mov({ motivo: 'premio_evento', nota: '1er lugar Commander' })], 5000, []);
    expect(premio.texto).toContain('Premio de evento · 1er lugar Commander');
    const ajuste = correoMovimientoCredito('Ana', [mov({ motivo: 'ajuste', monto: -200, nota: 'error de digitación del cajero' })], 4800, []);
    expect(ajuste.texto).not.toContain('digitación');
  });

  it('saldo negativo se dice como deuda y el nombre se escapa en el HTML', () => {
    const c = correoMovimientoCredito('<b>X</b>', [mov({ motivo: 'consumo', monto: -3000 })], -1000, []);
    expect(c.texto).toContain('Saldo: debes $1.000');
    expect(c.html).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(c.html).not.toContain('<b>X</b>');
  });
});
