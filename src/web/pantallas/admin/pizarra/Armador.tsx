// R-051 — Armador de escenas (encargado+). Lienzo 16:9 en miniatura con una grilla de 16 × 9 casillas
// sobre react-grid-layout v2: sin compactar y sin solapar. A la izquierda la paleta de bloques, al
// centro el lienzo y a la derecha las opciones del bloque elegido. La TV dibuja la misma grilla con CSS.
import { useMemo, useState } from 'react';
import ReactGridLayout, { noCompactor, useContainerWidth, type Compactor, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import './armador.css';
import { Boton, Campo, Insignia } from '../../../components/base.js';
import { useAvisos } from '../../../components/Toast.js';
import {
  ETIQUETA_BLOQUE,
  FUENTES_HUINCHA,
  GRILLA_COLUMNAS,
  GRILLA_FILAS,
  MAX_BLOQUES,
  TIPOS_BLOQUE,
  validarBloques,
  type Bloque,
  type EscenaPizarra,
  type FuenteHuincha,
  type OpcionesBloque,
  type PanelPizarra,
  type TipoBloque,
  type VelocidadHuincha,
} from '../../../tiposPizarra.js';
import { Selecto } from '../util.js';
import { Casilla, CampoImagen, enviar, mensajeDeCodigo, mensajeError, subirImagen } from './comun.js';

/** Sin compactar y sin dejar que un bloque se monte sobre otro: el movimiento que choca se rechaza. */
const SIN_COMPACTAR_NI_SOLAPAR: Compactor = { ...noCompactor, allowOverlap: false, preventCollision: true };

/** Tamaño con que nace cada bloque (ancho × alto en casillas). */
const TAMANO_INICIAL: Record<TipoBloque, [number, number]> = {
  rotacion: [8, 8],
  imagen: [4, 4],
  cronometro: [4, 4],
  calendario: [8, 4],
  info: [4, 4],
  huincha: [16, 1],
  horaLogo: [4, 1],
};

const DESCRIPCION: Record<TipoBloque, string> = {
  rotacion: 'Afiches, información y calendario, uno tras otro',
  imagen: 'Una imagen fija',
  cronometro: 'Logo del juego, ronda y reloj',
  calendario: 'Los próximos días con sus actividades',
  info: 'La información de la tienda',
  huincha: 'Textos que corren de derecha a izquierda',
  horaLogo: 'La hora y el logo de la tienda',
};

const ETIQUETA_FUENTE: Record<FuenteHuincha, string> = {
  avisos: 'Textos de la huincha',
  eventos: 'Próximos eventos del calendario',
  info: 'Información de la tienda',
};

const urlImagen = (id: string) => `/api/v1/pizarra/imagenes/${id}`;

const chocan = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** El primer hueco libre de `w × h` recorriendo el lienzo de arriba abajo y de izquierda a derecha. */
function buscarHueco(bloques: Bloque[], w: number, h: number): { x: number; y: number } | null {
  for (let y = 0; y + h <= GRILLA_FILAS; y++) {
    for (let x = 0; x + w <= GRILLA_COLUMNAS; x++) {
      if (!bloques.some((b) => chocan(b, { x, y, w, h }))) return { x, y };
    }
  }
  return null;
}

function opcionesIniciales(tipo: TipoBloque, bloques: Bloque[]): OpcionesBloque {
  switch (tipo) {
    case 'rotacion':
      return { diapositivas: null };
    case 'imagen':
      return { imagenId: null, ajuste: 'ajustar' };
    case 'cronometro': {
      // El primer puesto que la escena aún no usa.
      const usados = new Set(bloques.filter((b) => b.tipo === 'cronometro').map((b) => b.opciones.puesto ?? 1));
      let puesto = 1;
      while (usados.has(puesto) && puesto < 12) puesto++;
      return { puesto };
    }
    case 'calendario':
      return { dias: 7 };
    case 'info':
      return { diapositivaId: null };
    case 'huincha':
      return { fuentes: ['avisos', 'eventos'], velocidad: 'normal' };
    case 'horaLogo':
      return {};
  }
}

/** Lo que el bloque dice de sí mismo dentro del lienzo. */
function detalleBloque(b: Bloque): string {
  switch (b.tipo) {
    case 'cronometro':
      return `Puesto ${b.opciones.puesto ?? 1}.º`;
    case 'calendario':
      return `${b.opciones.dias ?? 7} días`;
    case 'rotacion':
      return b.opciones.diapositivas ? `${b.opciones.diapositivas.length} elegidas` : 'Todas';
    case 'imagen':
      return b.opciones.imagenId ? '' : 'Sin imagen';
    default:
      return '';
  }
}

interface Props {
  /** La escena que se edita; null = escena nueva. */
  escena: EscenaPizarra | null;
  panel: PanelPizarra;
  alAireId: string | null;
  recargar: () => Promise<void>;
  /** Pone al aire la escena ya guardada. Devuelve si resultó. */
  ponerAlAire: (escenaId: string, nombre: string) => Promise<boolean>;
  /** Avisa a la lista si hay cambios sin guardar (para confirmar al salir). */
  onSucio: (sucio: boolean) => void;
}

export function Armador({ escena, panel, alAireId, recargar, ponerAlAire, onSucio }: Props) {
  const { avisar } = useAvisos();
  const { width, containerRef, mounted } = useContainerWidth();
  const [escenaId, setEscenaId] = useState<string | null>(escena?.id ?? null);
  const [nombre, setNombre] = useState(escena?.nombre ?? '');
  const [bloques, setBloques] = useState<Bloque[]>(escena?.bloques ?? []);
  const [elegidoId, setElegidoId] = useState<string | null>(null);
  const [sucio, setSucio] = useState(escena === null);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [errorNombre, setErrorNombre] = useState('');

  const marcar = (v: boolean) => {
    setSucio(v);
    onSucio(v);
  };
  const cambiarBloques = (nuevos: Bloque[]) => {
    setBloques(nuevos);
    marcar(true);
  };

  const elegido = bloques.find((b) => b.id === elegidoId) ?? null;
  const celda = width / GRILLA_COLUMNAS;
  const layout = useMemo<Layout>(() => bloques.map((b) => ({ i: b.id, x: b.x, y: b.y, w: b.w, h: b.h, minW: 1, minH: 1 })), [bloques]);

  /** react-grid-layout avisa cada cambio de posición o tamaño: se copia a los bloques, acotado al lienzo. */
  const alCambiarLayout = (nuevo: Layout) => {
    let cambio = false;
    const siguientes = bloques.map((b) => {
      const it = nuevo.find((l) => l.i === b.id);
      if (!it) return b;
      const w = Math.min(GRILLA_COLUMNAS, Math.max(1, Math.round(it.w)));
      const h = Math.min(GRILLA_FILAS, Math.max(1, Math.round(it.h)));
      const x = Math.min(GRILLA_COLUMNAS - w, Math.max(0, Math.round(it.x)));
      const y = Math.min(GRILLA_FILAS - h, Math.max(0, Math.round(it.y)));
      if (x === b.x && y === b.y && w === b.w && h === b.h) return b;
      cambio = true;
      return { ...b, x, y, w, h };
    });
    if (cambio) cambiarBloques(siguientes);
  };

  const agregar = (tipo: TipoBloque) => {
    if (bloques.length >= MAX_BLOQUES) {
      avisar({ tono: 'error', titulo: 'No se agregó el bloque.', detalle: `Una escena admite hasta ${MAX_BLOQUES} bloques.` });
      return;
    }
    const [w0, h0] = TAMANO_INICIAL[tipo];
    // Primero su tamaño de partida; si no cabe, más chico.
    const tamanos: [number, number][] = [
      [w0, h0],
      [Math.max(2, Math.ceil(w0 / 2)), Math.max(1, Math.ceil(h0 / 2))],
      [Math.min(2, w0), 1],
      [1, 1],
    ];
    for (const [w, h] of tamanos) {
      const hueco = buscarHueco(bloques, w, h);
      if (!hueco) continue;
      const id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      cambiarBloques([...bloques, { id, tipo, ...hueco, w, h, opciones: opcionesIniciales(tipo, bloques) }]);
      setElegidoId(id);
      return;
    }
    avisar({ tono: 'error', titulo: 'No queda espacio en el lienzo.', detalle: 'Achica o quita un bloque para hacer lugar.' });
  };

  const cambiarOpciones = (id: string, cambios: OpcionesBloque) =>
    cambiarBloques(bloques.map((b) => (b.id === id ? { ...b, opciones: { ...b.opciones, ...cambios } } : b)));

  const quitar = (id: string) => {
    cambiarBloques(bloques.filter((b) => b.id !== id));
    setElegidoId(null);
  };

  /** Valida y guarda. Devuelve el id de la escena guardada, o null si no se pudo. */
  const guardar = async (): Promise<string | null> => {
    const limpio = nombre.trim();
    if (!limpio) {
      setErrorNombre('Ponle un nombre a la escena.');
      return null;
    }
    const validos = validarBloques(bloques);
    if (typeof validos === 'string') {
      avisar({ tono: 'error', titulo: 'La escena no se puede guardar.', detalle: mensajeDeCodigo(validos) });
      return null;
    }
    setGuardando(true);
    try {
      const guardada = escenaId
        ? await enviar<EscenaPizarra>('PATCH', `/pizarra/escenas/${escenaId}`, { nombre: limpio, bloques: validos })
        : await enviar<EscenaPizarra>('POST', '/pizarra/escenas', { nombre: limpio, bloques: validos });
      setEscenaId(guardada.id);
      setNombre(guardada.nombre);
      setBloques(guardada.bloques);
      marcar(false);
      await recargar();
      return guardada.id;
    } catch (e) {
      avisar({ tono: 'error', titulo: 'No se pudo guardar la escena.', detalle: mensajeError(e) });
      return null;
    } finally {
      setGuardando(false);
    }
  };

  const soloGuardar = async () => {
    const id = await guardar();
    if (id) avisar({ tono: 'ok', titulo: 'Escena guardada.', detalle: id === alAireId ? 'Está al aire: la TV la toma en unos segundos.' : undefined });
  };

  const guardarYPoner = async () => {
    const id = sucio || !escenaId ? await guardar() : escenaId;
    if (id) await ponerAlAire(id, nombre.trim());
  };

  const subirAlBloque = async (id: string, archivo: File) => {
    setSubiendo(true);
    try {
      const img = await subirImagen(archivo, 'afiche');
      cambiarOpciones(id, { imagenId: img.id });
    } catch (e) {
      avisar({ tono: 'error', titulo: 'No se pudo subir la imagen.', detalle: mensajeError(e) });
    } finally {
      setSubiendo(false);
    }
  };

  const estaAlAire = escenaId !== null && escenaId === alAireId;
  const infos = panel.diapositivas.filter((d) => d.tipo === 'info');
  const visibles = panel.cronometros.filter((c) => c.visible);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-[220px] max-w-[420px] flex-1">
          <Campo
            etiqueta="Nombre de la escena"
            value={nombre}
            maxLength={60}
            error={errorNombre}
            onChange={(e) => {
              setNombre(e.target.value);
              setErrorNombre('');
              marcar(true);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {estaAlAire ? <Insignia tono="ok">Al aire</Insignia> : null}
          {sucio ? <Insignia tono="alerta">Cambios sin guardar</Insignia> : null}
          <Boton ajustado cargando={guardando} deshabilitado={!sucio} onClick={() => void soloGuardar()}>
            Guardar
          </Boton>
          <Boton ajustado variante="principal" deshabilitado={guardando || (estaAlAire && !sucio)} onClick={() => void guardarYPoner()}>
            {sucio ? 'Guardar y poner al aire' : 'Poner al aire'}
          </Boton>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[220px_minmax(0,1fr)_300px]">
        {/* Paleta */}
        <section aria-label="Bloques" className="rounded-tarjeta bg-bg p-3 shadow-tarjeta">
          <h3 className="mb-2 text-rot font-semibold uppercase tracking-[.06em] text-lab3">Bloques</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-1">
            {TIPOS_BLOQUE.map((tipo) => (
              <button
                key={tipo}
                type="button"
                onClick={() => agregar(tipo)}
                className="flex min-h-tactil flex-col items-start justify-center rounded-campo border border-sep bg-bg3 px-3 py-2 text-left hover:bg-ac-suave"
              >
                <span className="text-cuerpo font-semibold text-lab">+ {ETIQUETA_BLOQUE[tipo]}</span>
                <span className="text-chico text-lab3">{DESCRIPCION[tipo]}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Lienzo */}
        <section aria-label="Lienzo" className="rounded-tarjeta bg-bg p-3 shadow-tarjeta">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-rot font-semibold uppercase tracking-[.06em] text-lab3">Lienzo 16:9 · {GRILLA_COLUMNAS} × {GRILLA_FILAS} casillas</h3>
            <span className="text-chico text-lab3">Arrastra para mover; estira desde la esquina.</span>
          </div>
          <div className="overflow-hidden rounded border border-sep">
            <div
              ref={containerRef}
              className="armador-pizarra relative w-full select-none bg-bg2"
              style={{
                height: mounted ? celda * GRILLA_FILAS : undefined,
                aspectRatio: mounted ? undefined : '16 / 9',
                backgroundImage: 'linear-gradient(to right, var(--sep) 1px, transparent 1px), linear-gradient(to bottom, var(--sep) 1px, transparent 1px)',
                backgroundSize: mounted ? `${celda}px ${celda}px` : undefined,
              }}
            >
              {mounted ? (
                <ReactGridLayout
                  width={width}
                  layout={layout}
                  gridConfig={{ cols: GRILLA_COLUMNAS, rowHeight: celda, margin: [0, 0], containerPadding: [0, 0], maxRows: GRILLA_FILAS }}
                  dragConfig={{ enabled: true, bounded: true, enableUserSelectHack: false }}
                  resizeConfig={{ enabled: true, handles: ['se'], enableUserSelectHack: false }}
                  compactor={SIN_COMPACTAR_NI_SOLAPAR}
                  autoSize={false}
                  style={{ height: celda * GRILLA_FILAS }}
                  onLayoutChange={alCambiarLayout}
                  onDragStart={(_l, _viejo, nuevo) => nuevo && setElegidoId(nuevo.i)}
                  onResizeStart={(_l, _viejo, nuevo) => nuevo && setElegidoId(nuevo.i)}
                >
                  {bloques.map((b) => {
                    const activo = b.id === elegidoId;
                    return (
                      <div key={b.id}>
                        <div
                          onPointerDown={() => setElegidoId(b.id)}
                          className={`absolute inset-[2px] flex flex-col items-center justify-center overflow-hidden rounded-menor border-2 px-1 text-center ${
                            activo ? 'border-ac bg-ac-suave' : 'border-sep bg-bg3'
                          }`}
                        >
                          {b.tipo === 'imagen' && b.opciones.imagenId ? (
                            <img
                              src={urlImagen(b.opciones.imagenId)}
                              alt=""
                              draggable={false}
                              className={`absolute inset-0 h-full w-full opacity-60 ${b.opciones.ajuste === 'llenar' ? 'object-cover' : 'object-contain'}`}
                            />
                          ) : null}
                          <span className="relative max-w-full truncate text-chico font-semibold text-lab">{ETIQUETA_BLOQUE[b.tipo]}</span>
                          {b.h > 1 && detalleBloque(b) ? <span className="relative max-w-full truncate text-rot text-lab2">{detalleBloque(b)}</span> : null}
                        </div>
                      </div>
                    );
                  })}
                </ReactGridLayout>
              ) : null}
            </div>
          </div>
          {bloques.length === 0 ? <p className="mt-2 text-chico text-lab3">El lienzo está vacío. Agrega bloques desde la paleta.</p> : null}
        </section>

        {/* Opciones del bloque elegido */}
        <section aria-label="Opciones del bloque" className="rounded-tarjeta bg-bg p-3 shadow-tarjeta">
          <h3 className="mb-2 text-rot font-semibold uppercase tracking-[.06em] text-lab3">Opciones</h3>
          {!elegido ? (
            <p className="text-chico text-lab3">Toca un bloque del lienzo para ver sus opciones.</p>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col">
                <span className="font-semibold text-lab">{ETIQUETA_BLOQUE[elegido.tipo]}</span>
                <span className="text-chico text-lab3">
                  Columna {elegido.x + 1}, fila {elegido.y + 1} · {elegido.w} × {elegido.h} casillas
                </span>
              </div>

              {elegido.tipo === 'rotacion' ? (
                <>
                  <Selecto
                    etiqueta="Qué diapositivas entran"
                    valor={elegido.opciones.diapositivas ? 'elegidas' : 'todas'}
                    onValor={(v) => cambiarOpciones(elegido.id, { diapositivas: v === 'todas' ? null : [] })}
                    opciones={[
                      { valor: 'todas', etiqueta: 'Todas, con los afiches automáticos' },
                      { valor: 'elegidas', etiqueta: 'Solo las que elija' },
                    ]}
                  />
                  {elegido.opciones.diapositivas ? (
                    panel.diapositivas.length === 0 ? (
                      <p className="text-chico text-lab3">Aún no hay diapositivas. Créalas en la pestaña Pantallas.</p>
                    ) : (
                      <div className="flex max-h-[280px] flex-col overflow-y-auto rounded border border-sep px-3">
                        {panel.diapositivas.map((d) => {
                          const lista = elegido.opciones.diapositivas ?? [];
                          return (
                            <Casilla
                              key={d.id}
                              marcada={lista.includes(d.id)}
                              onCambio={(v) => cambiarOpciones(elegido.id, { diapositivas: v ? [...lista, d.id] : lista.filter((x) => x !== d.id) })}
                              ayuda={`${d.tipo === 'afiche' ? 'Afiche' : d.tipo === 'info' ? 'Información' : 'Calendario'}${d.activa ? '' : ' · apagada'}`}
                            >
                              {d.titulo}
                            </Casilla>
                          );
                        })}
                      </div>
                    )
                  ) : null}
                </>
              ) : null}

              {elegido.tipo === 'imagen' ? (
                <>
                  <CampoImagen
                    etiqueta="Imagen"
                    urlActual={elegido.opciones.imagenId ? urlImagen(elegido.opciones.imagenId) : null}
                    archivo={null}
                    ocupado={subiendo}
                    onArchivo={(f) => void subirAlBloque(elegido.id, f)}
                    onQuitar={() => cambiarOpciones(elegido.id, { imagenId: null })}
                    ayuda="Se achica a 1920 px antes de subir."
                  />
                  <Selecto
                    etiqueta="Cómo se acomoda"
                    valor={elegido.opciones.ajuste ?? 'ajustar'}
                    onValor={(v) => cambiarOpciones(elegido.id, { ajuste: v === 'llenar' ? 'llenar' : 'ajustar' })}
                    opciones={[
                      { valor: 'ajustar', etiqueta: 'Ajustar: se ve entera' },
                      { valor: 'llenar', etiqueta: 'Llenar: cubre el bloque y recorta' },
                    ]}
                  />
                </>
              ) : null}

              {elegido.tipo === 'cronometro' ? (
                <>
                  <Selecto
                    etiqueta="Puesto"
                    valor={String(elegido.opciones.puesto ?? 1)}
                    onValor={(v) => cambiarOpciones(elegido.id, { puesto: Number(v) })}
                    opciones={Array.from({ length: 12 }, (_, i) => ({ valor: String(i + 1), etiqueta: `${i + 1}.º cronómetro visible` }))}
                  />
                  <p className="text-chico text-lab3">
                    {(() => {
                      const c = visibles[(elegido.opciones.puesto ?? 1) - 1];
                      return c ? `Ahora mostraría «${c.titulo}» de ${c.juegoNombre}.` : 'Ahora no hay cronómetro en ese puesto: el bloque queda vacío.';
                    })()}
                  </p>
                </>
              ) : null}

              {elegido.tipo === 'calendario' ? (
                <Selecto
                  etiqueta="Cuántos días"
                  valor={String(elegido.opciones.dias ?? 7)}
                  onValor={(v) => cambiarOpciones(elegido.id, { dias: Number(v) })}
                  opciones={Array.from({ length: 14 }, (_, i) => ({ valor: String(i + 1), etiqueta: i === 0 ? 'Solo hoy' : `${i + 1} días` }))}
                />
              ) : null}

              {elegido.tipo === 'info' ? (
                <>
                  <Selecto
                    etiqueta="Qué información"
                    valor={elegido.opciones.diapositivaId ?? ''}
                    onValor={(v) => cambiarOpciones(elegido.id, { diapositivaId: v || null })}
                    vacia="La primera vigente"
                    opciones={infos.map((d) => ({ valor: d.id, etiqueta: d.titulo }))}
                  />
                  {infos.length === 0 ? <p className="text-chico text-lab3">Aún no hay diapositivas de información. Créalas en la pestaña Pantallas.</p> : null}
                </>
              ) : null}

              {elegido.tipo === 'huincha' ? (
                <>
                  <div>
                    <span className="mb-1 block text-chico text-lab2">Qué muestra</span>
                    {FUENTES_HUINCHA.map((f) => {
                      const fuentes = elegido.opciones.fuentes ?? ['avisos'];
                      const marcada = fuentes.includes(f);
                      return (
                        <Casilla
                          key={f}
                          marcada={marcada}
                          // Al menos una fuente: la última marcada no se puede quitar.
                          deshabilitada={marcada && fuentes.length === 1}
                          onCambio={(v) => cambiarOpciones(elegido.id, { fuentes: FUENTES_HUINCHA.filter((x) => (x === f ? v : fuentes.includes(x))) })}
                        >
                          {ETIQUETA_FUENTE[f]}
                        </Casilla>
                      );
                    })}
                  </div>
                  <Selecto
                    etiqueta="Velocidad"
                    valor={elegido.opciones.velocidad ?? 'normal'}
                    onValor={(v) => cambiarOpciones(elegido.id, { velocidad: v as VelocidadHuincha })}
                    opciones={[
                      { valor: 'lenta', etiqueta: 'Lenta' },
                      { valor: 'normal', etiqueta: 'Normal' },
                      { valor: 'rapida', etiqueta: 'Rápida' },
                    ]}
                  />
                </>
              ) : null}

              {elegido.tipo === 'horaLogo' ? <p className="text-chico text-lab3">Este bloque no tiene opciones: solo posición y tamaño. El logo se sube en Ajustes.</p> : null}

              <div className="border-t border-sep pt-3">
                <Boton ajustado variante="peligro" onClick={() => quitar(elegido.id)}>
                  Quitar bloque
                </Boton>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
