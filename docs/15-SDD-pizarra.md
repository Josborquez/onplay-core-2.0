# 15 · SDD — Pizarra de la tienda (R-051)

**Estado:** construida en local en la rama `pizarra` (2026-12-17). Sin desplegar: falta probarla con la base levantada, en 1920×1080 y en el navegador de la Smart TV de la tienda; después staging y, con el visto bueno del dueño, producción.

**Origen:** `docs/Plan de trabajo Pizarra OnPlay Games.md` (plan del dueño, 2026-12-17). Este documento describe lo construido; donde difiera del plan, manda el plan y se corrige aquí.

## 1. Qué es

Una pizarra digital para la TV de la tienda. Es un módulo dentro de Core: mismo despliegue, misma base y mismo login. Tiene dos caras:

- **`/pizarra`** — la pantalla de la TV. Pública (no inicia sesión), a pantalla completa, solo lee.
- **`/admin/pizarra`** — el panel, en la barra lateral como «Pizarra». Ahí se arma todo.

Nada de este módulo toca ventas, stock, caja ni clientes, y no escribe en las tiendas web.

**Fuera de alcance en esta versión:** videos, pareos o standings de torneos, venta de entradas desde la pizarra y más de una TV (el modelo queda listo para varias: `PizarraPantalla`).

## 2. Escenas

La TV muestra **una escena**, como en OBS. Una escena es un lienzo con una grilla de **16 × 9 casillas** donde se ubican bloques. Las escenas se guardan con nombre y una queda «al aire» por pantalla; la TV toma el cambio en su próxima consulta (menos de 4 s).

| Bloque | Qué muestra | Opciones |
| --- | --- | --- |
| `rotacion` | Diapositivas una tras otra, cada una con su duración | `diapositivas`: ids que entran, o `null` = todas |
| `imagen` | Una imagen fija | `imagenId`, `ajuste` (`llenar` / `ajustar`) |
| `cronometro` | Logo del juego, formato, ronda y reloj | `puesto`: 1 = primer cronómetro visible, 2 = el segundo… |
| `calendario` | Los próximos días con sus actividades | `dias` (1–14) |
| `info` | Una diapositiva de información | `diapositivaId` o `null` = la primera vigente |
| `huincha` | Textos que corren de derecha a izquierda | `fuentes` (`avisos`, `eventos`, `info`), `velocidad` |
| `horaLogo` | Hora de Chile y logo (o nombre) de la tienda | — |

Reglas (`validarBloques` en `src/dominio/pizarra.ts`, con tests): coordenadas enteras, dentro de la grilla, sin solaparse, ids únicos, hasta 24 bloques, y las opciones se sanean por tipo. La API valida al guardar y vuelve a validar al leer.

**Puestos:** un bloque de cronómetro no apunta a un cronómetro concreto sino a un puesto. Así la misma escena sirve para cualquier torneo. Si hay menos cronómetros visibles que puestos, el bloque sobrante queda vacío.

**Escenas de partida** (semilla, se pueden copiar y modificar): «Rotación completa», «Mitad + 2 tiempos», «Mitad + 4 tiempos» y «Premier» (imagen + 1 tiempo). Todas con huincha en la fila de abajo.

## 3. Cronómetros

Cada juego tiene un logo opcional y uno o más **formatos** con su tiempo oficial y el aviso que la TV muestra al llegar a cero. Un formato sin minutos es **«sin límite»**: el reloj cuenta hacia arriba desde cero.

| Juego | Formato | Tiempo | Aviso al terminar |
| --- | --- | --- | --- |
| Magic: The Gathering | Ronda suiza | 50 min | 5 turnos extra |
| Magic: The Gathering | Cuartos y semifinal | 90 min | 5 turnos extra |
| Pokémon TCG | Suizo al mejor de 1 | 30 min | +3 turnos |
| Pokémon TCG | Al mejor de 3 | 50 min | +3 turnos |
| One Piece | Al mejor de 1 | 35 min | +3 turnos |
| Gundam | Al mejor de 1 | 30 min | +3 turnos si es del jugador 1, +2 si es del jugador 2 |
| Flesh and Blood | Classic Constructed | 55 min | Termina el turno en curso y se juega 1 turno más |
| Flesh and Blood | Blitz, Sealed y Draft | 35 min | Termina el turno en curso y se juega 1 turno más |

