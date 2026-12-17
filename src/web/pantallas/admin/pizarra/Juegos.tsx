// R-051 — Pestaña Juegos (encargado+): cada juego con su logo y sus formatos (tiempo oficial o sin
// límite, y el aviso que la TV muestra al llegar a cero). De aquí salen las opciones al crear un cronómetro.
import { useState } from 'react';
import { Boton, Campo, Dialogo, Insignia, PieDialogo, Vacio } from '../../../components/base.js';
import { useConfirmar } from '../../../components/Confirmar.js';
import { MenuAcciones } from '../../../components/MenuAcciones.js';
import { useAvisos } from '../../../components/Toast.js';
import type { FormatoPizarra, JuegoPizarra } from '../../../tiposPizarra.js';
import { aEntero, CampoImagen, Casilla, enviar, mensajeError, moverId, subirImagen, useGuardado, type PropsPestana } from './comun.js';

type DialogoAbierto = { tipo: 'juego'; juego: JuegoPizarra | null } | { tipo: 'formato'; juego: JuegoPizarra; formato: FormatoPizarra | null };

export function Juegos({ panel, recargar }: PropsPestana) {
  const { avisar } = useAvisos();
  const confirmar = useConfirmar();
  const [dialogo, setDialogo] = useState<DialogoAbierto | null>(null);
  const juegos = panel.juegos;
  const ids = juegos.map((j) => j.id);

  const cambiar = async (fn: () => Promise<unknown>, exito?: string) => {
    try {
      await fn();
      if (exito) avisar({ tono: 'ok', titulo: exito });
    } catch (e) {
      avisar({ tono: 'error', titulo: 'No se pudo hacer el cambio.', detalle: mensajeError(e) });
    }
    await recargar();
  };

  const mover = (j: JuegoPizarra, delta: -1 | 1) => {
    const nuevo = moverId(ids, j.id, delta);
    if (nuevo) void cambiar(() => enviar('POST', '/pizarra/juegos/orden', { ids: nuevo }));
  };

  const borrarJuego = async (j: JuegoPizarra) => {
    const si = await confirmar({
      titulo: '¿Borrar el juego?',
      cuerpo: `Se borra «${j.nombre}» con sus ${j.formatos.length} formato${j.formatos.length === 1 ? '' : 's'} y su logo. Los cronómetros ya creados siguen funcionando. Si solo quieres que no aparezca al crear tiempos, desactívalo.`,
      accion: 'Borrar juego',
    });
    if (si) void cambiar(() => enviar('DELETE', `/pizarra/juegos/${j.id}`), 'Juego borrado.');
  };

  const borrarFormato = async (j: JuegoPizarra, f: FormatoPizarra) => {
    const si = await confirmar({ titulo: '¿Borrar el formato?', cuerpo: `Se borra «${f.nombre}» de ${j.nombre}. Los cronómetros ya creados con él siguen funcionando.`, accion: 'Borrar formato' });
    if (si) void cambiar(() => enviar('DELETE', `/pizarra/formatos/${f.id}`), 'Formato borrado.');
  };

  const cerrarYRecargar = async () => {
    setDialogo(null);
    await recargar();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-[220px] flex-1 text-chico text-lab3">Los tiempos de partida son los oficiales de cada juego; aquí se ajustan. Cambiar un formato no toca los cronómetros ya creados.</p>
        <Boton ajustado variante="principal" icono="plus" onClick={() => setDialogo({ tipo: 'juego', juego: null })}>
          Nuevo juego
        </Boton>
      </div>

      {juegos.length === 0 ? (
        <div className="rounded-tarjeta bg-bg shadow-tarjeta">
          <Vacio mensaje="Aún no hay juegos. Crea el primero para poder armar cronómetros." />
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {juegos.map((j, i) => (
            <article key={j.id} className={`rounded-tarjeta bg-bg shadow-tarjeta ${j.activo ? '' : 'opacity-70'}`}>
              <header className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-[40px] w-[64px] shrink-0 items-center justify-center overflow-hidden rounded-menor border border-sep bg-bg2 text-rot text-lab3">
                    {j.logoUrl ? <img src={j.logoUrl} alt="" className="max-h-full max-w-full object-contain" /> : 'Sin logo'}
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-lab">{j.nombre}</span>
                    {j.activo ? null : <Insignia>Desactivado</Insignia>}
                  </div>
                </div>
                <MenuAcciones
                  items={[
                    { etiqueta: 'Editar nombre y logo…', onClick: () => setDialogo({ tipo: 'juego', juego: j }) },
                    { etiqueta: j.activo ? 'Desactivar' : 'Activar', onClick: () => void cambiar(() => enviar('PATCH', `/pizarra/juegos/${j.id}`, { activo: !j.activo })) },
                    { etiqueta: 'Subir', onClick: () => mover(j, -1), deshabilitado: i === 0, separadorAntes: true },
                    { etiqueta: 'Bajar', onClick: () => mover(j, 1), deshabilitado: i === juegos.length - 1 },
                    { etiqueta: 'Borrar', onClick: () => void borrarJuego(j), tono: 'peligro', separadorAntes: true },
                  ]}
                />
              </header>
              <ul>
                {j.formatos.map((f) => (
                  <li key={f.id} className="flex min-h-fila items-center justify-between gap-3 border-t border-sep pl-4 pr-1">
                    <div className="flex min-w-0 flex-col py-2">
                      <span className="text-lab">
                        {f.nombre} <span className="num text-lab2">· {f.minutos === null ? 'sin límite' : `${f.minutos} min`}</span>
                      </span>
                      {f.aviso ? <span className="truncate text-chico text-lab3">Al terminar: {f.aviso}</span> : null}
                    </div>
                    <MenuAcciones
                      items={[
                        { etiqueta: 'Editar…', onClick: () => setDialogo({ tipo: 'formato', juego: j, formato: f }) },
                        { etiqueta: 'Borrar', onClick: () => void borrarFormato(j, f), tono: 'peligro' },
                      ]}
                    />
                  </li>
                ))}
              </ul>
              <div className="border-t border-sep px-4 py-3">
                <Boton ajustado icono="plus" onClick={() => setDialogo({ tipo: 'formato', juego: j, formato: null })}>
                  Agregar formato
                </Boton>
              </div>
            </article>
          ))}
        </div>
      )}

      {dialogo?.tipo === 'juego' ? <DialogoJuego juego={dialogo.juego} onCerrar={() => setDialogo(null)} onListo={cerrarYRecargar} /> : null}
      {dialogo?.tipo === 'formato' ? <DialogoFormato juego={dialogo.juego} formato={dialogo.formato} onCerrar={() => setDialogo(null)} onListo={cerrarYRecargar} /> : null}
    </div>
  );
}

