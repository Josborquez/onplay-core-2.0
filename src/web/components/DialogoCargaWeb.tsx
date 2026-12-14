// R-048 — Carga inicial de stock desde las tiendas web. Al abrir pide la SIMULACIÓN
// (`POST /stock/carga-inicial-web`, dryRun por defecto) y muestra qué entraría: productos y unidades
// por tienda, la fecha de la lectura, lo que queda fuera y por qué. Solo «Cargar…» + confirmación
// aplica (`?dryRun=false`). No escribe en las tiendas ni toca productos que ya controlan stock.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ErrorApi } from '../api.js';
import { Selecto } from '../pantallas/admin/util.js';
import { fecha } from '../utils/formato.js';
import { Banner, Boton, Cargando, Dialogo, PieDialogo } from './base.js';
import { useConfirmar } from './Confirmar.js';

interface Ubicacion {
  id: string;
  codigo: string;
  nombre: string;
  esVenta: boolean;
}

interface CanalCarga {
  canalId: string;
  nombre: string;
  cargar: number;
  unidades: number;
  lecturaMasAntigua: string | null;
  lecturaMasReciente: string | null;
}

interface RespuestaCarga {
  dryRun: boolean;
  ubicacion: { id: string; codigo: string; nombre: string };
  resumen: {
    cargar: number;
    unidades: number;
    omitidos: { ya_controla: number; con_historia: number; no_inventariable: number; sin_cantidad: number; en_cero: number; conflicto: number };
  };
  canales: CanalCarga[];
  muestra: { productoId: string; sku: string; nombre: string; cantidad: number; canalId: string }[];
  conflictos: { sku: string; nombre: string; detalle: string }[];
  aplicados?: number;
  unidadesAplicadas?: number;
  totalFallidos?: number;
  fallidos?: { sku: string; nombre: string; detalle: string }[];
}

interface Props {
  abierto: boolean;
  ubicaciones: Ubicacion[];
  onCerrar: () => void;
  /** Se llama tras una carga real, con el texto del resultado. */
  onHecho: (detalle: string, fallidos: number) => void;
}

