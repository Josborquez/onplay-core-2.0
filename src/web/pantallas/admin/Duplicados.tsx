// V9 — Duplicados (05-SDD §7; rediseño v2, R-047): dos tarjetas lado a lado, de a un par.
// Nunca hay fusión automática (02-SDD §6.6): "Conservar este" llama a
// POST /productos/:id/fusionar (F11) con el otro como absorbido, previa
// confirmación. "No son el mismo" no tiene endpoint (§14 H6) y no se muestra.
// v2: encabezado con subtítulo, botones ajustados, el resultado de la fusión y los fallos llegan
// como avisos al pie, y al recargar los pares anteriores quedan a la vista (sin «Cargando…»).
import { useCallback, useEffect, useState } from 'react';
import { api, ErrorApi } from '../../api.js';
import { useEnLinea } from '../../tema.js';
import { ETIQUETA_TIPO, type ProductoAdmin } from '../../tipos.js';
import { clp } from '../../utils/formato.js';
import { Boton, Cargando, Insignia, Vacio } from '../../components/base.js';
import { useConfirmar } from '../../components/Confirmar.js';
import { useAvisos } from '../../components/Toast.js';
import { Encabezado } from './util.js';

const normalizar = (s: string) =>
  s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

interface Par {
  marcado: ProductoAdmin;
  candidato: ProductoAdmin | null;
}

function Tarjeta({
  producto,
  otro,
  ocupado,
  bloqueado,
  onConservar,
}: {
  producto: ProductoAdmin;
  otro: ProductoAdmin | null;
  ocupado: boolean;
  /** Hay otra fusión o una recarga en curso: no se dispara una segunda. */
  bloqueado: boolean;
  onConservar: (sobrevive: ProductoAdmin, absorbido: ProductoAdmin) => void;
}) {
  const enLinea = useEnLinea();
  const puedeFusionar = otro !== null && enLinea && !ocupado && !bloqueado;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-tarjeta border border-sep bg-bg p-4">
      <div className="min-w-0">
        <p className="text-cuerpo text-lab">{producto.nombre}</p>
        <p className="font-mono text-chico text-lab3">{producto.sku}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="num text-[16px] font-semibold text-lab">{clp(producto.precioVenta)}</span>
        <Insignia>{ETIQUETA_TIPO[producto.tipo]}</Insignia>
        {!producto.activo ? <Insignia>Inactivo</Insignia> : null}
      </div>
      <div className="mt-auto">
        <Boton
          ajustado
          deshabilitado={!puedeFusionar}
          cargando={ocupado}
          motivoDeshabilitado={
            otro === null
              ? 'Sin par identificado no hay nada que fusionar.'
              : !enLinea
                ? 'Necesitas conexión para esto.'
                : undefined
          }
          onClick={() => otro && onConservar(producto, otro)}
        >
          Conservar este
        </Boton>
      </div>
    </div>
  );
}

