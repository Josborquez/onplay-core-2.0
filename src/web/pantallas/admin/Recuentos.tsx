// V20 — Recuento guiado (03-SDD §6.4, §8; rediseño v2, R-047). Lista de recuentos con «% cuadrado»
// en una `Tabla` con pestañas de estado, y detalle con buscador de foco permanente que acepta el
// escáner (cada lectura suma 1), líneas con sistema / contado / diferencia, progreso, pie fijo con
// las cifras y «Cerrar recuento», cierre con resumen y descarte con nota. Los resultados de cada
// acción llegan como toast; la última lectura del escáner queda escrita bajo el buscador.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ErrorApi, api } from '../../api.js';
import { buscarLocal, catalogoListo, categorias, hidratarCatalogo, porCodigoBarras, type ProductoCache } from '../../catalogo.js';
import { Banner, Boton, Campo, Cargando, Dialogo, Insignia, PieDialogo, Segmentado, Vacio } from '../../components/base.js';
import { Icono } from '../../components/iconos.js';
import { Cifra, PieAcciones } from '../../components/PieAcciones.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { fecha } from '../../utils/formato.js';
import { aplanarCategorias, Encabezado, Filtros, Selecto, type OpcionCategoria } from './util.js';

type EstadoRecuento = 'abierto' | 'cerrado' | 'descartado';

interface RecuentoResumen {
  id: string;
  nombre: string;
  estado: EstadoRecuento;
  creadoEn: string;
  cerradoEn: string | null;
  ubicacion: { codigo: string; nombre: string };
  usuario: { nombre: string };
  totalLineas: number;
  contadas: number;
  porcentajeCuadrado: number | null;
}

interface Linea {
  id: string;
  productoId: string;
  cantidadSistema: number;
  cantidadContada: number | null;
  stockVigente: number;
  producto: { id: string; sku: string; nombre: string; imagenUrl: string | null; codigoBarras: string | null; controlaStock: boolean };
}

interface RecuentoDetalleDatos {
  id: string;
  nombre: string;
  estado: EstadoRecuento;
  creadoEn: string;
  cerradoEn: string | null;
  nota: string | null;
  ubicacion: { id: string; codigo: string; nombre: string };
  usuario: { nombre: string };
  lineas: Linea[];
}

interface Ubicacion {
  id: string;
  nombre: string;
}

const ETIQUETA_ESTADO: Record<EstadoRecuento, { texto: string; tono: 'ok' | 'alerta' | 'neutro' }> = {
  abierto: { texto: 'Abierto', tono: 'alerta' },
  cerrado: { texto: 'Cerrado', tono: 'ok' },
  descartado: { texto: 'Descartado', tono: 'neutro' },
};

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

/* ---------- Lista + nuevo ---------- */

type FiltroEstado = EstadoRecuento | 'todos';

