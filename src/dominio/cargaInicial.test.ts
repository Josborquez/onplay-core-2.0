import { describe, expect, it } from 'vitest';
import { decidirCargaInicial, resumirCarga, type EspejoCanal, type ProductoParaCarga } from './cargaInicial.js';

const canal = (canalId: string, stockCanal: number | null, extra: Partial<EspejoCanal> = {}): EspejoCanal => ({
  canalId,
  stockCanal,
  publicado: true,
  stockCanalEn: new Date('2026-12-14T12:00:00Z'),
  ...extra,
});

const producto = (canales: EspejoCanal[], extra: Partial<ProductoParaCarga> = {}): ProductoParaCarga => ({
  id: 'p1',
  activo: true,
  controlaStock: false,
  tipo: 'sellado',
  canales,
  ...extra,
});

describe('decidirCargaInicial (R-048)', () => {
  it('carga la cantidad que informa la tienda', () => {
    expect(decidirCargaInicial(producto([canal('onplaygames_cl', 4)]))).toMatchObject({ cargar: true, cantidad: 4, canalId: 'onplaygames_cl' });
  });

  it('no toca un producto que ya controla stock', () => {
    expect(decidirCargaInicial(producto([canal('onplaygames_cl', 4)], { controlaStock: true }))).toMatchObject({ cargar: false, motivo: 'ya_controla' });
  });

  it('no vuelve a encender un producto que ya tuvo movimientos de stock', () => {
    expect(decidirCargaInicial(producto([canal('onplaygames_cl', 4)], { tuvoMovimientos: true }))).toMatchObject({ cargar: false, motivo: 'con_historia' });
  });

  it('no carga servicios ni entradas de eventos', () => {
    expect(decidirCargaInicial(producto([canal('onplay_cl', 30)], { tipo: 'evento' }))).toMatchObject({ cargar: false, motivo: 'no_inventariable' });
    expect(decidirCargaInicial(producto([canal('onplay_cl', 1)], { tipo: 'servicio' }))).toMatchObject({ cargar: false, motivo: 'no_inventariable' });
  });

  it('sin cantidad informada no enciende nada', () => {
    expect(decidirCargaInicial(producto([canal('onplay_cl', null)]))).toMatchObject({ cargar: false, motivo: 'sin_cantidad' });
    expect(decidirCargaInicial(producto([]))).toMatchObject({ cargar: false, motivo: 'sin_cantidad' });
  });

  it('la tienda en 0 no enciende el control con cero', () => {
    expect(decidirCargaInicial(producto([canal('onplaygames_cl', 0)]))).toMatchObject({ cargar: false, motivo: 'en_cero' });
  });

  it('ignora el espejo de un vínculo despublicado', () => {
    expect(decidirCargaInicial(producto([canal('onplay_cl', 7, { publicado: false })]))).toMatchObject({ cargar: false, motivo: 'sin_cantidad' });
  });

  it('dos tiendas con cantidades distintas quedan para una persona', () => {
    const d = decidirCargaInicial(producto([canal('onplay_cl', 3), canal('onplaygames_cl', 5)]));
    expect(d).toMatchObject({ cargar: false, motivo: 'conflicto' });
    expect(d.cargar === false && d.detalle).toContain('onplay_cl: 3');
  });

  it('dos tiendas con la misma cantidad cargan una sola vez, desde la lectura más reciente', () => {
    const d = decidirCargaInicial(
      producto([canal('onplay_cl', 3, { stockCanalEn: new Date('2026-12-01T00:00:00Z') }), canal('onplaygames_cl', 3, { stockCanalEn: new Date('2026-12-10T00:00:00Z') })]),
    );
    expect(d).toMatchObject({ cargar: true, cantidad: 3, canalId: 'onplaygames_cl' });
  });

  it('una tienda en 0 y otra con unidades también es un conflicto', () => {
    expect(decidirCargaInicial(producto([canal('onplay_cl', 0), canal('onplaygames_cl', 2)]))).toMatchObject({ cargar: false, motivo: 'conflicto' });
  });
});

describe('resumirCarga', () => {
  it('cuenta productos, unidades y omitidos por motivo', () => {
    const r = resumirCarga([
      decidirCargaInicial(producto([canal('a', 4)])),
      decidirCargaInicial(producto([canal('a', 6)])),
      decidirCargaInicial(producto([canal('a', 0)])),
      decidirCargaInicial(producto([canal('a', 1)], { controlaStock: true })),
    ]);
    expect(r).toMatchObject({ cargar: 2, unidades: 10 });
    expect(r.omitidos.en_cero).toBe(1);
    expect(r.omitidos.ya_controla).toBe(1);
  });
});
