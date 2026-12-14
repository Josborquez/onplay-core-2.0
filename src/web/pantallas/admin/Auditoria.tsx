// Auditoría (02-SDD §8, encargado+). 05-SDD la marca bloqueada por §14 H2,
// pero GET /auditoria existe en el contrato desde la Fase 3: H2 quedó resuelto.
// La bitácora humana: quién hizo qué y con qué valores (§4.1).
// Rediseño v2, R-047: filtros fluidos y `Tabla`; el cambio de precio se lee en la fila y el resto
// de los valores se despliega bajo ella como JSON.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { clp, fecha, hora } from '../../utils/formato.js';
import { Cargando, Insignia, Vacio } from '../../components/base.js';
import { Icono } from '../../components/iconos.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import { Encabezado, Filtro, Filtros, Paginacion, Selecto } from './util.js';

interface Registro {
  id: string;
  usuario: { id: string; nombre: string; email: string };
  entidad: string;
  entidadId: string;
  accion: string;
  valorAnterior: Record<string, unknown> | null;
  valorNuevo: Record<string, unknown> | null;
  creadoEn: string;
}

interface Respuesta {
  total: number;
  porPagina: number;
  registros: Registro[];
}

const ENTIDADES = [
  { valor: 'producto', etiqueta: 'Producto' },
  { valor: 'venta', etiqueta: 'Venta' },
  { valor: 'turno_caja', etiqueta: 'Turno de caja' },
  { valor: 'usuario', etiqueta: 'Usuario' }, // R-026: inicios de sesión, altas, cambios de clave
  { valor: 'cliente', etiqueta: 'Cliente' },
];

const ACCIONES = [
  { valor: 'crear', etiqueta: 'Crear' },
  { valor: 'editar', etiqueta: 'Editar' },
  { valor: 'cambiar_precio', etiqueta: 'Cambiar precio' },
  { valor: 'anular', etiqueta: 'Anular' },
  { valor: 'abrir_turno', etiqueta: 'Abrir turno' },
  { valor: 'cerrar_turno', etiqueta: 'Cerrar turno' },
  { valor: 'devolver', etiqueta: 'Devolver' },
  { valor: 'recuento', etiqueta: 'Recuento' },
  { valor: 'ajustar_stock', etiqueta: 'Ajustar stock' },
  { valor: 'vender_reservado', etiqueta: 'Vender reservado' },
  { valor: 'entrar', etiqueta: 'Inicio de sesión' }, // R-026
];

const ETIQUETA_ACCION = Object.fromEntries(ACCIONES.map((a) => [a.valor, a.etiqueta]));

/** El cambio de precio se muestra legible; el resto, como JSON plegado. */
function esCambioDePrecio(r: Registro): boolean {
  return r.accion === 'cambiar_precio' && typeof r.valorAnterior?.precioVenta === 'number' && typeof r.valorNuevo?.precioVenta === 'number';
}

function tieneValores(r: Registro): boolean {
  return !esCambioDePrecio(r) && (!!r.valorAnterior || !!r.valorNuevo);
}

