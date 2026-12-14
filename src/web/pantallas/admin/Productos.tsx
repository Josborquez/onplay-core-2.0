// V5 — Productos (05-SDD §7, ajustado por R-009; rediseño v2, R-047): lista o grilla paginadas por
// número de página, 50 por página, con total (§14 H5 resuelto en la API). NUNCA se carga el catálogo
// completo. Sin filtro por canal (§14 H4). Anatomía v2: encabezado con subtítulo y conmutador de
// vista, filtros fluidos, `Tabla` con resumen, menú «⋯» por fila (Ver ficha / Cambiar el precio) y
// paginación en el pie. En lista la ficha (imagen, datos, atributos, stock por ubicación, kardex y
// canales) se despliega bajo la fila; en grilla se abre en un diálogo. El precio se cambia con
// confirmación «actual → nuevo» y el resultado llega como aviso al pie.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ErrorApi } from '../../api.js';
import { categorias } from '../../catalogo.js';
import { useEnLinea } from '../../tema.js';
import { ETIQUETA_TIPO, type ProductoAdmin, type TipoProducto } from '../../tipos.js';
import { clp, fecha } from '../../utils/formato.js';
import { Boton, CampoMonto, Cargando, Dialogo, Insignia, PieDialogo, Segmentado, Vacio, type Vista } from '../../components/base.js';
import { DialogoEditarStock } from '../../components/DialogoEditarStock.js';
import { Icono } from '../../components/iconos.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { aplanarCategorias, CampoBuscar, Encabezado, Filtro, Filtros, Paginacion, Selecto, type OpcionCategoria } from './util.js';

interface CanalProducto {
  canalId: string;
  externoId: number | null;
  externoSku: string | null;
  publicado: boolean;
  precioCanal: number | null;
  sincronizadoEn: string | null;
}

interface DetalleProducto extends ProductoAdmin {
  atributos: Record<string, string> | null;
  categoria: { id: string; nombre: string } | null;
  canales: CanalProducto[];
  creadoEn: string;
}

interface RespuestaProductos {
  productos: ProductoAdmin[];
  total: number;
  pagina: number;
  porPagina: number;
}

const POR_PAGINA = 50;
const CLAVE_VISTA = 'onplay.productos-vista';

/** Nombre legible de los valores de `juego` (string libre en el dominio). */
const ETIQUETA_JUEGO: Record<string, string> = {
  magic: 'Magic',
  pokemon: 'Pokémon',
  one_piece: 'One Piece',
  star_wars: 'Star Wars',
  flesh_and_blood: 'Flesh and Blood',
  riftbound: 'Riftbound',
};

const OPCIONES_TIPO = (Object.keys(ETIQUETA_TIPO) as TipoProducto[]).map((t) => ({
  valor: t,
  etiqueta: ETIQUETA_TIPO[t],
}));

/** Etiquetas en castellano de las claves conocidas de `atributos` (02-SDD §4.2 + R-003). */
const ETIQUETA_ATRIBUTO: Record<string, string> = {
  variante: 'Variante',
  padreExternoId: 'Producto padre en el canal',
  set_code: 'Set',
  set_full_code: 'Set (código completo)',
  rarity: 'Rareza',
  rarity_code: 'Rareza (código)',
  is_foil: 'Foil',
  is_alt_art: 'Arte alternativo',
  color: 'Color',
  card_type: 'Tipo de carta',
  condicion: 'Condición',
  idioma: 'Idioma',
  scryfall_id: 'Scryfall',
  formato: 'Formato',
  sabor: 'Sabor',
};

type FiltroActividad = 'todos' | 'activos' | 'inactivos';

function vistaGuardada(): Vista {
  try {
    return localStorage.getItem(CLAVE_VISTA) === 'grilla' ? 'grilla' : 'lista';
  } catch {
    return 'lista';
  }
}

/* ---------- piezas visuales ---------- */

