// R-051 — Pestaña Cronómetros (vendedor+). Cada tiempo es una tarjeta con su reloj vivo, calculado
// aquí mismo con la hora de término y el desfase con el servidor (igual que la TV). El orden de las
// tarjetas define el «puesto» que toma cada cronómetro visible en las escenas.
import { useEffect, useState } from 'react';
import { Boton, Campo, Dialogo, Insignia, PieDialogo, Vacio } from '../../../components/base.js';
import { useConfirmar } from '../../../components/Confirmar.js';
import { MenuAcciones } from '../../../components/MenuAcciones.js';
import { useAvisos } from '../../../components/Toast.js';
import { comoReloj, faseReloj, formatearReloj, restanteAhora, type CronometroPizarra, type PanelPizarra } from '../../../tiposPizarra.js';
import { Selecto } from '../util.js';
import { aEntero, enviar, mensajeError, moverId, useGuardado, type PropsPestana } from './comun.js';

interface Props extends PropsPestana {
  desfase: number;
  actualizar: (cambio: (p: PanelPizarra) => PanelPizarra, ahoraServidor?: number) => void;
}

type DialogoAbierto = { tipo: 'nuevo' } | { tipo: 'renombrar'; crono: CronometroPizarra } | { tipo: 'duracion'; crono: CronometroPizarra };

const ESTADO: Record<CronometroPizarra['estado'], { texto: string; tono: 'neutro' | 'ok' | 'alerta' }> = {
  detenido: { texto: 'Sin partir', tono: 'neutro' },
  corriendo: { texto: 'Corriendo', tono: 'ok' },
  pausado: { texto: 'En pausa', tono: 'alerta' },
};

const COLOR_FASE = { espera: 'text-lab2', normal: 'text-lab', final: 'text-alerta', fin: 'text-peligro' } as const;

