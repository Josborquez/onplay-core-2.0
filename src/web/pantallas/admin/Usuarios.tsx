// R-039 — Sistema → Usuarios: tabla + ficha en diálogo (Cuenta / Ingresos / Ventas), alta en el
// mismo diálogo y «Reiniciar clave» con clave de un solo uso. Solo admin.
// R-040: al crear se envía el correo de bienvenida (enlace para elegir la clave) y «Eliminar» es
// una baja lógica: el usuario sale de la lista y sus ventas y registros quedan (P9).
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ErrorApi, api } from '../../api.js';
import { Banner, Boton, Campo, Cargando, Dialogo, Insignia, PieDialogo, Segmentado, Vacio } from '../../components/base.js';
import { useConfirmar } from '../../components/Confirmar.js';
import { CeldaDoble, Tabla, type Columna } from '../../components/Tabla.js';
import { useAvisos } from '../../components/Toast.js';
import type { ItemMenu } from '../../components/MenuAcciones.js';
import { clp, fecha, hora } from '../../utils/formato.js';
import { Selecto, TarjetaCifra } from './util.js';

type Rol = 'vendedor' | 'encargado' | 'admin';

interface UsuarioAdmin {
  id: string;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debeCambiarClave: boolean;
  creadoEn: string;
}

interface FichaUsuario {
  usuario: UsuarioAdmin & { esSistema: boolean };
  ingresos: { id: string; creadoEn: string; exito: boolean; ip: string | null; agente: string | null }[];
  ultimoIngreso: string | null;
  ventas: {
    cantidad: number;
    total: number;
    cantidad30: number;
    total30: number;
    anuladas: number;
    primera: string | null;
    ultima: string | null;
    ultimas: { id: string; folio: string; creadoEn: string; total: number; estado: 'completada' | 'anulada'; cliente: string | null }[];
  };
}

type EstadoCorreo = 'enviado' | 'fallo' | 'sin_configurar';

interface ClaveTemporal {
  nombre: string;
  email: string;
  clave: string;
  /** Solo al crear: qué pasó con el correo de bienvenida. */
  correo?: EstadoCorreo;
}

const ROLES: { valor: Rol; etiqueta: string }[] = [
  { valor: 'vendedor', etiqueta: 'Vendedor' },
  { valor: 'encargado', etiqueta: 'Encargado' },
  { valor: 'admin', etiqueta: 'Administrador' },
];
const etiquetaRol = (rol: Rol) => ROLES.find((r) => r.valor === rol)?.etiqueta ?? rol;

const MENSAJES: Record<string, string> = {
  EMAIL_YA_EXISTE: 'Ya hay un usuario con ese correo.',
  NO_PUEDES_DEGRADARTE: 'No puedes desactivarte ni quitarte el rol de administrador.',
  USUARIO_SISTEMA: 'El usuario del sistema no se modifica.',
  USUARIO_NO_ENCONTRADO: 'El usuario ya no existe.',
  NO_PUEDES_ELIMINARTE: 'No puedes eliminar tu propia cuenta.',
  TURNO_ABIERTO: 'Tiene un turno de caja abierto: ciérralo antes de eliminarlo.',
  USUARIO_INACTIVO: 'El usuario está inactivo: actívalo antes de enviarle el correo.',
  CORREO_NO_CONFIGURADO: 'El correo saliente no está configurado en este servidor.',
  CORREO_NO_ENVIADO: 'El servidor de correo rechazó el envío. Revisa el log o entrega una clave temporal con «Reiniciar clave».',
  FST_ERR_VALIDATION: 'Revisa el correo y el nombre.',
};
const mensajeDe = (e: unknown) => (e instanceof ErrorApi ? (MENSAJES[e.codigo] ?? `No se pudo completar (${e.codigo}).`) : 'No hay conexión con el servidor.');

const cuando = (d: string) => `${fecha(d)} ${hora(d)}`;

/** «Chrome · Windows» a partir del user-agent; lo desconocido se muestra recortado. */
function dispositivo(agente: string | null): string {
  if (!agente) return '—';
  const nav = /Edg\//.test(agente) ? 'Edge' : /Chrome\//.test(agente) ? 'Chrome' : /Firefox\//.test(agente) ? 'Firefox' : /Safari\//.test(agente) ? 'Safari' : null;
  const so = /Android/.test(agente) ? 'Android' : /iPhone|iPad/.test(agente) ? 'iOS' : /Windows/.test(agente) ? 'Windows' : /Mac OS X/.test(agente) ? 'macOS' : /Linux/.test(agente) ? 'Linux' : null;
  return nav || so ? [nav, so].filter(Boolean).join(' · ') : agente.slice(0, 40);
}

