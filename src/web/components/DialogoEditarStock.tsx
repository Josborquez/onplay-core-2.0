// R-050 — Editar el stock de un producto: la persona escribe CUÁNTO HAY en una ubicación y el
// servidor registra la diferencia como movimiento (`POST /stock/fijar`). Si el producto no
// controlaba stock, esto lo enciende (como un recuento de una línea). Nota obligatoria.
import { useEffect, useState } from 'react';
import { ErrorApi, api } from '../api.js';
import { Selecto } from '../pantallas/admin/util.js';
import { Boton, Campo, Cargando, Dialogo, PieDialogo } from './base.js';

interface StockProducto {
  controlaStock: boolean;
  ubicaciones: { id: string; codigo: string; nombre: string; esVenta: boolean; cantidad: number }[];
}

interface Props {
  abierto: boolean;
  producto: { id: string; nombre: string; sku: string } | null;
  /** Ubicación preseleccionada; sin ella, la de venta. */
  ubicacionInicialId?: string | null;
  onCerrar: () => void;
  /** Stock guardado: el padre recarga y avisa. */
  onHecho: (mensaje: string) => void;
}

interface Respuesta {
  cantidadAnterior: number;
  cantidadNueva: number;
  diferencia: number;
  encendido: boolean;
}

const MENSAJES: Record<string, string> = {
  NOTA_REQUERIDA: 'Escribe una nota: sin ella el cambio no se puede auditar.',
  CANTIDAD_INVALIDA: 'La cantidad debe ser un número entero, 0 o más.',
  PRODUCTO_SIN_STOCK: 'Un servicio no tiene stock.',
  UBICACION_NO_ENCONTRADA: 'Esa ubicación ya no está activa.',
  STOCK_INSUFICIENTE: 'El stock cambió mientras editabas. Cierra y vuelve a abrir para ver la cantidad vigente.',
};

