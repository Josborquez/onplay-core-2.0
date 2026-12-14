// V16 (E4 Fase 3) — Ficha de cliente (07-SDD §8): encabezado con los datos de contacto, cifras
// de cabecera (el saldo se distingue por tamaño y peso, no por color), secciones
// Movimientos / Compras / Cuentas vinculadas, y para el encargado el botón
// "Cargar saldo" que abre el diálogo V17 (premio/ajuste/reverso — la carga
// con dinero va SIEMPRE por una venta de SRV-000001 en el mostrador, §6.3).
// Rediseño v2, R-047: `Encabezado` con migas, `TarjetaCifra`, las tres listas como `Tabla`,
// «Desvincular» en el menú de la fila y el resultado de cada acción como aviso (toast).
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ErrorApi, api } from '../api.js';
import { Boton, CampoMonto, Cargando, Dialogo, ErrorForm, Insignia, PieDialogo, Segmentado, Vacio } from '../components/base.js';
import { useConfirmar } from '../components/Confirmar.js';
import type { ItemMenu } from '../components/MenuAcciones.js';
import { CeldaDoble, Tabla, type Columna } from '../components/Tabla.js';
import { useAvisos } from '../components/Toast.js';
import { useSesion } from '../sesion.js';
import {
  ETIQUETA_MOTIVO,
  ETIQUETA_ORIGEN,
  rolAlcanza,
  type CanalVinculado,
  type CompraCliente,
  type FichaCliente,
  type MotivoMonedero,
  type MovimientoCliente,
  type RespuestaCompras,
  type RespuestaMovimientos,
} from '../tipos.js';
import { clp, fecha, hora } from '../utils/formato.js';
import { Encabezado, SeccionPlegable, TarjetaCifra, type Miga } from './admin/util.js';

type MotivoManual = 'premio_evento' | 'ajuste' | 'reverso_carga';

