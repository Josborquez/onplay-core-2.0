// Accesos rápidos por categoría (05-SDD V2, ajustado por R-005/R-006): las pestañas son las
// categorías RAÍZ reales del catálogo que tienen productos en el caché local, no una lista
// fija. Dentro, las subcategorías con productos aparecen como filtros.
// R-041: la selección se recorre por páginas de POR_PAGINA (antes se cortaba en 60 y obligaba a
// elegir subcategoría), con un filtro de texto dentro de la categoría; la imagen del producto
// se ve en la tarjeta y un clic sobre ella la abre en grande.
// Los productos se ven en grilla (tarjetas) o en lista con miniatura; la preferencia se
// recuerda en localStorage (solo interfaz, S3). Todo resuelto contra el caché (offline).
import { useEffect, useMemo, useState } from 'react';
import {
  alCambiarCatalogo,
  categorias,
  contarProductos,
  idsDelSubarbol,
  listarDeCategorias,
  type Categoria,
  type ProductoCache,
} from '../catalogo.js';
import { clp } from '../utils/formato.js';
import { Boton, ConmutadorVista, Dialogo, EtiquetaStock, Segmentado, type Vista } from './base.js';

/** Sin virtualización: nunca más de 60 tarjetas a la vez (05-SDD §rendimiento); el resto, por páginas. */
const POR_PAGINA = 60;

const CLAVE_VISTA = 'onplay.accesos-vista';

function vistaGuardada(): Vista {
  try {
    return localStorage.getItem(CLAVE_VISTA) === 'lista' ? 'lista' : 'grilla';
  } catch {
    return 'grilla';
  }
}