export function Recuentos() {
  const navigate = useNavigate();
  const { avisar } = useAvisos();
  const [lista, setLista] = useState<RecuentoResumen[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [estado, setEstado] = useState<FiltroEstado>('todos');
  const [ubicaciones, setUbicaciones] = useState<Ubicacion[]>([]);
  const [opcionesCategoria, setOpcionesCategoria] = useState<OpcionCategoria[]>([]);
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [ubicacionId, setUbicacionId] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [errorNombre, setErrorNombre] = useState('');
  const [error, setError] = useState('');
  const [creando, setCreando] = useState(false);

  const cargar = useCallback(() => {
    setCargando(true);
    api<{ recuentos: RecuentoResumen[] }>('/recuentos')
      .then((r) => setLista(r.recuentos))
      .catch(() => {
        setLista((prev) => prev ?? []);
        avisar({
          tono: 'error',
          titulo: 'No se pudieron cargar los recuentos.',
          detalle: 'Revisa la conexión y vuelve a intentar.',
          accion: { etiqueta: 'Reintentar', onClick: cargar },
        });
      })
      .finally(() => setCargando(false));
  }, [avisar]);

  useEffect(() => {
    cargar();
    void api<{ ubicaciones: Ubicacion[] }>('/ubicaciones')
      .then((r) => {
        setUbicaciones(r.ubicaciones);
        if (r.ubicaciones[0]) setUbicacionId((u) => u || r.ubicaciones[0]!.id);
      })
      .catch(() => {});
    void categorias().then((arbol) => setOpcionesCategoria(aplanarCategorias(arbol)));
  }, [cargar]);

  const abrirNuevo = () => {
    setErrorNombre('');
    setError('');
    setNuevoAbierto(true);
  };

  const crear = async () => {
    if (!nombre.trim()) {
      setErrorNombre('Ponle un nombre al recuento (ej.: «Snacks mostrador 02-09»).');
      return;
    }
    setCreando(true);
    setErrorNombre('');
    setError('');
    try {
      const r = await api<{ id: string }>('/recuentos', {
        method: 'POST',
        body: JSON.stringify({ nombre: nombre.trim(), ubicacionId, ...(categoriaId ? { categoriaId } : {}) }),
      });
      setNuevoAbierto(false);
      navigate(`/admin/recuentos/${r.id}`);
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'RECUENTO_DEMASIADO_GRANDE') {
        setError(typeof e.cuerpo.detalle === 'string' ? e.cuerpo.detalle : 'Demasiados productos: elige una subcategoría.');
      } else {
        setError('No se pudo crear el recuento.');
      }
    } finally {
      setCreando(false);
    }
  };

  const todos = lista ?? [];
  const conteo = (e: EstadoRecuento) => todos.filter((r) => r.estado === e).length;
  const abiertos = conteo('abierto');
  const filas = estado === 'todos' ? todos : todos.filter((r) => r.estado === estado);

  const columnas: Columna<RecuentoResumen>[] = [
    {
      clave: 'recuento',
      titulo: 'Recuento',
      ancho: 'minmax(0,1fr)',
      render: (r) => (
        <CeldaDoble
          mono={false}
          principal={
            <Link to={`/admin/recuentos/${r.id}`} className="underline-offset-2 hover:underline">
              {r.nombre}
            </Link>
          }
          secundaria={`${r.ubicacion.nombre} · ${r.usuario.nombre} · ${fecha(r.creadoEn)}`}
        />
      ),
    },
    {
      clave: 'contados',
      titulo: 'Contados',
      ancho: '112px',
      alinear: 'derecha',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (r) => (
        <span className="num text-lab2">
          {r.contadas} de {r.totalLineas}
        </span>
      ),
    },
    {
      clave: 'cuadrado',
      titulo: 'Cuadrado',
      ancho: '96px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (r) =>
        r.porcentajeCuadrado !== null ? (
          <span className={`num text-[16px] font-semibold ${r.porcentajeCuadrado === 100 ? 'text-ok' : 'text-alerta'}`}>{r.porcentajeCuadrado}%</span>
        ) : (
          <span className="text-lab3">—</span>
        ),
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '120px',
      enTarjeta: 'cifra',
      render: (r) => <Insignia tono={ETIQUETA_ESTADO[r.estado].tono}>{ETIQUETA_ESTADO[r.estado].texto}</Insignia>,
    },
  ];

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Recuentos"
        subtitulo={
          lista
            ? `Inventario · ${todos.length} ${plural(todos.length, 'recuento', 'recuentos')}${abiertos > 0 ? ` · ${abiertos} ${plural(abiertos, 'abierto', 'abiertos')}` : ''}`
            : 'Inventario'
        }
        acciones={
          <Boton ajustado variante="principal" onClick={abrirNuevo}>
            Nuevo recuento
          </Boton>
        }
      />
      <p className="mb-4 text-chico text-lab3">
        Un recuento enciende el control de stock solo en lo contado (activación gradual). Empieza por snacks y sellado; las cartas al final.
      </p>

      {lista === null ? (
        <Cargando />
      ) : (
        <>
          <Filtros>
            <Segmentado<FiltroEstado>
              fijo
              valor={estado}
              onChange={(v) => setEstado(v ?? 'todos')}
              opciones={[
                { valor: 'todos', etiqueta: 'Todos', conteo: todos.length },
                { valor: 'abierto', etiqueta: 'Abiertos', conteo: abiertos },
                { valor: 'cerrado', etiqueta: 'Cerrados', conteo: conteo('cerrado') },
                { valor: 'descartado', etiqueta: 'Descartados', conteo: conteo('descartado') },
              ]}
            />
          </Filtros>
          <Tabla
            columnas={columnas}
            filas={filas}
            clave={(r) => r.id}
            cargando={cargando}
            atenuada={(r) => r.estado === 'descartado'}
            resumen={
              <>
                <strong className="num font-semibold text-lab">{filas.length}</strong> {plural(filas.length, 'recuento', 'recuentos')}
                {estado !== 'todos' ? ` · ${ETIQUETA_ESTADO[estado].texto.toLowerCase()}` : ''}
              </>
            }
            vacio={
              todos.length === 0 ? (
                <Vacio
                  mensaje="Todavía no hay recuentos. El primero fija el punto de partida del inventario."
                  accion={
                    <Boton ajustado onClick={abrirNuevo}>
                      Nuevo recuento
                    </Boton>
                  }
                />
              ) : (
                <Vacio mensaje="Ningún recuento en este estado." />
              )
            }
            menu={(r) => [{ etiqueta: r.estado === 'abierto' ? 'Seguir contando' : 'Ver detalle', onClick: () => navigate(`/admin/recuentos/${r.id}`) }]}
          />
        </>
      )}

      <Dialogo abierto={nuevoAbierto} titulo="Nuevo recuento" onCerrar={() => setNuevoAbierto(false)} cerrable={!creando}>
        <div className="flex flex-col gap-3">
          <Campo
            etiqueta="Nombre"
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value);
              if (errorNombre) setErrorNombre('');
            }}
            placeholder="Snacks mostrador 02-09"
            error={errorNombre || undefined}
            autoFocus
          />
          <Selecto etiqueta="Ubicación" valor={ubicacionId} onValor={setUbicacionId} opciones={ubicaciones.map((u) => ({ valor: u.id, etiqueta: u.nombre }))} />
          <Selecto
            etiqueta="Alcance"
            valor={categoriaId}
            onValor={setCategoriaId}
            opciones={opcionesCategoria.map((c) => ({ valor: c.id, etiqueta: c.etiqueta }))}
            vacia="Solo lo que escanee (sin lista previa)"
          />
          <p className="text-chico text-lab3">
            Con una categoría, el recuento parte con todos sus productos activos (tope 500 por tanda). Sin categoría, se van agregando al escanear.
          </p>
          <PieDialogo error={error || (errorNombre ? '1 campo por corregir' : undefined)}>
            <Boton ajustado onClick={() => setNuevoAbierto(false)} deshabilitado={creando}>
              Cancelar
            </Boton>
            <Boton ajustado variante="principal" cargando={creando} onClick={() => void crear()}>
              Crear y contar
            </Boton>
          </PieDialogo>
        </div>
      </Dialogo>
    </div>
  );
}