function DialogoJuego({ juego, onCerrar, onListo }: { juego: JuegoPizarra | null; onCerrar: () => void; onListo: () => Promise<void> }) {
  const [nombre, setNombre] = useState(juego?.nombre ?? '');
  const [activo, setActivo] = useState(juego?.activo ?? true);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [sinLogo, setSinLogo] = useState(false);
  const [errorNombre, setErrorNombre] = useState('');
  const { guardando, error, guardar } = useGuardado();

  const enviarlo = async () => {
    if (!nombre.trim()) return setErrorNombre('Escribe el nombre del juego.');
    setErrorNombre('');
    const ok = await guardar(async () => {
      const cuerpo: Record<string, unknown> = { nombre: nombre.trim(), activo };
      if (archivo) cuerpo.logoImagenId = (await subirImagen(archivo, 'logo')).id;
      else if (sinLogo) cuerpo.logoImagenId = null;
      if (juego) await enviar('PATCH', `/pizarra/juegos/${juego.id}`, cuerpo);
      else await enviar('POST', '/pizarra/juegos', cuerpo);
    });
    if (ok) await onListo();
  };

  return (
    <Dialogo abierto titulo={juego ? 'Editar juego' : 'Nuevo juego'} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} error={errorNombre} />
        <CampoImagen
          etiqueta="Logo"
          urlActual={sinLogo ? null : juego?.logoUrl ?? null}
          archivo={archivo}
          onArchivo={(f) => {
            setArchivo(f);
            setSinLogo(false);
          }}
          onQuitar={() => {
            setArchivo(null);
            setSinLogo(true);
          }}
          ayuda="Mejor un PNG con fondo transparente. Se achica a 600 px."
        />
        <Casilla marcada={activo} onCambio={setActivo} ayuda="Los desactivados no aparecen al crear un cronómetro.">
          Activo
        </Casilla>
        {juego ? null : <p className="text-chico text-lab3">El juego nace con el formato «Sin límite»; agrega después los que tengan tiempo.</p>}
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            {juego ? 'Guardar' : 'Crear juego'}
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}

function DialogoFormato({ juego, formato, onCerrar, onListo }: { juego: JuegoPizarra; formato: FormatoPizarra | null; onCerrar: () => void; onListo: () => Promise<void> }) {
  const [nombre, setNombre] = useState(formato?.nombre ?? '');
  const [sinLimite, setSinLimite] = useState(formato ? formato.minutos === null : false);
  const [minutos, setMinutos] = useState(formato?.minutos != null ? String(formato.minutos) : '50');
  const [aviso, setAviso] = useState(formato?.aviso ?? '');
  const [errores, setErrores] = useState<{ nombre?: string; minutos?: string }>({});
  const { guardando, error, guardar } = useGuardado();

  const enviarlo = async () => {
    const m = sinLimite ? null : aEntero(minutos, 1, 240);
    const e: typeof errores = {};
    if (!nombre.trim()) e.nombre = 'Escribe el nombre del formato.';
    if (!sinLimite && m === null) e.minutos = 'Un número entero entre 1 y 240.';
    setErrores(e);
    if (Object.keys(e).length > 0) return;
    const cuerpo = { nombre: nombre.trim(), minutos: m, aviso: sinLimite ? '' : aviso.trim() };
    const ok = await guardar(() => (formato ? enviar('PATCH', `/pizarra/formatos/${formato.id}`, cuerpo) : enviar('POST', '/pizarra/formatos', { ...cuerpo, juegoId: juego.id })));
    if (ok) await onListo();
  };

  return (
    <Dialogo abierto titulo={formato ? 'Editar formato' : 'Nuevo formato'} subtitulo={juego.nombre} onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviarlo();
        }}
      >
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} error={errores.nombre} placeholder="Ronda suiza" />
        <Casilla marcada={sinLimite} onCambio={setSinLimite} ayuda="El reloj cuenta hacia arriba desde cero.">
          Sin límite de tiempo
        </Casilla>
        {sinLimite ? null : (
          <>
            <Campo etiqueta="Minutos" value={minutos} onChange={(e) => setMinutos(e.target.value)} inputMode="numeric" error={errores.minutos} />
            <Campo etiqueta="Aviso al terminar (opcional)" value={aviso} onChange={(e) => setAviso(e.target.value)} maxLength={120} placeholder="5 turnos extra" ayuda="La TV lo muestra cuando el reloj llega a cero." />
          </>
        )}
        <PieDialogo error={error}>
          <Boton ajustado onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            {formato ? 'Guardar' : 'Agregar'}
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}