export function Usuarios({ usuarioActualId }: { usuarioActualId: string }) {
  const { avisar } = useAvisos();
  const confirmar = useConfirmar();
  const [usuarios, setUsuarios] = useState<UsuarioAdmin[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorLista, setErrorLista] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<{ modo: 'nuevo' } | { modo: 'ficha'; id: string } | null>(null);
  const [clave, setClave] = useState<ClaveTemporal | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await api<{ usuarios: UsuarioAdmin[] }>('/admin/usuarios');
      setUsuarios(r.usuarios);
      setErrorLista(null);
    } catch (e) {
      setErrorLista(mensajeDe(e));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const reiniciarClave = useCallback(
    async (u: { id: string; nombre: string; email: string }) => {
      const seguro = await confirmar({
        titulo: `¿Reiniciar la clave de ${u.nombre}?`,
        cuerpo: `La clave actual de ${u.email} deja de servir. Verás una clave temporal una sola vez; al entrar con ella tendrá que elegir una nueva.`,
        accion: 'Reiniciar clave',
        tono: 'peligro',
      });
      if (!seguro) return;
      try {
        const r = await api<{ passwordTemporal: string }>(`/admin/usuarios/${u.id}/reiniciar-clave`, { method: 'POST', body: '{}' });
        setClave({ nombre: u.nombre, email: u.email, clave: r.passwordTemporal });
        await cargar();
      } catch (e) {
        avisar({ tono: 'error', titulo: 'No se reinició la clave', detalle: mensajeDe(e) });
      }
    },
    [avisar, cargar, confirmar],
  );

  const conmutarActivo = useCallback(
    async (u: { id: string; nombre: string; email: string; activo: boolean }) => {
      const seguro = await confirmar({
        titulo: `¿${u.activo ? 'Desactivar' : 'Activar'} a ${u.nombre}?`,
        cuerpo: u.activo ? `${u.email} no podrá entrar hasta que se vuelva a activar. Sus ventas y registros no se tocan.` : `${u.email} volverá a poder entrar con su clave.`,
        accion: u.activo ? 'Desactivar' : 'Activar',
        tono: u.activo ? 'peligro' : 'principal',
      });
      if (!seguro) return false;
      try {
        await api(`/admin/usuarios/${u.id}`, { method: 'PATCH', body: JSON.stringify({ activo: !u.activo }) });
        avisar({ tono: 'ok', titulo: u.activo ? `${u.nombre} quedó desactivado` : `${u.nombre} quedó activo` });
        await cargar();
        return true;
      } catch (e) {
        avisar({ tono: 'error', titulo: 'No se cambió el estado', detalle: mensajeDe(e) });
        return false;
      }
    },
    [avisar, cargar, confirmar],
  );

  const eliminar = useCallback(
    async (u: { id: string; nombre: string; email: string }) => {
      const seguro = await confirmar({
        titulo: `¿Eliminar a ${u.nombre}?`,
        cuerpo: `${u.email} sale de la lista y no podrá volver a entrar; el correo queda libre para crear otra cuenta. Sus ventas, turnos y registros de auditoría se conservan con su nombre. No se puede deshacer desde aquí.`,
        accion: 'Eliminar',
        tono: 'peligro',
      });
      if (!seguro) return false;
      try {
        await api(`/admin/usuarios/${u.id}`, { method: 'DELETE' });
        avisar({ tono: 'ok', titulo: `${u.nombre} fue eliminado` });
        await cargar();
        return true;
      } catch (e) {
        avisar({ tono: 'error', titulo: 'No se eliminó', detalle: mensajeDe(e) });
        return false;
      }
    },
    [avisar, cargar, confirmar],
  );

  const invitar = useCallback(
    async (u: { id: string; nombre: string; email: string }) => {
      try {
        await api(`/admin/usuarios/${u.id}/invitar`, { method: 'POST', body: '{}' });
        avisar({ tono: 'ok', titulo: 'Correo enviado', detalle: `${u.email} recibió un enlace para elegir su clave (vale 48 horas).` });
      } catch (e) {
        avisar({ tono: 'error', titulo: 'No se envió el correo', detalle: mensajeDe(e) });
      }
    },
    [avisar],
  );

  const columnas: Columna<UsuarioAdmin>[] = [
    { clave: 'usuario', titulo: 'Usuario', ancho: 'minmax(0,2fr)', enTarjeta: 'titulo', render: (u) => <CeldaDoble principal={u.id === usuarioActualId ? `${u.nombre} (tú)` : u.nombre} secundaria={u.email} mono={false} /> },
    { clave: 'rol', titulo: 'Rol', ancho: '130px', enTarjeta: 'cifra', render: (u) => <span className="text-cuerpo text-lab">{etiquetaRol(u.rol)}</span> },
    {
      clave: 'estado',
      titulo: 'Estado',
      ancho: '190px',
      enTarjeta: 'cifra',
      render: (u) => (!u.activo ? <Insignia>Inactivo</Insignia> : u.debeCambiarClave ? <Insignia tono="alerta">Debe cambiar la clave</Insignia> : <Insignia tono="ok">Activo</Insignia>),
    },
    { clave: 'creado', titulo: 'Creado', ancho: '110px', prioridad: 3, enTarjeta: 'oculto', render: (u) => <span className="num text-chico text-lab2">{fecha(u.creadoEn)}</span> },
  ];

  const menu = (u: UsuarioAdmin): ItemMenu[] => {
    const esSistema = u.email === 'sistema@onplay.cl';
    return [
      { etiqueta: 'Ver ficha', onClick: () => setAbierto({ modo: 'ficha', id: u.id }) },
      { etiqueta: 'Reiniciar clave…', onClick: () => void reiniciarClave(u), deshabilitado: esSistema, motivo: esSistema ? 'Cuenta interna del sistema' : undefined },
      {
        etiqueta: 'Enviar correo de acceso',
        onClick: () => void invitar(u),
        deshabilitado: esSistema || !u.activo,
        motivo: esSistema ? 'Cuenta interna del sistema' : !u.activo ? 'Usuario inactivo' : undefined,
      },
      {
        etiqueta: u.activo ? 'Desactivar…' : 'Activar…',
        tono: u.activo ? 'peligro' : undefined,
        separadorAntes: true,
        onClick: () => void conmutarActivo(u),
        deshabilitado: esSistema || u.id === usuarioActualId,
        motivo: esSistema ? 'Cuenta interna del sistema' : u.id === usuarioActualId ? 'No puedes desactivarte' : undefined,
      },
      {
        etiqueta: 'Eliminar…',
        tono: 'peligro',
        onClick: () => void eliminar(u),
        deshabilitado: esSistema || u.id === usuarioActualId,
        motivo: esSistema ? 'Cuenta interna del sistema' : u.id === usuarioActualId ? 'No puedes eliminarte' : undefined,
      },
    ];
  };

  return (
    <div className="mb-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-cuerpo font-semibold text-lab">Usuarios</p>
        <Boton ajustado variante="principal" onClick={() => setAbierto({ modo: 'nuevo' })}>
          Nuevo usuario
        </Boton>
      </div>
      {errorLista ? (
        <div className="mb-2">
          <Banner tono="peligro">{errorLista}</Banner>
        </div>
      ) : null}
      {usuarios === null && cargando ? (
        <Cargando />
      ) : (
        <Tabla
          columnas={columnas}
          filas={usuarios ?? []}
          clave={(u) => u.id}
          menu={menu}
          cargando={cargando}
          atenuada={(u) => !u.activo}
          resumen={`${(usuarios ?? []).filter((u) => u.activo).length} activos de ${(usuarios ?? []).length}`}
          vacio={<Vacio mensaje="Todavía no hay usuarios." />}
        />
      )}

      {abierto?.modo === 'nuevo' ? (
        <DialogoNuevo
          onCerrar={() => setAbierto(null)}
          onCreado={(c) => {
            setAbierto(null);
            if (c) setClave(c);
            void cargar();
          }}
        />
      ) : null}
      {abierto?.modo === 'ficha' ? (
        <DialogoFicha
          id={abierto.id}
          usuarioActualId={usuarioActualId}
          onCerrar={() => setAbierto(null)}
          onCambio={() => void cargar()}
          onReiniciar={reiniciarClave}
          onConmutar={conmutarActivo}
          onEliminar={eliminar}
        />
      ) : null}
      {clave ? <DialogoClave clave={clave} onCerrar={() => setClave(null)} /> : null}
    </div>
  );
}

