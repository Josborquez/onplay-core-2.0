// R-051 — Panel de la pizarra (/admin/pizarra, vendedor+). Una sola lectura (`GET /pizarra/panel`)
// alimenta las siete pestañas; se repite cada pocos segundos para ver lo que hagan otros. El vendedor
// maneja los cronómetros y pone escenas al aire; armar y editar el resto es de encargado y admin.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { Banner, Boton, Cargando, Insignia, Segmentado } from '../../components/base.js';
import { useSesion } from '../../sesion.js';
import { rolAlcanza } from '../../tipos.js';
import type { PanelPizarra } from '../../tiposPizarra.js';
import { Encabezado } from './util.js';
import { Ajustes } from './pizarra/Ajustes.js';
import { Calendario, Diapositivas, Huincha } from './pizarra/Contenido.js';
import { Cronometros } from './pizarra/Cronometros.js';
import { Escenas } from './pizarra/Escenas.js';
import { Juegos } from './pizarra/Juegos.js';

type Pestana = 'cronometros' | 'escenas' | 'pantallas' | 'calendario' | 'huincha' | 'juegos' | 'ajustes';

const PESTANAS: { valor: Pestana; etiqueta: string; soloEditor?: boolean }[] = [
  { valor: 'cronometros', etiqueta: 'Cronómetros' },
  { valor: 'escenas', etiqueta: 'Escenas' },
  { valor: 'pantallas', etiqueta: 'Pantallas', soloEditor: true },
  { valor: 'calendario', etiqueta: 'Calendario', soloEditor: true },
  { valor: 'huincha', etiqueta: 'Huincha', soloEditor: true },
  { valor: 'juegos', etiqueta: 'Juegos', soloEditor: true },
  { valor: 'ajustes', etiqueta: 'Ajustes', soloEditor: true },
];

/** Cada cuánto se vuelve a pedir el panel: seguido donde importa el reloj, más espaciado en el resto. */
const REFRESCO_MS: Record<Pestana, number> = {
  cronometros: 4000,
  escenas: 8000,
  pantallas: 20000,
  calendario: 20000,
  huincha: 20000,
  juegos: 20000,
  ajustes: 20000,
};

export function PizarraAdmin() {
  const { usuario } = useSesion();
  const editar = usuario ? rolAlcanza(usuario.rol, 'encargado') : false;
  const [panel, setPanel] = useState<PanelPizarra | null>(null);
  /** Hora del servidor menos la de este equipo: el reloj se calcula con la del servidor. */
  const [desfase, setDesfase] = useState(0);
  const [fallo, setFallo] = useState(false);
  const [pestana, setPestana] = useState<Pestana>('cronometros');
  // Cada lectura o cambio local sube el turno: una respuesta vieja que llega tarde se descarta.
  const turno = useRef(0);

  const recargar = useCallback(async () => {
    const mio = ++turno.current;
    try {
      const p = await api<PanelPizarra>('/pizarra/panel');
      if (mio !== turno.current) return;
      setDesfase(p.ahora - Date.now());
      setPanel(p);
      setFallo(false);
    } catch {
      if (mio === turno.current) setFallo(true);
    }
  }, []);

  /** Aplica al instante lo que devolvió una acción, sin esperar la próxima lectura. */
  const actualizar = useCallback((cambio: (p: PanelPizarra) => PanelPizarra, ahoraServidor?: number) => {
    turno.current++;
    if (ahoraServidor !== undefined) setDesfase(ahoraServidor - Date.now());
    setPanel((p) => (p ? cambio(p) : p));
  }, []);

  useEffect(() => {
    void recargar();
  }, [recargar]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) void recargar();
    }, REFRESCO_MS[pestana]);
    return () => window.clearInterval(id);
  }, [pestana, recargar]);

  const pestanas = PESTANAS.filter((p) => editar || !p.soloEditor);
  const activa: Pestana = pestanas.some((p) => p.valor === pestana) ? pestana : 'cronometros';
  const pantalla = panel?.pantallas.find((p) => p.clave === 'principal') ?? panel?.pantallas[0] ?? null;
  const alAire = panel?.escenas.find((e) => e.id === pantalla?.escenaId) ?? null;

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Pizarra"
        subtitulo="La pantalla de la tienda: tiempos de ronda, afiches, calendario y huincha"
        insignia={panel ? alAire ? <Insignia tono="ok">Al aire: {alAire.nombre}</Insignia> : <Insignia tono="alerta">Sin escena al aire</Insignia> : null}
        acciones={
          <Boton ajustado onClick={() => window.open('/pizarra', '_blank', 'noopener')}>
            Abrir pantalla de la TV
          </Boton>
        }
      />

      <div className="mb-4">
        <Segmentado<Pestana> fijo opciones={pestanas} valor={activa} onChange={(v) => v && setPestana(v)} />
      </div>

      {fallo ? (
        <div className="mb-4">
          <Banner
            tono="peligro"
            accion={
              <Boton ajustado onClick={() => void recargar()}>
                Reintentar
              </Boton>
            }
          >
            {panel ? 'Se perdió la conexión: lo que ves puede estar atrasado.' : 'No se pudo cargar la pizarra. Revisa la conexión.'}
          </Banner>
        </div>
      ) : null}

      {!panel ? (
        fallo ? null : (
          <Cargando />
        )
      ) : activa === 'cronometros' ? (
        <Cronometros panel={panel} recargar={recargar} editar={editar} desfase={desfase} actualizar={actualizar} />
      ) : activa === 'escenas' ? (
        <Escenas panel={panel} recargar={recargar} editar={editar} />
      ) : activa === 'pantallas' ? (
        <Diapositivas panel={panel} recargar={recargar} editar={editar} />
      ) : activa === 'calendario' ? (
        <Calendario panel={panel} recargar={recargar} editar={editar} />
      ) : activa === 'huincha' ? (
        <Huincha panel={panel} recargar={recargar} editar={editar} />
      ) : activa === 'juegos' ? (
        <Juegos panel={panel} recargar={recargar} editar={editar} />
      ) : (
        <Ajustes panel={panel} recargar={recargar} editar={editar} />
      )}
    </div>
  );
}
