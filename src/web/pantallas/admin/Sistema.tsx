// 2.0 §5.5 — «Sistema»: lo que antes eran comandos de terminal, ahora dentro de la pantalla
// Sistema: estado de migraciones, respaldos (generar y descargar), usuarios (R-039:
// `Usuarios.tsx`, ficha en diálogo) y renumeración IND- (R-010). Solo admin.
// Rediseño v2, R-047: cifras de estado como tarjetas, respaldos y migraciones en `Tabla`,
// el resultado de cada tarea como aviso (toast) y `Banner` solo para el estado que persiste.
import { useCallback, useEffect, useState } from 'react';
import { ErrorApi, api, descargar } from '../../api.js';
import { Banner, Boton, Cargando, Insignia, Vacio } from '../../components/base.js';
import { useConfirmar } from '../../components/Confirmar.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { fecha, hora } from '../../utils/formato.js';
import { SeccionPlegable, TarjetaCifra } from './util.js';
import { Usuarios } from './Usuarios.js';

interface Migraciones {
  directorio: string;
  aplicadas: string[];
  pendientes: string[];
  fallidas: string[];
  conflictos: { nombre: string }[];
  alDia: boolean;
}

interface Respaldo {
  id: string;
  bytes: number;
  creadoEn: string;
}

interface Respaldos {
  directorio: string;
  retencion: number;
  cron: string;
  respaldos: Respaldo[];
}

interface ResumenRenumeracion {
  dryRun: boolean;
  totalInd: number;
  renombrables: number;
  sinForma: number;
  colisiones: number;
  aplicados: number;
  muestra: { de: string; a: string }[];
}

type EstadoMigracion = 'aplicada' | 'pendiente' | 'fallida' | 'conflicto';

interface FilaMigracion {
  nombre: string;
  estado: EstadoMigracion;
}

const ESTADO_MIGRACION: Record<EstadoMigracion, { etiqueta: string; tono: 'ok' | 'alerta' | 'peligro'; nota?: string }> = {
  aplicada: { etiqueta: 'Aplicada', tono: 'ok' },
  pendiente: { etiqueta: 'Pendiente', tono: 'alerta', nota: 'el arranque la aplica; si sigue aquí, revisa el log' },
  fallida: { etiqueta: 'A medias', tono: 'peligro', nota: 'reparación manual en _prisma_migrations' },
  conflicto: { etiqueta: 'Checksum distinto', tono: 'peligro', nota: 'el archivo cambió después de aplicarse' },
};