/* ---------- Clave temporal: se muestra una sola vez ---------- */

function DialogoClave({ clave, onCerrar }: { clave: ClaveTemporal; onCerrar: () => void }) {
  const { avisar } = useAvisos();
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(clave.clave);
      avisar({ tono: 'ok', titulo: 'Clave copiada' });
    } catch {
      avisar({ tono: 'error', titulo: 'No se pudo copiar', detalle: 'Selecciónala y cópiala a mano.' });
    }
  };
  return (
    <Dialogo abierto titulo="Clave temporal" subtitulo={`${clave.nombre} · ${clave.email}`} onCerrar={onCerrar} rol="alertdialog">
      {clave.correo === 'enviado' ? (
        <div className="mb-3">
          <Banner tono="ok">Le enviamos un correo a {clave.email} con un enlace para elegir su clave (vale 48 horas). Si no le llega, entrégale esta clave temporal.</Banner>
        </div>
      ) : clave.correo === 'fallo' ? (
        <div className="mb-3">
          <Banner tono="peligro">La cuenta quedó creada, pero el correo a {clave.email} no salió. Entrégale esta clave temporal.</Banner>
        </div>
      ) : clave.correo === 'sin_configurar' ? (
        <div className="mb-3">
          <Banner tono="alerta">Este servidor no tiene correo configurado: no se envió nada. Entrégale esta clave temporal.</Banner>
        </div>
      ) : null}
      <p className="num select-all break-all rounded-campo border border-sep bg-bg3 px-4 py-3 text-center text-tit font-semibold text-lab">{clave.clave}</p>
      <p className="mt-3 text-chico text-lab2">Se muestra solo esta vez y no queda guardada en ningún lado. Entrégasela a la persona; al entrar con ella el sistema le pedirá elegir una clave propia.</p>
      <div className="mt-4">
        <PieDialogo>
          <Boton ajustado onClick={() => void copiar()}>
            Copiar
          </Boton>
          <Boton ajustado variante="principal" onClick={onCerrar}>
            Ya la anoté
          </Boton>
        </PieDialogo>
      </div>
    </Dialogo>
  );
}

