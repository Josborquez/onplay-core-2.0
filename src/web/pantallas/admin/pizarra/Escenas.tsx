// R-051 — Pestaña Escenas. La lista (cuál está al aire, «Poner al aire») la ve cualquiera de turno;
// armar, copiar, renombrar y borrar es de encargado y admin.
import { useState } from 'react';
import { Boton, Campo, Dialogo, Insignia, PieDialogo, Vacio } from '../../../components/base.js';
import { useConfirmar } from '../../../components/Confirmar.js';
import { MenuAcciones } from '../../../components/MenuAcciones.js';
import { useAvisos } from '../../../components/Toast.js';
import { ETIQUETA_BLOQUE, GRILLA_COLUMNAS, GRILLA_FILAS, type Bloque, type EscenaPizarra } from '../../../tiposPizarra.js';
import { Armador } from './Armador.js';
import { enviar, mensajeError, useGuardado, type PropsPestana } from './comun.js';

/** La escena en chico: cada bloque en su lugar de la grilla. */
function Miniatura({ bloques }: { bloques: Bloque[] }) {
  return (
    <div className="relative h-[72px] w-[128px] shrink-0 overflow-hidden rounded border border-sep bg-bg2" aria-hidden="true">
      {bloques.map((b) => (
        <span
          key={b.id}
          title={ETIQUETA_BLOQUE[b.tipo]}
          className={`absolute rounded-none border border-bg2 ${b.tipo === 'cronometro' ? 'bg-ac' : b.tipo === 'huincha' ? 'bg-rosa' : 'bg-lab3'} opacity-60`}
          style={{
            left: `${(b.x / GRILLA_COLUMNAS) * 100}%`,
            top: `${(b.y / GRILLA_FILAS) * 100}%`,
            width: `${(b.w / GRILLA_COLUMNAS) * 100}%`,
            height: `${(b.h / GRILLA_FILAS) * 100}%`,
          }}
        />
      ))}
    </div>
  );
}

function resumenBloques(bloques: Bloque[]): string {
  if (bloques.length === 0) return 'Vacía';
  const cuenta = new Map<string, number>();
  for (const b of bloques) cuenta.set(ETIQUETA_BLOQUE[b.tipo], (cuenta.get(ETIQUETA_BLOQUE[b.tipo]) ?? 0) + 1);
  return [...cuenta].map(([etiqueta, n]) => (n > 1 ? `${etiqueta} × ${n}` : etiqueta)).join(' · ');
}

