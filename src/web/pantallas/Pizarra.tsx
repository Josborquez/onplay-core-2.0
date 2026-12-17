// R-051 — Pantalla de la TV (/pizarra, docs/15). Pública: no inicia sesión ni lleva la barra.
// Consulta /pizarra/estado cada 4 s (Hostinger no admite WebSockets entrantes) y dibuja la escena
// al aire con una grilla CSS de 16 × 9. Los cronómetros se calculan con `terminaEn` y la hora del
// servidor, así que corren fluidos entre consultas y aguantan cortes cortos de red.
//
// Smart TV (Chrome antiguo): sin container queries; cada bloque se mide con ResizeObserver y sus
// tamaños salen de esa medida. Solo se animan `transform` y `opacity`.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import '../pizarra.css';
import { armarHuincha, comoReloj, faseReloj, formatearReloj, GRILLA_COLUMNAS, GRILLA_FILAS, restanteAhora } from '../tiposPizarra.js';
import type { Bloque, CronometroPizarra, DiaCalendario, DiapositivaTv, EstadoPizarra, VelocidadHuincha } from '../tiposPizarra.js';

const CONSULTA_MS = 4000;
/** Una consulta que no vuelve en este tiempo se corta, para que no se acumulen. */
const CORTE_CONSULTA_MS = 8000;
const TRANSICION_MS = 900;
const ZONA_CHILE = 'America/Santiago';
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** Velocidad de la huincha: fracción del ancho de la pantalla que recorre por segundo. */
const VELOCIDAD: Record<VelocidadHuincha, number> = { lenta: 0.04, normal: 0.065, rapida: 0.1 };

interface Medida {
  ancho: number;
  alto: number;
}

/** Tamaño en píxeles de un elemento, al día con ResizeObserver (o con `resize` si la TV no lo trae). */
function useMedida<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [medida, setMedida] = useState<Medida>({ ancho: 0, alto: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      const ancho = el.clientWidth;
      const alto = el.clientHeight;
      setMedida((m) => (m.ancho === ancho && m.alto === alto ? m : { ancho, alto }));
    };
    medir();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(medir);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, []);
  return [ref, medida] as const;
}

const px = (n: number) => `${Math.max(1, Math.round(n * 100) / 100)}px`;

/** Pitido corto con WebAudio cuando un cronómetro llega a cero (solo si se activó el sonido). */
function pitar(ctx: AudioContext) {
  for (let i = 0; i < 3; i++) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = 880;
    osc.connect(g);
    g.connect(ctx.destination);
    const t = ctx.currentTime + i * 0.45;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    osc.start(t);
    osc.stop(t + 0.4);
  }
}

function clavePantalla(): string {
  try {
    return new URLSearchParams(window.location.search).get('pantalla') || 'principal';
  } catch {
    return 'principal';
  }
}