/* ---------- Alta ---------- */

function DialogoNuevo({ onCerrar, onCreado }: { onCerrar: () => void; onCreado: (clave: ClaveTemporal | null) => void }) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<Rol>('vendedor');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorEmail, setErrorEmail] = useState<string | undefined>();

  const crear = async () => {
    if (guardando) return;
    setGuardando(true);
    setError(null);
    setErrorEmail(undefined);
    try {
      const r = await api<{ usuario: UsuarioAdmin; passwordInicial: string | null; correo?: EstadoCorreo }>('/admin/usuarios', { method: 'POST', body: JSON.stringify({ nombre: nombre.trim(), email: email.trim(), rol }) });
      onCreado(r.passwordInicial ? { nombre: r.usuario.nombre, email: r.usuario.email, clave: r.passwordInicial, correo: r.correo } : null);
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'EMAIL_YA_EXISTE') setErrorEmail(MENSAJES.EMAIL_YA_EXISTE);
      else setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo abierto titulo="Nuevo usuario" onCerrar={onCerrar}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void crear();
        }}
      >
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required maxLength={120} />
        <Campo etiqueta="Correo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required error={errorEmail} ayuda="Con este correo entra al sistema." />
        <Selecto etiqueta="Rol" valor={rol} onValor={(v) => setRol(v as Rol)} opciones={ROLES} />
        <p className="text-chico text-lab3">Al crear se le envía un correo con un enlace para elegir su clave. Además verás una clave temporal una sola vez, por si el correo no llega.</p>
        <PieDialogo error={error}>
          <Boton ajustado variante="fantasma" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton ajustado type="submit" variante="principal" cargando={guardando}>
            Crear usuario
          </Boton>
        </PieDialogo>
      </form>
    </Dialogo>
  );
}

/* ---------- Ficha: Cuenta · Ingresos · Ventas ---------- */

type Pestana = 'cuenta' | 'ingresos' | 'ventas';