function kb(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

const cuando = (d: string) => `${fecha(d)} ${hora(d)}`;

/** Lo que requiere atención primero; después las aplicadas, de la más nueva a la más vieja. */
function filasMigraciones(m: Migraciones): FilaMigracion[] {
  const enConflicto = new Set(m.conflictos.map((c) => c.nombre));
  return [
    ...m.fallidas.map((nombre): FilaMigracion => ({ nombre, estado: 'fallida' })),
    ...m.conflictos.map((c): FilaMigracion => ({ nombre: c.nombre, estado: 'conflicto' })),
    ...m.pendientes.map((nombre): FilaMigracion => ({ nombre, estado: 'pendiente' })),
    ...[...m.aplicadas]
      .reverse()
      .filter((nombre) => !enConflicto.has(nombre))
      .map((nombre): FilaMigracion => ({ nombre, estado: 'aplicada' })),
  ];
}

function textoRenumeracion(r: ResumenRenumeracion): string {
  return (
    `${r.totalInd} IND- · ${r.renombrables} renombrables · ${r.sinForma} sin forma · ${r.colisiones} colisiones` +
    (!r.dryRun ? ` · ${r.aplicados} renombrados` : '') +
    (r.muestra.length > 0 ? ` · p. ej. ${r.muestra[0]!.de} → ${r.muestra[0]!.a}` : '')
  );
}

export function Sistema({ usuarioActualId }: { usuarioActualId: string }) {
  const confirmar = useConfirmar();
  const { avisar } = useAvisos();
  const [migraciones, setMigraciones] = useState<Migraciones | null>(null);
  const [respaldos, setRespaldos] = useState<Respaldos | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [renumeracion, setRenumeracion] = useState<ResumenRenumeracion | null>(null);
  const [migracionesAbiertas, setMigracionesAbiertas] = useState<boolean | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [m, r] = await Promise.all([api<Migraciones>('/admin/migraciones'), api<Respaldos>('/admin/respaldos')]);
      setMigraciones(m);
      setRespaldos(r);
      setErrorCarga(false);
    } catch {
      setErrorCarga(true);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const correr = async (clave: string, tituloError: string, fn: () => Promise<void>) => {
    if (ocupado) return;
    setOcupado(clave);
    try {
      await fn();
    } catch (e) {
      avisar({ tono: 'error', titulo: tituloError, detalle: e instanceof ErrorApi ? `Error ${e.codigo}.` : 'La operación falló.' });
    } finally {
      setOcupado(null);
    }
  };

  const bajar = (id: string) => {
    descargar(`/admin/respaldos/${id}`, id).catch(() => {
      avisar({ tono: 'error', titulo: 'No se descargó el respaldo.', detalle: 'Revisa la conexión y vuelve a intentar.', accion: { etiqueta: 'Reintentar', onClick: () => bajar(id) } });
    });
  };

  const generarRespaldo = () =>
    correr('respaldo', 'No se generó el respaldo.', async () => {
      const r = await api<{ id: string; bytes: number; tablas: number; filas: number }>('/admin/respaldo', { method: 'POST' });
      avisar({
        tono: 'ok',
        titulo: 'Respaldo generado.',
        detalle: `${r.id}: ${r.tablas} tablas, ${r.filas} filas, ${kb(r.bytes)}. Descárgalo y guárdalo fuera de Hostinger.`,
        accion: { etiqueta: 'Descargar', onClick: () => bajar(r.id) },
        duracion: 12000,
      });
      await cargar();
    });

  const renumerar = (dryRun: boolean) =>
    correr('renumerar', dryRun ? 'No se pudo simular la renumeración.' : 'No se renumeraron los SKU.', async () => {
      if (!dryRun) {
        const seguro = await confirmar({
          titulo: '¿Renumerar los SKU IND- derivables?',
          cuerpo: 'Cada producto renombrado queda auditado. Los SKU publicados en las tiendas no se tocan (P3).',
          accion: 'Renumerar',
          tono: 'principal',
        });
        if (!seguro) return;
      }
      const r = await api<ResumenRenumeracion>(`/admin/renumerar-ind?dryRun=${dryRun}`, { method: 'POST' });
      setRenumeracion(r);
      avisar({
        tono: 'ok',
        titulo: r.dryRun ? 'Simulación lista.' : 'SKU renumerados.',
        detalle: r.dryRun ? `${r.renombrables} de ${r.totalInd} IND- se pueden renumerar. Nada cambió.` : `${r.aplicados} productos renombrados y auditados.`,
      });
    });

  const columnasRespaldos: Columna<Respaldo>[] = [
    { clave: 'respaldo', titulo: 'Respaldo', ancho: 'minmax(0,2fr)', enTarjeta: 'titulo', render: (r) => <CeldaDoble principal={r.id} secundaria={cuando(r.creadoEn)} /> },
    { clave: 'tamano', titulo: 'Tamaño', ancho: '100px', alinear: 'derecha', enTarjeta: 'cifra', render: (r) => <span className="num text-lab2">{kb(r.bytes)}</span> },
    {
      clave: 'accion',
      titulo: '',
      ancho: '130px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (r) => (
        <Boton ajustado onClick={() => bajar(r.id)}>
          Descargar
        </Boton>
      ),
    },
  ];

  const columnasMigraciones: Columna<FilaMigracion>[] = [
    {
      clave: 'migracion',
      titulo: 'Migración',
      ancho: 'minmax(0,2fr)',
      enTarjeta: 'titulo',
      render: (f) => <CeldaDoble principal={<span className="font-mono text-chico">{f.nombre}</span>} secundaria={ESTADO_MIGRACION[f.estado].nota} mono={false} />,
    },
    { clave: 'estado', titulo: 'Estado', ancho: '170px', enTarjeta: 'cifra', render: (f) => <Insignia tono={ESTADO_MIGRACION[f.estado].tono}>{ESTADO_MIGRACION[f.estado].etiqueta}</Insignia> },
  ];

  const ultimoRespaldo = respaldos?.respaldos.reduce<Respaldo | null>((a, r) => (a === null || r.creadoEn > a.creadoEn ? r : a), null) ?? null;
  const porAtender = migraciones ? migraciones.pendientes.length + migraciones.fallidas.length + migraciones.conflictos.length : 0;
  // Plegada si todo está al día; abierta sola cuando hay algo que mirar. Un clic del usuario manda.
  const verMigraciones = migracionesAbiertas ?? (migraciones ? !migraciones.alDia : false);

  return (
    <section className="flex flex-col gap-6">
      <Usuarios usuarioActualId={usuarioActualId} />

      <div className="flex flex-col gap-4">
        <h2 className="text-cuerpo font-semibold text-lab">Mantenimiento</h2>

        {errorCarga ? (
          <Banner
            tono="peligro"
            accion={
              <Boton ajustado cargando={cargando} onClick={() => void cargar()}>
                Reintentar
              </Boton>
            }
          >
            No se pudo leer el estado del sistema.
          </Banner>
        ) : null}

        {migraciones === null || respaldos === null ? (
          errorCarga ? null : (
            <Cargando />
          )
        ) : (
          <>
            {!migraciones.alDia ? (
              <Banner tono="peligro">
                La base de datos requiere atención: {porAtender} migraci{porAtender === 1 ? 'ón' : 'ones'} sin aplicar bien. Revisa la lista de migraciones más abajo.
              </Banner>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <TarjetaCifra
                rotulo="Base de datos"
                valor={migraciones.alDia ? 'Al día' : 'Requiere atención'}
                detalle={`${migraciones.aplicadas.length} migraciones aplicadas`}
                grande
              />
              <TarjetaCifra rotulo="Última migración" valor={<span className="break-all font-mono text-chico">{migraciones.aplicadas.at(-1) ?? '—'}</span>} />
              <TarjetaCifra
                rotulo="Respaldos guardados"
                valor={respaldos.respaldos.length}
                detalle={ultimoRespaldo ? `último ${cuando(ultimoRespaldo.creadoEn)}` : 'todavía ninguno'}
                grande
              />
              <TarjetaCifra
                rotulo="Respaldo automático"
                valor={respaldos.cron ? <span className="font-mono">{respaldos.cron}</span> : 'Desactivado'}
                detalle={`${respaldos.cron ? 'hora Chile · ' : ''}se conservan ${respaldos.retencion}`}
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-[2px]">
                  <p className="text-cuerpo font-semibold text-lab">Respaldos</p>
                  <p className="text-chico text-lab3">Descarga el semanal y guárdalo fuera de Hostinger.</p>
                </div>
                <Boton ajustado variante="principal" cargando={ocupado === 'respaldo'} deshabilitado={ocupado !== null} onClick={() => void generarRespaldo()}>
                  Generar respaldo
                </Boton>
              </div>
              <Tabla
                columnas={columnasRespaldos}
                filas={respaldos.respaldos}
                clave={(r) => r.id}
                cargando={cargando}
                resumen={`${respaldos.respaldos.length} respaldo${respaldos.respaldos.length === 1 ? '' : 's'} · se conservan ${respaldos.retencion}`}
                vacio={<Vacio mensaje="Todavía no hay respaldos." />}
              />
            </div>

            <SeccionPlegable
              titulo="Migraciones"
              resumen={`${migraciones.aplicadas.length} aplicadas${porAtender > 0 ? ` · ${porAtender} por atender` : ''}`}
              accion={migraciones.alDia ? <Insignia tono="ok">Al día</Insignia> : <Insignia tono="peligro">Requiere atención</Insignia>}
              abierta={verMigraciones}
              onToggle={() => setMigracionesAbiertas(!verMigraciones)}
            >
              <Tabla columnas={columnasMigraciones} filas={filasMigraciones(migraciones)} clave={(f) => `${f.estado}:${f.nombre}`} vacio={<Vacio mensaje="No hay migraciones registradas." />} />
            </SeccionPlegable>

            <div className="flex flex-col gap-3 rounded-tarjeta bg-bg p-4 shadow-tarjeta">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <p className="text-cuerpo font-semibold text-lab">Renumerar SKU IND- (R-010)</p>
                  <p className="text-chico text-lab2">Deriva el SKU maestro de los productos IND- cuyo SKU externo tiene forma Magic. Correr una vez tras la importación inicial.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Boton ajustado cargando={ocupado === 'renumerar'} deshabilitado={ocupado !== null} onClick={() => void renumerar(true)}>
                    Simular
                  </Boton>
                  <Boton ajustado variante="secundario" cargando={ocupado === 'renumerar'} deshabilitado={ocupado !== null} onClick={() => void renumerar(false)}>
                    Aplicar…
                  </Boton>
                </div>
              </div>
              {renumeracion ? (
                <p className="border-t border-sep pt-3 text-chico text-lab2">
                  <span className="font-semibold text-lab">{renumeracion.dryRun ? 'Última simulación' : 'Aplicado'}:</span> {textoRenumeracion(renumeracion)}
                </p>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