export function Pizarra() {
  const [estado, setEstado] = useState<EstadoPizarra | null>(null);
  const [sinConexion, setSinConexion] = useState(false);
  const [noExiste, setNoExiste] = useState(false);
  const [sonido, setSonido] = useState<AudioContext | null>(null);
  const [cursorOculto, setCursorOculto] = useState(false);
  const [clave] = useState(clavePantalla);

  // Desfase con la hora del servidor y un reloj local que avanza cada 250 ms.
  const desfase = useRef(0);
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAhora(Date.now() + desfase.current), 250);
    return () => window.clearInterval(t);
  }, []);

  // Consulta periódica. Si falla, se sigue mostrando lo último.
  useEffect(() => {
    let vivo = true;
    let enCurso = false;
    let primera = true;
    const consultar = async () => {
      if (enCurso) return;
      enCurso = true;
      const corte = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = window.setTimeout(() => corte?.abort(), CORTE_CONSULTA_MS);
      try {
        const r = await fetch(`/api/v1/pizarra/estado?pantalla=${encodeURIComponent(clave)}`, {
          cache: 'no-store',
          ...(corte ? { signal: corte.signal } : {}),
        });
        if (r.status === 404) {
          if (vivo) setNoExiste(true);
          throw new Error('404');
        }
        if (!r.ok) throw new Error(String(r.status));
        const datos = (await r.json()) as EstadoPizarra;
        if (!vivo) return;
        // La demora de la red hace ver al servidor «atrasado»: entre consultas parecidas vale la
        // de menor demora (el desfase mayor), así el segundero no baila. Un salto grande se acepta.
        const nuevo = datos.ahora - Date.now();
        desfase.current = primera || Math.abs(nuevo - desfase.current) > 1500 ? nuevo : Math.max(desfase.current, nuevo);
        primera = false;
        setEstado(datos);
        setNoExiste(false);
        setSinConexion(false);
      } catch {
        if (vivo) setSinConexion(true);
      } finally {
        window.clearTimeout(t);
        enCurso = false;
      }
    };
    void consultar();
    const t = window.setInterval(() => void consultar(), CONSULTA_MS);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [clave]);

  // Pantalla siempre encendida (donde el navegador lo permite) y cursor oculto tras 3 s quieto.
  useEffect(() => {
    let candado: { release: () => Promise<void> } | null = null;
    const pedir = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
        candado = (await nav.wakeLock?.request('screen')) ?? null;
      } catch {
        /* sin permiso: la TV decide */
      }
    };
    void pedir();
    const alVolver = () => {
      if (document.visibilityState === 'visible') void pedir();
    };
    document.addEventListener('visibilitychange', alVolver);
    let t = 0;
    const mover = () => {
      setCursorOculto(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => setCursorOculto(true), 3000);
    };
    window.addEventListener('mousemove', mover);
    mover();
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('mousemove', mover);
      window.clearTimeout(t);
      void candado?.release().catch(() => undefined);
    };
  }, []);

  // Pitido: una vez por cronómetro con límite, al cruzar el cero mientras corre.
  const valoresPrevios = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!estado) return;
    const vistos: Record<string, number> = {};
    for (const c of estado.cronometros) {
      const valor = restanteAhora(comoReloj(c), ahora);
      const previo = valoresPrevios.current[c.id];
      if (!c.sinLimite && c.estado === 'corriendo' && previo !== undefined && previo > 0 && valor <= 0) {
        if (estado.ajustes.pitido && sonido) pitar(sonido);
      }
      vistos[c.id] = valor;
    }
    valoresPrevios.current = vistos;
  }, [ahora, estado, sonido]);

  const pantallaCompleta = useCallback(() => {
    const raiz = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (document.fullscreenElement || doc.webkitFullscreenElement) return;
    try {
      if (raiz.requestFullscreen) void raiz.requestFullscreen().catch(() => undefined);
      else raiz.webkitRequestFullscreen?.();
    } catch {
      /* la TV no deja: se queda como está */
    }
  }, []);

  const activarSonido = (e: MouseEvent) => {
    e.stopPropagation();
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      void ctx.resume();
      pitar(ctx);
      setSonido(ctx);
    } catch {
      /* sin audio en este navegador */
    }
  };

  const claseRaiz = `pz-raiz${cursorOculto ? ' pz-sin-cursor' : ''}`;

  if (!estado) {
    return (
      <div className={`${claseRaiz} pz-portada`} onClick={pantallaCompleta}>
        <span className="pz-marca">OnPlay Games</span>
        <span className="pz-portada-texto">
          {noExiste ? `No existe la pantalla «${clave}».` : sinConexion ? 'Sin conexión con Core. Reintentando…' : 'Cargando la pizarra…'}
        </span>
      </div>
    );
  }

  const escena = estado.escena;

  return (
    <div className={claseRaiz} onClick={pantallaCompleta}>
      {escena ? (
        <div
          className="pz-grilla"
          style={{
            gridTemplateColumns: `repeat(${GRILLA_COLUMNAS}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${GRILLA_FILAS}, minmax(0, 1fr))`,
          }}
        >
          {escena.bloques.map((b) => (
            <CajaBloque key={b.id} bloque={b}>
              {(medida) => <ContenidoBloque bloque={b} estado={estado} ahora={ahora} medida={medida} />}
            </CajaBloque>
          ))}
        </div>
      ) : (
        <div className="pz-portada">
          <span className="pz-marca">{estado.ajustes.nombreTienda}</span>
          <span className="pz-portada-texto">Pon una escena al aire desde Core → Pizarra</span>
        </div>
      )}

      <div className="pz-esquina">
        {sinConexion ? <span className="pz-sin-red">● sin conexión</span> : null}
        {estado.ajustes.pitido && !sonido ? (
          <button type="button" className="pz-boton-sonido" onClick={activarSonido}>
            Activar sonido
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------- bloques ----------

/** La casilla del bloque en la grilla. Mide su tamaño y fija `--pz-u` (1 % del lado menor). */
function CajaBloque({ bloque, children }: { bloque: Bloque; children: (m: Medida) => ReactNode }) {
  const [ref, medida] = useMedida<HTMLDivElement>();
  const estilo = {
    gridColumn: `${bloque.x + 1} / span ${bloque.w}`,
    gridRow: `${bloque.y + 1} / span ${bloque.h}`,
    ['--pz-u' as string]: px(Math.min(medida.ancho, medida.alto) / 100),
  } as CSSProperties;
  return (
    <div ref={ref} className={`pz-bloque pz-bloque-${bloque.tipo}`} style={estilo}>
      {medida.ancho > 0 && medida.alto > 0 ? children(medida) : null}
    </div>
  );
}

function ContenidoBloque({ bloque, estado, ahora, medida }: { bloque: Bloque; estado: EstadoPizarra; ahora: number; medida: Medida }) {
  const o = bloque.opciones;
  switch (bloque.tipo) {
    case 'rotacion': {
      const ids = o.diapositivas;
      const lista = ids ? estado.diapositivas.filter((d) => ids.indexOf(d.id) >= 0) : estado.diapositivas;
      return <Rotacion lista={lista} estado={estado} medida={medida} />;
    }
    case 'imagen':
      return o.imagenId ? (
        <img
          className={`pz-imagen ${o.ajuste === 'llenar' ? 'pz-imagen-llenar' : 'pz-imagen-ajustar'}`}
          src={`/api/v1/pizarra/imagenes/${encodeURIComponent(o.imagenId)}`}
          alt=""
        />
      ) : null;
    case 'cronometro': {
      const c = estado.cronometros[(o.puesto ?? 1) - 1];
      return c ? <Cronometro c={c} ahora={ahora} medida={medida} /> : null;
    }
    case 'calendario':
      return <Calendario dias={estado.calendario.slice(0, o.dias ?? 7)} hoy={estado.hoy} medida={medida} />;
    case 'info': {
      const infos = estado.diapositivas.filter((d) => d.tipo === 'info');
      const d = (o.diapositivaId ? infos.filter((x) => x.id === o.diapositivaId)[0] : undefined) ?? (o.diapositivaId ? undefined : infos[0]);
      return d && d.tipo === 'info' ? <Info titulo={d.titulo} texto={d.texto} medida={medida} /> : null;
    }
    case 'huincha': {
      const textos = armarHuincha(
        o.fuentes ?? ['avisos'],
        { avisos: estado.huincha.avisos, calendario: estado.calendario.slice(0, 7), info: estado.huincha.info },
        estado.hoy,
      );
      return <Huincha textos={textos} velocidad={o.velocidad ?? 'normal'} medida={medida} />;
    }
    case 'horaLogo':
      return <HoraLogo ahora={ahora} nombre={estado.ajustes.nombreTienda} logoUrl={estado.ajustes.logoUrl} medida={medida} />;
  }
}

// ---------- rotación ----------

function Rotacion({ lista, estado, medida }: { lista: DiapositivaTv[]; estado: EstadoPizarra; medida: Medida }) {
  const [idActual, setIdActual] = useState<string | null>(null);
  const [saliente, setSaliente] = useState<DiapositivaTv | null>(null);
  const ultimaPos = useRef(0);
  const listaRef = useRef(lista);
  listaRef.current = lista;

  // Si la diapositiva al aire salió de la lista, se sigue por la misma posición.
  let pos = -1;
  for (let i = 0; i < lista.length; i++) if (lista[i]?.id === idActual) pos = i;
  if (pos < 0 && lista.length > 0) pos = ultimaPos.current % lista.length;
  const actual = pos >= 0 ? lista[pos] : undefined;
  if (pos >= 0) ultimaPos.current = pos;

  // Cada diapositiva dura lo suyo. Las dependencias son datos simples: la consulta de cada 4 s
  // trae objetos nuevos y no debe reiniciar la cuenta.
  const actualId = actual?.id ?? null;
  const duracionSeg = actual?.duracionSeg ?? 0;
  const cuantas = lista.length;
  useEffect(() => {
    if (actualId === null || cuantas < 2) return;
    const t = window.setTimeout(() => {
      const l = listaRef.current;
      if (l.length === 0) return;
      let i = -1;
      for (let k = 0; k < l.length; k++) if (l[k]?.id === actualId) i = k;
      const sig = l[(i + 1) % l.length];
      if (!sig || sig.id === actualId) return;
      setSaliente(i >= 0 ? (l[i] ?? null) : null);
      setIdActual(sig.id);
    }, Math.max(2, duracionSeg) * 1000);
    return () => window.clearTimeout(t);
  }, [actualId, duracionSeg, cuantas]);

  // La que sale se retira al terminar el fundido.
  useEffect(() => {
    if (!saliente) return;
    const t = window.setTimeout(() => setSaliente(null), TRANSICION_MS);
    return () => window.clearTimeout(t);
  }, [saliente]);

  // La imagen de la siguiente se pide antes, para que el fundido no la muestre a medio cargar.
  const siguiente = cuantas > 1 && pos >= 0 ? lista[(pos + 1) % cuantas] : undefined;
  const urlSiguiente = siguiente && siguiente.tipo === 'afiche' ? siguiente.imagenUrl : null;
  useEffect(() => {
    if (urlSiguiente) new Image().src = urlSiguiente;
  }, [urlSiguiente]);

  if (!actual) {
    return (
      <div className="pz-capa pz-centro">
        <span className="pz-marca pz-marca-bloque">{estado.ajustes.nombreTienda}</span>
      </div>
    );
  }
  return (
    <>
      {saliente && saliente.id !== actual.id ? (
        <div key={`sale:${saliente.id}`} className="pz-capa pz-salir">
          <Diapositiva d={saliente} estado={estado} medida={medida} />
        </div>
      ) : null}
      <div key={actual.id} className="pz-capa pz-entrar">
        <Diapositiva d={actual} estado={estado} medida={medida} />
      </div>
    </>
  );
}

function Diapositiva({ d, estado, medida }: { d: DiapositivaTv; estado: EstadoPizarra; medida: Medida }) {
  if (d.tipo === 'calendario') return <Calendario dias={estado.calendario.slice(0, d.dias)} hoy={estado.hoy} medida={medida} titulo={d.titulo} />;
  if (d.tipo === 'afiche') {
    if (!d.imagenUrl) {
      return (
        <div className="pz-capa pz-centro">
          <span className="pz-marca pz-marca-bloque">{d.titulo}</span>
        </div>
      );
    }
    return (
      <div className="pz-afiche">
        <div className="pz-afiche-fondo" style={{ backgroundImage: `url("${d.imagenUrl}")` }} />
        <img className="pz-afiche-imagen" src={d.imagenUrl} alt={d.titulo} />
      </div>
    );
  }
  return <Info titulo={d.titulo} texto={d.texto} medida={medida} />;
}

// ---------- información ----------

/** Título y líneas; «Etiqueta: valor» resalta la etiqueta. El tamaño baja si hay muchas líneas. */
function Info({ titulo, texto, medida }: { titulo: string; texto: string | null; medida: Medida }) {
  const lineas = (texto ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const tam = Math.min(medida.ancho / 22, medida.alto / ((lineas.length + 2.4) * 1.75), medida.alto / 7);
  return (
    <div className="pz-info" style={{ fontSize: px(tam) }}>
      <h2 className="pz-info-titulo">{titulo}</h2>
      <ul className="pz-info-lineas">
        {lineas.map((l, i) => {
          const dos = l.indexOf(':');
          const esEtiqueta = dos > 0 && dos < 30 && dos < l.length - 1 && l.charAt(dos + 1) !== '/';
          return esEtiqueta ? (
            <li key={i}>
              <b>{l.slice(0, dos)}</b>
              <span>{l.slice(dos + 1).trim()}</span>
            </li>
          ) : (
            <li key={i}>
              <span>{l}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- calendario ----------

/**
 * Los días en columnas. Si el bloque es angosto para tantos días, las columnas se reparten en
 * dos o tres filas: gana la distribución que deja la letra más grande (con preferencia por una fila).
 */
function Calendario({ dias, hoy, medida, titulo }: { dias: DiaCalendario[]; hoy: string; medida: Medida; titulo?: string }) {
  if (dias.length === 0) return null;
  const altoUtil = medida.alto * (titulo ? 0.88 : 1);
  let columnas = dias.length;
  let tam = 0;
  for (let filas = 1; filas <= 3; filas++) {
    const cols = Math.ceil(dias.length / filas);
    const t = Math.min(medida.ancho / cols / 10, altoUtil / filas / 13) * (filas === 1 ? 1.3 : 1);
    if (t > tam) {
      tam = t;
      columnas = cols;
    }
  }
  if (Math.ceil(dias.length / columnas) === 1) tam = tam / 1.3;
  return (
    <div className="pz-calendario" style={{ fontSize: px(tam) }}>
      {titulo ? <h2 className="pz-calendario-titulo">{titulo}</h2> : null}
      <div className="pz-calendario-dias" style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }}>
        {dias.map((d) => {
          const partes = d.fecha.split('-');
          const mes = MESES[Number(partes[1]) - 1] ?? '';
          const esHoy = d.fecha === hoy;
          return (
            <div key={d.fecha} className={`pz-dia${esHoy ? ' pz-dia-hoy' : ''}${d.items.length === 0 ? ' pz-dia-libre' : ''}`}>
              <div className="pz-dia-cabeza">
                <span className="pz-dia-nombre">{esHoy ? 'Hoy' : DIAS[d.diaSemana]}</span>
                <span className="pz-dia-fecha">
                  {Number(partes[2])} {mes}
                </span>
              </div>
              <div className="pz-dia-items">
                {d.items.length === 0 ? <span className="pz-dia-nada">Juego libre</span> : null}
                {d.items.map((it, i) => (
                  <div key={i} className="pz-item">
                    <span className="pz-item-hora">{it.hora}</span>
                    <span className="pz-item-titulo">{it.titulo}</span>
                    {it.juego || it.detalle ? <span className="pz-item-detalle">{[it.juego, it.detalle].filter(Boolean).join(' · ')}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- cronómetro ----------

function Cronometro({ c, ahora, medida }: { c: CronometroPizarra; ahora: number; medida: Medida }) {
  const reloj = comoReloj(c);
  const valor = restanteAhora(reloj, ahora);
  const fase = faseReloj(reloj, valor);
  // Detenido: se muestra la duración de la ronda (sin límite: cero).
  const texto = formatearReloj(fase === 'espera' ? (c.sinLimite ? 0 : c.duracionSeg) : valor);
  const base = Math.min(medida.alto * 0.07, medida.ancho * 0.05);
  // El reloj llena el ancho sin pasarse del alto: cada cifra tabular ocupa cerca de 0,6 de su tamaño.
  const tamReloj = Math.min(medida.alto * 0.4, (medida.ancho * 0.9) / (Math.max(5, texto.length) * 0.6));
  const pie = [c.estado === 'pausado' ? 'En pausa' : null, fase === 'espera' ? 'Por comenzar' : null, fase === 'fin' ? c.aviso : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={`pz-crono pz-crono-${fase}${c.estado === 'pausado' ? ' pz-crono-pausa' : ''}`} style={{ fontSize: px(base) }}>
      <div className="pz-crono-cabeza">
        {c.logoUrl ? <img className="pz-crono-logo" src={c.logoUrl} alt={c.juegoNombre} /> : <span className="pz-crono-juego">{c.juegoNombre}</span>}
        {c.formatoNombre ? <span className="pz-crono-formato">{c.formatoNombre}</span> : null}
      </div>
      {c.titulo ? <div className="pz-crono-titulo">{c.titulo}</div> : null}
      <div className="pz-crono-reloj" style={{ fontSize: px(tamReloj) }}>
        {texto}
      </div>
      <div className="pz-crono-pie">{pie || ' '}</div>
    </div>
  );
}

// ---------- huincha ----------

/**
 * Los textos corren de derecha a izquierda a velocidad constante. La pista lleva dos mitades
 * iguales y se desplaza −50 %: al terminar el ciclo queda idéntica al inicio, sin salto. Cada
 * mitad repite el texto las veces que haga falta para cubrir el ancho del bloque.
 */
function Huincha({ textos, velocidad, medida }: { textos: string[]; velocidad: VelocidadHuincha; medida: Medida }) {
  const unidad = useRef<HTMLSpanElement>(null);
  const [anchoUnidad, setAnchoUnidad] = useState(0);
  const clave = textos.join('\u0001');

  useLayoutEffect(() => {
    const el = unidad.current;
    if (!el) {
      setAnchoUnidad(0);
      return;
    }
    const medir = () => setAnchoUnidad(el.offsetWidth);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [clave, medida.ancho, medida.alto]);

  if (textos.length === 0) return null;

  const repeticiones = anchoUnidad > 0 ? Math.min(40, Math.max(1, Math.ceil(medida.ancho / anchoUnidad))) : 1;
  const pxPorSegundo = Math.max(20, window.innerWidth * VELOCIDAD[velocidad]);
  const duracion = (repeticiones * anchoUnidad) / pxPorSegundo;
  const copias: number[] = [];
  for (let i = 0; i < repeticiones * 2; i++) copias.push(i);

  return (
    <div className="pz-huincha" style={{ fontSize: px(medida.alto * 0.46) }}>
      <div className={`pz-huincha-pista${anchoUnidad > 0 ? ' pz-huincha-corre' : ''}`} style={anchoUnidad > 0 ? { animationDuration: `${duracion.toFixed(2)}s` } : undefined}>
        {copias.map((n) => (
          <span key={n} ref={n === 0 ? unidad : undefined} className="pz-huincha-unidad">
            {textos.map((t, i) => (
              <span key={i} className="pz-huincha-texto">
                {t}
                <i className="pz-huincha-punto">·</i>
              </span>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- hora y logo ----------

function HoraLogo({ ahora, nombre, logoUrl, medida }: { ahora: number; nombre: string; logoUrl: string | null; medida: Medida }) {
  const d = new Date(ahora);
  const hora = d.toLocaleTimeString('es-CL', { timeZone: ZONA_CHILE, hour: '2-digit', minute: '2-digit', hour12: false });
  const fecha = d.toLocaleDateString('es-CL', { timeZone: ZONA_CHILE, weekday: 'long', day: 'numeric', month: 'long' });
  const apaisado = medida.ancho > medida.alto * 2;
  const tam = apaisado ? Math.min(medida.alto * 0.48, medida.ancho * 0.085) : Math.min(medida.alto * 0.2, medida.ancho * 0.24);
  return (
    <div className={`pz-horalogo ${apaisado ? 'pz-horalogo-fila' : 'pz-horalogo-columna'}`} style={{ fontSize: px(tam) }}>
      <div className="pz-horalogo-marca">
        {logoUrl ? <img className="pz-horalogo-logo" src={logoUrl} alt={nombre} /> : <span className="pz-marca pz-horalogo-nombre">{nombre}</span>}
      </div>
      <div className="pz-horalogo-hora">
        <strong>{hora}</strong>
        <small>{fecha}</small>
      </div>
    </div>
  );
}