export function AccesoRapido({ onAgregar }: { onAgregar: (p: ProductoCache) => void }) {
  const [raices, setRaices] = useState<Categoria[]>([]);
  const [raizId, setRaizId] = useState<string | null>(null);
  const [subcategoria, setSubcategoria] = useState<Categoria | null>(null);
  const [vista, setVista] = useState<Vista>(vistaGuardada);
  const [version, setVersion] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [texto, setTexto] = useState('');
  const [ampliado, setAmpliado] = useState<ProductoCache | null>(null);

  useEffect(() => {
    void categorias().then(setRaices).catch(() => {});
    return alCambiarCatalogo(() => setVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_VISTA, vista);
    } catch {
      /* sin almacenamiento: la preferencia dura la sesión */
    }
  }, [vista]);

  // Pestañas: solo raíces con al menos un producto en el caché (el árbol trae también
  // categorías vacías como Eventos o Sin clasificar, que no sirven para vender).
  const pestanas = useMemo(() => {
    void version;
    return raices
      .map((r) => ({ cat: r, total: contarProductos(idsDelSubarbol(r)) }))
      .filter((x) => x.total > 0);
  }, [raices, version]);

  const raiz = useMemo(
    () => pestanas.find((x) => x.cat.id === raizId) ?? null,
    [pestanas, raizId],
  );

  useEffect(() => {
    setSubcategoria(null);
    setTexto('');
  }, [raizId]);
  useEffect(() => setPagina(1), [raizId, subcategoria, texto]);

  const hijos = useMemo(() => {
    void version;
    if (!raiz) return [];
    return raiz.cat.hijos
      .map((h) => ({ cat: h, total: contarProductos(idsDelSubarbol(h)) }))
      .filter((x) => x.total > 0);
  }, [raiz, version]);

  const seleccion = subcategoria ? hijos.find((h) => h.cat.id === subcategoria.id) ?? null : raiz;

  const todos = useMemo(() => {
    void version;
    if (!seleccion) return [];
    return listarDeCategorias(idsDelSubarbol(seleccion.cat), texto);
  }, [seleccion, texto, version]);

  const paginas = Math.max(1, Math.ceil(todos.length / POR_PAGINA));
  const actual = Math.min(pagina, paginas);
  const productos = todos.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA);
  const filtrando = texto.trim().length > 0;

  return (
    <div className="no-imprimir">
      <div className="flex flex-wrap items-center gap-2">
        <div className="max-w-full overflow-x-auto">
          <Segmentado<string>
            opciones={pestanas.map((x) => ({ valor: x.cat.id, etiqueta: x.cat.nombre }))}
            valor={raizId}
            onChange={setRaizId}
          />
        </div>
        {raiz ? <ConmutadorVista vista={vista} onChange={setVista} /> : null}
      </div>

      {raiz && hijos.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <FiltroSub activo={!subcategoria} etiqueta={`Todo · ${raiz.total}`} onClick={() => setSubcategoria(null)} />
          {hijos.map((h) => (
            <FiltroSub
              key={h.cat.id}
              activo={subcategoria?.id === h.cat.id}
              etiqueta={`${h.cat.nombre} · ${h.total}`}
              onClick={() => setSubcategoria(h.cat)}
            />
          ))}
        </div>
      ) : null}

      {seleccion && (seleccion.total > POR_PAGINA || filtrando) ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={`Filtrar en ${seleccion.cat.nombre}`}
            aria-label={`Filtrar en ${seleccion.cat.nombre}`}
            className="h-[36px] min-w-[180px] flex-1 rounded border border-sep bg-bg px-3 text-cuerpo text-lab placeholder:text-lab3 sm:max-w-[320px]"
          />
          <p className="text-chico text-lab3">
            {todos.length === 0
              ? 'Sin coincidencias'
              : `${((actual - 1) * POR_PAGINA + 1).toLocaleString('es-CL')}–${((actual - 1) * POR_PAGINA + productos.length).toLocaleString('es-CL')} de ${todos.length.toLocaleString('es-CL')}`}
          </p>
          {paginas > 1 ? <Paginador pagina={actual} paginas={paginas} onPagina={setPagina} /> : null}
        </div>
      ) : null}

      {seleccion && productos.length > 0 ? (
        <>
          {vista === 'grilla' ? (
            <div key={actual} className="mt-3 grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4">
              {productos.map((p) => (
                <TarjetaProducto key={p.id} producto={p} onAgregar={onAgregar} onAmpliar={setAmpliado} />
              ))}
            </div>
          ) : (
            <ul key={actual} className="mt-3 max-h-[60vh] divide-y divide-sep overflow-y-auto rounded-tarjeta border border-sep bg-bg">
              {productos.map((p) => (
                <FilaProducto key={p.id} producto={p} onAgregar={onAgregar} onAmpliar={setAmpliado} />
              ))}
            </ul>
          )}
          {paginas > 1 ? (
            <div className="mt-2 flex justify-end">
              <Paginador pagina={actual} paginas={paginas} onPagina={setPagina} />
            </div>
          ) : null}
        </>
      ) : seleccion ? (
        <p className="mt-3 text-chico text-lab3">{filtrando ? `Nada en ${seleccion.cat.nombre} coincide con «${texto.trim()}».` : 'No hay productos en esta categoría todavía.'}</p>
      ) : null}

      {ampliado ? (
        <DialogoAmpliado
          producto={ampliado}
          onCerrar={() => setAmpliado(null)}
          onAgregar={(p) => {
            onAgregar(p);
            setAmpliado(null);
          }}
        />
      ) : null}

      {raices.length > 0 && pestanas.length === 0 ? (
        <p className="mt-1 text-chico text-lab3">El catálogo local aún no tiene productos por categoría.</p>
      ) : null}
    </div>
  );
}

/* ---------- vistas ---------- */

/** Tarjeta al estilo del POS de referencia: pie con precio + botón «+». */
function TarjetaProducto({ producto: p, onAgregar, onAmpliar }: { producto: ProductoCache; onAgregar: (p: ProductoCache) => void; onAmpliar: (p: ProductoCache) => void }) {
  const [rota, setRota] = useState(false);
  return (
    // El botón es el objetivo accesible (teclado); el resto de la tarjeta también agrega.
    <div
      onClick={() => onAgregar(p)}
      className="flex min-h-fila cursor-pointer flex-col overflow-hidden rounded-tarjeta border border-sep bg-bg transition-all active:scale-[0.97]"
    >
      {p.imagenUrl && !rota ? (
        // R-041: clic en la imagen = verla en grande; el resto de la tarjeta agrega.
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAmpliar(p);
          }}
          aria-label={`Ver ${p.nombre} en grande`}
          title="Ver en grande"
          className="block w-full cursor-zoom-in bg-bg2"
        >
          <img src={p.imagenUrl} alt="" loading="lazy" decoding="async" onError={() => setRota(true)} className="mx-auto h-[150px] w-full object-contain" />
        </button>
      ) : null}
      <p className="flex-1 p-2 text-left text-cuerpo font-medium leading-tight text-lab line-clamp-2">
        {p.nombre}
      </p>
      <div className="mt-auto flex items-center justify-between gap-1 px-2 pb-2">
        <span className="flex flex-col">
          <span className="num font-black text-cuerpo leading-none text-lab">{clp(p.precioVenta)}</span>
          <EtiquetaStock p={p} />
        </span>
        <BotonMas producto={p} onAgregar={onAgregar} />
      </div>
    </div>
  );
}