function Imagen({ src, alt, clase }: { src: string | null; alt: string; clase: string }) {
  const [rota, setRota] = useState(false);
  useEffect(() => setRota(false), [src]);
  if (!src || rota) {
    return (
      <div aria-hidden="true" className={`flex items-center justify-center bg-bg2 text-lab3 ${clase}`}>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setRota(true)} className={`bg-bg2 object-cover ${clase}`} />;
}

function TextoStock({ p }: { p: ProductoAdmin }) {
  // E2 §6.2: total con insignia de estado; el espejo del canal se etiqueta «en la web» (RI3).
  if (!p.controlaStock || p.stockTotal == null) {
    return (
      <span className="text-lab3" title="No controla stock (P4). Se enciende con un recuento (M5).">
        No controla
      </span>
    );
  }
  const tono = p.estadoStock === 'negativo' || p.estadoStock === 'quiebre' ? 'text-peligro' : p.estadoStock === 'bajo' ? 'text-alerta' : 'text-lab';
  const etiqueta = { negativo: 'negativo', quiebre: 'sin stock', bajo: 'bajo', ok: '', sin_control: '' }[p.estadoStock];
  return (
    <span className={`num ${tono}`} title={p.stockMinimo > 0 ? `Mínimo ${p.stockMinimo}` : undefined}>
      {p.stockTotal}
      {etiqueta ? ` · ${etiqueta}` : ''}
      {p.stockCanalMin != null && p.stockCanalMin <= 0 ? ' · agotado en la web' : p.stockCanalMin === 1 ? ' · último en la web' : ''}
    </span>
  );
}

interface StockDetalle {
  ubicaciones: { id: string; codigo: string; nombre: string; esVenta: boolean; cantidad: number }[];
  canales: { canalId: string; publicado: boolean; stockCanal: number | null; manejaStockCanal: boolean | null; stockCanalEn: string | null }[];
}

interface MovimientoKardex {
  id: string;
  cantidad: number;
  motivo: string;
  referenciaTipo: string | null;
  nota: string | null;
  creadoEn: string;
  ubicacion: { codigo: string; nombre: string };
  usuario: { nombre: string };
}

const ETIQUETA_MOTIVO: Record<string, string> = {
  recuento_inicial: 'Recuento inicial',
  compra: 'Ingreso',
  venta: 'Venta',
  venta_online: 'Venta online',
  ajuste: 'Ajuste',
  merma: 'Merma',
  devolucion: 'Devolución',
  traslado: 'Traslado',
};

/** Kardex (C10): movimientos del producto, más nuevos primero, con saldo corriente por ubicación. */
function Kardex({ productoId }: { productoId: string }) {
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<{ movimientos: MovimientoKardex[]; total: number } | null>(null);
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    api<{ movimientos: MovimientoKardex[]; total: number }>(`/productos/${productoId}/movimientos?limit=100`)
      .then((r) => {
        if (vivo) setDatos(r);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [abierto, productoId]);
  useEffect(() => {
    setAbierto(false);
    setDatos(null);
  }, [productoId]);
  return (
    <div className="mt-1">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex min-h-tactil items-center gap-2 text-chico text-lab2">
        <Icono nombre={abierto ? 'chevronAbajo' : 'chevronDerecha'} tamano={16} clase="text-lab3" />
        {abierto ? 'Ocultar movimientos' : 'Ver movimientos'}
      </button>
      {abierto ? (
        !datos ? (
          <Cargando texto="Cargando movimientos…" />
        ) : datos.movimientos.length === 0 ? (
          <p className="text-chico text-lab3">Sin movimientos todavía.</p>
        ) : (
          <ul className="max-h-[240px] divide-y divide-sep overflow-y-auto rounded-campo border border-sep bg-bg">
            {datos.movimientos.map((m) => (
              <li key={m.id} className="flex items-center gap-2 px-2 py-1 text-chico">
                <span className="w-[88px] shrink-0 text-lab3">{fecha(m.creadoEn)}</span>
                <span className="min-w-0 flex-1 truncate text-lab">
                  {ETIQUETA_MOTIVO[m.motivo] ?? m.motivo} · {m.ubicacion.nombre}
                  {m.nota ? ` · ${m.nota}` : ''}
                </span>
                <span className="shrink-0 text-lab3">{m.usuario.nombre}</span>
                <span className={`num w-[48px] shrink-0 text-right font-semibold ${m.cantidad < 0 ? 'text-peligro' : 'text-ok'}`}>
                  {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}
                </span>
              </li>
            ))}
            {datos.total > datos.movimientos.length ? (
              <li className="px-2 py-1 text-chico text-lab3">Se muestran {datos.movimientos.length} de {datos.total}.</li>
            ) : null}
          </ul>
        )
      ) : null}
    </div>
  );
}

/** Desglose por ubicación y espejo del canal (E2 §6.2, §6.8), solo si controla stock. */
function DesgloseStock({ productoId, controlaStock }: { productoId: string; controlaStock: boolean }) {
  const [d, setD] = useState<StockDetalle | null>(null);
  useEffect(() => {
    setD(null);
    let vivo = true;
    api<StockDetalle>(`/productos/${productoId}/stock`)
      .then((r) => {
        if (vivo) setD(r);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [productoId]);
  if (!d) return null;
  const conEspejo = d.canales.filter((c) => c.manejaStockCanal && c.stockCanal !== null);
  return (
    <>
      {controlaStock ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {d.ubicaciones.map((u) => (
            <span key={u.id} className="rounded border border-sep bg-bg2 px-2 py-1 text-chico text-lab">
              {u.nombre}
              {u.esVenta ? ' (venta)' : ''}: <span className={`num font-semibold ${u.cantidad < 0 ? 'text-peligro' : ''}`}>{u.cantidad}</span>
            </span>
          ))}
        </div>
      ) : null}
      {conEspejo.length > 0 ? (
        <p className="mt-2 text-chico text-lab3">
          En la web:{' '}
          {conEspejo.map((c) => `${c.canalId} ${c.stockCanal}${c.stockCanalEn ? ` (${fecha(c.stockCanalEn)})` : ''}`).join(' · ')}
          . Solo lectura: no se suma al stock propio.
        </p>
      ) : null}
      {controlaStock ? <Kardex productoId={productoId} /> : null}
    </>
  );
}

function Insignias({ p }: { p: ProductoAdmin }) {
  return (
    <>
      {p.posibleDuplicado ? <Insignia tono="alerta">Posible duplicado</Insignia> : null}
      {!p.activo ? <Insignia>Inactivo</Insignia> : null}
    </>
  );
}

function TarjetaProducto({ producto: p, onAbrir }: { producto: ProductoAdmin; onAbrir: (p: ProductoAdmin) => void }) {
  return (
    <button
      type="button"
      onClick={() => onAbrir(p)}
      aria-label={`Ver ficha de ${p.nombre}`}
      className="flex flex-col overflow-hidden rounded-tarjeta border border-sep bg-bg text-left transition-all active:scale-[0.98]"
    >
      <Imagen src={p.imagenUrl} alt="" clase="aspect-square w-full border-b border-sep" />
      <span className="flex flex-1 flex-col gap-1 p-2">
        <span className={`text-cuerpo font-medium leading-tight line-clamp-2 ${p.activo ? 'text-lab' : 'text-lab3'}`}>{p.nombre}</span>
        <span className="font-mono text-chico text-lab3">{p.sku}</span>
        <span className="mt-auto flex flex-wrap items-center justify-between gap-1">
          <span className="num font-semibold text-cuerpo text-lab">{clp(p.precioVenta)}</span>
          <span className="flex flex-wrap gap-1">
            <Insignias p={p} />
          </span>
        </span>
      </span>
    </button>
  );
}

/* ---------- ficha del producto (bajo la fila en lista, en diálogo en grilla) ---------- */

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-sep py-1 last:border-b-0">
      <dt className="shrink-0 text-chico text-lab3">{etiqueta}</dt>
      <dd className="min-w-0 text-right text-chico text-lab">{children}</dd>
    </div>
  );
}

function FichaProducto({
  producto,
  categoriaNombre,
  onCambiarPrecio,
  onEditarStock,
}: {
  producto: ProductoAdmin;
  categoriaNombre: (id: string | null) => string;
  onCambiarPrecio: (p: ProductoAdmin) => void;
  onEditarStock: (p: ProductoAdmin) => void;
}) {
  const [detalle, setDetalle] = useState<DetalleProducto | null>(null);
  const [fallo, setFallo] = useState(false);
  const productoId = producto.id;

  useEffect(() => {
    setDetalle(null);
    setFallo(false);
    let vivo = true;
    api<DetalleProducto>(`/productos/${productoId}`)
      .then((d) => {
        if (vivo) setDetalle(d);
      })
      .catch(() => {
        if (vivo) setFallo(true);
      });
    return () => {
      vivo = false;
    };
  }, [productoId]);

  // El precio manda desde la lista: tras un cambio se ve el nuevo sin volver a pedir la ficha.
  // Lo mismo el stock (R-050): tras editarlo, la lista recargada trae la cantidad nueva.
  const p: ProductoAdmin = detalle
    ? {
        ...detalle,
        precioVenta: producto.precioVenta,
        controlaStock: producto.controlaStock,
        stockTotal: producto.stockTotal,
        stockVenta: producto.stockVenta,
        stockCanalMin: producto.stockCanalMin,
        estadoStock: producto.estadoStock,
      }
    : producto;
  const atributos = Object.entries(detalle?.atributos ?? {});

  return (
    <div className="flex flex-col gap-4 sm:flex-row">
      <Imagen src={p.imagenUrl} alt={p.nombre} clase="aspect-square w-full shrink-0 rounded-tarjeta border border-sep sm:w-[240px]" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-cuerpo font-semibold text-lab">{p.nombre}</h2>
          <Insignias p={p} />
        </div>
        <p className="mt-1 font-mono text-chico text-lab3">{p.sku}</p>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-campo border border-sep bg-bg px-3 py-2">
          <span className="text-chico text-lab2">Precio de venta</span>
          <span className="flex items-center gap-3">
            <span className="num text-tit text-lab">{clp(p.precioVenta)}</span>
            <Boton ajustado onClick={() => onCambiarPrecio(p)}>
              Cambiar
            </Boton>
          </span>
        </div>

        <dl className="mt-3">
          <Dato etiqueta="Tipo">{ETIQUETA_TIPO[p.tipo]}</Dato>
          {p.juego ? <Dato etiqueta="Juego">{p.juego}</Dato> : null}
          <Dato etiqueta="Categoría">{detalle?.categoria?.nombre ?? categoriaNombre(p.categoriaId)}</Dato>
          <Dato etiqueta="Stock">
            <span className="flex flex-wrap items-center gap-3">
              <TextoStock p={p} />
              {p.tipo !== 'servicio' ? (
                <Boton ajustado onClick={() => onEditarStock(p)}>
                  Editar stock
                </Boton>
              ) : null}
            </span>
          </Dato>
          <DesgloseStock key={`${p.id}-${p.stockTotal}-${p.controlaStock}`} productoId={p.id} controlaStock={p.controlaStock} />
          {p.codigoBarras ? (
            <Dato etiqueta="Código de barras">
              <span className="font-mono">{p.codigoBarras}</span>
            </Dato>
          ) : null}
          {p.cardNumber ? (
            <Dato etiqueta="Nº de carta">
              <span className="font-mono">{p.cardNumber}</span>
            </Dato>
          ) : null}
          {atributos.map(([clave, valor]) => (
            <Dato key={clave} etiqueta={ETIQUETA_ATRIBUTO[clave] ?? clave}>
              {String(valor)}
            </Dato>
          ))}
          <Dato etiqueta="Estado">{p.activo ? 'Activo' : 'Inactivo'}</Dato>
          <Dato etiqueta="Actualizado">{fecha(p.actualizadoEn)}</Dato>
        </dl>

        <p className="mb-1 mt-3 text-chico text-lab3">Canales</p>
        {fallo ? (
          <p className="text-chico text-peligro">No se pudo cargar el detalle. Revisa la conexión.</p>
        ) : !detalle ? (
          <Cargando texto="Cargando canales…" />
        ) : detalle.canales.length === 0 ? (
          <p className="text-chico text-lab2">Solo en la tienda física: no está publicado en ningún canal.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {detalle.canales.map((c) => (
              <li key={c.canalId} className="flex flex-wrap items-center gap-2 text-chico text-lab2">
                <Insignia tono={c.publicado ? 'ok' : 'neutro'}>{c.canalId}</Insignia>
                {c.externoSku ? <span className="font-mono">{c.externoSku}</span> : null}
                {c.externoId !== null ? <span className="text-lab3">id {c.externoId}</span> : null}
                {c.precioCanal !== null ? <span className="num">{clp(c.precioCanal)}</span> : null}
                {!c.publicado ? <span className="text-lab3">despublicado</span> : null}
                {c.sincronizadoEn ? <span className="text-lab3">sync {fecha(c.sincronizadoEn)}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ---------- pantalla ---------- */

export function Productos() {
  const [parametros] = useSearchParams();
  const { avisar } = useAvisos();
  const [q, setQ] = useState(parametros.get('q') ?? '');
  const [tipo, setTipo] = useState('');
  const [juego, setJuego] = useState('');
  const [juegos, setJuegos] = useState<{ juego: string; productos: number }[]>([]);
  const [categoriaId, setCategoriaId] = useState('');
  const [soloDuplicados, setSoloDuplicados] = useState<'si' | null>(null);
  const [actividad, setActividad] = useState<FiltroActividad>('todos');
  const [opcionesCategoria, setOpcionesCategoria] = useState<OpcionCategoria[]>([]);
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<RespuestaProductos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [vista, setVista] = useState<Vista>(vistaGuardada);
  const [abierto, setAbierto] = useState<ProductoAdmin | null>(null);
  const [editando, setEditando] = useState<ProductoAdmin | null>(null);
  const [editandoStock, setEditandoStock] = useState<ProductoAdmin | null>(null);
  const [precioNuevo, setPrecioNuevo] = useState<number | ''>('');
  const [errorPrecio, setErrorPrecio] = useState<{ campo?: string; pie?: string }>({});
  const [guardando, setGuardando] = useState(false);
  const enLinea = useEnLinea();

  useEffect(() => {
    void categorias().then((arbol) => setOpcionesCategoria(aplanarCategorias(arbol)));
    void api<{ juegos: { juego: string; productos: number }[] }>('/productos/juegos')
      .then((r) => setJuegos(r.juegos))
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_VISTA, vista);
    } catch {
      /* sin almacenamiento: la preferencia dura la sesión */
    }
  }, [vista]);

  const consulta = useCallback(
    (pag: number) => {
      const p = new URLSearchParams({ limit: String(POR_PAGINA), pagina: String(pag) });
      if (q.trim().length >= 2) p.set('q', q.trim());
      if (tipo) p.set('tipo', tipo);
      if (juego) p.set('juego', juego);
      if (categoriaId) p.set('categoriaId', categoriaId);
      if (soloDuplicados) p.set('posibleDuplicado', 'true');
      if (actividad !== 'todos') p.set('activo', actividad === 'activos' ? 'true' : 'false');
      return api<RespuestaProductos>(`/productos?${p}`);
    },
    [q, tipo, juego, categoriaId, soloDuplicados, actividad],
  );

  // Cualquier filtro vuelve a la página 1.
  useEffect(() => setPagina(1), [consulta]);

  // Carga de la página actual, con debounce por el texto. Las filas anteriores quedan a la vista.
  const generacion = useRef(0);
  const cargar = useCallback(() => {
    const mia = ++generacion.current;
    setCargando(true);
    const id = setTimeout(() => {
      consulta(pagina)
        .then((r) => {
          if (generacion.current !== mia) return;
          setDatos(r);
          setCargando(false);
        })
        .catch(() => {
          if (generacion.current !== mia) return;
          setCargando(false);
          avisar({
            tono: 'error',
            titulo: 'No se pudo cargar el listado.',
            detalle: 'Revisa la conexión y vuelve a intentar.',
            accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
          });
        });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consulta, pagina]);
  useEffect(cargar, [cargar]);

  const categoriaNombre = (id: string | null) =>
    (id && opcionesCategoria.find((c) => c.id === id)?.etiqueta) || 'Sin clasificar';

  const cambiarVista = (v: Vista) => {
    setAbierto(null); // la ficha no salta de «bajo la fila» a diálogo al cambiar de vista
    setVista(v);
  };

  const alternarFicha = (p: ProductoAdmin) => setAbierto((prev) => (prev?.id === p.id ? null : p));

  const abrirCambioPrecio = (p: ProductoAdmin) => {
    setEditando(p);
    setPrecioNuevo(p.precioVenta);
    setErrorPrecio({});
  };

  // Cambiar el precio pide confirmación con valor anterior y nuevo: acción auditada (V5).
  const confirmarPrecio = async () => {
    if (!editando || precioNuevo === '') return;
    setGuardando(true);
    setErrorPrecio({});
    try {
      const actualizado = await api<ProductoAdmin>(`/productos/${editando.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ precioVenta: precioNuevo }),
      });
      const aplicar = (p: ProductoAdmin) => (p.id === actualizado.id ? { ...p, precioVenta: actualizado.precioVenta } : p);
      setDatos((prev) => (prev ? { ...prev, productos: prev.productos.map(aplicar) } : prev));
      setAbierto((prev) => (prev ? aplicar(prev) : prev));
      setEditando(null);
      avisar({
        tono: 'ok',
        titulo: 'Precio actualizado.',
        detalle: `${editando.nombre}: ${clp(editando.precioVenta)} → ${clp(actualizado.precioVenta)}.`,
      });
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'PRECIO_INVALIDO') {
        setPrecioNuevo('');
        setErrorPrecio({ campo: 'Ese precio no es válido. Escribe otro.' });
      } else {
        setErrorPrecio({ pie: 'No se guardó el precio. Revisa la conexión y vuelve a intentar.' });
      }
    } finally {
      setGuardando(false);
    }
  };

  const productos = datos?.productos ?? [];
  const desde = datos ? (datos.pagina - 1) * datos.porPagina + 1 : 0;
  const hasta = datos ? Math.min(datos.total, desde + productos.length - 1) : 0;
  const hayFiltros = q.trim().length >= 2 || !!tipo || !!juego || !!categoriaId || !!soloDuplicados || actividad !== 'todos';

  const resumen = datos ? (
    datos.total === 0 ? (
      'Sin productos con estos filtros'
    ) : (
      <>
        Mostrando{' '}
        <strong className="num font-semibold text-lab">
          {desde}–{hasta}
        </strong>{' '}
        de <strong className="num font-semibold text-lab">{datos.total}</strong> producto{datos.total === 1 ? '' : 's'}
      </>
    )
  ) : (
    'Cargando…'
  );

  const pie =
    datos && datos.total > datos.porPagina ? (
      <Paginacion pagina={datos.pagina} porPagina={datos.porPagina} total={datos.total} onPagina={setPagina} sustantivo="productos" />
    ) : undefined;

  const vacio = (
    <Vacio
      mensaje={
        tipo === 'sellado' && categoriaId && opcionesCategoria.find((c) => c.id === categoriaId)?.etiqueta.startsWith('Cartas')
          ? 'El sellado no vive bajo «Cartas»: está en la categoría «Sellado» y su juego va aparte. Para el sellado de un juego usa Tipo = Sellado y el filtro Juego.'
          : 'No hay productos con estos filtros. Ajusta la búsqueda o los filtros.'
      }
    />
  );

  const columnas: Columna<ProductoAdmin>[] = [
    {
      clave: 'producto',
      titulo: 'Producto',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'titulo',
      render: (p) => {
        const desplegada = abierto?.id === p.id;
        return (
          <button
            type="button"
            onClick={() => alternarFicha(p)}
            aria-expanded={desplegada}
            aria-label={`${desplegada ? 'Ocultar' : 'Ver'} ficha de ${p.nombre}`}
            className="flex min-h-tactil w-full min-w-0 items-center gap-3 text-left"
          >
            <Imagen src={p.imagenUrl} alt="" clase="h-[40px] w-[40px] shrink-0 rounded border border-sep" />
            <CeldaDoble
              clase="flex-1"
              principal={<span className={p.activo ? '' : 'text-lab3'}>{p.nombre}</span>}
              secundaria={`${p.sku}${p.cardNumber ? ` · ${p.cardNumber}` : ''}${p.codigoBarras ? ` · ${p.codigoBarras}` : ''}`}
            />
            {p.posibleDuplicado || !p.activo ? (
              <span className="flex shrink-0 flex-wrap justify-end gap-1">
                <Insignias p={p} />
              </span>
            ) : null}
            <Icono nombre={desplegada ? 'chevronAbajo' : 'chevronDerecha'} tamano={16} clase="shrink-0 text-lab3" />
          </button>
        );
      },
    },
    { clave: 'tipo', titulo: 'Tipo', ancho: '120px', prioridad: 3, enTarjeta: 'cifra', render: (p) => <span className="text-chico text-lab2">{ETIQUETA_TIPO[p.tipo]}</span> },
    {
      clave: 'stock',
      titulo: 'Stock',
      ancho: '160px',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (p) => (
        <span className="text-chico">
          <TextoStock p={p} />
        </span>
      ),
    },
    {
      clave: 'precio',
      titulo: 'Precio',
      ancho: '104px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (p) => <span className="num text-[16px] font-semibold text-lab">{clp(p.precioVenta)}</span>,
    },
  ];

  const motivoPrecio = !editando
    ? undefined
    : !enLinea
      ? 'Necesitas conexión para esto.'
      : precioNuevo === ''
        ? 'Escribe el precio nuevo.'
        : precioNuevo === editando.precioVenta
          ? 'El precio nuevo es igual al actual.'
          : undefined;

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Productos"
        subtitulo={
          datos
            ? `Catálogo maestro · ${datos.total} producto${datos.total === 1 ? '' : 's'}${hayFiltros ? ' con estos filtros' : ''}`
            : 'Catálogo maestro'
        }
        acciones={
          <div role="group" aria-label="Vista de productos">
            <Segmentado<Vista>
              fijo
              valor={vista}
              onChange={(v) => cambiarVista(v ?? 'lista')}
              opciones={[
                { valor: 'lista', etiqueta: 'Lista' },
                { valor: 'grilla', etiqueta: 'Grilla' },
              ]}
            />
          </div>
        }
      />

      <Filtros>
        <Filtro ancho="1 1 220px" minimo={200}>
          <CampoBuscar id="buscar-productos" valor={q} onValor={setQ} placeholder="Nombre del producto…" />
        </Filtro>
        <Filtro ancho="0 1 170px">
          <Selecto etiqueta="Tipo" valor={tipo} onValor={setTipo} opciones={OPCIONES_TIPO} vacia="Todos" />
        </Filtro>
        <Filtro ancho="0 1 180px">
          <Selecto
            etiqueta="Juego"
            valor={juego}
            onValor={setJuego}
            opciones={juegos.map((j) => ({ valor: j.juego, etiqueta: `${ETIQUETA_JUEGO[j.juego] ?? j.juego} · ${j.productos}` }))}
            vacia="Todos"
          />
        </Filtro>
        <Filtro ancho="0 1 200px">
          <Selecto
            etiqueta="Categoría"
            valor={categoriaId}
            onValor={setCategoriaId}
            opciones={opcionesCategoria.map((c) => ({ valor: c.id, etiqueta: c.etiqueta }))}
            vacia="Todas"
          />
        </Filtro>
        <Segmentado<FiltroActividad>
          fijo
          valor={actividad}
          onChange={(v) => setActividad(v ?? 'todos')}
          opciones={[
            { valor: 'todos', etiqueta: 'Todos' },
            { valor: 'activos', etiqueta: 'Activos' },
            { valor: 'inactivos', etiqueta: 'Inactivos' },
          ]}
        />
        {/* Se combina con los demás filtros: es un interruptor, no una pestaña más. */}
        <Segmentado opciones={[{ valor: 'si', etiqueta: 'Posibles duplicados' }]} valor={soloDuplicados} onChange={setSoloDuplicados} />
      </Filtros>

      {datos === null ? (
        <Cargando />
      ) : vista === 'lista' || productos.length === 0 ? (
        <Tabla
          columnas={columnas}
          filas={productos}
          clave={(p) => p.id}
          cargando={cargando}
          resumen={resumen}
          vacio={vacio}
          atenuada={(p) => !p.activo}
          menu={(p) => [
            { etiqueta: abierto?.id === p.id ? 'Ocultar ficha' : 'Ver ficha', onClick: () => alternarFicha(p) },
            { etiqueta: 'Cambiar el precio', onClick: () => abrirCambioPrecio(p) },
            ...(p.tipo !== 'servicio' ? [{ etiqueta: 'Editar stock', onClick: () => setEditandoStock(p) }] : []),
          ]}
          detalle={(p) =>
            vista === 'lista' && abierto?.id === p.id ? (
              <FichaProducto producto={p} categoriaNombre={categoriaNombre} onCambiarPrecio={abrirCambioPrecio} onEditarStock={setEditandoStock} />
            ) : null
          }
          pie={pie}
        />
      ) : (
        <div className="relative flex flex-col rounded-tarjeta bg-bg shadow-tarjeta" aria-busy={cargando || undefined}>
          {cargando ? (
            <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[2px] overflow-hidden rounded-t-tarjeta bg-ac-suave">
              <span className="barra-progreso absolute left-0 top-0 h-full w-1/3 bg-ac" />
            </div>
          ) : null}
          <div className="border-b border-sep px-4 py-3 text-chico text-lab2">
            <span aria-live="polite">{resumen}</span>
          </div>
          <div className={`grid grid-cols-2 gap-3 p-3 transition-opacity sm:grid-cols-3 lg:grid-cols-5 ${cargando ? 'opacity-55' : ''}`}>
            {productos.map((p) => (
              <TarjetaProducto key={p.id} producto={p} onAbrir={setAbierto} />
            ))}
          </div>
          {pie ? <div className="border-t border-sep px-4 py-2">{pie}</div> : null}
        </div>
      )}

      <Dialogo abierto={vista === 'grilla' && abierto !== null} titulo="Ficha del producto" onCerrar={() => setAbierto(null)} ancho={720}>
        {abierto ? <FichaProducto producto={abierto} categoriaNombre={categoriaNombre} onCambiarPrecio={abrirCambioPrecio} onEditarStock={setEditandoStock} /> : null}
      </Dialogo>

      <DialogoEditarStock
        abierto={editandoStock !== null}
        producto={editandoStock}
        onCerrar={() => setEditandoStock(null)}
        onHecho={(detalle) => {
          avisar({ tono: 'ok', titulo: 'Stock actualizado.', detalle });
          void cargar();
        }}
      />

      <Dialogo
        abierto={editando !== null}
        titulo="Cambiar el precio"
        subtitulo={editando ? editando.nombre : undefined}
        onCerrar={() => setEditando(null)}
        cerrable={!guardando}
        ancho={480}
      >
        {editando ? (
          <div className="flex flex-col gap-4">
            <p className="text-cuerpo text-lab2">
              Precio actual: <span className="num font-semibold text-lab">{clp(editando.precioVenta)}</span>
              {precioNuevo !== '' && precioNuevo !== editando.precioVenta ? (
                <>
                  {' '}
                  → nuevo: <span className="num font-semibold text-lab">{clp(precioNuevo)}</span>
                </>
              ) : null}
            </p>
            <CampoMonto
              etiqueta="Precio nuevo"
              valor={precioNuevo}
              onValor={(v) => {
                setPrecioNuevo(v);
                setErrorPrecio({});
              }}
              error={errorPrecio.campo}
              autoFocus
            />
            <p className="text-chico text-lab3">El cambio queda registrado en la auditoría con el valor anterior y el nuevo.</p>
            <PieDialogo error={errorPrecio.pie}>
              <Boton ajustado onClick={() => setEditando(null)} deshabilitado={guardando}>
                Cancelar
              </Boton>
              <Boton
                ajustado
                variante="principal"
                cargando={guardando}
                deshabilitado={motivoPrecio !== undefined}
                motivoDeshabilitado={motivoPrecio}
                onClick={() => void confirmarPrecio()}
              >
                {precioNuevo === '' ? 'Confirmar cambio' : `Cambiar a ${clp(precioNuevo)}`}
              </Boton>
            </PieDialogo>
          </div>
        ) : null}
      </Dialogo>
    </div>
  );
}
