import { describe, expect, it } from 'vitest';
import {
  aplicarAccion,
  armarCalendario,
  armarHuincha,
  faseReloj,
  formatearReloj,
  minutosFormato,
  normalizarAjustes,
  restanteAhora,
  validarBloques,
  vigenteEn,
  AJUSTES_POR_DEFECTO,
  ESCENAS_DE_PARTIDA,
  JUEGOS_DE_PARTIDA,
  type Cronometro,
} from './pizarra.js';

const T0 = Date.UTC(2026, 11, 19, 15, 0, 0);
const detenido: Cronometro = { sinLimite: false, duracionSeg: 3000, estado: 'detenido', terminaEnMs: null, restanteSeg: 3000 };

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
    // Detenido: el ajuste cambia la duración, así que no se pierde al iniciar.
    const menos = ok(aplicarAccion(detenido, { tipo: 'ajustar', segundos: -60 }, T0));
    expect(menos).toMatchObject({ duracionSeg: 2940, restanteSeg: 2940 });
    expect(restanteAhora(ok(aplicarAccion(menos, { tipo: 'iniciar' }, T0)), T0)).toBe(2940);
    expect(aplicarAccion(detenido, { tipo: 'ajustar', segundos: -3000 }, T0)).toBe('AJUSTE_INVALIDO');
    const pausado = ok(aplicarAccion(c, { tipo: 'pausar' }, T0 + 1000));
    expect(ok(aplicarAccion(pausado, { tipo: 'ajustar', segundos: 60 }, T0 + 1000)).restanteSeg).toBe(3059);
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
    const a = normalizarAjustes({ nombreTienda: '  Mi tienda ', diasCalendario: 99, pitido: true, logoImagenId: 7, juegos: [{ nombre: 'X' }] });
    expect(a.nombreTienda).toBe('Mi tienda');
    expect(a.diasCalendario).toBe(7);
    expect(a.pitido).toBe(true);
    expect(a.logoImagenId).toBeNull();
    expect(a).not.toHaveProperty('juegos');
  });
});

describe('cronómetro sin límite', () => {
  const libre: Cronometro = { sinLimite: true, duracionSeg: 0, estado: 'detenido', terminaEnMs: null, restanteSeg: 0 };

  it('cuenta hacia arriba desde cero y nunca se pone rojo', () => {
    const c = ok(aplicarAccion(libre, { tipo: 'iniciar' }, T0));
    expect(restanteAhora(c, T0 + 125_000)).toBe(125);
    expect(faseReloj(c, 125)).toBe('normal');
  });

  it('pausar guarda lo transcurrido y reanudar sigue desde ahí', () => {
    const c = ok(aplicarAccion(libre, { tipo: 'iniciar' }, T0));
    const pausado = ok(aplicarAccion(c, { tipo: 'pausar' }, T0 + 90_000));
    expect(pausado.restanteSeg).toBe(90);
    const otraVez = ok(aplicarAccion(pausado, { tipo: 'iniciar' }, T0 + 500_000));
    expect(restanteAhora(otraVez, T0 + 510_000)).toBe(100);
  });

  it('ajustar mueve lo transcurrido sin bajar de cero; no acepta duración', () => {
    const c = ok(aplicarAccion(libre, { tipo: 'iniciar' }, T0));
    expect(restanteAhora(ok(aplicarAccion(c, { tipo: 'ajustar', segundos: 60 }, T0 + 10_000)), T0 + 10_000)).toBe(70);
    expect(restanteAhora(ok(aplicarAccion(c, { tipo: 'ajustar', segundos: -300 }, T0 + 10_000)), T0 + 10_000)).toBe(0);
    expect(aplicarAccion(libre, { tipo: 'duracion', segundos: 600 }, T0)).toBe('SIN_LIMITE');
    expect(ok(aplicarAccion(c, { tipo: 'reiniciar' }, T0 + 5000))).toEqual(libre);
  });
});

describe('fase del reloj', () => {
  it('ámbar en los últimos 5 minutos y rojo desde el cero', () => {
    const c = { sinLimite: false, estado: 'corriendo' as const };
    expect(faseReloj(c, 301)).toBe('normal');
    expect(faseReloj(c, 300)).toBe('final');
    expect(faseReloj(c, 0)).toBe('fin');
    expect(faseReloj(c, -40)).toBe('fin');
    expect(faseReloj({ sinLimite: false, estado: 'detenido' }, 3000)).toBe('espera');
  });
});