/** V17 — Cargar saldo (encargado): premio/ajuste/reverso. Sin "carga": esa va por venta (§6.3). */
function DialogoMovimiento({
  abierto,
  nombre,
  saldo,
  guardando,
  errorApi,
  onCerrar,
  onGuardar,
}: {
  abierto: boolean;
  nombre: string;
  saldo: number;
  guardando: boolean;
  errorApi: string;
  onCerrar: () => void;
  onGuardar: (motivo: MotivoMonedero, monto: number, nota: string) => void;
}) {
  const idNota = useId();
  const [motivo, setMotivo] = useState<MotivoManual>('premio_evento');
  const [monto, setMonto] = useState<number | ''>('');
  const [resta, setResta] = useState(false);
  const [nota, setNota] = useState('');
  const [errorMonto, setErrorMonto] = useState('');
  const [errorNota, setErrorNota] = useState('');

  useEffect(() => {
    if (!abierto) return;
    setMotivo('premio_evento');
    setMonto('');
    setResta(false);
    setNota('');
    setErrorMonto('');
    setErrorNota('');
  }, [abierto]);

  // Signo automático (§7.2): premio suma, reverso resta, ajuste elige.
  const negativo = motivo === 'reverso_carga' || (motivo === 'ajuste' && resta);
  const firmado = monto === '' ? 0 : negativo ? -monto : monto;
  const notaObligatoria = motivo === 'ajuste' || motivo === 'reverso_carga';

  const guardar = () => {
    if (monto === '' || monto <= 0) {
      setErrorMonto('El monto debe ser mayor que $0.');
      setErrorNota('');
      return;
    }
    if (notaObligatoria && nota.trim() === '') {
      setErrorMonto('');
      setErrorNota('Un ajuste o reverso sin explicación es un agujero en la auditoría: la nota es obligatoria.');
      return;
    }
    setErrorMonto('');
    setErrorNota('');
    onGuardar(motivo, firmado, nota.trim());
  };

  const porCorregir = errorMonto || errorNota ? '1 campo por corregir' : '';

  return (
    <Dialogo abierto={abierto} titulo="Cargar saldo" subtitulo={`${nombre} · crédito de tienda ${clp(saldo)}`} onCerrar={onCerrar} cerrable={!guardando} ancho={480}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          guardar();
        }}
      >
        <p className="text-chico text-lab2">
          La carga con dinero se hace como una venta de «Carga de saldo» en el mostrador y pasa por la caja.
          Aquí solo van los movimientos sin dinero.
        </p>
        <Segmentado<MotivoManual>
          fijo
          opciones={[
            { valor: 'premio_evento', etiqueta: 'Premio de evento' },
            { valor: 'ajuste', etiqueta: 'Ajuste' },
            { valor: 'reverso_carga', etiqueta: 'Reverso de carga' },
          ]}
          valor={motivo}
          onChange={(v) => {
            if (v) setMotivo(v);
          }}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <CampoMonto etiqueta="Monto" valor={monto} onValor={setMonto} error={errorMonto || undefined} />
          {motivo === 'ajuste' ? (
            <div>
              <p className="mb-1 text-chico text-lab2">Sentido</p>
              <Segmentado
                fijo
                opciones={[
                  { valor: 'sumar', etiqueta: 'Sumar' },
                  { valor: 'restar', etiqueta: 'Restar' },
                ]}
                valor={resta ? 'restar' : 'sumar'}
                onChange={(v) => setResta(v === 'restar')}
              />
            </div>
          ) : null}
        </div>
        <div>
          <label htmlFor={idNota} className="mb-1 block text-chico text-lab2">
            Nota{notaObligatoria ? '' : ' (opcional)'}
          </label>
          <textarea
            id={idNota}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            aria-invalid={!!errorNota}
            className={`w-full rounded-campo border bg-bg p-3 text-cuerpo text-lab outline-none ${errorNota ? 'border-peligro' : 'border-sep'}`}
            placeholder={notaObligatoria ? 'Por qué se hace este movimiento (obligatoria).' : 'Detalle del premio.'}
          />
          {errorNota ? (
            <div className="mt-1">
              <ErrorForm>{errorNota}</ErrorForm>
            </div>
          ) : null}
        </div>
        {monto !== '' && monto > 0 ? (
          <p className="num text-cuerpo text-lab2">
            El saldo pasará de {clp(saldo)} a <span className="text-[16px] font-semibold text-lab">{clp(saldo + firmado)}</span>.
          </p>
        ) : null}
        <PieDialogo error={porCorregir || errorApi}>
          <Boton ajustado onClick={onCerrar} deshabilitado={guardando}>
            Cancelar
          </Boton>
          <Boton ajustado variante="principal" type="submit" cargando={guardando}>
            Guardar movimiento
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}