export function DialogoEditarStock({ abierto, producto, ubicacionInicialId, onCerrar, onHecho }: Props) {
  const [stock, setStock] = useState<StockProducto | null>(null);
  const [ubicacionId, setUbicacionId] = useState('');
  const [cantidad, setCantidad] = useState<number | ''>('');
  const [nota, setNota] = useState('');
  const [intentado, setIntentado] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!abierto || !producto) return;
    setStock(null);
    setCantidad('');
    setNota('');
    setIntentado(false);
    setError('');
    let vivo = true;
    api<StockProducto>(`/productos/${producto.id}/stock`)
      .then((s) => {
        if (!vivo) return;
        setStock(s);
        const venta = s.ubicaciones.find((u) => u.esVenta)?.id ?? s.ubicaciones[0]?.id ?? '';
        setUbicacionId(ubicacionInicialId && s.ubicaciones.some((u) => u.id === ubicacionInicialId) ? ubicacionInicialId : venta);
      })
      .catch(() => {
        if (vivo) setError('No se pudo leer el stock del producto.');
      });
    return () => {
      vivo = false;
    };
  }, [abierto, producto, ubicacionInicialId]);

  const ubicacion = stock?.ubicaciones.find((u) => u.id === ubicacionId);
  const actual = ubicacion?.cantidad ?? 0;
  const controla = stock?.controlaStock ?? false;
  const diferencia = cantidad === '' ? null : cantidad - actual;
  // Sin control, escribir 0 también es un cambio: enciende el control en cero.
  const sinCambio = cantidad !== '' && diferencia === 0 && controla;
  const errorCantidad = intentado && cantidad === '' ? 'Escribe cuántas unidades hay.' : undefined;
  const errorNota = intentado && nota.trim() === '' ? 'La nota es obligatoria.' : undefined;

  const guardar = async () => {
    if (!producto || !ubicacion) return;
    setIntentado(true);
    if (cantidad === '' || nota.trim() === '' || sinCambio) return;
    setGuardando(true);
    setError('');
    try {
      const r = await api<Respuesta>('/stock/fijar', {
        method: 'POST',
        body: JSON.stringify({ productoId: producto.id, ubicacionId, cantidad, nota: nota.trim() }),
      });
      onHecho(
        `${producto.nombre}: ${r.cantidadAnterior} → ${r.cantidadNueva} en ${ubicacion.nombre}` +
          (r.diferencia !== 0 ? ` (${r.diferencia > 0 ? '+' : ''}${r.diferencia})` : '') +
          (r.encendido ? '. Desde ahora controla stock.' : '.'),
      );
      onCerrar();
    } catch (e) {
      setError(e instanceof ErrorApi ? MENSAJES[e.codigo] ?? `No se pudo guardar (${e.codigo}).` : 'Sin conexión: editar el stock necesita el servidor.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialogo abierto={abierto} titulo="Editar stock" subtitulo={producto ? producto.nombre : undefined} sobreTitulo={producto?.sku} onCerrar={onCerrar} cerrable={!guardando} ancho={480}>
      {producto ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          {!stock && !error ? <Cargando texto="Leyendo el stock…" /> : null}

          {stock ? (
            <>
              {!controla ? (
                <p className="rounded-campo border border-alerta px-3 py-2 text-chico text-lab2">
                  Este producto todavía no controla stock. Al guardar empezará a controlarlo: cada venta descontará y no se podrá vender más de lo que haya.
                </p>
              ) : null}

              <Selecto
                etiqueta="Ubicación"
                valor={ubicacionId}
                onValor={(v) => {
                  setUbicacionId(v);
                  setCantidad('');
                }}
                opciones={stock.ubicaciones.map((u) => ({ valor: u.id, etiqueta: `${u.nombre}${controla ? ` · hay ${u.cantidad}` : ''}` }))}
              />

              <div className="grid grid-cols-2 items-start gap-3">
                <div>
                  <span className="mb-1 block text-chico text-lab2">Según el sistema</span>
                  <div className="num flex h-tactil items-center text-[20px] font-semibold text-lab">{controla ? actual : '—'}</div>
                </div>
                <Campo
                  etiqueta="Cuántas hay"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={cantidad}
                  onChange={(e) => setCantidad(e.target.value === '' ? '' : Math.max(0, Math.floor(Number(e.target.value))))}
                  error={errorCantidad}
                  autoFocus
                />
              </div>

              <Campo etiqueta="Nota (obligatoria)" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: conté la vitrina, faltaba una caja" error={errorNota} />

              {cantidad !== '' ? (
                <p className="text-chico text-lab2" role="status">
                  {sinCambio ? (
                    'Es la misma cantidad que ya tiene: no hay nada que guardar.'
                  ) : controla ? (
                    <>
                      {ubicacion?.nombre} pasará de <span className="num">{actual}</span> a <span className="num font-semibold text-lab">{cantidad}</span> (ajuste de{' '}
                      <span className="num">
                        {(diferencia ?? 0) > 0 ? '+' : ''}
                        {diferencia}
                      </span>
                      ). Queda en el kardex con tu nota.
                    </>
                  ) : (
                    <>
                      {ubicacion?.nombre} quedará con <span className="num font-semibold text-lab">{cantidad}</span> como stock inicial.
                    </>
                  )}
                </p>
              ) : null}
            </>
          ) : null}

          <PieDialogo error={error || undefined}>
            <Boton ajustado onClick={onCerrar} deshabilitado={guardando}>
              Cancelar
            </Boton>
            <Boton ajustado variante="principal" type="submit" deshabilitado={!stock || guardando || sinCambio}>
              {guardando ? 'Guardando…' : cantidad !== '' && !sinCambio ? `Dejar en ${cantidad}` : 'Guardar'}
            </Boton>
          </PieDialogo>
        </form>
      ) : null}
    </Dialogo>
  );
}