function Dato({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-chico text-lab3">{rotulo}</p>
      <p className="truncate text-cuerpo text-lab">{children}</p>
    </div>
  );
}

function DialogoFicha({
  id,
  usuarioActualId,
  onCerrar,
  onCambio,
  onReiniciar,
  onConmutar,
  onEliminar,
}: {
  id: string;
  usuarioActualId: string;
  onCerrar: () => void;
  onCambio: () => void;
  onReiniciar: (u: { id: string; nombre: string; email: string }) => Promise<void>;
  onConmutar: (u: { id: string; nombre: string; email: string; activo: boolean }) => Promise<boolean>;
  onEliminar: (u: { id: string; nombre: string; email: string }) => Promise<boolean>;
}) {
  const { avisar } = useAvisos();
  const [ficha, setFicha] = useState<FichaUsuario | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>('cuenta');
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<Rol>('vendedor');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorEmail, setErrorEmail] = useState<string | undefined>();

  const cargar = useCallback(async () => {
    try {
      const f = await api<FichaUsuario>(`/admin/usuarios/${id}`);
      setFicha(f);
      setNombre(f.usuario.nombre);
      setEmail(f.usuario.email);
      setRol(f.usuario.rol);
      setErrorCarga(null);
    } catch (e) {
      setErrorCarga(mensajeDe(e));
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const u = ficha?.usuario;
  const esYo = id === usuarioActualId;
  const soloLectura = !!u?.esSistema;
  const cambios = !!u && (nombre.trim() !== u.nombre || email.trim() !== u.email || rol !== u.rol);

  const guardar = async () => {
    if (!u || guardando || !cambios) return;
    setGuardando(true);
    setError(null);
    setErrorEmail(undefined);
    try {
      await api(`/admin/usuarios/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(nombre.trim() !== u.nombre ? { nombre: nombre.trim() } : {}),
          ...(email.trim() !== u.email ? { email: email.trim() } : {}),
          ...(rol !== u.rol ? { rol } : {}),
        }),
      });
      avisar({ tono: 'ok', titulo: 'Cambios guardados', detalle: esYo ? 'Tu nombre y rol se actualizan al volver a entrar.' : undefined });
      await cargar();
      onCambio();
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'EMAIL_YA_EXISTE') setErrorEmail(MENSAJES.EMAIL_YA_EXISTE);
      else setError(mensajeDe(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialogo abierto titulo={u ? u.nombre : 'Usuario'} subtitulo={u ? `${u.email} · ${etiquetaRol(u.rol)}${esYo ? ' · tu cuenta' : ''}` : undefined} ancho={720} onCerrar={onCerrar}>
      {errorCarga ? (
        <Banner tono="peligro">{errorCarga}</Banner>
      ) : !ficha || !u ? (
        <Cargando />
      ) : (
        <div className="flex flex-col gap-4">
          <Segmentado<Pestana>
            fijo
            valor={pestana}
            onChange={(v) => setPestana(v ?? 'cuenta')}
            opciones={[
              { valor: 'cuenta', etiqueta: 'Cuenta' },
              { valor: 'ingresos', etiqueta: 'Ingresos', conteo: ficha.ingresos.length },
              { valor: 'ventas', etiqueta: 'Ventas', conteo: ficha.ventas.cantidad },
            ]}
          />

          {pestana === 'cuenta' ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void guardar();
              }}
            >
              {soloLectura ? <Banner tono="alerta">Cuenta interna: firma los movimientos de las sincronizaciones automáticas. No se edita ni se usa para entrar.</Banner> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required maxLength={120} disabled={soloLectura} />
                <Campo etiqueta="Correo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required error={errorEmail} disabled={soloLectura} />
              </div>
              {esYo || soloLectura ? (
                <Dato rotulo="Rol">
                  {etiquetaRol(u.rol)}
                  {esYo ? <span className="text-chico text-lab3"> · no puedes cambiar tu propio rol</span> : null}
                </Dato>
              ) : (
                <div className="sm:max-w-[260px]">
                  <Selecto etiqueta="Rol" valor={rol} onValor={(v) => setRol(v as Rol)} opciones={ROLES} />
                </div>
              )}
              <div className="grid gap-3 rounded-campo border border-sep p-3 sm:grid-cols-3">
                <Dato rotulo="Estado">{!u.activo ? 'Inactivo' : u.debeCambiarClave ? 'Activo · debe cambiar la clave' : 'Activo'}</Dato>
                <Dato rotulo="Creado">{cuando(u.creadoEn)}</Dato>
                <Dato rotulo="Último ingreso">{ficha.ultimoIngreso ? cuando(ficha.ultimoIngreso) : 'Nunca'}</Dato>
              </div>
              <PieDialogo error={error}>
                {!soloLectura && !esYo ? (
                  <Boton
                    ajustado
                    variante="peligro"
                    onClick={() =>
                      void onEliminar(u).then((hecho) => {
                        if (hecho) onCerrar();
                      })
                    }
                  >
                    Eliminar…
                  </Boton>
                ) : null}
                {!soloLectura ? (
                  <Boton ajustado onClick={() => void onReiniciar(u).then(cargar)}>
                    Reiniciar clave…
                  </Boton>
                ) : null}
                {!soloLectura && !esYo ? (
                  <Boton
                    ajustado
                    variante="secundario"
                    onClick={() =>
                      void onConmutar(u).then((hecho) => {
                        if (hecho) void cargar();
                      })
                    }
                  >
                    {u.activo ? 'Desactivar…' : 'Activar…'}
                  </Boton>
                ) : null}
                {!soloLectura ? (
                  <Boton ajustado type="submit" variante="principal" cargando={guardando} deshabilitado={!cambios}>
                    Guardar cambios
                  </Boton>
                ) : null}
              </PieDialogo>
            </form>
          ) : null}

          {pestana === 'ingresos' ? (
            ficha.ingresos.length === 0 ? (
              <Vacio mensaje="Sin intentos de ingreso registrados." />
            ) : (
              <div>
                <p className="mb-2 text-chico text-lab3">Últimos {ficha.ingresos.length} intentos de ingreso, con y sin éxito.</p>
                <ul className="divide-y divide-sep rounded-campo border border-sep">
                  {ficha.ingresos.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
                      <span className="num text-cuerpo text-lab">{cuando(i.creadoEn)}</span>
                      <span className="min-w-0 flex-1 truncate text-chico text-lab2">
                        {dispositivo(i.agente)}
                        {i.ip ? <span className="num text-lab3"> · {i.ip}</span> : null}
                      </span>
                      {i.exito ? <Insignia tono="ok">Entró</Insignia> : <Insignia tono="peligro">Clave incorrecta</Insignia>}
                    </li>
                  ))}
                </ul>
              </div>
            )
          ) : null}

          {pestana === 'ventas' ? (
            <div className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <TarjetaCifra rotulo="Ventas" valor={ficha.ventas.cantidad.toLocaleString('es-CL')} detalle={ficha.ventas.anuladas > 0 ? `${ficha.ventas.anuladas} anuladas aparte` : 'sin anuladas'} />
                <TarjetaCifra rotulo="Total vendido" valor={clp(ficha.ventas.total)} detalle={ficha.ventas.primera ? `desde el ${fecha(ficha.ventas.primera)}` : undefined} />
                <TarjetaCifra rotulo="Últimos 30 días" valor={clp(ficha.ventas.total30)} detalle={`${ficha.ventas.cantidad30.toLocaleString('es-CL')} ventas`} />
              </div>
              {ficha.ventas.ultimas.length === 0 ? (
                <Vacio mensaje="Este usuario no ha registrado ventas." />
              ) : (
                <div>
                  <p className="mb-2 text-chico text-lab3">Últimas {ficha.ventas.ultimas.length} ventas registradas por {u.nombre}.</p>
                  <ul className="divide-y divide-sep rounded-campo border border-sep">
                    {ficha.ventas.ultimas.map((v) => (
                      <li key={v.id} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 ${v.estado === 'anulada' ? 'opacity-70' : ''}`}>
                        <span className="num text-cuerpo text-lab">{v.folio}</span>
                        <span className="min-w-0 flex-1 truncate text-chico text-lab2">
                          {cuando(v.creadoEn)}
                          {v.cliente ? ` · ${v.cliente}` : ''}
                        </span>
                        {v.estado === 'anulada' ? <Insignia tono="peligro">Anulada</Insignia> : null}
                        <span className={`num text-cuerpo font-semibold text-lab ${v.estado === 'anulada' ? 'line-through' : ''}`}>{clp(v.total)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Dialogo>
  );
}
