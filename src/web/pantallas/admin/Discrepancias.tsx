// V13 — Discrepancias (06-SDD §10, encargado+). La pantalla más importante de la etapa:
// los tres números (maestro · canal · publicado) por discrepancia, una frase que explica qué se
// deduce, y acciones con su consecuencia escrita ANTES de confirmar.
// Nota obligatoria en todo lo que cambia algo; «El maestro tiene razón» solo admin (§6.2).
// Rediseño v2 (R-047): encabezado con insignia y subtítulo, pestañas por tipo con el conteo de
// abiertas, una `Tabla` ordenada por tipo (orden fijo `ORDEN_TIPOS`) con las acciones en el menú
// «⋯» de la fila, resultado como toast y errores del diálogo en el campo o en su pie.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ErrorApi, api } from '../../api.js';
import { useSesion } from '../../sesion.js';
import { Boton, Campo, Dialogo, Insignia, PieDialogo, Segmentado, Vacio } from '../../components/base.js';
import type { ItemMenu } from '../../components/MenuAcciones.js';
import { Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { useAncho } from '../../pantalla.js';
import { clp, fecha } from '../../utils/formato.js';
import { NOMBRE_CANAL, type Discrepancia, type RespuestaDiscrepancias, type TipoDiscrepancia } from '../../tiposSync.js';
import { Encabezado, Filtros, Paginacion } from './util.js';

type Accion = 'adoptar_canal' | 'imponer_maestro' | 'descartar' | 'contactar_cliente' | 'reembolsar' | 'reponer';

const ORDEN_TIPOS: TipoDiscrepancia[] = [
  'pedido_sin_stock',
  'stock_derivado',
  'producto_sin_mapear',
  'pedido_anulado',
  'producto_desaparecido',
  'canal_sin_gestion',
  'primera_publicacion',
  'precio_en_oferta',
  'precio_derivado',
];

const TIPOS_STOCK: TipoDiscrepancia[] = ['stock_derivado', 'primera_publicacion', 'canal_sin_gestion'];
const TIPOS_PRECIO: TipoDiscrepancia[] = ['precio_derivado', 'precio_en_oferta'];
const INFORMATIVAS: TipoDiscrepancia[] = ['precio_derivado', 'primera_publicacion'];

const ETIQUETA_ESTADO: Record<string, string> = { abierta: 'Abierta', resuelta: 'Resuelta', descartada: 'Descartada' };

function esPrecio(d: Discrepancia) {
  return TIPOS_PRECIO.includes(d.tipo);
}

/** Precio en pesos o cantidad, según el tipo; «—» si el dato no existe. */
function valor(d: Discrepancia, v: number | null): string {
  return v === null ? '—' : esPrecio(d) ? clp(v) : String(v);
}

/** De qué se trata: producto, línea de pedido, pedido o la tienda entera. */
function sujetoDe(d: Discrepancia): string {
  return d.productoCanal
    ? `${d.productoCanal.producto.sku} · ${d.productoCanal.producto.nombre}`
    : d.pedidoCanalLinea
      ? `Pedido ${d.pedidoCanal?.numero ?? ''} · ${d.pedidoCanalLinea.descripcion}`
      : d.pedidoCanal
        ? `Pedido ${d.pedidoCanal.numero} · ${clp(d.pedidoCanal.total)}`
        : d.canalId;
}

/** Qué pasará si se confirma, en una frase (§10 V13). */
function consecuencia(d: Discrepancia, accion: Accion, cantidad: number): string {
  const n = (v: number | null) => valor(d, v);
  switch (accion) {
    case 'adoptar_canal': {
      const dif = (d.valorCanal ?? 0) - (d.valorMaestro ?? 0);
      return `Se creará un ajuste de ${dif > 0 ? '+' : ''}${dif} en el inventario (ubicación online) y el maestro quedará en ${n(d.valorCanal)}.`;
    }
    case 'imponer_maestro':
      return `Se escribirá ${n(d.valorMaestro)} en el canal, reemplazando el ${n(d.valorCanal)} que tiene ahora.`;
    case 'descartar':
      return 'No se cambia nada. Solo se deja de avisar.';
    case 'contactar_cliente':
      return 'No se cambia el stock. Queda registrado que se avisó al cliente; el pedido sigue reservado en el maestro.';
    case 'reembolsar':
      return 'No se cambia el stock aquí: cuando el reembolso quede hecho en la tienda web, la ingesta lo verá como pedido anulado.';
    case 'reponer':
      return `Se registrará un ingreso (compra) de ${cantidad || 0} unidad(es) en la ubicación online.`;
  }
}

const ETIQUETA_ACCION: Record<Accion, string> = {
  adoptar_canal: 'El canal tiene razón',
  imponer_maestro: 'El maestro tiene razón',
  descartar: 'Descartar',
  contactar_cliente: 'Contacté al cliente',
  reembolsar: 'Se reembolsa',
  reponer: 'Llegó otra unidad',
};

function accionesDe(d: Discrepancia, esAdmin: boolean): Accion[] {
  if (d.tipo === 'pedido_sin_stock') return ['reponer', 'contactar_cliente', 'reembolsar', 'descartar'];
  if (TIPOS_STOCK.includes(d.tipo)) return esAdmin ? ['adoptar_canal', 'imponer_maestro', 'descartar'] : ['adoptar_canal', 'descartar'];
  if (TIPOS_PRECIO.includes(d.tipo)) return esAdmin ? ['imponer_maestro', 'descartar'] : ['descartar'];
  return ['descartar'];
}

function posicion(t: TipoDiscrepancia): number {
  const i = ORDEN_TIPOS.indexOf(t);
  return i === -1 ? ORDEN_TIPOS.length : i;
}

export function Discrepancias() {
  const { usuario } = useSesion();
  const esAdmin = usuario?.rol === 'admin';
  const navegar = useNavigate();
  const { avisar } = useAvisos();
  const { ancho } = useAncho();
  const [datos, setDatos] = useState<RespuestaDiscrepancias | null>(null);
  const [cargando, setCargando] = useState(true);
  const [canal, setCanal] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoDiscrepancia | null>(null);
  const [estado, setEstado] = useState<'abierta' | 'resuelta' | 'descartada'>('abierta');
  const [pagina, setPagina] = useState(1);
  const [activa, setActiva] = useState<{ d: Discrepancia; accion: Accion } | null>(null);
  const [nota, setNota] = useState('');
  const [cantidad, setCantidad] = useState(1);
  const [enviando, setEnviando] = useState(false);
  const [errorNota, setErrorNota] = useState('');
  const [errorCantidad, setErrorCantidad] = useState('');
  const [errorDialogo, setErrorDialogo] = useState('');

  const cargar = useCallback(async () => {
    const p = new URLSearchParams({ pagina: String(pagina), estado });
    if (canal) p.set('canalId', canal);
    if (tipo) p.set('tipo', tipo);
    setCargando(true);
    try {
      setDatos(await api<RespuestaDiscrepancias>(`/sync/discrepancias?${p}`));
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudieron cargar las discrepancias.',
        detalle: 'Revisa la conexión y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagina, estado, canal, tipo]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrir = (d: Discrepancia, accion: Accion) => {
    setActiva({ d, accion });
    setNota('');
    setCantidad(Math.max(1, d.valorCanal ?? 1));
    setErrorNota('');
    setErrorCantidad('');
    setErrorDialogo('');
  };

  const confirmar = async () => {
    if (!activa) return;
    const { d, accion } = activa;
    setErrorNota('');
    setErrorCantidad('');
    setErrorDialogo('');
    if (accion !== 'descartar' && !nota.trim()) {
      setErrorNota('La nota es obligatoria: es lo que va a leer quien revise la auditoría.');
      return;
    }
    if (accion === 'reponer' && (!Number.isInteger(cantidad) || cantidad <= 0)) {
      setErrorCantidad('La cantidad debe ser un entero mayor que 0.');
      return;
    }
    setEnviando(true);
    try {
      await api(`/sync/discrepancias/${d.id}/resolver`, {
        method: 'POST',
        body: JSON.stringify({ accion, nota: nota.trim(), ...(accion === 'reponer' ? { cantidad } : {}) }),
      });
      avisar({ tono: 'ok', titulo: `${ETIQUETA_ACCION[accion]}: listo.`, detalle: sujetoDe(d) });
      setActiva(null);
      await cargar();
    } catch (e) {
      if (e instanceof ErrorApi) {
        const m: Record<string, string> = {
          CANDADO_SOLO_LECTURA: 'El candado SYNC_SOLO_LECTURA sigue activo: el maestro todavía no puede escribir en los canales (Fase 0 de E3).',
          ROL_INSUFICIENTE: 'Solo un admin puede escribir en el canal.',
          DISCREPANCIA_CERRADA: 'Esta discrepancia ya se cerró.',
          NOTA_REQUERIDA: 'La nota es obligatoria.',
          STOCK_INSUFICIENTE: 'El ajuste dejaría el stock en negativo (R-014).',
        };
        if (e.codigo === 'NOTA_REQUERIDA') setErrorNota(m.NOTA_REQUERIDA!);
        else setErrorDialogo(m[e.codigo] ?? `No se pudo resolver (${e.codigo}).`);
      } else setErrorDialogo('Sin conexión.');
    } finally {
      setEnviando(false);
    }
  };

  const filas = datos ? [...datos.discrepancias].sort((a, b) => posicion(a.tipo) - posicion(b.tipo)) : [];
  const totalAbiertas = datos ? Object.values(datos.abiertasPorTipo).reduce((a, b) => a + (b ?? 0), 0) : 0;
  const accionables = datos
    ? Object.entries(datos.abiertasPorTipo)
        .filter(([t]) => !INFORMATIVAS.includes(t as TipoDiscrepancia))
        .reduce((a, [, n]) => a + (n ?? 0), 0)
    : 0;
  // Pestañas: los tipos con discrepancias abiertas (más el elegido, aunque haya quedado en 0).
  const tiposVisibles = datos ? ORDEN_TIPOS.filter((t) => (datos.abiertasPorTipo[t] ?? 0) > 0 || t === tipo) : tipo ? [tipo] : [];

  const columnas: Columna<Discrepancia>[] = [
    {
      clave: 'discrepancia',
      titulo: 'Discrepancia',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'titulo',
      render: (d) => (
        <span className="flex min-w-0 flex-col gap-1 py-1">
          <span className="text-cuerpo font-semibold text-lab">{sujetoDe(d)}</span>
          <span className="flex flex-wrap items-center gap-2 text-chico text-lab3">
            <span>
              {datos?.titulos[d.tipo] ?? d.tipo} · {NOMBRE_CANAL[d.canalId] ?? d.canalId}
            </span>
            {INFORMATIVAS.includes(d.tipo) ? <Insignia>Informativa</Insignia> : null}
            {d.vecesVista > 1 ? (
              <Insignia tono="alerta">
                Detectada {d.vecesVista} veces desde el {fecha(d.creadaEn)}
              </Insignia>
            ) : (
              <span>vista el {fecha(d.vistaEn)}</span>
            )}
            {d.estado !== 'abierta' ? (
              <Insignia>
                {ETIQUETA_ESTADO[d.estado] ?? d.estado}
                {d.accionTomada ? ` · ${d.accionTomada.split(':')[0]}` : ''}
              </Insignia>
            ) : null}
          </span>
          {d.detalle ? <span className="text-chico text-lab2">{d.detalle}</span> : null}
        </span>
      ),
    },
    { clave: 'maestro', titulo: 'Maestro', ancho: '96px', alinear: 'derecha', enTarjeta: 'cifra', render: (d) => <span className="num font-semibold text-lab">{valor(d, d.valorMaestro)}</span> },
    { clave: 'canal', titulo: 'Canal', ancho: '96px', alinear: 'derecha', enTarjeta: 'cifra', render: (d) => <span className="num font-semibold text-lab">{valor(d, d.valorCanal)}</span> },
    { clave: 'publicado', titulo: 'Publicado', ancho: '96px', alinear: 'derecha', enTarjeta: 'cifra', render: (d) => <span className="num font-semibold text-lab">{valor(d, d.valorPublicado)}</span> },
  ];

  const menuDe = (d: Discrepancia): ItemMenu[] => {
    if (d.estado !== 'abierta' || estado !== 'abierta') return [];
    const items: ItemMenu[] = [];
    if (d.tipo === 'producto_sin_mapear') items.push({ etiqueta: 'Vincular a un producto en Pedidos online', onClick: () => navegar('/admin/pedidos?sinMapear=true') });
    for (const a of accionesDe(d, esAdmin)) {
      items.push({ etiqueta: ETIQUETA_ACCION[a], onClick: () => abrir(d, a), separadorAntes: a === 'descartar' && items.length > 0 });
    }
    return items;
  };

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Discrepancias"
        insignia={datos ? accionables > 0 ? <Insignia tono="alerta">{accionables} por resolver</Insignia> : <Insignia tono="ok">Sin discrepancias por resolver</Insignia> : null}
        subtitulo={
          datos
            ? `Diferencias entre el maestro y las tiendas web · ${totalAbiertas - accionables} informativa${totalAbiertas - accionables === 1 ? '' : 's'}`
            : 'Diferencias entre el maestro y las tiendas web'
        }
      />

      <Filtros>
        <Segmentado<string>
          fijo
          opciones={[
            { valor: 'todas', etiqueta: 'Todas las tiendas' },
            { valor: 'onplay_cl', etiqueta: 'onplay.cl' },
            { valor: 'onplaygames_cl', etiqueta: 'onplaygames.cl' },
          ]}
          valor={canal ?? 'todas'}
          onChange={(v) => {
            setCanal(!v || v === 'todas' ? null : v);
            setPagina(1);
          }}
        />
        <Segmentado<'abierta' | 'resuelta' | 'descartada'>
          fijo
          opciones={[
            { valor: 'abierta', etiqueta: 'Abiertas' },
            { valor: 'resuelta', etiqueta: 'Resueltas' },
            { valor: 'descartada', etiqueta: 'Descartadas' },
          ]}
          valor={estado}
          onChange={(v) => {
            setEstado(v ?? 'abierta');
            setPagina(1);
          }}
        />
        {tiposVisibles.length > 0 ? (
          <Segmentado<TipoDiscrepancia | 'todos'>
            fijo
            opciones={[
              { valor: 'todos' as const, etiqueta: 'Todos los tipos', conteo: datos ? totalAbiertas : undefined },
              ...tiposVisibles.map((t) => ({ valor: t, etiqueta: datos?.titulos[t] ?? t, conteo: datos?.abiertasPorTipo[t] ?? 0 })),
            ]}
            valor={tipo ?? 'todos'}
            onChange={(v) => {
              setTipo(!v || v === 'todos' ? null : v);
              setPagina(1);
            }}
          />
        ) : null}
      </Filtros>

      <Tabla
        columnas={columnas}
        filas={filas}
        clave={(d) => d.id}
        cargando={cargando}
        tarjetas={ancho < 900}
        resumen={
          datos ? (
            <>
              <strong className="num font-semibold text-lab">{datos.total}</strong> discrepancia{datos.total === 1 ? '' : 's'} {estado === 'abierta' ? 'abierta' : estado}
              {datos.total === 1 ? '' : 's'}
              {tipo ? ` · ${datos.titulos[tipo] ?? tipo}` : ''}
              {canal ? ` · ${NOMBRE_CANAL[canal] ?? canal}` : ''}
            </>
          ) : (
            'Cargando…'
          )
        }
        resumenDerecha={estado === 'abierta' ? 'Las acciones están en el menú de cada fila' : undefined}
        vacio={<Vacio mensaje={estado === 'abierta' ? 'No hay discrepancias abiertas. Ese es el estado esperado al cierre de cada jornada.' : 'Nada en este filtro.'} />}
        menu={estado === 'abierta' ? menuDe : undefined}
        pie={datos && datos.total > datos.porPagina ? <Paginacion pagina={pagina} porPagina={datos.porPagina} total={datos.total} onPagina={setPagina} sustantivo="discrepancias" /> : undefined}
      />

      <Dialogo
        abierto={activa !== null}
        titulo={activa ? ETIQUETA_ACCION[activa.accion] : ''}
        subtitulo={activa ? sujetoDe(activa.d) : undefined}
        onCerrar={() => setActiva(null)}
        cerrable={!enviando}
        ancho={480}
      >
        {activa ? (
          <div className="flex flex-col gap-3">
            <p className="text-cuerpo text-lab">{consecuencia(activa.d, activa.accion, cantidad)}</p>
            {activa.accion === 'reponer' ? (
              <Campo etiqueta="Unidades que llegaron" type="number" min={1} value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} error={errorCantidad || undefined} />
            ) : null}
            {activa.accion !== 'descartar' ? (
              <Campo etiqueta="Nota (obligatoria)" value={nota} onChange={(e) => setNota(e.target.value)} autoFocus placeholder="Qué se comprobó y por qué" error={errorNota || undefined} />
            ) : null}
            <PieDialogo error={errorDialogo || undefined}>
              <Boton ajustado onClick={() => setActiva(null)} deshabilitado={enviando}>
                Cancelar
              </Boton>
              <Boton ajustado variante={activa.accion === 'descartar' ? 'secundario' : 'principal'} cargando={enviando} onClick={() => void confirmar()}>
                Confirmar
              </Boton>
            </PieDialogo>
          </div>
        ) : null}
      </Dialogo>
    </div>
  );
}
