// V14 — Pedidos online (06-SDD §10, encargado+). PedidoCanal con número, canal, fecha,
// total, reembolsado, estado y cuántas líneas quedaron sin mapear. Al expandir, las líneas
// con su producto o el aviso, y «Vincular a un producto» → POST …/lineas/:lineaId/mapear.
// Rediseño v2 (R-047): encabezado con subtítulo, filtros en pestañas fijas (la URL sigue llevando
// `?canalId&sinMapear=true`), `Tabla` con las líneas del pedido como detalle desplegable de la fila,
// resultado de vincular como toast y errores del diálogo en su pie.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ErrorApi, api } from '../../api.js';
import { Boton, Campo, Dialogo, Insignia, PieDialogo, Segmentado, Vacio } from '../../components/base.js';
import { Icono } from '../../components/iconos.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { clp, fecha, hora } from '../../utils/formato.js';
import { ETIQUETA_ESTADO_PEDIDO, NOMBRE_CANAL, type LineaPedido, type PedidoOnline, type RespuestaPedidos } from '../../tiposSync.js';
import { Encabezado, Filtros, Paginacion } from './util.js';

interface ResultadoBusqueda {
  id: string;
  sku: string;
  nombre: string;
  precioVenta: number;
  controlaStock?: boolean;
}

