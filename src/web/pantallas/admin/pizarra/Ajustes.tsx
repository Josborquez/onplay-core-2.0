// R-051 — Pestaña Ajustes (encargado+): nombre y logo de la tienda, días del calendario de la
// rotación, afiches automáticos de onplay.cl y pitido. `PUT /pizarra/ajustes` recibe todo junto.
import { useState } from 'react';
import { Boton, Campo, ErrorForm } from '../../../components/base.js';
import { useAvisos } from '../../../components/Toast.js';
import type { AjustesPizarra } from '../../../tiposPizarra.js';
import { aEntero, CampoImagen, Casilla, enviar, subirImagen, useGuardado, type PropsPestana } from './comun.js';

export function Ajustes({ panel, recargar }: PropsPestana) {
  const { avisar } = useAvisos();
  // El formulario parte de lo guardado y no se pisa con cada lectura del panel mientras se edita.
  const inicial = panel.ajustes;
  const [nombreTienda, setNombreTienda] = useState(inicial.nombreTienda);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [sinLogo, setSinLogo] = useState(false);
  const [diasCalendario, setDiasCalendario] = useState(String(inicial.diasCalendario));
  const [afichesWeb, setAfichesWeb] = useState(inicial.afichesWeb);
  const [diasAfichesWeb, setDiasAfichesWeb] = useState(String(inicial.diasAfichesWeb));
  const [duracionAutoSeg, setDuracionAutoSeg] = useState(String(inicial.duracionAutoSeg));
  const [pitido, setPitido] = useState(inicial.pitido);
  const [errores, setErrores] = useState<{ nombre?: string; dias?: string; diasAfiches?: string; duracion?: string }>({});
  const { guardando, error, guardar } = useGuardado();

  const enviarlo = async () => {
    const dias = aEntero(diasCalendario, 1, 14);
    const diasAfiches = aEntero(diasAfichesWeb, 1, 60);
    const duracion = aEntero(duracionAutoSeg, 4, 120);
    const e: typeof errores = {};
    if (!nombreTienda.trim()) e.nombre = 'Escribe el nombre de la tienda.';
    if (dias === null) e.dias = 'Entre 1 y 14 días.';
    if (diasAfiches === null) e.diasAfiches = 'Entre 1 y 60 días.';
    if (duracion === null) e.duracion = 'Entre 4 y 120 segundos.';
    setErrores(e);
    if (dias === null || diasAfiches === null || duracion === null || !nombreTienda.trim()) return;
    const ok = await guardar(async () => {
      // El logo se sube recién al guardar.
      const logoImagenId = archivo ? (await subirImagen(archivo, 'logo')).id : sinLogo ? null : panel.ajustes.logoImagenId;
      const cuerpo: AjustesPizarra = { nombreTienda: nombreTienda.trim(), logoImagenId, diasCalendario: dias, afichesWeb, diasAfichesWeb: diasAfiches, duracionAutoSeg: duracion, pitido };
      await enviar('PUT', '/pizarra/ajustes', cuerpo);
    });
    if (ok) {
      setArchivo(null);
      setSinLogo(false);
      await recargar();
      avisar({ tono: 'ok', titulo: 'Ajustes guardados.', detalle: 'La TV los toma en unos segundos.' });
    }
  };

  return (
    <form
      className="flex max-w-[720px] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void enviarlo();
      }}
    >
      <section className="flex flex-col gap-4 rounded-tarjeta bg-bg p-4 shadow-tarjeta">
        <h2 className="font-semibold text-lab">La tienda</h2>
        <Campo etiqueta="Nombre de la tienda" value={nombreTienda} onChange={(e) => setNombreTienda(e.target.value)} maxLength={80} error={errores.nombre} />
        <CampoImagen
          etiqueta="Logo de la tienda"
          urlActual={sinLogo ? null : panel.ajustes.logoUrl}
          archivo={archivo}
          onArchivo={(f) => {
            setArchivo(f);
            setSinLogo(false);
          }}
          onQuitar={() => {
            setArchivo(null);
            setSinLogo(true);
          }}
          ayuda="Lo usa el bloque «Hora y logo». Sin logo, la TV escribe el nombre. Mejor un PNG con fondo transparente."
        />
      </section>

      <section className="flex flex-col gap-4 rounded-tarjeta bg-bg p-4 shadow-tarjeta">
        <h2 className="font-semibold text-lab">Calendario</h2>
        <Campo
          etiqueta="Días que muestra el calendario de la rotación"
          value={diasCalendario}
          onChange={(e) => setDiasCalendario(e.target.value)}
          inputMode="numeric"
          error={errores.dias}
          ayuda="De 1 a 14. Un bloque «Calendario» de una escena elige sus propios días."
        />
      </section>

      <section className="flex flex-col gap-3 rounded-tarjeta bg-bg p-4 shadow-tarjeta">
        <h2 className="font-semibold text-lab">Afiches automáticos de onplay.cl</h2>
        <Casilla marcada={afichesWeb} onCambio={setAfichesWeb} ayuda="Suma a la rotación el afiche de cada evento publicado en onplay.cl.">
          Mostrar los afiches de los próximos eventos
        </Casilla>
        {afichesWeb ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Cuántos días hacia adelante" value={diasAfichesWeb} onChange={(e) => setDiasAfichesWeb(e.target.value)} inputMode="numeric" error={errores.diasAfiches} />
            <Campo etiqueta="Segundos por afiche" value={duracionAutoSeg} onChange={(e) => setDuracionAutoSeg(e.target.value)} inputMode="numeric" error={errores.duracion} />
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 rounded-tarjeta bg-bg p-4 shadow-tarjeta">
        <h2 className="font-semibold text-lab">Cronómetros</h2>
        <Casilla marcada={pitido} onCambio={setPitido} ayuda="La TV pide un toque en la pantalla para activar el sonido.">
          Pitido cuando un cronómetro llega a cero
        </Casilla>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">{error ? <ErrorForm>{error}</ErrorForm> : null}</div>
        <Boton ajustado variante="principal" type="submit" cargando={guardando}>
          Guardar ajustes
        </Boton>
      </div>
    </form>
  );
}