export function Cliente() {
  const confirmar = useConfirmar();
  const { avisar } = useAvisos();
  const { id } = useParams<{ id: string }>();
  const { usuario } = useSesion();
  const [ficha, setFicha] = useState<FichaCliente | null | 'cargando'>('cargando');
  const [compras, setCompras] = useState<RespuestaCompras | null>(null);
  const [movimientos, setMovimientos] = useState<RespuestaMovimientos | null>(null);
  const [refrescando, setRefrescando] = useState(false);
  const [dialogoAbierto, setDialogoAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorMovimiento, setErrorMovimiento] = useState('');
  const [desvinculando, setDesvinculando] = useState<string | null>(null);
  const [cuentasAbiertas, setCuentasAbiertas] = useState(true);

  const cargar = useCallback(() => {
    if (!id) return;
    setRefrescando(true);
    const pedidos = [
      api<FichaCliente>(`/clientes/${id}`)
        .then(setFicha)
        .catch(() => setFicha(null)),
      api<RespuestaCompras>(`/clientes/${id}/compras`)
        .then(setCompras)
        .catch(() => setCompras(null)),
      api<RespuestaMovimientos>(`/clientes/${id}/movimientos`)
        .then(setMovimientos)
        .catch(() => setMovimientos(null)),
    ];
    void Promise.all(pedidos).finally(() => setRefrescando(false));
  }, [id]);

  useEffect(() => {
    setFicha('cargando');
    setCompras(null);
    setMovimientos(null);
    cargar();
  }, [cargar]);

  // R-045: el menú «⋯ → Cargar saldo» de la lista llega con #saldo; abre el diálogo una vez
  // que la ficha cargó (solo encargado+) y limpia el ancla para que volver/recargar no lo reabra.
  const location = useLocation();
  const navegar = useNavigate();
  const fichaLista = ficha !== 'cargando' && ficha !== null;
  const puedeCargar = usuario ? rolAlcanza(usuario.rol, 'encargado') : false;
  useEffect(() => {
    if (location.hash !== '#saldo' || !fichaLista) return;
    if (puedeCargar) setDialogoAbierto(true);
    navegar({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [location.hash, location.pathname, location.search, fichaLista, puedeCargar, navegar]);

  const guardarMovimiento = (motivo: MotivoMonedero, monto: number, nota: string) => {
    if (!id) return;
    const saldoAntes = fichaLista ? ficha.saldo : 0;
    setGuardando(true);
    setErrorMovimiento('');
    api(`/clientes/${id}/monedero`, {
      method: 'POST',
      body: JSON.stringify({ motivo, monto, nota: nota || undefined }),
    })
      .then(() => {
        setDialogoAbierto(false);
        avisar({ tono: 'ok', titulo: 'Movimiento guardado.', detalle: `${ETIQUETA_MOTIVO[motivo]}: el saldo pasó de ${clp(saldoAntes)} a ${clp(saldoAntes + monto)}.` });
        cargar();
      })
      .catch((e: unknown) => {
        const detalle = e instanceof ErrorApi && typeof e.cuerpo.detalle === 'string' ? ` ${e.cuerpo.detalle}` : '';
        setErrorMovimiento(`No se pudo guardar el movimiento.${detalle}`);
      })
      .finally(() => setGuardando(false));
  };

  // §7.3 (criterio 20): desvincular NO borra — la API marca desvinculadoEn.
  const desvincular = async (canalId: string, cuenta: string) => {
    if (!id) return;
    const seguro = await confirmar({
      titulo: `¿Desvincular la cuenta ${cuenta}?`,
      cuerpo: 'El historial no se borra y la importación no la volverá a vincular sola. Se puede volver a vincular a mano.',
      accion: 'Desvincular',
    });
    if (!seguro) return;
    setDesvinculando(canalId);
    api(`/clientes/${id}/desvincular`, { method: 'POST', body: JSON.stringify({ canalId }) })
      .then(() => {
        avisar({ tono: 'ok', titulo: 'Cuenta desvinculada.', detalle: `${cuenta} ya no está unida a este cliente. El historial se conserva.` });
        cargar();
      })
      .catch((e: unknown) => {
        const detalle = e instanceof ErrorApi && typeof e.cuerpo.detalle === 'string' ? ` ${e.cuerpo.detalle}` : '';
        avisar({ tono: 'error', titulo: 'No se pudo desvincular.', detalle: detalle.trim() || 'Revisa la conexión y vuelve a intentar.' });
      })
      .finally(() => setDesvinculando(null));
  };

  if (ficha === 'cargando') {
    return (
      <div className="p-4 sm:px-8 sm:py-6">
        <Cargando />
      </div>
    );
  }
  if (!ficha) {
    return (
      <div className="p-4 sm:px-8 sm:py-6">
        <Vacio
          mensaje="No se encontró ese cliente."
          accion={
            <Link to="/" className="flex min-h-tactil items-center text-cuerpo text-lab2 underline">
              Volver al mostrador
            </Link>
          }
        />
      </div>
    );
  }

  const esEncargado = usuario ? rolAlcanza(usuario.rol, 'encargado') : false;
  const vinculadas = ficha.canales.filter((c) => c.desvinculadoEn === null);
  // La lista de clientes es del encargado: el vendedor llegó desde el mostrador y vuelve ahí.
  const migas: Miga[] = esEncargado ? [{ a: '/admin/clientes', etiqueta: 'Clientes' }] : [{ a: '/', etiqueta: 'Mostrador' }];
  const contacto = [ficha.rut, ficha.telefono, ficha.email].filter((v): v is string => !!v);

  const cuentaDe = (c: CanalVinculado) => c.externoEmail ?? `Usuario ${c.externoUserId}`;

  const columnasMovimientos: Columna<MovimientoCliente>[] = [
    {
      clave: 'movimiento',
      titulo: 'Movimiento',
      ancho: 'minmax(0,1.6fr)',
      enTarjeta: 'titulo',
      render: (m) => (
        <CeldaDoble
          principal={ETIQUETA_MOTIVO[m.motivo] ?? m.motivo}
          secundaria={[esEncargado && m.usuario ? m.usuario.nombre : null, m.nota].filter(Boolean).join(' · ') || undefined}
          mono={false}
        />
      ),
    },
    {
      clave: 'fecha',
      titulo: 'Fecha',
      ancho: '150px',
      enTarjeta: 'cifra',
      render: (m) => (
        <span className="num text-lab2">
          {fecha(m.creadoEn)} · {hora(m.creadoEn)}
        </span>
      ),
    },
    {
      clave: 'monto',
      titulo: 'Monto',
      ancho: '120px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (m) => (
        <span className="num text-[16px] font-semibold text-lab">
          {m.monto > 0 ? '+' : ''}
          {clp(m.monto)}
        </span>
      ),
    },
    { clave: 'saldo', titulo: 'Saldo', ancho: '110px', alinear: 'derecha', prioridad: 2, enTarjeta: 'cifra', render: (m) => <span className="num text-lab3">{clp(m.saldoDespues)}</span> },
  ];

  const columnasCompras: Columna<CompraCliente>[] = [
    {
      clave: 'fecha',
      titulo: 'Fecha',
      ancho: 'minmax(0,1.6fr)',
      enTarjeta: 'titulo',
      render: (c) => (
        <CeldaDoble
          principal={
            <span className="num">
              {fecha(c.creadoEn)} · {hora(c.creadoEn)}
            </span>
          }
          secundaria={esEncargado ? [c.folio, c.usuario?.nombre].filter(Boolean).join(' · ') || undefined : undefined}
          mono={false}
        />
      ),
    },
    {
      clave: 'origen',
      titulo: 'Origen',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'cifra',
      render: (c) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Insignia>{ETIQUETA_ORIGEN[c.origen] ?? c.origen}</Insignia>
          {c.estado === 'anulada' ? <Insignia tono="peligro">Anulada</Insignia> : null}
        </span>
      ),
    },
    {
      clave: 'total',
      titulo: 'Total',
      ancho: '120px',
      alinear: 'derecha',
      enTarjeta: 'cifra',
      render: (c) => <span className={`num font-semibold text-lab ${c.estado === 'anulada' ? 'line-through' : ''}`}>{clp(c.total)}</span>,
    },
  ];

  const columnasCuentas: Columna<CanalVinculado>[] = [
    { clave: 'cuenta', titulo: 'Cuenta', ancho: 'minmax(0,1.6fr)', enTarjeta: 'titulo', render: (c) => <span className="block truncate text-cuerpo text-lab">{cuentaDe(c)}</span> },
    { clave: 'tienda', titulo: 'Tienda', ancho: '150px', enTarjeta: 'cifra', render: (c) => <Insignia>{ETIQUETA_ORIGEN[c.canalId] ?? c.canalId}</Insignia> },
    { clave: 'desde', titulo: 'Vinculada desde', ancho: '130px', alinear: 'derecha', enTarjeta: 'cifra', render: (c) => <span className="num text-lab2">{fecha(c.vinculadoEn)}</span> },
  ];

  const menuCuenta = (c: CanalVinculado): ItemMenu[] => [
    {
      etiqueta: 'Desvincular…',
      tono: 'peligro',
      onClick: () => void desvincular(c.canalId, c.externoEmail ?? `usuario ${c.externoUserId}`),
      deshabilitado: desvinculando !== null,
      motivo: desvinculando !== null ? 'Hay una desvinculación en curso' : undefined,
    },
  ];

  const listaCompras = compras?.compras ?? [];
  const completadas = listaCompras.filter((c) => c.estado !== 'anulada');
  const ultimaCompra = completadas.reduce<string | null>((a, c) => (a === null || c.creadoEn > a ? c.creadoEn : a), null);

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        migas={migas}
        titulo={ficha.nombre}
        insignia={!ficha.activo ? <Insignia tono="peligro">Inactivo</Insignia> : undefined}
        subtitulo={contacto.length > 0 ? <span className="num">{contacto.join(' · ')}</span> : 'Sin datos de contacto'}
        acciones={
          esEncargado ? (
            <Boton ajustado variante="principal" icono="plus" onClick={() => setDialogoAbierto(true)}>
              Cargar saldo
            </Boton>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <TarjetaCifra
            rotulo="Crédito de tienda"
            valor={<span className="text-total">{clp(ficha.saldo)}</span>}
            detalle={ficha.saldo < 0 ? <span className="font-semibold text-lab">debe {clp(-ficha.saldo)}</span> : ficha.saldo > 0 ? 'a favor del cliente' : 'sin saldo'}
            grande
          />
          <TarjetaCifra
            rotulo="Compras"
            valor={compras ? compras.total : '—'}
            detalle={compras === null ? 'cargando…' : ultimaCompra ? `última ${fecha(ultimaCompra)}` : 'todavía ninguna'}
            grande
          />
          <TarjetaCifra
            rotulo="Cuentas vinculadas"
            valor={vinculadas.length}
            detalle={vinculadas.length > 0 ? vinculadas.map((c) => ETIQUETA_ORIGEN[c.canalId] ?? c.canalId).join(' · ') : 'ninguna tienda web'}
            grande
          />
        </div>

        <section className="flex flex-col gap-2">
          <h2 className="text-cuerpo font-semibold text-lab">Movimientos</h2>
          {movimientos === null ? (
            <Cargando />
          ) : (
            <Tabla
              columnas={columnasMovimientos}
              filas={movimientos.movimientos}
              clave={(m) => m.id}
              cargando={refrescando}
              resumen={`${movimientos.movimientos.length} movimiento${movimientos.movimientos.length === 1 ? '' : 's'} de saldo`}
              vacio={<Vacio mensaje="Este cliente todavía no tiene movimientos de saldo." />}
            />
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-cuerpo font-semibold text-lab">Compras</h2>
          {compras === null ? (
            <Cargando />
          ) : (
            <Tabla
              columnas={columnasCompras}
              filas={compras.compras}
              clave={(c) => c.id ?? `fila-${compras.compras.indexOf(c)}`}
              cargando={refrescando}
              atenuada={(c) => c.estado === 'anulada'}
              resumen={compras.total > compras.compras.length ? `Mostrando ${compras.compras.length} de ${compras.total}.` : `${compras.compras.length} compra${compras.compras.length === 1 ? '' : 's'}`}
              vacio={<Vacio mensaje="Este cliente todavía no tiene compras." />}
              pie={
                !compras.pedidosDisponibles && compras.compras.length > 0 ? (
                  <p className="py-1 text-chico text-lab3">Los pedidos de las tiendas web aparecerán cuando llegue la sincronización de pedidos (E3).</p>
                ) : undefined
              }
            />
          )}
        </section>

        <SeccionPlegable
          titulo="Cuentas vinculadas"
          resumen={vinculadas.length === 0 ? 'ninguna' : `${vinculadas.length} cuenta${vinculadas.length === 1 ? '' : 's'} de las tiendas web`}
          abierta={cuentasAbiertas}
          onToggle={() => setCuentasAbiertas((v) => !v)}
        >
          {vinculadas.length === 0 ? (
            <Vacio mensaje="Sin cuentas de las tiendas web vinculadas." />
          ) : (
            <Tabla columnas={columnasCuentas} filas={vinculadas} clave={(c) => c.id} cargando={refrescando || desvinculando !== null} menu={esEncargado ? menuCuenta : undefined} />
          )}
        </SeccionPlegable>
      </div>

      <DialogoMovimiento
        abierto={dialogoAbierto}
        nombre={ficha.nombre}
        saldo={ficha.saldo}
        guardando={guardando}
        errorApi={errorMovimiento}
        onCerrar={() => {
          setDialogoAbierto(false);
          setErrorMovimiento('');
        }}
        onGuardar={guardarMovimiento}
      />
    </div>
  );
}