export function PedidosOnline() {
  const [params, setParams] = useSearchParams();
  const { avisar } = useAvisos();
  const [datos, setDatos] = useState<RespuestaPedidos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [canal, setCanal] = useState<string | null>(params.get('canalId'));
  const [soloSinMapear, setSoloSinMapear] = useState<'si' | null>(params.get('sinMapear') === 'true' ? 'si' : null);
  const [pagina, setPagina] = useState(1);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [mapeando, setMapeando] = useState<{ pedido: PedidoOnline; linea: LineaPedido } | null>(null);

  const cargar = useCallback(async () => {
    const p = new URLSearchParams({ pagina: String(pagina) });
    if (canal) p.set('canalId', canal);
    if (soloSinMapear) p.set('sinMapear', 'true');
    setCargando(true);
    try {
      setDatos(await api<RespuestaPedidos>(`/sync/pedidos?${p}`));
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudieron cargar los pedidos online.',
        detalle: 'Revisa la conexión y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagina, canal, soloSinMapear]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (canal) p.set('canalId', canal);
    if (soloSinMapear) p.set('sinMapear', 'true');
    setParams(p, { replace: true });
  }, [canal, soloSinMapear, setParams]);

  const alternar = (id: string) => setAbierto((v) => (v === id ? null : id));

  const columnas: Columna<PedidoOnline>[] = [
    {
      clave: 'pedido',
      titulo: 'Pedido',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'titulo',
      render: (p) => (
        <button type="button" onClick={() => alternar(p.id)} aria-expanded={abierto === p.id} className="flex min-h-tactil w-full min-w-0 items-center gap-2 text-left">
          <Icono nombre={abierto === p.id ? 'chevronAbajo' : 'chevronDerecha'} tamano={16} clase="shrink-0 text-lab3" />
          <span className="min-w-0 flex-1">
            <CeldaDoble mono={false} principal={<span className="font-mono">#{p.numero}</span>} secundaria={`${NOMBRE_CANAL[p.canalId] ?? p.canalId} · ${fecha(p.creadoEnCanal)} ${hora(p.creadoEnCanal)}`} />
          </span>
        </button>
      ),
    },
    {
      clave: 'cliente',
      titulo: 'Cliente',
      ancho: 'minmax(0,1fr)',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (p) => <span className="text-lab2">{p.cliente?.nombre ?? p.clienteEmail ?? 'invitado'}</span>,
    },
    {
      clave: 'total',
      titulo: 'Total',
      ancho: '130px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (p) =>
        p.montoReembolsado > 0 ? (
          <span className="inline-flex flex-col gap-[2px]">
            <span className="num text-lab">{clp(p.total)}</span>
            <span className="num text-chico text-lab3">reembolsado {clp(p.montoReembolsado)}</span>
          </span>
        ) : (
          <span className="num text-lab">{clp(p.total)}</span>
        ),
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'cifra',
      render: (p) => {
        const tonoEstado = p.estadoCanal === 'completed' || p.estadoCanal === 'processing' ? 'ok' : p.estadoCanal === 'cancelled' || p.estadoCanal === 'refunded' ? 'peligro' : 'neutro';
        const anulado = p.discrepancias.some((d) => d.tipo === 'pedido_anulado');
        const sinStock = p.discrepancias.some((d) => d.tipo === 'pedido_sin_stock');
        return (
          <span className="inline-flex flex-wrap gap-1">
            <Insignia tono={tonoEstado}>{ETIQUETA_ESTADO_PEDIDO[p.estadoCanal] ?? p.estadoCanal}</Insignia>
            {anulado ? <Insignia tono="peligro">Revisar anulación</Insignia> : null}
            {sinStock ? <Insignia tono="alerta">Sin stock</Insignia> : null}
            {!p.ingeridoEn ? <Insignia>No ingerido</Insignia> : null}
          </span>
        );
      },
    },
    {
      clave: 'sinMapear',
      titulo: 'Sin mapear',
      ancho: '96px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (p) => (p.sinMapear > 0 ? <Insignia tono="alerta">{p.sinMapear}</Insignia> : <span className="num text-lab3">0</span>),
    },
  ];

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Pedidos online"
        subtitulo={datos ? `Pedidos leídos de las tiendas web · ${datos.total} pedido${datos.total === 1 ? '' : 's'}${soloSinMapear ? ' con líneas sin mapear' : ''}` : 'Pedidos leídos de las tiendas web'}
      />

      <Filtros>
        <Segmentado<string>
          fijo
          opciones={[
            { valor: 'todas', etiqueta: 'Todas las tiendas' },
            { valor: 'onplay_cl', etiqueta: 'onplay.cl' },
            { valor: 'onplaygames_cl', etiqueta: 'onplaygames.cl' },
          ]}
          valor={canal ?? 'todas'}
          onChange={(v) => {
            setCanal(!v || v === 'todas' ? null : v);
            setPagina(1);
          }}
        />
        <Segmentado<'todos' | 'si'>
          fijo
          opciones={[
            { valor: 'todos', etiqueta: 'Todos' },
            { valor: 'si', etiqueta: 'Con líneas sin mapear' },
          ]}
          valor={soloSinMapear ?? 'todos'}
          onChange={(v) => {
            setSoloSinMapear(v === 'si' ? 'si' : null);
            setPagina(1);
          }}
        />
      </Filtros>

      <Tabla
        columnas={columnas}
        filas={datos?.pedidos ?? []}
        clave={(p) => p.id}
        cargando={cargando}
        resumen={
          datos ? (
            <>
              <strong className="num font-semibold text-lab">{datos.total}</strong> pedido{datos.total === 1 ? '' : 's'}
              {soloSinMapear ? ' con líneas sin mapear' : ''}
              {canal ? ` · ${NOMBRE_CANAL[canal] ?? canal}` : ''}
            </>
          ) : (
            'Cargando…'
          )
        }
        resumenDerecha="Toca un pedido para ver sus líneas"
        vacio={<Vacio mensaje={soloSinMapear ? 'Todas las líneas ingeridas tienen producto.' : 'Todavía no se ingirió ningún pedido. La ingesta se enciende por canal en Sincronización.'} />}
        menu={(p) => [{ etiqueta: abierto === p.id ? 'Ocultar líneas' : 'Ver líneas', onClick: () => alternar(p.id) }]}
        detalle={(p) => (abierto === p.id ? <LineasPedido p={p} onMapear={(linea) => setMapeando({ pedido: p, linea })} /> : null)}
        pie={datos && datos.total > datos.porPagina ? <Paginacion pagina={pagina} porPagina={datos.porPagina} total={datos.total} onPagina={setPagina} sustantivo="pedidos" /> : undefined}
      />

      <DialogoMapear
        objetivo={mapeando}
        onCerrar={() => setMapeando(null)}
        onHecho={(titulo, detalle) => {
          avisar({ tono: 'ok', titulo, detalle });
          setMapeando(null);
          void cargar();
        }}
      />
    </div>
  );
}

function LineasPedido({ p, onMapear }: { p: PedidoOnline; onMapear: (l: LineaPedido) => void }) {
  return (
    <ul className="flex flex-col gap-3">
      {p.lineas.map((l) => (
        <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-cuerpo text-lab">
              <span className="num">{l.cantidad}×</span> {l.descripcion}
              {l.cantidadDevuelta > 0 ? <span className="text-chico text-peligro"> · {l.cantidadDevuelta} devuelta(s)</span> : null}
            </p>
            <p className="text-chico text-lab3">
              {l.externoSku ? `sku ${l.externoSku} · ` : ''}
              {clp(l.precioUnitario)} c/u ·{' '}
              {l.producto ? (
                <span className="text-lab2">
                  {l.producto.sku} {l.producto.nombre}
                  {l.producto.controlaStock ? '' : ' · sin control de stock'}
                </span>
              ) : (
                <span className="text-alerta">sin producto en el maestro</span>
              )}
            </p>
          </div>
          {!l.producto ? (
            <Boton ajustado onClick={() => onMapear(l)}>
              Vincular a un producto
            </Boton>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function DialogoMapear({ objetivo, onCerrar, onHecho }: { objetivo: { pedido: PedidoOnline; linea: LineaPedido } | null; onCerrar: () => void; onHecho: (titulo: string, detalle?: string) => void }) {
  const [q, setQ] = useState('');
  const [resultados, setResultados] = useState<ResultadoBusqueda[]>([]);
  const [elegido, setElegido] = useState<ResultadoBusqueda | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!objetivo) return;
    setQ(objetivo.linea.externoSku ?? '');
    setResultados([]);
    setElegido(null);
    setError('');
  }, [objetivo]);

  useEffect(() => {
    if (!objetivo || q.trim().length < 2) {
      setResultados([]);
      return;
    }
    const t = setTimeout(() => {
      api<{ resultados: ResultadoBusqueda[] }>(`/productos/buscar?q=${encodeURIComponent(q.trim())}`)
        .then((r) => setResultados(r.resultados.slice(0, 8)))
        .catch(() => setResultados([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, objetivo]);

  const confirmar = async () => {
    if (!objetivo || !elegido) return;
    setEnviando(true);
    setError('');
    try {
      const r = await api<{ movimientoId: string | null; cantidadNueva: number | null }>(
        `/sync/pedidos/${objetivo.pedido.id}/lineas/${objetivo.linea.id}/mapear`,
        { method: 'POST', body: JSON.stringify({ productoId: elegido.id }) },
      );
      onHecho(`Línea vinculada a ${elegido.sku}.`, r.movimientoId ? `Se descontó el stock del pedido: queda ${r.cantidadNueva} en la ubicación online.` : undefined);
    } catch (e) {
      setError(e instanceof ErrorApi ? (e.codigo === 'LINEA_YA_MAPEADA' ? 'Esa línea ya tiene producto.' : `No se pudo vincular (${e.codigo}).`) : 'Sin conexión.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      abierto={objetivo !== null}
      titulo="Vincular a un producto"
      sobreTitulo={objetivo ? `Pedido #${objetivo.pedido.numero} · ${NOMBRE_CANAL[objetivo.pedido.canalId] ?? objetivo.pedido.canalId}` : undefined}
      onCerrar={onCerrar}
      cerrable={!enviando}
      ancho={560}
    >
      {objetivo ? (
        <div className="flex flex-col gap-3">
          <p className="text-cuerpo text-lab">
            <span className="num">{objetivo.linea.cantidad}×</span> {objetivo.linea.descripcion}
            {objetivo.linea.externoSku ? <span className="text-chico text-lab3"> · sku {objetivo.linea.externoSku}</span> : null}
          </p>
          <Campo etiqueta="Buscar producto del maestro" value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="SKU, nombre o código de barras" />
          {resultados.length > 0 ? (
            <ul className="max-h-[280px] divide-y divide-sep overflow-y-auto rounded-campo border border-sep">
              {resultados.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setElegido(r)}
                    aria-pressed={elegido?.id === r.id}
                    className={`flex min-h-tactil w-full items-center justify-between gap-3 px-3 py-2 text-left ${elegido?.id === r.id ? 'bg-bg3 font-semibold' : ''}`}
                  >
                    <span className="min-w-0 text-cuerpo text-lab">
                      <span className="font-mono text-chico text-lab3">{r.sku}</span> {r.nombre}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="num text-chico text-lab2">{clp(r.precioVenta)}</span>
                      {elegido?.id === r.id ? <Icono nombre="check" tamano={16} clase="text-ac" /> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : q.trim().length >= 2 ? (
            <p className="text-chico text-lab3">Sin resultados.</p>
          ) : null}
          {elegido ? (
            <p className="text-chico text-lab2">
              Se vinculará a <span className="font-mono">{elegido.sku}</span>.{' '}
              {elegido.controlaStock === false ? 'El producto no controla stock: no se descuenta nada.' : 'Si el producto controla stock y el pedido está pagado, se descuenta ahora lo que la ingesta no pudo.'}
            </p>
          ) : null}
          <PieDialogo error={error || undefined}>
            <Boton ajustado onClick={onCerrar} deshabilitado={enviando}>
              Cancelar
            </Boton>
            <Boton ajustado variante="principal" cargando={enviando} deshabilitado={!elegido} onClick={() => void confirmar()}>
              Vincular
            </Boton>
          </PieDialogo>
        </div>
      ) : null}
    </Dialogo>
  );
}
