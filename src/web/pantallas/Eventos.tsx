// R-042 — «Eventos» (vendedor+): los eventos de onplay.cl con su cupo, lo que se vendió por la
// página (con fecha y hora de pago) y lo cobrado en el mesón. «Cobrar en el mostrador» lleva la
// entrada a una venta normal de Core. Solo lectura hacia la tienda: la página no se entera de lo
// cobrado aquí, y la pantalla lo dice.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ErrorApi, api } from '../api.js';
import type { ProductoCache } from '../catalogo.js';
import { Banner, Boton, Cargando, Dialogo, Insignia, Segmentado, Vacio } from '../components/base.js';
import { clp, fecha, hora } from '../utils/formato.js';
import { Encabezado, TarjetaCifra } from './admin/util.js';

interface FechaEvento {
  fechaId: number;
  inicia: string | null;
  termina: string | null;
  estado: string;
  cupo: number | null;
  disponibles: number | null;
  ventaWebAbierta: boolean;
  precioDesde: number | null;
  agotado: boolean;
}

interface EventoResumen {
  eventoId: number;
  titulo: string;
  url: string;
  imagen: string | null;
  juegos: string[];
  lugar: string | null;
  fechas: FechaEvento[];
}

interface RespuestaEventos {
  eventos: EventoResumen[];
  total: number;
  pagina: number;
  paginas: number;
}

interface VentaWeb {
  pedidoId: number;
  numero: string;
  estado: string;
  grupo: 'pagado' | 'pendiente' | 'anulado';
  creadoEn: string;
  pagadoEn: string | null;
  medio: string | null;
  cantidad: number;
  total: number;
  jugadores: string[];
}

interface DetalleFecha {
  eventoId: number;
  titulo: string;
  url: string;
  imagen: string | null;
  fecha: FechaEvento & { cierreVentaWeb: string | null };
  entradas: { entradaId: number; productoExternoId: number; nombre: string; precio: number | null; disponibles: number | null; productoId: string | null; precioCore: number | null }[];
  web: { aviso: string | null; pagadas: number; pendientes: number; ultimaPagadaEn: string | null; ventas: VentaWeb[] };
  meson: { cantidad: number; ventas: { folio: string; creadoEn: string; cantidad: number; total: number; vendedor: string; cliente: string | null }[] };
  quedan: number | null;
}

type Estado = 'proximos' | 'pasados';

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function cuando(iso: string | null): string {
  if (!iso) return 'Sin fecha';
  const d = new Date(iso);
  // El día de la semana se calcula en hora de Chile, igual que `fecha()`.
  const dia = DIAS[new Date(d.toLocaleString('en-US', { timeZone: 'America/Santiago' })).getDay()];
  return `${dia} ${fecha(iso)} · ${hora(iso)}`;
}

function InsigniaVenta({ f }: { f: FechaEvento }) {
  if (f.estado !== 'scheduled') return <Insignia tono="peligro">{f.estado === 'cancelled' ? 'cancelado' : f.estado}</Insignia>;
  if (f.agotado || f.disponibles === 0) return <Insignia tono="alerta">agotado en la web</Insignia>;
  return f.ventaWebAbierta ? <Insignia tono="ok">venta web abierta</Insignia> : <Insignia>venta web cerrada</Insignia>;
}

function Cupo({ f }: { f: FechaEvento }) {
  if (f.cupo === null || f.disponibles === null) return <span className="text-chico text-lab3">Sin cupo definido</span>;
  const ocupados = Math.max(0, f.cupo - f.disponibles);
  const pct = f.cupo > 0 ? Math.min(100, Math.round((ocupados / f.cupo) * 100)) : 0;
  return (
    <div>
      <div className="h-[6px] overflow-hidden rounded-full bg-bg3" aria-hidden="true">
        <div className="h-full rounded-full bg-ac-relleno" style={{ width: `${pct}%` }} />
      </div>
      <p className="num mt-1 text-chico text-lab2">
        {ocupados} de {f.cupo} · quedan {f.disponibles} en la web
      </p>
    </div>
  );
}

const MENSAJES: Record<string, string> = {
  TIENDA_NO_RESPONDE: 'onplay.cl no respondió. Intenta de nuevo en un momento.',
  NO_ES_ENTRADA: 'Ese producto de la tienda no es una entrada de evento.',
  ENTRADA_NO_IMPORTABLE: 'No se pudo traer la entrada al catálogo de Core.',
  ENTRADA_INACTIVA: 'El producto de la entrada está inactivo en Core (sin precio o desactivado).',
  CANAL_SIN_CREDENCIALES: 'Faltan las claves de onplay.cl en el servidor.',
};

function mensajeDe(e: unknown): string {
  if (e instanceof ErrorApi) return MENSAJES[e.codigo] ?? `Error ${e.codigo}`;
  return 'Sin conexión con el servidor.';
}