export function Escenas({ panel, recargar, editar }: PropsPestana) {
  const { avisar } = useAvisos();
  const confirmar = useConfirmar();
  /** `nueva` o el id de la escena abierta en el armador. */
  const [armando, setArmando] = useState<string | null>(null);
  const [sucio, setSucio] = useState(false);
  const [renombrando, setRenombrando] = useState<EscenaPizarra | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);

  const pantalla = panel.pantallas.find((p) => p.clave === 'principal') ?? panel.pantallas[0] ?? null;
  const alAireId = pantalla?.escenaId ?? null;

  const ponerAlAire = async (escenaId: string, nombre: string): Promise<boolean> => {
    setOcupada(escenaId);
    try {
      await enviar('PUT', `/pizarra/pantallas/${pantalla?.id ?? 'principal'}`, { escenaId });
      avisar({ tono: 'ok', titulo: `«${nombre}» está al aire.`, detalle: 'La TV cambia en unos segundos.' });
      return true;
    } catch (e) {
      avisar({ tono: 'error', titulo: 'No se pudo poner al aire.', detalle: mensajeError(e) });
      return false;
    } finally {
      setOcupada(null);
      await recargar();
    }
  };

  const copiar = async (e: EscenaPizarra) => {
    try {
      await enviar('POST', '/pizarra/escenas', { nombre: `${e.nombre} (copia)`.slice(0, 60), bloques: e.bloques });
      avisar({ tono: 'ok', titulo: 'Escena copiada.', detalle: 'Ábrela para modificarla.' });
    } catch (err) {
      avisar({ tono: 'error', titulo: 'No se pudo copiar la escena.', detalle: mensajeError(err) });
    }
    await recargar();
  };

  const borrar = async (e: EscenaPizarra) => {
    const si = await confirmar({ titulo: '¿Borrar la escena?', cuerpo: `Se borra «${e.nombre}» con sus ${e.bloques.length} bloques. No se puede deshacer.`, accion: 'Borrar escena' });
    if (!si) return;
    try {
      await enviar('DELETE', `/pizarra/escenas/${e.id}`);
      avisar({ tono: 'ok', titulo: 'Escena borrada.' });
    } catch (err) {
      avisar({ tono: 'error', titulo: 'No se pudo borrar la escena.', detalle: mensajeError(err) });
    }
    await recargar();
  };

  const volver = async () => {
    if (sucio) {
      const si = await confirmar({ titulo: '¿Salir sin guardar?', cuerpo: 'La escena tiene cambios sin guardar. Si sales, se pierden.', accion: 'Salir sin guardar' });
      if (!si) return;
    }
    setArmando(null);
    setSucio(false);
  };

  if (armando && editar) {
    const escena = armando === 'nueva' ? null : panel.escenas.find((e) => e.id === armando) ?? null;
    return (
      <div className="flex flex-col gap-4">
        <div>
          <Boton ajustado variante="fantasma" icono="chevronIzquierda" onClick={() => void volver()}>
            Volver a las escenas
          </Boton>
        </div>
        {/* `key`: el armador guarda su propio borrador; solo se rearma al abrir otra escena. */}
        <Armador key={armando} escena={escena} panel={panel} alAireId={alAireId} recargar={recargar} ponerAlAire={ponerAlAire} onSucio={setSucio} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-chico text-lab3">La TV muestra una escena a la vez. «Poner al aire» la cambia en unos segundos.</p>
        {editar ? (
          <Boton ajustado variante="principal" icono="plus" onClick={() => setArmando('nueva')}>
            Nueva escena
          </Boton>
        ) : null}
      </div>

      <div className="rounded-tarjeta bg-bg shadow-tarjeta">
        {panel.escenas.length === 0 ? (
          <Vacio mensaje={editar ? 'Aún no hay escenas. Crea la primera.' : 'Aún no hay escenas. Pídele a un encargado que arme una.'} />
        ) : (
          <ul>
            {panel.escenas.map((e, i) => {
              const alAire = e.id === alAireId;
              return (
                <li key={e.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-sep' : ''}`}>
                  <Miniatura bloques={e.bloques} />
                  <div className="flex min-w-[160px] flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-lab">{e.nombre}</span>
                      {alAire ? <Insignia tono="ok">Al aire</Insignia> : null}
                    </div>
                    <span className="text-chico text-lab3">{resumenBloques(e.bloques)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {alAire ? null : (
                      <Boton ajustado variante="principal" cargando={ocupada === e.id} onClick={() => void ponerAlAire(e.id, e.nombre)}>
                        Poner al aire
                      </Boton>
                    )}
                    {editar ? (
                      <>
                        <Boton ajustado onClick={() => setArmando(e.id)}>
                          Armar
                        </Boton>
                        <MenuAcciones
                          items={[
                            { etiqueta: 'Copiar', onClick: () => void copiar(e) },
                            { etiqueta: 'Renombrar…', onClick: () => setRenombrando(e) },
                            { etiqueta: 'Borrar', onClick: () => void borrar(e), tono: 'peligro', separadorAntes: true, deshabilitado: alAire, motivo: 'Está al aire: pon otra primero.' },
                          ]}
                        />
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {renombrando ? (
        <DialogoRenombrar
          escena={renombrando}
          onCerrar={() => setRenombrando(null)}
          onListo={async () => {
            setRenombrando(null);
            await recargar();
          }}
        />
      ) : null}
    </div>
  );
}

function DialogoRenombrar({ escena, onCerrar, onListo }: { escena: EscenaPizarra; onCerrar: () => void; onListo: () => Promise<void> }) {
  const [nombre, setNombre] = useState(escena.nombre);
  const { guardando, error, setError, guardar } = useGuardado();
  const enviarlo = async () => {
    if (!nombre.trim()) return setError('Ponle un nombre a la escena.');
    if (await guardar(() => enviar('PATCH', `/pizarra/escenas/${escena.id}`, { nombre: nombre.trim() }))) await onListo();
  };
  return (
    <Dialogo abierto titulo="Renombrar la escena" onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} onFocus={(e) => e.currentTarget.select()} />
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            Guardar
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}