export function Auditoria() {
  const { avisar } = useAvisos();
  const [entidad, setEntidad] = useState('');
  const [accion, setAccion] = useState('');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());

  const cargar = useCallback(async () => {
    setCargando(true);
    const p = new URLSearchParams({ pagina: String(pagina) });
    if (entidad) p.set('entidad', entidad);
    if (accion) p.set('accion', accion);
    try {
      setDatos(await api<Respuesta>(`/auditoria?${p}`));
    } catch {
      avisar({
        tono: 'error',
        titulo: 'No se pudo cargar la auditoría.',
        detalle: 'Revisa la conexión y vuelve a intentar.',
        accion: { etiqueta: 'Reintentar', onClick: () => void cargar() },
      });
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entidad, accion, pagina]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const conmutar = (id: string) =>
    setAbiertos((prev) => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id);
      else sig.add(id);
      return sig;
    });

  const columnas: Columna<Registro>[] = [
    {
      clave: 'cuando',
      titulo: 'Fecha · Usuario',
      ancho: 'minmax(0,1fr)',
      enTarjeta: 'titulo',
      render: (r) => <CeldaDoble principal={r.usuario.nombre} secundaria={`${fecha(r.creadoEn)} ${hora(r.creadoEn)}`} mono={false} />,
    },
    {
      clave: 'accion',
      titulo: 'Acción',
      ancho: '160px',
      enTarjeta: 'cifra',
      render: (r) => <Insignia>{ETIQUETA_ACCION[r.accion] ?? r.accion}</Insignia>,
    },
    {
      clave: 'entidad',
      titulo: 'Sobre',
      ancho: 'minmax(0,1fr)',
      prioridad: 2,
      enTarjeta: 'cifra',
      render: (r) => <CeldaDoble principal={<span className="text-lab2">{r.entidad}</span>} secundaria={r.entidadId} />,
    },
    {
      clave: 'cambio',
      titulo: 'Cambio',
      ancho: '200px',
      enTarjeta: 'cifra',
      render: (r) => {
        if (esCambioDePrecio(r)) {
          return (
            <span className="num text-cuerpo text-lab2">
              {clp(r.valorAnterior?.precioVenta as number)} → {clp(r.valorNuevo?.precioVenta as number)}
            </span>
          );
        }
        if (!tieneValores(r)) return <span className="text-lab3">—</span>;
        const abierto = abiertos.has(r.id);
        return (
          <button
            type="button"
            onClick={() => conmutar(r.id)}
            aria-expanded={abierto}
            className="inline-flex min-h-tactil items-center gap-2 text-cuerpo text-lab2"
          >
            <Icono nombre={abierto ? 'chevronAbajo' : 'chevronDerecha'} tamano={16} clase="shrink-0 text-lab3" />
            {abierto ? 'Ocultar valores' : 'Ver valores'}
          </button>
        );
      },
    },
  ];

  const etiquetaEntidad = ENTIDADES.find((e) => e.valor === entidad)?.etiqueta;

  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Auditoría"
        subtitulo={
          datos
            ? `Quién hizo qué y con qué valores · ${datos.total} registro${datos.total === 1 ? '' : 's'}${entidad || accion ? ' con estos filtros' : ''}`
            : 'Quién hizo qué y con qué valores'
        }
      />

      <Filtros>
        <Filtro ancho="0 1 200px">
          <Selecto
            etiqueta="Entidad"
            valor={entidad}
            onValor={(v) => {
              setEntidad(v);
              setPagina(1);
            }}
            opciones={ENTIDADES}
            vacia="Todas"
          />
        </Filtro>
        <Filtro ancho="0 1 200px">
          <Selecto
            etiqueta="Acción"
            valor={accion}
            onValor={(v) => {
              setAccion(v);
              setPagina(1);
            }}
            opciones={ACCIONES}
            vacia="Todas"
          />
        </Filtro>
      </Filtros>

      {datos === null && cargando ? (
        <Cargando />
      ) : (
        <Tabla
          columnas={columnas}
          filas={datos?.registros ?? []}
          clave={(r) => r.id}
          cargando={cargando}
          resumen={
            datos ? (
              <>
                <strong className="num font-semibold text-lab">{datos.total}</strong> registro{datos.total === 1 ? '' : 's'}
                {etiquetaEntidad ? ` · ${etiquetaEntidad.toLowerCase()}` : ''}
                {accion ? ` · ${(ETIQUETA_ACCION[accion] ?? accion).toLowerCase()}` : ''}
              </>
            ) : (
              'Sin datos'
            )
          }
          vacio={<Vacio mensaje="No hay registros con estos filtros." />}
          detalle={(r) =>
            tieneValores(r) && abiertos.has(r.id) ? (
              <pre className="whitespace-pre-wrap break-words font-mono text-chico text-lab2">
                {JSON.stringify({ anterior: r.valorAnterior, nuevo: r.valorNuevo }, null, 2)}
              </pre>
            ) : null
          }
          pie={
            datos && datos.total > datos.porPagina ? (
              <Paginacion pagina={pagina} porPagina={datos.porPagina} total={datos.total} onPagina={setPagina} sustantivo="registros" />
            ) : undefined
          }
        />
      )}
    </div>
  );
}