function DialogoFecha({ eventoId, fechaId, onCerrar }: { eventoId: number; fechaId: number; onCerrar: () => void }) {
  const navegar = useNavigate();
  const [d, setD] = useState<DetalleFecha | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    api<DetalleFecha>(`/eventos/${eventoId}/fechas/${fechaId}`)
      .then((r) => vivo && setD(r))
      .catch((e) => vivo && setError(mensajeDe(e)));
    return () => {
      vivo = false;
    };
  }, [eventoId, fechaId]);

  const cobrar = async (externoId: number) => {
    setCobrando(externoId);
    setError(null);
    try {
      const { producto } = await api<{ producto: ProductoCache }>(`/eventos/entradas/${externoId}/preparar`, { method: 'POST', body: '{}' });
      // El mostrador recibe la entrada y la agrega a la venta (Mostrador.tsx lee `state.agregar`).
      navegar('/', { state: { agregar: producto } });
    } catch (e) {
      setError(mensajeDe(e));
      setCobrando(null);
    }
  };

  const sinCupo = d?.quedan === 0;
  const cancelado = d ? d.fecha.estado !== 'scheduled' : false;

  return (
    <Dialogo abierto titulo={d?.titulo ?? 'Evento'} subtitulo={d ? cuando(d.fecha.inicia) : undefined} onCerrar={onCerrar} ancho={720}>
      {error ? (
        <div className="mb-3">
          <Banner tono="peligro">{error}</Banner>
        </div>
      ) : null}
      {!d ? (
        error ? null : <Cargando texto="Leyendo onplay.cl…" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <TarjetaCifra
              grande
              rotulo="Vendidas en la página"
              valor={d.web.pagadas}
              detalle={d.web.ultimaPagadaEn ? `última: ${fecha(d.web.ultimaPagadaEn)} ${hora(d.web.ultimaPagadaEn)}` : d.web.pendientes > 0 ? `${d.web.pendientes} esperando pago` : 'ninguna todavía'}
            />
            <TarjetaCifra grande rotulo="Cobradas en el mesón" valor={d.meson.cantidad} detalle="ventas de Core" />
            <TarjetaCifra grande rotulo="Quedan" valor={d.quedan ?? '—'} detalle={d.fecha.cupo !== null ? `cupo ${d.fecha.cupo}` : 'sin cupo definido'} />
          </div>

          {d.meson.cantidad > 0 ? (
            <Banner tono="alerta">
              La página no se entera de lo cobrado en el mesón: onplay.cl sigue mostrando {d.fecha.disponibles ?? '—'} cupos. Quedan {d.quedan ?? '—'} de verdad.
            </Banner>
          ) : null}

          <section>
            <h3 className="mb-2 text-cuerpo font-semibold text-lab">Cobrar en el mesón</h3>
            {d.entradas.length === 0 ? (
              <p className="text-chico text-lab2">Esta fecha no tiene entradas configuradas en la página.</p>
            ) : (
              <ul className="divide-y divide-sep rounded-campo border border-sep">
                {d.entradas.map((t) => (
                  <li key={t.entradaId} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-cuerpo text-lab">{d.entradas.length > 1 ? t.nombre : 'Inscripción'}</p>
                      <p className="num text-chico text-lab2">
                        {t.precio !== null ? clp(t.precio) : 'sin precio'}
                        {t.precioCore !== null && t.precio !== null && t.precioCore !== t.precio ? ` en la página · ${clp(t.precioCore)} en Core` : ''}
                      </p>
                    </div>
                    <Boton
                      ajustado
                      variante="principal"
                      cargando={cobrando === t.productoExternoId}
                      deshabilitado={sinCupo || cancelado || (cobrando !== null && cobrando !== t.productoExternoId)}
                      motivoDeshabilitado={cancelado ? 'El evento no está vigente' : sinCupo ? 'No quedan cupos' : undefined}
                      onClick={() => void cobrar(t.productoExternoId)}
                    >
                      Cobrar en el mostrador
                    </Boton>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-cuerpo font-semibold text-lab">Vendidas en la página ({d.web.ventas.length})</h3>
            {d.web.aviso ? (
              <Banner tono="alerta">{d.web.aviso}</Banner>
            ) : d.web.ventas.length === 0 ? (
              <p className="text-chico text-lab2">Nadie ha comprado por la página.</p>
            ) : (
              <ul className="max-h-[260px] divide-y divide-sep overflow-y-auto rounded-campo border border-sep">
                {d.web.ventas.map((v) => (
                  <li key={v.pedidoId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className={`truncate text-cuerpo ${v.grupo === 'anulado' ? 'text-lab3 line-through' : 'text-lab'}`}>
                        {v.jugadores.length > 0 ? v.jugadores.join(', ') : 'Sin nombre'}
                      </p>
                      <p className="text-chico text-lab2">
                        Pedido #{v.numero} ·{' '}
                        {v.pagadoEn ? `pagado ${fecha(v.pagadoEn)} ${hora(v.pagadoEn)}` : `creado ${fecha(v.creadoEn)} ${hora(v.creadoEn)}`}
                        {v.medio ? ` · ${v.medio}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="num text-chico text-lab2">
                        {v.cantidad} × · {clp(v.total)}
                      </span>
                      <Insignia tono={v.grupo === 'pagado' ? 'ok' : v.grupo === 'pendiente' ? 'alerta' : 'peligro'}>
                        {v.grupo === 'pagado' ? 'pagado' : v.grupo === 'pendiente' ? 'espera pago' : 'anulado'}
                      </Insignia>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-cuerpo font-semibold text-lab">Cobradas en el mesón ({d.meson.ventas.length})</h3>
            {d.meson.ventas.length === 0 ? (
              <p className="text-chico text-lab2">Todavía no se cobra ninguna en el mesón.</p>
            ) : (
              <ul className="max-h-[200px] divide-y divide-sep overflow-y-auto rounded-campo border border-sep">
                {d.meson.ventas.map((v, i) => (
                  <li key={`${v.folio}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-cuerpo text-lab">{v.cliente ?? 'Sin cliente'}</p>
                      <p className="text-chico text-lab2">
                        <span className="font-mono">{v.folio}</span> · {fecha(v.creadoEn)} {hora(v.creadoEn)} · {v.vendedor}
                      </p>
                    </div>
                    <span className="num shrink-0 text-chico text-lab2">
                      {v.cantidad} × · {clp(v.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <a href={d.url} target="_blank" rel="noreferrer" className="text-chico text-lab2 underline">
            Ver el evento en onplay.cl
          </a>
        </div>
      )}
    </Dialogo>
  );
}

export function Eventos() {
  const [estado, setEstado] = useState<Estado>('proximos');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<RespuestaEventos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<{ eventoId: number; fechaId: number } | null>(null);

  const cargar = useCallback(async () => {
    setError(null);
    setDatos(null);
    try {
      setDatos(await api<RespuestaEventos>(`/eventos?estado=${estado}&pagina=${pagina}`));
    } catch (e) {
      setError(mensajeDe(e));
    }
  }, [estado, pagina]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const tarjetas = (datos?.eventos ?? []).flatMap((e) => e.fechas.map((f) => ({ e, f })));

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Eventos"
        subtitulo="Leídos de onplay.cl: cupos, ventas de la página y cobros del mesón"
        acciones={
          <Boton ajustado onClick={() => void cargar()}>
            Actualizar
          </Boton>
        }
      />
      <div className="mb-4">
        <Segmentado<Estado>
          fijo
          valor={estado}
          onChange={(v) => {
            setEstado(v ?? 'proximos');
            setPagina(1);
          }}
          opciones={[
            { valor: 'proximos', etiqueta: 'Próximos' },
            { valor: 'pasados', etiqueta: 'Pasados' },
          ]}
        />
      </div>

      {error ? (
        <Banner tono="peligro" accion={<Boton ajustado onClick={() => void cargar()}>Reintentar</Boton>}>
          {error}
        </Banner>
      ) : datos === null ? (
        <Cargando texto="Leyendo onplay.cl…" />
      ) : tarjetas.length === 0 ? (
        <Vacio mensaje={estado === 'proximos' ? 'No hay eventos próximos publicados en onplay.cl. Los que ya empezaron están en «Pasados».' : 'No hay eventos pasados.'} />
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tarjetas.map(({ e, f }) => (
              <li key={f.fechaId}>
                <button
                  type="button"
                  onClick={() => setAbierta({ eventoId: e.eventoId, fechaId: f.fechaId })}
                  className="flex h-full w-full flex-col overflow-hidden rounded-tarjeta bg-bg text-left shadow-tarjeta"
                >
                  {e.imagen ? <img src={e.imagen} alt="" loading="lazy" className="h-[140px] w-full object-cover" /> : <div className="h-[140px] w-full bg-bg3" />}
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <p className="line-clamp-2 text-cuerpo font-semibold text-lab">{e.titulo}</p>
                    <p className="text-chico text-lab2">
                      {cuando(f.inicia)}
                      {e.juegos.length > 0 ? ` · ${e.juegos.join(', ')}` : ''}
                    </p>
                    <Cupo f={f} />
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                      <InsigniaVenta f={f} />
                      {f.precioDesde !== null ? <span className="num text-cuerpo font-semibold text-lab">{clp(f.precioDesde)}</span> : null}
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {datos.paginas > 1 ? (
            <div className="mt-4 flex items-center justify-center gap-3">
              <Boton ajustado deshabilitado={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
                Anterior
              </Boton>
              <span className="num text-chico text-lab2">
                Página {datos.pagina} de {datos.paginas}
              </span>
              <Boton ajustado deshabilitado={pagina >= datos.paginas} onClick={() => setPagina((p) => p + 1)}>
                Siguiente
              </Boton>
            </div>
          ) : null}
        </>
      )}

      {abierta ? <DialogoFecha eventoId={abierta.eventoId} fechaId={abierta.fechaId} onCerrar={() => setAbierta(null)} /> : null}
    </div>
  );
}
