// R-051 — Pantalla de la TV (/pizarra, docs/15 §6). Pública: no inicia sesión ni lleva la barra.
// Consulta /pizarra/estado cada 4 s (Hostinger no admite WebSockets entrantes) y rota las
// diapositivas en el navegador. Los cronómetros se calculan con `terminaEn` y la hora del
// servidor, así que corren fluidos entre consultas y aguantan cortes cortos de red.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../pizarra.css';

interface ItemCalendario {
  hora: string;
  titulo: string;
  juego: string | null;
  origen: 'tienda' | 'web';
  detalle: string | null;
}
interface DiaCalendario {
  fecha: string;
  diaSemana: number;
  items: ItemCalendario[];
}
type Diapositiva =
  | { id: string; tipo: 'afiche' | 'info'; titulo: string; texto: string | null; imagenUrl: string | null; duracionSeg: number }
  | { id: string; tipo: 'calendario'; titulo: string; duracionSeg: number; dias: DiaCalendario[] };

export interface CronometroTv {
  id: string;
  juego: string;
  titulo: string;
  duracionSeg: number;
  estado: 'detenido' | 'corriendo' | 'pausado';
  terminaEn: number | null;
  restanteSeg: number;
  color: string;
}

interface Estado {
  ahora: number;
  hoy: string;
  ajustes: { nombreTienda: string; pie: string; modoCronometros: 'lateral' | 'completa' };
  diapositivas: Diapositiva[];
  cronometros: CronometroTv[];
}

const CONSULTA_MS = 4000;
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function restanteDe(c: CronometroTv, ahoraServidor: number): number {
  return c.estado === 'corriendo' && c.terminaEn !== null ? Math.ceil((c.terminaEn - ahoraServidor) / 1000) : c.restanteSeg;
}