Cada juego trae además un formato «Sin límite». Las fuentes oficiales de cada tiempo están en el plan de trabajo. Todo es editable en la pestaña Juegos; la semilla solo se aplica sobre tablas vacías, así que lo que se edite o borre no vuelve.

**El reloj.** El servidor no cuenta: guarda la hora en que el cronómetro llega a cero (`terminaEn`) y la TV calcula lo que falta con esa hora y la del servidor. Por eso corre fluido entre consultas y aguanta cortes cortos de red.

- Con límite: al llegar a cero **sigue en negativo y en rojo** con el aviso del formato. **Ámbar** en los últimos 5 minutos. Pitido opcional al cruzar el cero (Ajustes; la TV pide activarlo con un toque porque el navegador exige un gesto para sonar).
- Sin límite: cuenta hacia arriba, sin ámbar ni rojo. En la base, `terminaEn` guarda la hora en que partió y `restanteSeg` los segundos transcurridos.
- Controles: iniciar, pausar, reanudar, reiniciar, sumar o restar minutos, cambiar el tiempo antes de partir, mostrar u ocultar en la TV.
- Un cronómetro **copia** el nombre del juego, el del formato y el aviso al crearse: si después editan o borran el juego, el reloj en curso no cambia.
- Topes: 4 horas por ronda; un ajuste mueve a lo más 1 hora.

## 4. Rotación, calendario y huincha

**Diapositivas** (`PizarraDiapositiva`): `afiche` (imagen subida, centrada sobre un fondo difuminado de sí misma), `info` (título y líneas de texto) y `calendario`. Cada una con duración, orden, activa y fechas «desde/hasta» opcionales (días de Chile, inclusivos). Con «afiches automáticos» encendido se suman los afiches de los eventos de onplay.cl de los próximos N días (uno por evento).

**Calendario** (`armarCalendario`): junta las actividades semanales, las de una fecha y los eventos de onplay.cl (plugin «Onplay Eventos», con sus cupos), ordenados por hora. Una actividad igual a un evento web (misma hora y título) se muestra una vez y gana el evento web.

**Huincha** (`armarHuincha`): cada bloque elige sus fuentes — textos escritos a mano (`PizarraAviso`, con activo y fechas), próximos eventos del calendario (7 días) e información de la tienda — y la TV los une con «·» y los anima con `transform` a velocidad constante.

Los eventos de onplay.cl se leen de la API pública del plugin y se guardan 5 minutos en memoria; si la tienda no responde se usa lo último bueno y se reintenta en 1 minuto. La pizarra nunca escribe en la tienda.

## 5. Datos

Migración `20261217160000_r051_pizarra` (aditiva, solo tablas nuevas):

| Tabla | Para qué |
| --- | --- |
| `PizarraJuego` | Nombre (único), logo, activo y orden. |
| `PizarraFormato` | Juego, nombre, minutos (vacío = sin límite), aviso y orden. Se borra con su juego. |
| `PizarraCronometro` | Juego y formato (opcionales, se sueltan si se borran) y sus copias; ronda, duración, estado, hora de término, restante, visible y orden. |
| `PizarraEscena` | Nombre, bloques en JSON y orden. |
| `PizarraPantalla` | Cada TV con su escena al aire. Una fila: `principal`. |
| `PizarraDiapositiva` | Tipo, título, texto, imagen, duración, orden, activa, desde y hasta. |
| `PizarraAviso` | Textos de la huincha: texto, activo, orden, desde y hasta. |
| `PizarraImagen` | Afiches y logos, guardados en la base (`MEDIUMBLOB`) para que sobrevivan a cada despliegue. |
| `PizarraActividad` | Actividades del calendario: semanales o de una fecha, con hora y juego. |
| `PizarraAjustes` | Una fila con los ajustes en JSON: nombre y logo de la tienda, días del calendario, afiches automáticos y pitido. |