const UN_DIA = 24 * 60 * 60 * 1000;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function DialogoCargaWeb({ abierto, ubicaciones, onCerrar, onHecho }: Props) {
  const confirmar = useConfirmar();
  const [ubicacionId, setUbicacionId] = useState('');
  const [plan, setPlan] = useState<RespuestaCarga | null>(null);
  const [cargando, setCargando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [error, setError] = useState('');
  const [verLista, setVerLista] = useState(false);

  const simular = useCallback((ubicacion: string) => {
    setCargando(true);
    setError('');
    api<RespuestaCarga>('/stock/carga-inicial-web', { method: 'POST', body: JSON.stringify(ubicacion ? { ubicacionId: ubicacion } : {}) })
      .then((r) => {
        setPlan(r);
        setUbicacionId(r.ubicacion.id);
      })
      .catch((e) => setError(e instanceof ErrorApi && e.estado === 403 ? 'Solo un administrador puede cargar el stock inicial.' : 'No se pudo calcular la carga. Revisa la conexión y vuelve a intentar.'))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    if (!abierto) return;
    setPlan(null);
    setVerLista(false);
    setUbicacionId('');
    simular('');
  }, [abierto, simular]);

  const cambiarUbicacion = (id: string) => {
    setUbicacionId(id);
    simular(id);
  };

  const aplicar = async () => {
    if (!plan || plan.resumen.cargar === 0) return;
    const ok = await confirmar({
      titulo: `¿Cargar ${plural(plan.resumen.cargar, 'producto', 'productos')} en ${plan.ubicacion.nombre}?`,
      cuerpo: `Entrarán ${plural(plan.resumen.unidades, 'unidad', 'unidades')} como stock inicial y esos productos empezarán a controlar stock: cada venta descontará y no se podrá vender más de lo que haya. Queda registrado en el kardex y en la auditoría; no se deshace, se corrige con un ajuste o un recuento.`,
      accion: `Cargar ${plural(plan.resumen.cargar, 'producto', 'productos')}`,
      tono: 'principal',
    });
    if (!ok) return;
    setAplicando(true);
    setError('');
    try {
      const r = await api<RespuestaCarga>('/stock/carga-inicial-web?dryRun=false', { method: 'POST', body: JSON.stringify({ ubicacionId: plan.ubicacion.id }) });
      const fallidos = r.totalFallidos ?? 0;
      onHecho(
        `${plural(r.aplicados ?? 0, 'producto', 'productos')} y ${plural(r.unidadesAplicadas ?? 0, 'unidad', 'unidades')} entraron a ${r.ubicacion.nombre}.${fallidos > 0 ? ` ${plural(fallidos, 'producto quedó', 'productos quedaron')} fuera: ${(r.fallidos ?? []).slice(0, 3).map((f) => `${f.sku} (${f.detalle})`).join(', ')}.` : ''}`,
        fallidos,
      );
      onCerrar();
    } catch {
      setError('No se completó la carga. Lo que alcanzó a entrar quedó guardado; vuelve a abrir este diálogo para ver lo que falta.');
    } finally {
      setAplicando(false);
    }
  };

  const viejas = plan?.canales.filter((c) => c.cargar > 0 && c.lecturaMasAntigua && Date.now() - new Date(c.lecturaMasAntigua).getTime() > UN_DIA) ?? [];
  const o = plan?.resumen.omitidos;

  return (
    <Dialogo
      abierto={abierto}
      titulo="Cargar stock desde las tiendas web"
      subtitulo="Toma la cantidad que cada tienda dice tener y la deja como stock inicial de los productos que todavía no controlan stock."
      onCerrar={onCerrar}
      cerrable={!aplicando}
      ancho={560}
    >
      <div className="flex flex-col gap-4">
        <Selecto etiqueta="Ubicación donde entra" valor={ubicacionId} onValor={cambiarUbicacion} opciones={ubicaciones.map((u) => ({ valor: u.id, etiqueta: u.esVenta ? `${u.nombre} (de aquí vende el mostrador)` : u.nombre }))} />

        {!plan && cargando ? <Cargando texto="Calculando…" /> : null}

        {plan ? (
          <div className={`flex flex-col gap-4 transition-opacity ${cargando ? 'opacity-55' : ''}`} aria-busy={cargando || undefined}>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-tarjeta border border-sep px-4 py-3">
                <div className="text-rot font-semibold uppercase tracking-[.06em] text-lab3">Productos</div>
                <div className="num text-[28px] font-semibold leading-tight text-lab">{plan.resumen.cargar}</div>
              </div>
              <div className="rounded-tarjeta border border-sep px-4 py-3">
                <div className="text-rot font-semibold uppercase tracking-[.06em] text-lab3">Unidades</div>
                <div className="num text-[28px] font-semibold leading-tight text-lab">{plan.resumen.unidades}</div>
              </div>
            </div>

            <ul className="flex flex-col gap-1 text-cuerpo text-lab2">
              {plan.canales.map((c) => (
                <li key={c.canalId}>
                  <span className="font-semibold text-lab">{c.nombre}:</span>{' '}
                  {c.cargar > 0 ? (
                    <>
                      <span className="num">{plural(c.cargar, 'producto', 'productos')}</span>, <span className="num">{plural(c.unidades, 'unidad', 'unidades')}</span>
                      {c.lecturaMasAntigua ? <span className="text-lab3"> · leído el {fecha(c.lecturaMasAntigua)}</span> : null}
                    </>
                  ) : (
                    <span className="text-lab3">nada que cargar (la tienda no informa cantidades, o sus productos ya controlan stock)</span>
                  )}
                </li>
              ))}
            </ul>

            {viejas.length > 0 ? (
              <Banner tono="alerta">
                La cantidad de {viejas.map((c) => c.nombre).join(' y ')} se leyó hace más de un día. Conviene{' '}
                <Link to="/admin/sync" className="underline">
                  traer el catálogo en Tiendas web
                </Link>{' '}
                antes de cargar.
              </Banner>
            ) : null}

            {o ? (
              <p className="text-chico text-lab3">
                Quedan fuera: <span className="num">{o.ya_controla}</span> que ya controlan stock (no se tocan) · <span className="num">{o.en_cero}</span> que la tienda tiene en 0 (no se
                encienden en cero, porque no se podrían vender en el mesón) · <span className="num">{o.sin_cantidad}</span> sin cantidad informada
                {o.con_historia > 0 ? (
                  <>
                    {' '}
                    · <span className="num">{o.con_historia}</span> que controlaron stock antes y alguien lo apagó
                  </>
                ) : null}
                {o.no_inventariable > 0 ? (
                  <>
                    {' '}
                    · <span className="num">{o.no_inventariable}</span> servicios o entradas
                  </>
                ) : null}
                {o.conflicto > 0 ? (
                  <>
                    {' '}
                    · <span className="num text-alerta">{o.conflicto}</span> con cantidades distintas entre tiendas
                  </>
                ) : null}
                .
              </p>
            ) : null}

            {plan.conflictos.length > 0 ? (
              <ul className="flex flex-col gap-1 rounded-campo border border-alerta px-3 py-2 text-chico text-lab2">
                {plan.conflictos.slice(0, 5).map((c) => (
                  <li key={c.sku}>
                    <span className="font-mono">{c.sku}</span> {c.nombre}: {c.detalle}
                  </li>
                ))}
              </ul>
            ) : null}

            {plan.muestra.length > 0 ? (
              <div>
                <Boton ajustado onClick={() => setVerLista((v) => !v)}>
                  {verLista ? 'Ocultar la lista' : `Ver ${plan.resumen.cargar > plan.muestra.length ? `los primeros ${plan.muestra.length}` : `los ${plan.muestra.length}`}`}
                </Boton>
                {verLista ? (
                  <ul className="mt-2 flex max-h-[240px] flex-col overflow-y-auto rounded-campo border border-sep">
                    {plan.muestra.map((m) => (
                      <li key={m.productoId} className="flex items-center justify-between gap-3 border-b border-sep px-3 py-2 last:border-b-0">
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-cuerpo text-lab">{m.nombre}</span>
                          <span className="truncate font-mono text-chico text-lab3">{m.sku}</span>
                        </span>
                        <span className="num font-semibold text-lab">{m.cantidad}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <PieDialogo error={error || undefined}>
          <Boton ajustado onClick={onCerrar} deshabilitado={aplicando}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" onClick={() => void aplicar()} deshabilitado={!plan || cargando || aplicando || plan.resumen.cargar === 0}>
            {aplicando ? 'Cargando…' : plan && plan.resumen.cargar > 0 ? `Cargar ${plural(plan.resumen.cargar, 'producto', 'productos')}…` : 'Nada que cargar'}
          </Boton>
        </PieDialogo>
      </div>
    </Dialogo>
  );
}