export function reloj(seg: number): string {
  const signo = seg < 0 ? '−' : '';
  const s = Math.abs(seg);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${signo}${h > 0 ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(r).padStart(2, '0')}`;
}

/** Hora del servidor que avanza cada 250 ms en el navegador. */
function useAhoraServidor(desfase: number) {
  const [ahora, setAhora] = useState(() => Date.now() + desfase);
  useEffect(() => {
    setAhora(Date.now() + desfase);
    const t = window.setInterval(() => setAhora(Date.now() + desfase), 250);
    return () => window.clearInterval(t);
  }, [desfase]);
  return ahora;
}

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

export function Pizarra() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [desfase, setDesfase] = useState(0);
  const [sinConexion, setSinConexion] = useState(false);
  const [indice, setIndice] = useState(0);
  const [sonido, setSonido] = useState<AudioContext | null>(null);
  const [cursorOculto, setCursorOculto] = useState(false);
  const ahora = useAhoraServidor(desfase);

  // Consulta periódica.
  useEffect(() => {
    let vivo = true;
    const consultar = async () => {
      try {
        const r = await fetch('/api/v1/pizarra/estado', { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const datos = (await r.json()) as Estado;
        if (!vivo) return;
        setEstado(datos);
        setDesfase(datos.ahora - Date.now());
        setSinConexion(false);
      } catch {
        if (vivo) setSinConexion(true);
      }
    };
    void consultar();
    const t = window.setInterval(() => void consultar(), CONSULTA_MS);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, []);

  // Rotación: cada diapositiva dura lo suyo; si la lista cambia, se sigue por la misma posición.
  const diapositivas = useMemo(() => estado?.diapositivas ?? [], [estado]);
  const actual = diapositivas.length > 0 ? diapositivas[indice % diapositivas.length] : undefined;
  useEffect(() => {
    if (!actual) return;
    const t = window.setTimeout(() => setIndice((i) => (i + 1) % Math.max(1, diapositivas.length)), actual.duracionSeg * 1000);
    return () => window.clearTimeout(t);
  }, [actual, diapositivas.length]);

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
    const alVolver = () => document.visibilityState === 'visible' && void pedir();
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

  // Pitido al cruzar el cero.
  const yaSonaron = useRef(new Set<string>());
  useEffect(() => {
    for (const c of estado?.cronometros ?? []) {
      const r = restanteDe(c, ahora);
      if (c.estado === 'corriendo' && r <= 0 && r > -3 && !yaSonaron.current.has(c.id + c.terminaEn)) {
        yaSonaron.current.add(c.id + c.terminaEn);
        if (sonido) pitar(sonido);
      }
    }
  }, [ahora, estado, sonido]);

  const pantallaCompleta = useCallback(() => {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  const activarSonido = (e: React.MouseEvent) => {
    e.stopPropagation();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    void ctx.resume();
    pitar(ctx);
    setSonido(ctx);
  };

  if (!estado) {
    return (
      <div className="pz-raiz pz-cargando">
        <span className="pz-marca">OnPlay Games</span>
        <span>{sinConexion ? 'Sin conexión con Core. Reintentando…' : 'Cargando la pizarra…'}</span>
      </div>
    );
  }

  const cronos = estado.cronometros;
  const modo = cronos.length === 0 ? 'sin' : estado.ajustes.modoCronometros;
  const fechaHoy = new Date(ahora);

  return (
    <div className={`pz-raiz pz-modo-${modo} ${cursorOculto ? 'pz-sin-cursor' : ''}`} onClick={pantallaCompleta}>
      <header className="pz-cabecera">
        <span className="pz-marca">{estado.ajustes.nombreTienda}</span>
        <span className="pz-titulo-diapo">{modo === 'completa' ? 'Torneo en curso' : actual?.titulo ?? ''}</span>
        <span className="pz-hora">
          <strong>{fechaHoy.toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false })}</strong>
          <small>{fechaHoy.toLocaleDateString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long' })}</small>
        </span>
      </header>

      <main className="pz-cuerpo">
        {modo !== 'completa' ? (
          <section className="pz-escena">
            {actual ? <VistaDiapositiva key={actual.id} d={actual} hoy={estado.hoy} /> : <SinDiapositivas nombre={estado.ajustes.nombreTienda} />}
          </section>
        ) : null}
        {modo !== 'sin' ? (
          <aside className={`pz-cronos pz-cronos-${Math.min(cronos.length, 6)}`}>
            {cronos.map((c) => (
              <TarjetaCrono key={c.id} c={c} ahora={ahora} />
            ))}
          </aside>
        ) : null}
      </main>

      <footer className="pz-pie">
        <span>{estado.ajustes.pie}</span>
        {modo !== 'completa' && diapositivas.length > 1 ? (
          <span className="pz-puntos">
            {diapositivas.map((d, i) => (
              <i key={d.id} className={i === indice % diapositivas.length ? 'pz-punto-activo' : ''} />
            ))}
          </span>
        ) : null}
        <span className="pz-estado">
          {sinConexion ? <em className="pz-sin-red">● sin conexión</em> : null}
          {!sonido && cronos.length > 0 ? (
            <button type="button" className="pz-boton-sonido" onClick={activarSonido}>
              Activar sonido
            </button>
          ) : null}
        </span>
      </footer>
    </div>
  );
}

function SinDiapositivas({ nombre }: { nombre: string }) {
  return (
    <div className="pz-vacia">
      <span className="pz-marca pz-marca-grande">{nombre}</span>
      <span>Agrega afiches, información o el calendario desde Core → Pizarra.</span>
    </div>
  );
}

function VistaDiapositiva({ d, hoy }: { d: Diapositiva; hoy: string }) {
  if (d.tipo === 'calendario') return <Calendario dias={d.dias} hoy={hoy} />;
  if (d.tipo === 'afiche' && d.imagenUrl) {
    return (
      <div className="pz-afiche pz-entrar">
        <div className="pz-afiche-fondo" style={{ backgroundImage: `url("${d.imagenUrl}")` }} />
        <img src={d.imagenUrl} alt={d.titulo} />
      </div>
    );
  }
  // Info: «Etiqueta: valor» se dibuja con la etiqueta resaltada.
  const lineas = (('texto' in d ? d.texto : null) ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <div className="pz-info pz-entrar">
      {'imagenUrl' in d && d.imagenUrl ? <img className="pz-info-imagen" src={d.imagenUrl} alt="" /> : null}
      <div className="pz-info-texto">
        <h2>{d.titulo}</h2>
        <ul>
          {lineas.map((l, i) => {
            const dos = l.indexOf(':');
            return dos > 0 && dos < 30 ? (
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
    </div>
  );
}

function Calendario({ dias, hoy }: { dias: DiaCalendario[]; hoy: string }) {
  return (
    <div className={`pz-calendario pz-entrar pz-dias-${dias.length}`}>
      {dias.map((d) => {
        const [, m, dd] = d.fecha.split('-').map(Number) as [number, number, number];
        return (
          <div key={d.fecha} className={`pz-dia ${d.fecha === hoy ? 'pz-dia-hoy' : ''} ${d.items.length === 0 ? 'pz-dia-libre' : ''}`}>
            <div className="pz-dia-cabeza">
              <span>{d.fecha === hoy ? 'Hoy' : DIAS[d.diaSemana]}</span>
              <small>
                {dd} {MESES[m - 1]?.slice(0, 3)}
              </small>
            </div>
            <div className="pz-dia-items">
              {d.items.length === 0 ? <span className="pz-dia-nada">Juego libre</span> : null}
              {d.items.map((it, i) => (
                <div key={i} className={`pz-item pz-item-${it.origen}`}>
                  <span className="pz-item-hora">{it.hora}</span>
                  <span className="pz-item-titulo">{it.titulo}</span>
                  {it.juego || it.detalle ? (
                    <span className="pz-item-juego">{[it.juego, it.detalle].filter(Boolean).join(' · ')}</span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TarjetaCrono({ c, ahora }: { c: CronometroTv; ahora: number }) {
  const r = restanteDe(c, ahora);
  const fase = c.estado === 'detenido' ? 'espera' : r <= 0 ? 'fin' : r <= 300 ? 'final' : 'normal';
  const avance = Math.min(1, Math.max(0, r / Math.max(1, c.duracionSeg)));
  return (
    <div className={`pz-crono pz-crono-${fase} ${c.estado === 'pausado' ? 'pz-crono-pausa' : ''}`} style={{ ['--pz-color' as string]: c.color }}>
      <div className="pz-crono-cabeza">
        <span className="pz-crono-juego">{c.juego}</span>
        <span className="pz-crono-titulo">{c.titulo}</span>
      </div>
      <div className="pz-crono-reloj">{reloj(c.estado === 'detenido' ? c.duracionSeg : r)}</div>
      <div className="pz-crono-pie">
        {c.estado === 'pausado' ? 'En pausa' : c.estado === 'detenido' ? 'Por comenzar' : r <= 0 ? '¡Tiempo! Terminen el turno' : r <= 300 ? 'Últimos minutos' : '\u00a0'}
      </div>
      <div className="pz-crono-barra">
        <i style={{ width: `${(c.estado === 'detenido' ? 1 : avance) * 100}%` }} />
      </div>
    </div>
  );
}