export function Duplicados() {
  const confirmar = useConfirmar();
  const { avisar } = useAvisos();
  const [pares, setPares] = useState<Par[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [fusionando, setFusionando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      // Los marcados son pocos (§6.6): con tope de 100 alcanza para la revisión.
      const r = await api<{ productos: ProductoAdmin[] }>('/productos?posibleDuplicado=true&limit=100');
      // El par del marcado es el producto ya existente con el mismo nombre normalizado.
      const resultado: Par[] = [];
      for (const marcado of r.productos) {
        const q = encodeURIComponent(marcado.nombre.slice(0, 60));
        const candidatos = await api<{ productos: ProductoAdmin[] }>(`/productos?q=${q}&limit=10`);
        const candidato =
          candidatos.productos.find(
            (p) => p.id !== marcado.id && normalizar(p.nombre) === normalizar(marcado.nombre),
          ) ?? null;
        resultado.push({ marcado, candidato });
      }
      setPares(resultado);
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudieron cargar los duplicados.',
        detalle: 'Revisa la conexión y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
  }, [avisar]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const fusionar = useCallback(
    async (sobrevive: ProductoAdmin, absorbido: ProductoAdmin) => {
      const seguro = await confirmar({
        titulo: `¿Fusionar «${absorbido.nombre}» en «${sobrevive.nombre}»?`,
        cuerpo: (
          <>
            Se conserva <strong className="font-semibold text-lab">{sobrevive.nombre}</strong> ({sobrevive.sku}) y <strong className="font-semibold text-lab">{absorbido.nombre}</strong> ({absorbido.sku}) queda inactivo. Sus vínculos con las tiendas pasan al conservado. Queda auditado.
          </>
        ),
        accion: 'Fusionar',
        tono: 'principal',
      });
      if (!seguro) return;
      setFusionando(sobrevive.id);
      try {
        await api(`/productos/${sobrevive.id}/fusionar`, {
          method: 'POST',
          body: JSON.stringify({ productoAbsorbidoId: absorbido.id }),
        });
        avisar({
          tono: 'ok',
          titulo: 'Productos fusionados.',
          detalle: `Se conservó ${sobrevive.sku}; ${absorbido.sku} quedó inactivo.`,
        });
        await cargar();
      } catch (e) {
        const detalle = e instanceof ErrorApi && typeof e.cuerpo.detalle === 'string' ? `${e.cuerpo.detalle} ` : '';
        avisar({ tono: 'error', titulo: 'No se pudo fusionar.', detalle: `${detalle}Intenta de nuevo.` });
      } finally {
        setFusionando(null);
      }
    },
    [cargar, confirmar, avisar],
  );

  const sinPar = pares ? pares.filter((p) => p.candidato === null).length : 0;

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Duplicados"
        subtitulo={
          pares === null
            ? 'Posibles duplicados del catálogo'
            : pares.length === 0
              ? 'Sin posibles duplicados por revisar'
              : `${pares.length} posible${pares.length === 1 ? '' : 's'} duplicado${pares.length === 1 ? '' : 's'} por revisar${sinPar > 0 ? ` · ${sinPar} sin par identificado` : ''} · nunca se fusiona solo: tú eliges cuál se conserva`
        }
      />
      {pares === null ? (
        cargando ? (
          <Cargando />
        ) : (
          <div className="rounded-tarjeta bg-bg px-4 shadow-tarjeta">
            <Vacio
              mensaje="No se pudieron cargar los duplicados. Revisa la conexión y vuelve a intentar."
              accion={
                <Boton ajustado onClick={() => void cargar()}>
                  Reintentar
                </Boton>
              }
            />
          </div>
        )
      ) : pares.length === 0 ? (
        <div className="rounded-tarjeta bg-bg px-4 shadow-tarjeta">
          <Vacio mensaje="No hay posibles duplicados pendientes. La próxima importación puede marcar nuevos." />
        </div>
      ) : (
        <div className={`flex flex-col gap-4 transition-opacity ${cargando ? 'opacity-55' : ''}`} aria-busy={cargando || undefined}>
          {pares.map((par) => (
            <div key={par.marcado.id} className="flex flex-col gap-3 rounded-tarjeta bg-bg p-3 shadow-tarjeta sm:flex-row">
              <Tarjeta
                producto={par.marcado}
                otro={par.candidato}
                ocupado={fusionando === par.marcado.id}
                bloqueado={cargando || fusionando !== null}
                onConservar={(s, a) => void fusionar(s, a)}
              />
              {par.candidato ? (
                <Tarjeta
                  producto={par.candidato}
                  otro={par.marcado}
                  ocupado={fusionando === par.candidato.id}
                  bloqueado={cargando || fusionando !== null}
                  onConservar={(s, a) => void fusionar(s, a)}
                />
              ) : (
                <div className="flex min-w-0 flex-1 items-center rounded-tarjeta border border-sep bg-bg2 p-4">
                  <p className="text-cuerpo text-lab2">
                    No se encontró el par por nombre. Búscalo en Productos antes de decidir.
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
