import { describe, expect, it } from 'vitest';
import {
  aplicarAccion,
  armarCalendario,
  formatearReloj,
  normalizarAjustes,
  restanteAhora,
  vigenteEn,
  AJUSTES_POR_DEFECTO,
  type Cronometro,
} from './pizarra.js';

const T0 = Date.UTC(2026, 11, 19, 15, 0, 0);
const detenido: Cronometro = { duracionSeg: 3000, estado: 'detenido', terminaEnMs: null, restanteSeg: 3000 };

const ok = (r: Cronometro | string): Cronometro => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

describe('cronómetro de ronda', () => {
  it('al iniciar fija la hora de término y la TV calcula lo que queda', () => {
    const c = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    expect(c.estado).toBe('corriendo');
    expect(c.terminaEnMs).toBe(T0 + 3000_000);
    expect(restanteAhora(c, T0 + 61_000)).toBe(2939);
  });

  it('pausar congela lo que queda y reanudar sigue desde ahí', () => {
    const corriendo = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    const pausado = ok(aplicarAccion(corriendo, { tipo: 'pausar' }, T0 + 600_000));
    expect(pausado.restanteSeg).toBe(2400);
    expect(restanteAhora(pausado, T0 + 9_999_000)).toBe(2400);
    const otraVez = ok(aplicarAccion(pausado, { tipo: 'iniciar' }, T0 + 700_000));
    expect(restanteAhora(otraVez, T0 + 700_000)).toBe(2400);
  });

  it('pasado el cero sigue contando en negativo (tiempo extra)', () => {
    const c = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    expect(restanteAhora(c, T0 + 3_133_000)).toBe(-133);
    expect(formatearReloj(-133)).toBe('−2:13');
  });

  it('ajustar suma o resta minutos con la ronda corriendo o pausada', () => {
    const c = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    const mas = ok(aplicarAccion(c, { tipo: 'ajustar', segundos: 60 }, T0));
    expect(restanteAhora(mas, T0)).toBe(3060);
    const menos = ok(aplicarAccion(detenido, { tipo: 'ajustar', segundos: -60 }, T0));
    expect(menos.restanteSeg).toBe(2940);
    expect(aplicarAccion(c, { tipo: 'ajustar', segundos: 0 }, T0)).toBe('AJUSTE_INVALIDO');
  });

  it('rechaza iniciar dos veces y pausar lo detenido', () => {
    const c = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    expect(aplicarAccion(c, { tipo: 'iniciar' }, T0)).toBe('YA_CORRIENDO');
    expect(aplicarAccion(detenido, { tipo: 'pausar' }, T0)).toBe('NO_CORRIENDO');
  });

  it('reiniciar vuelve a la duración completa', () => {
    const c = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    const r = ok(aplicarAccion(c, { tipo: 'reiniciar' }, T0 + 5000));
    expect(r).toEqual(detenido);
  });

  it('cambiar la duración solo mueve lo que queda si la ronda no ha partido', () => {
    expect(ok(aplicarAccion(detenido, { tipo: 'duracion', segundos: 2100 }, T0)).restanteSeg).toBe(2100);
    const c = ok(aplicarAccion(detenido, { tipo: 'iniciar' }, T0));
    expect(ok(aplicarAccion(c, { tipo: 'duracion', segundos: 2100 }, T0)).terminaEnMs).toBe(c.terminaEnMs);
    expect(aplicarAccion(detenido, { tipo: 'duracion', segundos: 0 }, T0)).toBe('DURACION_INVALIDA');
  });

  it('formatea minutos y horas', () => {
    expect(formatearReloj(2945)).toBe('49:05');
    expect(formatearReloj(3723)).toBe('1:02:03');
    expect(formatearReloj(0)).toBe('0:00');
  });
});

describe('vigencia de diapositivas', () => {
  it('respeta activa, desde y hasta (inclusive)', () => {
    const d = { activa: true, desde: '2026-12-10', hasta: '2026-12-19' };
    expect(vigenteEn(d, '2026-12-09')).toBe(false);
    expect(vigenteEn(d, '2026-12-10')).toBe(true);
    expect(vigenteEn(d, '2026-12-19')).toBe(true);
    expect(vigenteEn(d, '2026-12-20')).toBe(false);
    expect(vigenteEn({ ...d, activa: false }, '2026-12-15')).toBe(false);
    expect(vigenteEn({ activa: true, desde: null, hasta: null }, '2030-01-01')).toBe(true);
  });
});

describe('calendario', () => {
  it('junta semanales, fechas puntuales y eventos web, ordenados por hora', () => {
    const dias = armarCalendario(
      '2026-12-17', // jueves
      3,
      [
        { titulo: 'Commander casual', juego: 'Magic', diaSemana: 4, fecha: null, hora: '18:00', activa: true },
        { titulo: 'Liga One Piece', juego: 'One Piece', diaSemana: null, fecha: '2026-12-18', hora: '19:00', activa: true },
        { titulo: 'Apagada', juego: null, diaSemana: 4, fecha: null, hora: '10:00', activa: false },
      ],
      [{ titulo: 'RCQ Standard', juegos: ['Magic'], fecha: '2026-12-19', hora: '12:00', agotado: false, cupos: 32 }],
    );
    expect(dias.map((d) => d.fecha)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19']);
    expect(dias[0]!.items.map((i) => i.titulo)).toEqual(['Commander casual']);
    expect(dias[1]!.items[0]).toMatchObject({ titulo: 'Liga One Piece', origen: 'tienda' });
    expect(dias[2]!.items[0]).toMatchObject({ titulo: 'RCQ Standard', origen: 'web', detalle: '32 cupos' });
  });

  it('una actividad igual a un evento web se muestra una sola vez', () => {
    const dias = armarCalendario(
      '2026-12-19',
      1,
      [{ titulo: 'RCQ Standard', juego: 'Magic', diaSemana: null, fecha: '2026-12-19', hora: '12:00', activa: true }],
      [{ titulo: 'RCQ standard ', juegos: [], fecha: '2026-12-19', hora: '12:00', agotado: true, cupos: 0 }],
    );
    expect(dias[0]!.items).toHaveLength(1);
    expect(dias[0]!.items[0]!.detalle).toBe('Agotado');
  });
});

describe('ajustes', () => {
  it('sin datos usa los valores por defecto', () => {
    expect(normalizarAjustes(null)).toEqual(AJUSTES_POR_DEFECTO);
  });

  it('sanea lo que llega del panel', () => {
    const a = normalizarAjustes({
      nombreTienda: '  Mi tienda ',
      juegos: [{ nombre: 'Flesh and Blood', minutosRonda: 55, color: '#ABCDEF' }, { nombre: '', minutosRonda: 3 }, { nombre: 'X', minutosRonda: -4, color: 'rojo' }],
      diasCalendario: 99,
      modoCronometros: 'completa',
    });
    expect(a.nombreTienda).toBe('Mi tienda');
    expect(a.juegos).toEqual([
      { nombre: 'Flesh and Blood', minutosRonda: 55, color: '#abcdef' },
      { nombre: 'X', minutosRonda: 50, color: '#ff3d8b' },
    ]);
    expect(a.diasCalendario).toBe(7);
    expect(a.modoCronometros).toBe('completa');
  });
});
