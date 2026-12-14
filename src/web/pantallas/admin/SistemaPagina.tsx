// «Sistema» como pantalla propia (R-024): migraciones, respaldos, usuarios y renumeración no son
// sincronización con las tiendas. Solo admin.
// Rediseño v2, R-047: envoltorio y encabezado del patrón de backoffice (como Stock).
import { useSesion } from '../../sesion.js';
import { Encabezado } from './util.js';
import { Sistema } from './Sistema.js';

export function SistemaPagina() {
  const { usuario } = useSesion();
  return (
    <div className="p-4 sm:px-8 sm:py-6">
      <Encabezado
        titulo="Sistema"
        subtitulo="Lo que en un servidor normal sería la terminal: estado de la base de datos, copias de seguridad, usuarios del sistema y tareas de mantenimiento."
      />
      {usuario ? <Sistema usuarioActualId={usuario.id} /> : null}
    </div>
  );
}