/* ---------- Detalle ---------- */

export function RecuentoDetalle() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { avisar } = useAvisos();
  const [datos, setDatos] = useState<RecuentoDetalleDatos | null>(null);
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<ProductoCache[]>([]);
  const [indice, setIndice] = useState(0);
  const [ultima, setUltima] = useState<{ nombre: string; cantidad: number | null } | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [cerrarAbierto, setCerrarAbierto] = useState(false);
  const [errorCerrar, setErrorCerrar] = useState('');
  const [descartarAbierto, setDescartarAbierto] = useState(false);
  const [notaDescarte, setNotaDescarte] = useState('');
  const [errorDescartar, setErrorDescartar] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [soloPendientes, setSoloPendientes] = useState(false);
  const refInput = useRef<HTMLInputElement>(null);

  const cargar = useCallback(() => {
    if (!id) return;
    setErrorCarga(false);
    api<RecuentoDetalleDatos>(`/recuentos/${id}`)
      .then(setDatos)
      .catch(() => setErrorCarga(true));
  }, [id]);

  useEffect(() => {
    void hidratarCatalogo();
    cargar();
  }, [cargar]);

  const abierto = datos?.estado === 'abierto';

  // Foco permanente en el escáner mientras el recuento esté abierto (I2 de 05-SDD). No se lo quita
  // a un campo en edición (el «contado» de una fila), ni a un menú o diálogo abierto.
  useEffect(() => {
    if (!abierto || cerrarAbierto || descartarAbierto) return;
    const devolver = () => {
      const activo = document.activeElement;
      if (activo instanceof HTMLInputElement || activo instanceof HTMLTextAreaElement || activo instanceof HTMLSelectElement) return;
      if (activo instanceof HTMLElement && activo.closest('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      refInput.current?.focus();
    };
    devolver();
    const idInt = setInterval(devolver, 600);
    return () => clearInterval(idInt);
  }, [abierto, cerrarAbierto, descartarAbierto]);

  useEffect(() => {
    setResultados(texto.trim().length >= 2 ? buscarLocal(texto) : []);
    setIndice(0);
  }, [texto]);

  const actualizarLinea = (linea: Linea) =>
    setDatos((prev) => {
      if (!prev) return prev;
      const existe = prev.lineas.some((l) => l.productoId === linea.productoId);
      const lineas = existe ? prev.lineas.map((l) => (l.productoId === linea.productoId ? linea : l)) : [...prev.lineas, linea].sort((a, b) => a.producto.nombre.localeCompare(b.producto.nombre, 'es'));
      return { ...prev, lineas };
    });

  // Escáner / selección: suma 1 a la línea (la crea si no estaba en el alcance).
  const sumarUno = async (p: ProductoCache) => {
    if (!id) return;
    setTexto('');
    setResultados([]);
    try {
      const linea = await api<Linea>(`/recuentos/${id}/lineas`, { method: 'POST', body: JSON.stringify({ productoId: p.id, sumar: 1 }) });
      actualizarLinea(linea);
      setUltima({ nombre: p.nombre, cantidad: linea.cantidadContada });
    } catch (e) {
      avisar({
        tono: 'error',
        titulo: `No se contó «${p.nombre}».`,
        detalle: e instanceof ErrorApi ? `El servidor respondió ${e.codigo}. Vuelve a escanearlo.` : 'Sin conexión. Vuelve a escanearlo cuando vuelva.',
      });
    }
  };

  const fijarContada = async (linea: Linea, valor: number | null) => {
    if (!id) return;
    try {
      const l = await api<Linea>(`/recuentos/${id}/lineas/${linea.productoId}`, { method: 'PATCH', body: JSON.stringify({ cantidadContada: valor }) });
      actualizarLinea(l);
    } catch {
      avisar({ tono: 'error', titulo: 'No se pudo guardar el conteo.', detalle: `Revisa «${linea.producto.nombre}» y vuelve a escribir la cantidad.` });
    }
  };

  const alTeclear = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndice((i) => Math.min(i + 1, resultados.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndice((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Escape') {
      setTexto('');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const exacto = porCodigoBarras(texto);
      const elegido = exacto ?? resultados[indice] ?? resultados[0];
      if (elegido) void sumarUno(elegido);
    }
  };

  const resumen = useMemo(() => {
    const lineas = datos?.lineas ?? [];
    const contadas = lineas.filter((l) => l.cantidadContada !== null);
    const conDiferencia = contadas.filter((l) => l.cantidadContada !== l.stockVigente);
    const encender = contadas.filter((l) => !l.producto.controlaStock).length;
    return { total: lineas.length, contadas: contadas.length, conDiferencia: conDiferencia.length, encender };
  }, [datos]);

  const cerrar = async () => {
    if (!id) return;
    setProcesando(true);
    setErrorCerrar('');
    try {
      const r = await api<{ resumen: { contadas: number; conDiferencia: number; encendidos: number } }>(`/recuentos/${id}/cerrar`, { method: 'POST', body: '{}' });
      setCerrarAbierto(false);
      avisar({
        tono: 'ok',
        titulo: 'Recuento cerrado.',
        detalle: `${r.resumen.contadas} ${plural(r.resumen.contadas, 'contado', 'contados')}, ${r.resumen.conDiferencia} con diferencia, ${r.resumen.encendidos} ${plural(r.resumen.encendidos, 'producto ahora controla', 'productos ahora controlan')} stock.`,
      });
      cargar();
    } catch (e) {
      setErrorCerrar(e instanceof ErrorApi ? `No se pudo cerrar (${e.codigo}).` : 'Sin conexión.');
    } finally {
      setProcesando(false);
    }
  };

  const descartar = async () => {
    if (!id || !notaDescarte.trim()) return;
    setProcesando(true);
    setErrorDescartar('');
    try {
      await api(`/recuentos/${id}/descartar`, { method: 'POST', body: JSON.stringify({ nota: notaDescarte.trim() }) });
      avisar({ tono: 'ok', titulo: 'Recuento descartado.', detalle: 'No generó movimientos ni encendió nada.' });
      navigate('/admin/recuentos');
    } catch {
      setErrorDescartar('No se pudo descartar.');
    } finally {
      setProcesando(false);
    }
  };

  if (!datos) {
    return (
      <div className="p-4 sm:px-8 sm:py-6">
        {errorCarga ? (
          <Banner
            tono="peligro"
            accion={
              <Boton ajustado onClick={cargar}>
                Reintentar
              </Boton>
            }
          >
            No se pudo cargar el recuento.
          </Banner>
        ) : (
          <Cargando />
        )}
      </div>
    );
  }

  const pendientes = resumen.total - resumen.contadas;
  const lineasVisibles = soloPendientes ? datos.lineas.filter((l) => l.cantidadContada === null) : datos.lineas;
  const progreso = resumen.total > 0 ? Math.round((resumen.contadas / resumen.total) * 100) : 0;

  const columnas: Columna<Linea>[] = [
    {
      clave: 'producto',
      titulo: 'Producto',
      ancho: 'minmax(0,1fr)',
      render: (l) => <CeldaDoble principal={l.producto.nombre} secundaria={`${l.producto.sku}${!l.producto.controlaStock ? ' · se encenderá al cerrar' : ''}`} />,
    },
    {
      clave: 'sistema',
      titulo: 'Sistema',
      ancho: '80px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (l) => {
        const sistema = abierto ? l.stockVigente : l.cantidadSistema;
        return <span className={`num ${sistema < 0 ? 'text-peligro' : 'text-lab2'}`}>{sistema}</span>;
      },
    },
    {
      clave: 'contado',
      titulo: 'Contado',
      ancho: '112px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (l) =>
        abierto ? (
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={l.cantidadContada ?? ''}
            placeholder="—"
            onChange={(e) => {
              const v = e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value)));
              actualizarLinea({ ...l, cantidadContada: v });
            }}
            onBlur={(e) => void fijarContada(l, e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value))))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            aria-label={`Contado de ${l.producto.nombre}`}
            className="num h-tactil w-[96px] rounded-campo border border-sep bg-bg px-2 text-right text-cuerpo text-lab outline-none focus:border-ac"
          />
        ) : (
          <span className="num text-[16px] font-semibold text-lab">{l.cantidadContada ?? '—'}</span>
        ),
    },
    {
      clave: 'diferencia',
      titulo: 'Diferencia',
      ancho: '88px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (l) => {
        const sistema = abierto ? l.stockVigente : l.cantidadSistema;
        const dif = l.cantidadContada === null ? null : l.cantidadContada - sistema;
        return <span className={`num font-semibold ${dif === null ? 'text-lab3' : dif === 0 ? 'text-ok' : 'text-alerta'}`}>{dif === null ? '—' : dif > 0 ? `+${dif}` : dif}</span>;
      },
    },
  ];

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col p-4 sm:px-8 sm:pt-6">
        <Encabezado
          migas={[{ a: '/admin/recuentos', etiqueta: 'Recuentos' }]}
          titulo={datos.nombre}
          insignia={<Insignia tono={ETIQUETA_ESTADO[datos.estado].tono}>{ETIQUETA_ESTADO[datos.estado].texto}</Insignia>}
          subtitulo={
            <>
              {datos.ubicacion.nombre} · {datos.usuario.nombre} · {fecha(datos.creadoEn)}
              {datos.cerradoEn ? ` · cerrado ${fecha(datos.cerradoEn)}` : ''}
              {datos.nota ? ` · ${datos.nota}` : ''}
            </>
          }
        />

        {abierto ? (
          <div className="mb-4">
            <div className="flex h-tactil items-center gap-2 rounded-campo border border-ac bg-bg px-3">
              <Icono nombre="buscar" tamano={18} clase="text-lab3" />
              <input
                ref={refInput}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={alTeclear}
                placeholder="Escanea o escribe el producto y pulsa Enter: suma 1"
                aria-label="Escanear o buscar producto para contar"
                className="w-full bg-transparent text-lab outline-none"
                autoComplete="off"
              />
            </div>
            {resultados.length > 0 ? (
              <ul className="mt-2 max-h-[240px] divide-y divide-sep overflow-y-auto rounded-tarjeta bg-bg shadow-tarjeta">
                {resultados.map((p, i) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => void sumarUno(p)} className={`flex h-tactil w-full items-center justify-between px-3 text-left ${i === indice ? 'bg-ac-suave' : ''}`}>
                      <span className="min-w-0 truncate text-cuerpo text-lab">{p.nombre}</span>
                      <span className="ml-2 shrink-0 font-mono text-chico text-lab3">{p.sku}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : texto.trim().length >= 2 && !catalogoListo() ? (
              <p className="mt-1 text-chico text-lab3">Cargando catálogo…</p>
            ) : null}
            <p role="status" aria-live="polite" className="mt-2 flex min-h-[20px] items-center gap-[6px] text-chico text-lab2">
              {ultima ? (
                <>
                  <Icono nombre="check" tamano={14} trazo={2.5} clase="shrink-0 text-ok" />
                  <span className="min-w-0 truncate">
                    Última lectura: <strong className="font-semibold text-lab">{ultima.nombre}</strong>
                  </span>
                  <span className="num shrink-0">
                    · contado <strong className="font-semibold text-lab">{ultima.cantidad ?? '—'}</strong>
                  </span>
                </>
              ) : (
                <span className="text-lab3">Cada lectura suma 1 al producto. La cantidad también se puede escribir en la fila.</span>
              )}
            </p>
          </div>
        ) : null}

        <Filtros>
          <Segmentado<'todos' | 'pendientes'>
            fijo
            valor={soloPendientes ? 'pendientes' : 'todos'}
            onChange={(v) => setSoloPendientes(v === 'pendientes')}
            opciones={[
              { valor: 'todos', etiqueta: 'Todos', conteo: resumen.total },
              { valor: 'pendientes', etiqueta: 'Solo pendientes', conteo: pendientes },
            ]}
          />
          <div className="min-w-[200px] flex-1 pb-1">
            <div className="flex items-center justify-between text-chico text-lab2">
              <span>
                Contados {resumen.contadas} de {resumen.total}
                {resumen.conDiferencia > 0 ? ` · ${resumen.conDiferencia} con diferencia` : ''}
              </span>
              <span className="num">{progreso}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-bg2" role="progressbar" aria-label="Avance del recuento" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progreso}>
              <div className="h-full bg-ac-relleno transition-all" style={{ width: `${progreso}%` }} />
            </div>
          </div>
        </Filtros>

        <Tabla
          columnas={columnas}
          filas={lineasVisibles}
          clave={(l) => l.id}
          resumen={
            <>
              <strong className="num font-semibold text-lab">{lineasVisibles.length}</strong> {plural(lineasVisibles.length, 'producto', 'productos')}
              {soloPendientes ? ' · sin contar todavía' : ''}
              {abierto ? ' · «Sistema» es el stock de ahora' : ' · «Sistema» quedó fijado al cerrar'}
            </>
          }
          vacio={
            <Vacio
              mensaje={
                datos.lineas.length === 0
                  ? abierto
                    ? 'Sin productos todavía. Escanea o busca arriba para ir agregando.'
                    : 'Este recuento no tiene productos.'
                  : 'No queda ningún producto pendiente de contar.'
              }
            />
          }
        />
      </div>

      {abierto ? (
        <PieAcciones
          resumen={
            <>
              <Cifra rotulo="Contados" chico={`de ${resumen.total}`}>
                {resumen.contadas}
              </Cifra>
              <Cifra rotulo="Con diferencia">{resumen.conDiferencia}</Cifra>
              <Cifra rotulo="Avance">{progreso}%</Cifra>
            </>
          }
        >
          <Boton
            ajustado
            variante="peligro"
            onClick={() => {
              setErrorDescartar('');
              setDescartarAbierto(true);
            }}
          >
            Descartar
          </Boton>
          <Boton
            ajustado
            variante="principal"
            tamano="grande"
            deshabilitado={resumen.contadas === 0}
            motivoDeshabilitado={resumen.contadas === 0 ? 'Cuenta al menos un producto.' : undefined}
            onClick={() => {
              setErrorCerrar('');
              setCerrarAbierto(true);
            }}
          >
            Cerrar recuento
          </Boton>
        </PieAcciones>
      ) : null}

      <Dialogo abierto={cerrarAbierto} titulo="Cerrar recuento" subtitulo={datos.nombre} onCerrar={() => setCerrarAbierto(false)} cerrable={!procesando} ancho={560}>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-[2px] rounded-tarjeta bg-bg2 p-4">
              <span className="num text-[30px] font-semibold leading-none tracking-[-.03em] text-lab">{resumen.contadas}</span>
              <span className="text-chico text-lab2">{plural(resumen.contadas, 'contado', 'contados')}</span>
            </div>
            <div className="flex flex-col gap-[2px] rounded-tarjeta bg-bg2 p-4">
              <span className="num text-[30px] font-semibold leading-none tracking-[-.03em] text-lab">{resumen.conDiferencia}</span>
              <span className="text-chico text-lab2">con diferencia</span>
            </div>
            <div className="flex flex-col gap-[2px] rounded-tarjeta bg-bg2 p-4">
              <span className="num text-[30px] font-semibold leading-none tracking-[-.03em] text-lab">{resumen.encender}</span>
              <span className="text-chico text-lab2">{plural(resumen.encender, 'producto empieza', 'productos empiezan')} a controlar stock</span>
            </div>
          </div>
          <p className="text-chico text-lab3">
            Las diferencias se registran como movimientos en {datos.ubicacion.nombre}. Lo no contado no cambia ni se enciende. Nada se borra: un recuento posterior corrige.
          </p>
          <PieDialogo error={errorCerrar || undefined}>
            <Boton ajustado onClick={() => setCerrarAbierto(false)} deshabilitado={procesando}>
              Volver
            </Boton>
            <Boton ajustado variante="principal" cargando={procesando} onClick={() => void cerrar()}>
              Confirmar cierre
            </Boton>
          </PieDialogo>
        </div>
      </Dialogo>

      <Dialogo abierto={descartarAbierto} titulo="Descartar recuento" subtitulo={datos.nombre} rol="alertdialog" onCerrar={() => setDescartarAbierto(false)} cerrable={!procesando}>
        <div className="flex flex-col gap-3">
          <p className="text-chico text-lab2">No genera movimientos ni enciende nada. Queda en el historial con tu nota.</p>
          <Campo etiqueta="Motivo (obligatorio)" value={notaDescarte} onChange={(e) => setNotaDescarte(e.target.value)} autoFocus />
          <PieDialogo error={errorDescartar || undefined}>
            <Boton ajustado onClick={() => setDescartarAbierto(false)} deshabilitado={procesando}>
              Volver
            </Boton>
            <Boton ajustado variante="peligro" cargando={procesando} deshabilitado={!notaDescarte.trim()} motivoDeshabilitado={!notaDescarte.trim() ? 'Escribe el motivo.' : undefined} onClick={() => void descartar()}>
              Descartar
            </Boton>
          </PieDialogo>
        </div>
      </Dialogo>
    </div>
  );
}