describe('juegos y formatos de partida', () => {
  it('trae los tiempos oficiales y un «Sin límite» por juego', () => {
    const tiempos = Object.fromEntries(JUEGOS_DE_PARTIDA.map((j) => [j.nombre, j.formatos.map((f) => f.minutos)]));
    expect(tiempos).toEqual({
      'Magic: The Gathering': [50, 90, null],
      'Pokémon TCG': [30, 50, null],
      'One Piece': [35, null],
      Gundam: [30, null],
      'Flesh and Blood': [55, 35, null],
    });
    expect(JUEGOS_DE_PARTIDA[4]!.formatos[0]!.aviso).toBe('Termina el turno en curso y se juega 1 turno más');
  });

  it('minutos: entero de 1 a 240 o vacío (sin límite)', () => {
    expect(minutosFormato(50)).toBe(50);
    expect(minutosFormato(null)).toBeNull();
    expect(minutosFormato('')).toBeNull();
    expect(minutosFormato(0)).toBe(false);
    expect(minutosFormato(241)).toBe(false);
    expect(minutosFormato(12.5)).toBe(false);
  });
});

describe('escenas', () => {
  const b = (id: string, x: number, y: number, w: number, h: number, tipo = 'cronometro', opciones: unknown = {}) => ({ id, tipo, x, y, w, h, opciones });

  it('las cuatro escenas de partida son válidas y llevan huincha abajo', () => {
    expect(ESCENAS_DE_PARTIDA).toHaveLength(4);
    for (const e of ESCENAS_DE_PARTIDA) {
      expect(validarBloques(e.bloques)).toEqual(e.bloques);
      expect(e.bloques.at(-1)).toMatchObject({ tipo: 'huincha', y: 8, w: 16, h: 1 });
    }
    expect(ESCENAS_DE_PARTIDA[2]!.bloques.filter((x) => x.tipo === 'cronometro').map((x) => x.opciones.puesto)).toEqual([1, 2, 3, 4]);
  });

  it('rechaza lo que se sale de la grilla de 16 × 9', () => {
    expect(validarBloques([b('a', 9, 0, 8, 4)])).toBe('FUERA_DE_LA_GRILLA');
    expect(validarBloques([b('a', 0, 8, 4, 2)])).toBe('FUERA_DE_LA_GRILLA');
    expect(validarBloques([b('a', -1, 0, 4, 2)])).toBe('FUERA_DE_LA_GRILLA');
    expect(validarBloques([b('a', 0, 0, 0, 2)])).toBe('FUERA_DE_LA_GRILLA');
    expect(validarBloques([b('a', 0.5, 0, 4, 2)])).toBe('BLOQUES_INVALIDOS');
  });

  it('rechaza bloques solapados; pegados por el borde sí valen', () => {
    expect(validarBloques([b('a', 0, 0, 8, 4), b('b', 7, 3, 4, 4)])).toBe('BLOQUES_SOLAPADOS');
    expect(validarBloques([b('a', 0, 0, 8, 4), b('b', 8, 0, 8, 4), b('c', 0, 4, 16, 5)])).toHaveLength(3);
  });

  it('rechaza tipos desconocidos e ids repetidos', () => {
    expect(validarBloques([b('a', 0, 0, 2, 2, 'video')])).toBe('TIPO_INVALIDO');
    expect(validarBloques([b('a', 0, 0, 2, 2), b('a', 4, 0, 2, 2)])).toBe('ID_REPETIDO');
    expect(validarBloques('x')).toBe('BLOQUES_INVALIDOS');
  });

  it('sanea las opciones de cada tipo', () => {
    const r = validarBloques([
      b('c', 0, 0, 4, 4, 'cronometro', { puesto: 99, otra: 1 }),
      b('h', 0, 8, 16, 1, 'huincha', { fuentes: ['info', 'inventada'], velocidad: 'turbo' }),
      b('i', 4, 0, 4, 4, 'imagen', { imagenId: 'abc', ajuste: 'llenar' }),
      b('k', 8, 0, 4, 4, 'calendario', {}),
    ]);
    expect(r).toMatchObject([
      { opciones: { puesto: 1 } },
      { opciones: { fuentes: ['info'], velocidad: 'normal' } },
      { opciones: { imagenId: 'abc', ajuste: 'llenar' } },
      { opciones: { dias: 7 } },
    ]);
  });
});

describe('huincha', () => {
  const datos = {
    avisos: ['Preventa abierta', '  '],
    calendario: [
      { fecha: '2026-12-17', diaSemana: 4, items: [{ hora: '18:00', titulo: 'Commander', juego: 'Magic', origen: 'tienda' as const, detalle: null }] },
      { fecha: '2026-12-19', diaSemana: 6, items: [{ hora: '12:00', titulo: 'RCQ', juego: 'Magic', origen: 'web' as const, detalle: '32 cupos' }] },
    ],
    info: ['Wifi: onplay'],
  };

  it('cada bloque elige sus fuentes; el orden es avisos, eventos, información', () => {
    expect(armarHuincha(['avisos'], datos, '2026-12-17')).toEqual(['Preventa abierta']);
    expect(armarHuincha(['info', 'eventos', 'avisos'], datos, '2026-12-17')).toEqual([
      'Preventa abierta',
      'Hoy 18:00 Commander',
      'sáb 19 12:00 RCQ (32 cupos)',
      'Wifi: onplay',
    ]);
  });
});