export function Cronometros({ panel, recargar, desfase, actualizar }: Props) {
  const { avisar } = useAvisos();
  const confirmar = useConfirmar();
  const [dialogo, setDialogo] = useState<DialogoAbierto | null>(null);
  const [ahora, setAhora] = useState(() => Date.now() + desfase);

  useEffect(() => {
    setAhora(Date.now() + desfase);
    const id = window.setInterval(() => setAhora(Date.now() + desfase), 250);
    return () => window.clearInterval(id);
  }, [desfase]);

  const cronos = panel.cronometros;
  const visibles = cronos.filter((c) => c.visible);
  const hayJuegos = panel.juegos.some((j) => j.activo && j.formatos.length > 0);

  const fallo = (e: unknown) => {
    avisar({ tono: 'error', titulo: 'No se pudo hacer el cambio.', detalle: mensajeError(e) });
    void recargar();
  };
  const poner = (c: CronometroPizarra, ahoraServidor?: number) =>
    actualizar((p) => ({ ...p, cronometros: p.cronometros.map((x) => (x.id === c.id ? c : x)) }), ahoraServidor);

  const accion = async (c: CronometroPizarra, cuerpo: { tipo: 'iniciar' | 'pausar' | 'reiniciar' } | { tipo: 'ajustar' | 'duracion'; segundos: number }) => {
    try {
      const { ahora: ahoraServidor, ...nuevo } = await enviar<CronometroPizarra & { ahora: number }>('POST', `/pizarra/cronometros/${c.id}/accion`, cuerpo);
      poner(nuevo, ahoraServidor);
    } catch (e) {
      fallo(e);
    }
  };

  const reiniciar = async (c: CronometroPizarra) => {
    if (c.estado === 'corriendo') {
      const si = await confirmar({
        titulo: '¿Reiniciar el cronómetro?',
        cuerpo: `«${c.titulo}» de ${c.juegoNombre} está corriendo. Vuelve a ${c.sinLimite ? 'cero' : formatearReloj(c.duracionSeg)} y queda sin partir.`,
        accion: 'Reiniciar',
      });
      if (!si) return;
    }
    await accion(c, { tipo: 'reiniciar' });
  };

  const cambiarVisible = async (c: CronometroPizarra) => {
    try {
      poner(await enviar<CronometroPizarra>('PATCH', `/pizarra/cronometros/${c.id}`, { visible: !c.visible }));
    } catch (e) {
      fallo(e);
    }
  };

  const mover = async (c: CronometroPizarra, delta: -1 | 1) => {
    const ids = moverId(cronos.map((x) => x.id), c.id, delta);
    if (!ids) return;
    try {
      await enviar('POST', '/pizarra/cronometros/orden', { ids });
      await recargar();
    } catch (e) {
      fallo(e);
    }
  };

  const quitar = async (c: CronometroPizarra) => {
    const si = await confirmar({
      titulo: '¿Quitar el cronómetro?',
      cuerpo: `Se quita «${c.titulo}» de ${c.juegoNombre}${c.estado === 'corriendo' ? ', que está corriendo' : ''}. Los que siguen suben un puesto en la TV.`,
      accion: 'Quitar',
    });
    if (!si) return;
    try {
      await enviar('DELETE', `/pizarra/cronometros/${c.id}`);
      avisar({ tono: 'ok', titulo: 'Cronómetro quitado.' });
      await recargar();
    } catch (e) {
      fallo(e);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-chico text-lab3">
          {cronos.length === 0
            ? 'Sin cronómetros.'
            : `${cronos.length} cronómetro${cronos.length === 1 ? '' : 's'} · ${visibles.length} en la TV. El orden define el puesto que toma cada uno en la escena.`}
        </p>
        <Boton ajustado variante="principal" icono="plus" deshabilitado={!hayJuegos} motivoDeshabilitado="No hay juegos activos con formatos." onClick={() => setDialogo({ tipo: 'nuevo' })}>
          Nuevo cronómetro
        </Boton>
      </div>

      {cronos.length === 0 ? (
        <div className="rounded-tarjeta bg-bg shadow-tarjeta">
          <Vacio mensaje="Crea un cronómetro eligiendo el juego y el formato: parte con su tiempo oficial." />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cronos.map((c, i) => {
            const valor = restanteAhora(comoReloj(c), ahora);
            const fase = faseReloj(c, valor);
            const puesto = c.visible ? visibles.indexOf(c) + 1 : null;
            return (
              <article key={c.id} className={`flex flex-col gap-3 rounded-tarjeta bg-bg p-4 shadow-tarjeta ${c.visible ? '' : 'opacity-70'}`}>
                <header className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    {c.logoUrl ? <img src={c.logoUrl} alt="" className="h-[36px] w-[56px] shrink-0 object-contain" /> : null}
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-semibold text-lab">{c.juegoNombre}</span>
                      <span className="truncate text-chico text-lab3">{c.formatoNombre}</span>
                    </div>
                  </div>
                  <MenuAcciones
                    items={[
                      { etiqueta: 'Renombrar la ronda…', onClick: () => setDialogo({ tipo: 'renombrar', crono: c }) },
                      {
                        etiqueta: 'Cambiar el tiempo…',
                        onClick: () => setDialogo({ tipo: 'duracion', crono: c }),
                        deshabilitado: c.sinLimite || c.estado !== 'detenido',
                        motivo: c.sinLimite ? 'Sin límite: cuenta hacia arriba.' : 'Solo antes de partir. Reinícialo primero.',
                      },
                      { etiqueta: c.visible ? 'Ocultar en la TV' : 'Mostrar en la TV', onClick: () => void cambiarVisible(c) },
                      { etiqueta: 'Subir un puesto', onClick: () => void mover(c, -1), deshabilitado: i === 0, separadorAntes: true },
                      { etiqueta: 'Bajar un puesto', onClick: () => void mover(c, 1), deshabilitado: i === cronos.length - 1 },
                      { etiqueta: 'Quitar', onClick: () => void quitar(c), tono: 'peligro', separadorAntes: true },
                    ]}
                  />
                </header>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-lab">{c.titulo}</span>
                  <Insignia tono={ESTADO[c.estado].tono}>{ESTADO[c.estado].texto}</Insignia>
                  {puesto ? <Insignia>Puesto {puesto}.º</Insignia> : <Insignia tono="alerta">Oculto en la TV</Insignia>}
                </div>

                <div className="flex flex-col">
                  <span className={`num text-[52px] font-semibold leading-none tracking-[-0.03em] ${COLOR_FASE[fase]}`} aria-live="off">
                    {formatearReloj(valor)}
                  </span>
                  <span className="mt-1 min-h-[18px] text-chico text-lab3">
                    {c.sinLimite
                      ? 'Sin límite: cuenta hacia arriba.'
                      : fase === 'fin'
                        ? <span className="font-semibold text-peligro">Tiempo cumplido{c.aviso ? ` · ${c.aviso}` : ''}</span>
                        : fase === 'final'
                          ? <span className="font-semibold text-alerta">Últimos 5 minutos</span>
                          : `Ronda de ${formatearReloj(c.duracionSeg)}`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {c.estado === 'corriendo' ? (
                    <Boton ajustado onClick={() => void accion(c, { tipo: 'pausar' })}>
                      Pausar
                    </Boton>
                  ) : (
                    <Boton ajustado variante="principal" onClick={() => void accion(c, { tipo: 'iniciar' })}>
                      {c.estado === 'pausado' ? 'Reanudar' : 'Iniciar'}
                    </Boton>
                  )}
                  <Boton ajustado variante="fantasma" deshabilitado={c.estado === 'detenido'} onClick={() => void reiniciar(c)}>
                    Reiniciar
                  </Boton>
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-sep pt-3">
                  <span className="mr-1 text-chico text-lab3">Minutos</span>
                  {([-5, -1, 1, 5] as const).map((m) => (
                    <Boton key={m} ajustado onClick={() => void accion(c, { tipo: 'ajustar', segundos: m * 60 })}>
                      {m > 0 ? `+${m}` : `−${Math.abs(m)}`}
                    </Boton>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {dialogo?.tipo === 'nuevo' ? (
        <DialogoNuevo
          panel={panel}
          onCerrar={() => setDialogo(null)}
          onListo={async () => {
            setDialogo(null);
            avisar({ tono: 'ok', titulo: 'Cronómetro creado.', detalle: 'Parte cuando toques Iniciar.' });
            await recargar();
          }}
        />
      ) : null}
      {dialogo?.tipo === 'renombrar' ? (
        <DialogoRenombrar
          crono={dialogo.crono}
          onCerrar={() => setDialogo(null)}
          onListo={(c) => {
            setDialogo(null);
            poner(c);
          }}
        />
      ) : null}
      {dialogo?.tipo === 'duracion' ? (
        <DialogoDuracion
          crono={dialogo.crono}
          onCerrar={() => setDialogo(null)}
          onListo={(c, ahoraServidor) => {
            setDialogo(null);
            poner(c, ahoraServidor);
          }}
        />
      ) : null}
    </div>
  );
}

function DialogoNuevo({ panel, onCerrar, onListo }: { panel: PanelPizarra; onCerrar: () => void; onListo: () => Promise<void> }) {
  const juegos = panel.juegos.filter((j) => j.activo && j.formatos.length > 0);
  const [juegoId, setJuegoId] = useState(juegos[0]?.id ?? '');
  const juego = juegos.find((j) => j.id === juegoId) ?? null;
  const [formatoId, setFormatoId] = useState(juego?.formatos[0]?.id ?? '');
  const [titulo, setTitulo] = useState(`Ronda ${panel.cronometros.length + 1}`);
  const { guardando, error, setError, guardar } = useGuardado();
  const formato = juego?.formatos.find((f) => f.id === formatoId) ?? null;

  const crear = async () => {
    if (!formato) return setError('Elige el juego y el formato.');
    if (!titulo.trim()) return setError('Escribe el nombre de la ronda.');
    if (await guardar(() => enviar('POST', '/pizarra/cronometros', { formatoId: formato.id, titulo: titulo.trim() }))) await onListo();
  };

  return (
    <Dialogo abierto titulo="Nuevo cronómetro" onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void crear();
        }}
      >
        <Selecto
          etiqueta="Juego"
          valor={juegoId}
          onValor={(v) => {
            setJuegoId(v);
            setFormatoId(juegos.find((j) => j.id === v)?.formatos[0]?.id ?? '');
          }}
          opciones={juegos.map((j) => ({ valor: j.id, etiqueta: j.nombre }))}
        />
        <Selecto
          etiqueta="Formato"
          valor={formatoId}
          onValor={setFormatoId}
          opciones={(juego?.formatos ?? []).map((f) => ({ valor: f.id, etiqueta: f.minutos === null ? `${f.nombre} · cuenta hacia arriba` : `${f.nombre} · ${f.minutos} min` }))}
        />
        <Campo
          etiqueta="Nombre de la ronda"
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          maxLength={80}
          ayuda={formato ? (formato.minutos === null ? 'Sin límite: el reloj cuenta hacia arriba desde cero.' : `Parte con ${formato.minutos} minutos${formato.aviso ? `. Al terminar avisa: ${formato.aviso}` : ''}.`) : undefined}
        />
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            Crear cronómetro
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}

function DialogoRenombrar({ crono, onCerrar, onListo }: { crono: CronometroPizarra; onCerrar: () => void; onListo: (c: CronometroPizarra) => void }) {
  const [titulo, setTitulo] = useState(crono.titulo);
  const { guardando, error, setError, obtener } = useGuardado();
  const enviarlo = async () => {
    if (!titulo.trim()) return setError('Escribe el nombre de la ronda.');
    const nuevo = await obtener(() => enviar<CronometroPizarra>('PATCH', `/pizarra/cronometros/${crono.id}`, { titulo: titulo.trim() }));
    if (nuevo) onListo(nuevo);
  };
  return (
    <Dialogo abierto titulo="Renombrar la ronda" subtitulo={`${crono.juegoNombre} · ${crono.formatoNombre}`} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <Campo etiqueta="Nombre de la ronda" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={80} onFocus={(e) => e.currentTarget.select()} />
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

function DialogoDuracion({ crono, onCerrar, onListo }: { crono: CronometroPizarra; onCerrar: () => void; onListo: (c: CronometroPizarra, ahoraServidor: number) => void }) {
  const [minutos, setMinutos] = useState(String(Math.round(crono.duracionSeg / 60)));
  const { guardando, error, setError, obtener } = useGuardado();
  const enviarlo = async () => {
    const m = aEntero(minutos, 1, 240);
    if (m === null) return setError('Escribe los minutos: un número entero entre 1 y 240.');
    const respuesta = await obtener(() => enviar<CronometroPizarra & { ahora: number }>('POST', `/pizarra/cronometros/${crono.id}/accion`, { tipo: 'duracion', segundos: m * 60 }));
    if (respuesta) {
      const { ahora, ...nuevo } = respuesta;
      onListo(nuevo, ahora);
    }
  };
  return (
    <Dialogo abierto titulo="Cambiar el tiempo" subtitulo={`${crono.titulo} · ${crono.juegoNombre}`} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <Campo
          etiqueta="Minutos de la ronda"
          value={minutos}
          onChange={(e) => setMinutos(e.target.value)}
          inputMode="numeric"
          onFocus={(e) => e.currentTarget.select()}
          ayuda="Solo cambia este cronómetro; el tiempo oficial del formato se edita en Juegos."
        />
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