/** Fila con miniatura: imagen 40 px (o marcador si no hay / no carga), nombre, SKU y precio. */
function FilaProducto({ producto: p, onAgregar, onAmpliar }: { producto: ProductoCache; onAgregar: (p: ProductoCache) => void; onAmpliar: (p: ProductoCache) => void }) {
  return (
    <li
      onClick={() => onAgregar(p)}
      className="flex min-h-fila cursor-pointer items-center gap-3 px-2 py-1 transition-colors active:bg-bg3"
    >
      <Miniatura src={p.imagenUrl ?? null} alt={p.nombre} onAmpliar={() => onAmpliar(p)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-cuerpo font-medium leading-tight text-lab">{p.nombre}</p>
        <p className="num text-chico text-lab3">
          {p.sku}
          <EtiquetaStock p={p} clase="ml-2" />
        </p>
      </div>
      <span className="num shrink-0 font-black text-cuerpo leading-none text-lab">{clp(p.precioVenta)}</span>
      <BotonMas producto={p} onAgregar={onAgregar} />
    </li>
  );
}

function Miniatura({ src, alt, onAmpliar }: { src: string | null; alt: string; onAmpliar: () => void }) {
  const [rota, setRota] = useState(false);
  useEffect(() => setRota(false), [src]);
  if (!src || rota) {
    return (
      <div
        aria-hidden="true"
        className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded border border-sep bg-bg2 text-lab3"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onAmpliar();
      }}
      aria-label={`Ver ${alt} en grande`}
      title="Ver en grande"
      className="shrink-0 cursor-zoom-in"
    >
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setRota(true)}
        className="h-[40px] w-[40px] rounded border border-sep bg-bg2 object-cover"
      />
    </button>
  );
}

/** R-041: el producto en grande. Enter o el botón lo agregan a la venta; Esc cierra. */
function DialogoAmpliado({ producto: p, onCerrar, onAgregar }: { producto: ProductoCache; onCerrar: () => void; onAgregar: (p: ProductoCache) => void }) {
  return (
    <Dialogo abierto titulo={p.nombre} subtitulo={p.sku} ancho={480} onCerrar={onCerrar}>
      {p.imagenUrl ? <img src={p.imagenUrl} alt={p.nombre} className="mx-auto max-h-[60vh] w-auto max-w-full rounded-tarjeta object-contain" /> : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="flex flex-col">
          <span className="num text-tit font-black leading-none text-lab">{clp(p.precioVenta)}</span>
          <EtiquetaStock p={p} />
        </span>
        <div className="flex gap-2">
          <Boton ajustado variante="fantasma" onClick={onCerrar}>
            Cerrar
          </Boton>
          <Boton ajustado variante="principal" onClick={() => onAgregar(p)}>
            Agregar a la venta
          </Boton>
        </div>
      </div>
    </Dialogo>
  );
}

function Paginador({ pagina, paginas, onPagina }: { pagina: number; paginas: number; onPagina: (n: number) => void }) {
  const clase = 'h-[36px] rounded border border-sep bg-bg px-3 text-chico text-lab2 transition-colors disabled:opacity-55';
  return (
    <div className="ml-auto flex items-center gap-2">
      <button type="button" className={clase} disabled={pagina <= 1} onClick={() => onPagina(pagina - 1)}>
        Anterior
      </button>
      <span className="num text-chico text-lab2">
        Página {pagina} de {paginas}
      </span>
      <button type="button" className={clase} disabled={pagina >= paginas} onClick={() => onPagina(pagina + 1)}>
        Siguiente
      </button>
    </div>
  );
}

function BotonMas({ producto: p, onAgregar }: { producto: ProductoCache; onAgregar: (p: ProductoCache) => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onAgregar(p);
      }}
      aria-label={`Agregar ${p.nombre}`}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-ac-relleno text-sobre-ac transition-all active:scale-90"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12h14" />
        <path d="M12 5v14" />
      </svg>
    </button>
  );
}

/* ---------- controles ---------- */

function FiltroSub({ activo, etiqueta, onClick }: { activo: boolean; etiqueta: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={onClick}
      className={`h-[36px] rounded border px-3 text-chico transition-colors ${
        activo ? 'border-ac bg-ac-relleno font-semibold text-sobre-ac' : 'border-sep bg-bg text-lab2'
      }`}
    >
      {etiqueta}
    </button>
  );
}