Una imagen se borra sola cuando ya nadie la usa (diapositivas, logos de juegos, logo de la tienda o bloques de escena).

## 6. API (`src/api/rutas/pizarra.ts`, bajo `/api/v1`)

- **Públicas:** `GET /pizarra/estado?pantalla=principal` (escena al aire, diapositivas vigentes, 14 días de calendario, cronómetros visibles, textos de la huincha y hora del servidor; `Cache-Control: no-store`) y `GET /pizarra/imagenes/:id` (caché inmutable: el id cambia si cambia la imagen).
- **Vendedor+:** `GET /pizarra/panel`; `/pizarra/cronometros` (crear con `formatoId`, renombrar, mostrar/ocultar, ordenar, borrar) y `POST /pizarra/cronometros/:id/accion` (`iniciar`, `pausar`, `reiniciar`, `ajustar`, `duracion`; con candado `FOR UPDATE` para que dos personas no se pisen); `PUT /pizarra/pantallas/:id {escenaId}` para poner una escena al aire.
- **Encargado+:** `/pizarra/escenas`, `/pizarra/juegos`, `/pizarra/formatos`, `/pizarra/diapositivas`, `/pizarra/imagenes`, `/pizarra/actividades`, `/pizarra/avisos` y `PUT /pizarra/ajustes`.

Errores de validación: `422 {error, detalle?}`. Una escena al aire no se puede borrar (`409 ESCENA_AL_AIRE`).

## 7. La TV (`src/web/pantallas/Pizarra.tsx`, `src/web/pizarra.css`)

Hostinger no acepta WebSockets entrantes en este plan, así que la TV **consulta el estado cada 4 s**. Dibuja la escena con una grilla CSS de 16 × 9 que ocupa toda la pantalla (cualquier resolución u orientación), con medidas relativas a cada bloque. No usa la librería del armador.

Las Smart TV traen navegadores antiguos: la pantalla evita CSS y APIs recientes y solo anima `transform` y `opacity`. **Hay que probarla en la TV real**; si no carga, el siguiente paso es bajar el objetivo de compilación de Vite solo para esta ruta.

Pide Wake Lock (pantalla siempre encendida) donde el navegador lo permite, oculta el cursor y entra a pantalla completa con un clic. Otra pantalla se abre con `/pizarra?pantalla=<clave>`.

## 8. El panel (`src/web/pantallas/admin/Pizarra.tsx`)

| Pestaña | Qué se hace | Quién |
| --- | --- | --- |
| Cronómetros | Crear tiempos eligiendo juego y formato, iniciar, pausar, ajustar, ordenar y ocultar. | Vendedor, encargado y admin |
| Escenas | Armar escenas con arrastrar y soltar, guardarlas y poner una al aire. | Armar: encargado y admin. Poner al aire: todos |
| Pantallas | Afiches, información y calendario de la rotación: orden, duración, activa y fechas. | Encargado y admin |
| Calendario | Actividades semanales o de una fecha. | Encargado y admin |
| Huincha | Textos, su orden y fechas. | Encargado y admin |
| Juegos | Juegos con su logo y formatos. | Encargado y admin |
| Ajustes | Nombre y logo de la tienda, días del calendario, afiches automáticos y pitido. | Encargado y admin |

El armador usa `react-grid-layout` v2 (16 columnas, 9 filas, sin compactar ni solapar). Las imágenes se achican en el navegador a 1920 px antes de subirlas.

## 9. Pendiente antes de producción

1. Levantar la base local, dejar que el arranque aplique la migración y probar el panel y la TV con datos.
2. Probar `/pizarra` en 1920×1080 y en el navegador de la Smart TV de la tienda.
3. Subir los logos de los juegos (pestaña Juegos) y el de la tienda (Ajustes).
4. Staging con el zip, prueba en la TV real y visto bueno del dueño.
