# Plan de trabajo: Pizarra OnPlay Games

Dec 17, 2026 · @Jose Manuel

## Objetivo y alcance

Una pizarra digital para la TV o el monitor de la tienda. Muestra la información de la tienda, el calendario de actividades, los afiches de torneos y uno o varios cronómetros de ronda. Todo se controla desde Core (core.onplaygames.cl) con el mismo login que ya usan.

**Incluye:**

- Pantalla pública `/pizarra` para la TV, a pantalla completa, que se adapta a cualquier resolución (16:9 de TV, monitor u orientación vertical).
- Escenas armadas en el panel con arrastrar y soltar, al estilo OBS: se guardan y se ponen al aire con un clic.
- Sección «Pizarra» en el panel de Core para cargar afiches, textos, actividades y manejar los cronómetros.
- Calendario que junta las actividades cargadas a mano con los eventos que ya publican en onplay.cl (plugin «Onplay Eventos»).
- Cronómetros por juego y formato, varios a la vez, con los tiempos oficiales.
- Huincha de noticias que corre en la parte inferior.

**No incluye en esta versión:** videos, pareos o standings de torneos, ni venta de entradas desde la pizarra. Por ahora hay una sola TV, pero el modelo de datos queda listo para varias pantallas, cada una con su escena.

## Qué muestra la TV

Lo que se ve lo define la escena al aire (sección «Escenas»). Dentro de ella, el bloque de rotación pasa diapositivas en el orden que elijan, cada una con su duración. Estos son los tipos de diapositiva:

| Diapositiva | Qué muestra | De dónde sale |
| --- | --- | --- |
| Afiche | Una imagen a pantalla completa, como los afiches del RCQ. Como son cuadrados, se centran sobre un fondo difuminado de la misma imagen. | Se sube desde el panel. Opcionalmente con fechas «desde/hasta» para que se muestre solo hasta el día del torneo. |
| Afiche automático | El afiche de cada evento de onplay.cl de los próximos 14 días. | El plugin «Onplay Eventos». Se puede apagar. |
| Información de la tienda | Información general de la tienda: horarios, clave wifi, medios de pago, próximos eventos y lo que agreguen. Título y líneas de texto. | Se escribe en el panel. |
| Calendario | Los próximos 7 días en columnas. Cada día muestra sus actividades por hora, y destaca el día de hoy. | Actividades semanales («todos los jueves 18:00 Commander»), actividades de una fecha creadas a mano (para los eventos que no están en onplay.cl) y los eventos de onplay.cl con sus cupos. |

La paleta toma los colores de los afiches: fondo morado oscuro y acentos rosados.

## Cronómetros por juego

Cada juego lleva su logo y uno o más formatos con su tiempo oficial. Desde el panel se pueden crear juegos nuevos, con su logo y formatos. Al crear un cronómetro se elige el juego y el formato, y parte con el tiempo oficial. Pueden correr varios a la vez.

| Juego | Formato | Tiempo oficial | Fuente |
| --- | --- | --- | --- |
| Magic: The Gathering | Ronda suiza (Constructed y Limited) | 50 min | [MTR, Apéndice B](https://blogs.magicjudges.org/rules/mtr-appendix-b/) |
| Magic: The Gathering | Cuartos y semifinal | 90 min | [MTR, Apéndice B](https://blogs.magicjudges.org/rules/mtr-appendix-b/) |
| Pokémon TCG | Suizo al mejor de 1 | 30 min | [Play! Pokémon Tournament Rules Handbook](https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-tournament-rules-handbook-10062023-en.pdf) |
| Pokémon TCG | Al mejor de 3 (suizo y eliminación) | 50 min | [Play! Pokémon Tournament Rules Handbook](https://www.pokemon.com/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-tournament-rules-handbook-10062023-en.pdf) |
| One Piece | Al mejor de 1 | 35 min + 5 min extra | [Floor Rules](https://en.onepiece-cardgame.com/pdf/floor_rule.pdf) |
| Gundam | Al mejor de 1 | 30 min + 5 min extra | [Store Tournament 2026](https://www.gundam-gcg.com/en/events/storetournament2026_01.html) |
| Flesh and Blood | Classic Constructed | 55 min | [Tournament Rules and Policy, apéndice](https://rules.fabtcg.com/en/trp/appendix/) |
| Flesh and Blood | Blitz, Sealed y Draft | 35 min | [Tournament Rules and Policy, apéndice](https://rules.fabtcg.com/en/trp/appendix/) |

Al llegar a cero, el reloj sigue corriendo en negativo y en rojo, y la TV muestra el aviso de turnos extra del formato. Los avisos de partida son: Magic, 5 turnos extra; Pokémon, +3 turnos; One Piece, +3 turnos; Gundam, +3 si el tiempo se acaba en el turno del jugador 1 o +2 si es en el del jugador 2. Flesh and Blood tiene otra regla: el jugador activo termina su turno y se juega 1 turno más ([TRP 3.4](https://rules.fabtcg.com/en/trp/03-tournament-logistics/)).

Los tiempos y avisos se ajustan en el panel. Un formato también puede ser «sin límite»: el reloj cuenta hacia arriba desde cero. Para un evento premier se crean formatos como «Ronda 50 min», «Ronda 70 min» o «Sin límite», y el cronómetro corre igual. En los últimos 5 minutos el reloj se pone ámbar, y hay un pitido opcional al llegar a cero.

**Controles:** iniciar, pausar, reanudar, reiniciar, sumar o restar minutos, cambiar el tiempo antes de partir, y mostrar u ocultar en la TV.

## Escenas

La TV muestra una escena, igual que en OBS. Una escena es un lienzo 16:9 con una grilla de 16 × 9 casillas, donde se arrastran y estiran bloques. Las escenas se guardan con nombre y se ponen al aire con un clic. La TV cambia en la próxima consulta, en menos de 4 s.

| Bloque | Qué muestra | Qué se elige |
| --- | --- | --- |
| Rotación | Afiches, información y calendario, uno tras otro | Qué diapositivas entran |
| Imagen | Una imagen fija, como el afiche de un evento premier | La imagen, y si llena el bloque o se ajusta |
| Cronómetro | Logo del juego, nombre de la ronda y reloj | El puesto: 1.º, 2.º, 3.º… cronómetro visible |
| Calendario | Los próximos días con sus actividades | Cuántos días |
| Información | La información de la tienda | Qué diapositiva de información |
| Huincha | Los textos que corren de derecha a izquierda | La velocidad |
| Hora y logo | La hora y el logo de la tienda | Solo posición y tamaño |

Las cuatro distribuciones que pediste vienen como escenas de partida. Se pueden copiar y modificar:

*Diagram: Cuatro layouts: la pantalla se divide entre contenido y tiempos (layouts de la TV · 4 opciones)*

Cada bloque de cronómetro toma un puesto: el 1 muestra el primer cronómetro visible del panel, el 2 el segundo, y así. Una misma escena sirve entonces para cualquier torneo. Si hay menos cronómetros que puestos, el bloque sobrante queda vacío.

*Diagram: Las escenas se arman arrastrando bloques sobre la pantalla (armador de escenas · bloques, lienzo y opciones)*

En el panel se ve la escena en miniatura: a la izquierda los bloques para arrastrar, al centro el lienzo y a la derecha las opciones del bloque elegido. «Poner al aire» la manda a la TV.

## Huincha de noticias

Una franja abajo de la pantalla por donde corren textos de derecha a izquierda, como en los noticiarios. Los textos se escriben en el panel, cada uno con activo o inactivo y fechas desde y hasta opcionales, y corren uno tras otro separados por un punto. La huincha es un bloque más: aparece en las escenas que la incluyen. En cada bloque se elige qué información muestra: los textos escritos a mano, los próximos eventos del calendario, la información de la tienda, o una mezcla.

## Panel de administración y roles

El panel queda en Core como **Pizarra**, en la barra lateral, con estas pestañas y un botón «Abrir pantalla de la TV».

| Pestaña | Qué se hace | Quién |
| --- | --- | --- |
| Cronómetros | Crear tiempos eligiendo juego y formato, iniciar, pausar, ajustar y ocultar. | Vendedor, encargado y admin |
| Escenas | Armar escenas con arrastrar y soltar, guardarlas y poner una al aire. | Armar: encargado y admin. Poner al aire: vendedor, encargado y admin |
| Pantallas | Subir afiches, escribir la información de la tienda, ordenar la rotación, duración de cada una, activar o desactivar y fechas desde/hasta. | Encargado y admin |
| Calendario | Actividades semanales o de una fecha, incluidos los eventos que no están en onplay.cl: título, juego y hora. | Encargado y admin |
| Huincha | Textos de la huincha, su orden y fechas. | Encargado y admin |
| Juegos | Crear y editar juegos: nombre, logo, formatos con su tiempo (o sin límite) y aviso al terminar. | Encargado y admin |
| Ajustes | Nombre de la tienda, días del calendario, afiches automáticos de onplay.cl y pitido. | Encargado y admin |

La TV no necesita iniciar sesión: solo muestra información pública. Las imágenes se achican en el navegador a 1920 px antes de subirlas, para que carguen rápido.

## Arquitectura técnica

La pizarra es un módulo dentro de Core: mismo despliegue, misma base y mismo login. No se compra nada en Hostinger.

*Diagram: La TV solo lee; todo se edita en Core (arquitectura · TV, panel, Core, base y onplay.cl)*

Hostinger no acepta WebSockets entrantes en este plan y corta cada petición a los 120 s. Por eso la TV consulta el estado cada 4 s y calcula el reloj ella misma con la hora de término que manda el servidor. Así corre fluido y aguanta cortes cortos de red.

La TV es una Smart TV con navegador, y esos navegadores suelen traer versiones antiguas de Chrome. Por eso `/pizarra` se prueba en la TV real apenas exista, y la TV solo dibuja la escena con una grilla CSS. El arrastrar y soltar vive únicamente en el panel, con [react-grid-layout](https://cdn.jsdelivr.net/npm/react-grid-layout@2.2.3/README.md) v2 (React 18 o más nuevo, tipos de TypeScript incluidos).

**Tablas nuevas** (una migración, `r051_pizarra`):

| Tabla | Para qué |
| --- | --- |
| `PizarraJuego` | Nombre, logo, activo y orden. |
| `PizarraFormato` | Juego, nombre, minutos (vacío = sin límite) y aviso al terminar. |
| `PizarraCronometro` | Juego, formato, nombre de la ronda, duración, estado, hora de término y tiempo restante. |
| `PizarraEscena` | Nombre y bloques en JSON: tipo, posición y tamaño en la grilla de 16 × 9, y opciones. |
| `PizarraPantalla` | Cada TV con su escena al aire. Por ahora una sola fila, «Principal». |
| `PizarraDiapositiva` | Tipo (afiche, info, calendario), título, texto, imagen, duración, orden, activa, desde y hasta. |
| `PizarraAviso` | Textos de la huincha: texto, activo, orden, desde y hasta. |
| `PizarraImagen` | Afiches y logos subidos, guardados en la base para que sobrevivan a cada despliegue. |
| `PizarraActividad` | Actividades del calendario: semanales o de una fecha, con hora y juego. |
| `PizarraAjustes` | Una fila con los ajustes en JSON. |

**Rutas de la API** (`src/api/rutas/pizarra.ts`):

- Públicas: `GET /pizarra/estado?pantalla=principal` (escena al aire, diapositivas, cronómetros, avisos y hora del servidor) y `GET /pizarra/imagenes/:id`.
- Vendedor+: `GET /pizarra/panel` y todo `/pizarra/cronometros`, con `POST /:id/accion` para iniciar, pausar, reiniciar, ajustar y cambiar duración.
- Encargado+: `/pizarra/escenas`, `/pizarra/juegos`, `/pizarra/formatos`, `/pizarra/diapositivas`, `/pizarra/imagenes`, `/pizarra/actividades`, `/pizarra/avisos` y `PUT /pizarra/ajustes`.
- Poner una escena al aire: `PUT /pizarra/pantallas/:id {escenaId}`, vendedor+ (cualquiera que esté de turno).

## Fases y entregables

Primero se desarrolla en local, en tu máquina, con Claude Code sobre la rama `pizarra` del repositorio onplay-core-2.0. Las fases 1 y 2 ya están avanzadas ahí, pero hay que ajustarlas a lo de este plan: juegos con logo y formatos, tiempos oficiales y layouts. Se trabaja como el resto de Core: cambio R-051 en la bitácora, staging después y producción solo con tu visto bueno.

1. **Base de datos y reglas** (avanzado en la rama, falta ajustar): migración `20261217160000_r051_pizarra` y reglas puras en `src/dominio/pizarra.ts` con tests. Falta: juegos con logo, formatos, escenas, pantallas y huincha.
2. **API** (avanzada en la rama, falta ajustar): `src/api/rutas/pizarra.ts`. Falta: juegos, formatos, logos, escenas, pantallas y avisos.
3. **Pantalla de la TV**: `src/web/pantallas/Pizarra.tsx` y `src/web/pizarra.css`, ruta pública `/pizarra`, que dibuja la escena al aire con sus bloques y la huincha.
4. **Panel**: `src/web/pantallas/admin/Pizarra.tsx` con sus pestañas, el armador de escenas con react-grid-layout, ruta `/admin/pizarra` y entrada «Pizarra» en `BarraLateral.tsx`.
5. **Documentación y pruebas en local**: `docs/15-SDD-pizarra.md`, entrada R-051 en `docs/08-bitacora-revision.md`, párrafo en `CLAUDE.md`, typecheck, tests y `npm run build` limpios, y prueba en tu máquina en 1920×1080 y en el navegador de la Smart TV.
6. **Staging y producción**: subir a core-staging.onplaygames.cl con el zip, probar en la TV real de la tienda y, con tu visto bueno, pasar a producción.

## Decisiones

| Tema | Decisión |
| --- | --- |
| Formatos y tiempos | Los oficiales de cada juego, editables en el panel. |
| Al llegar a cero | El reloj sigue en negativo y en rojo, con el aviso de turnos extra. Ámbar en los últimos 5 minutos y pitido opcional. |
| Turnos extra de Flesh and Blood | La regla oficial: el jugador activo termina su turno y se juega 1 turno más. |
| Evento premier | Rondas de 50 o 70 min, o sin límite; el cronómetro corre igual. |
| Pantallas | Una TV por ahora, con el modelo listo para varias. |
| Dirección de la TV | core.onplaygames.cl/pizarra; la app propia que transmite al televisor abre esa misma página. |
| Información de la tienda | Información general, horarios, clave wifi, medios de pago y próximos eventos. |
| Afiches | Automáticos desde los eventos de onplay.cl, más los que se suben a mano. |
| Eventos | Los de onplay.cl, más los que se crean a mano. |
| TV | Smart TV con navegador. |
| Quién maneja los tiempos y las escenas | Cualquiera que esté de turno: vendedor, encargado y admin pueden manejar tiempos y poner una escena al aire. Armar escenas: encargado y admin. |
| Huincha | Cada bloque de huincha elige qué información muestra. |
| Cronómetros en una escena | Cada bloque toma un puesto: 1.º, 2.º… cronómetro visible. |
| Logos | Jose los sube desde el panel cuando esté la pestaña Juegos. |

## Preguntas abiertas

No quedan preguntas abiertas: todas están respondidas en «Decisiones».

## Instrucciones para Claude Code

Copia este bloque en Claude Code, abierto en el repositorio onplay-core-2.0:

```markdown
Trabaja en local, en la rama `pizarra` de onplay-core-2.0 (ya tiene un avance). Lee CLAUDE.md y sigue sus convenciones: español en el dominio, Tailwind con espaciado cerrado, componentes de `components/base.tsx` y `pantallas/admin/util.tsx`, cambio R-051 en `docs/08-bitacora-revision.md`, commits que empiezan con «R-051:». Si algo no está en este plan, pregunta antes de inventarlo.

Objetivo: módulo «Pizarra» dentro de Core según el plan «Plan de trabajo: Pizarra OnPlay Games» (secciones Decisiones, Escenas, Huincha y Arquitectura).

1. Revisa lo que ya hay en la rama: migración `prisma/migrations/20261217160000_r051_pizarra`, `src/dominio/pizarra.ts` (+ tests), `src/api/rutas/pizarra.ts` y el borrador `src/web/pantallas/Pizarra.tsx` (importa `../pizarra.css`, que aún no existe). La migración no ha salido de local: puedes editarla.
2. Juegos y formatos: reemplaza la lista fija de juegos de `normalizarAjustes` por `PizarraJuego` (nombre, logoImagenId, activo, orden) y `PizarraFormato` (juegoId, nombre, minutos nullable = sin límite, aviso). Quita los colores por juego. Semilla idempotente: Magic (Ronda suiza 50, Cuartos y semifinal 90; aviso «5 turnos extra»), Pokémon (Suizo al mejor de 1 30, Al mejor de 3 50; «+3 turnos»), One Piece (Al mejor de 1 35; «+3 turnos»), Gundam (Al mejor de 1 30; «+3 turnos si es del jugador 1, +2 si es del jugador 2»), Flesh and Blood (Classic Constructed 55, Blitz/Sealed/Draft 35; aviso «Termina el turno en curso y se juega 1 turno más»), y un formato «Sin límite» por juego. Sin logos en la semilla.
3. Cronómetro: guarda juegoId y formatoId; parte con los minutos del formato. Al llegar a cero sigue en negativo y en rojo con el aviso del formato; ámbar en los últimos 5 min; pitido opcional. Sin límite = cuenta hacia arriba.
4. Escenas: `PizarraEscena` (nombre, bloques JSON `{id, tipo, x, y, w, h, opciones}` en grilla 16×9) y `PizarraPantalla` (nombre, escenaId; una fila «principal»). Tipos de bloque: rotacion, imagen, cronometro (opción puesto), calendario, info, huincha, horaLogo. Valida bloques en el dominio (dentro de la grilla, sin solaparse) con tests. Semilla con 4 escenas de partida: rotación completa, mitad + 2 tiempos, mitad + 4 tiempos, premier (imagen + 1 tiempo), todas con huincha abajo.
5. Huincha: `PizarraAviso` (texto, activo, orden, desde, hasta). Cada bloque de huincha elige sus fuentes en sus opciones (avisos, próximos eventos del calendario, información de la tienda); la TV las une separadas por «·» y los anima con CSS `transform` a velocidad constante.
6. TV `/pizarra` pública (fuera de Armazon): consulta `/pizarra/estado?pantalla=principal` cada 4 s y dibuja la escena con CSS grid (sin react-grid-layout). Reloj con terminaEn + desfase con la hora del servidor, logo del juego en cada tiempo, Wake Lock y cursor oculto. Medidas relativas al bloque, colores morado oscuro y rosado de los afiches. Debe funcionar en el navegador de una Smart TV: evita APIs nuevas y pruébalo con un objetivo de build conservador solo si hace falta.
7. Panel `/admin/pizarra` con pestañas Cronómetros, Escenas, Pantallas, Calendario, Huincha, Juegos y Ajustes. Armador de escenas con react-grid-layout v2 (cols 16, maxRows 9, sin compactar, sin solapar), guardar y «Poner al aire». Imágenes y logos se achican en el navegador antes de subir. Entrada «Pizarra» en BarraLateral con un icono SVG nuevo. Roles: cronómetros vendedor+; lo demás encargado+; poner al aire también vendedor+ (`PUT /pizarra/pantallas/:id`).
8. Escribe `docs/15-SDD-pizarra.md`, la entrada R-051 y un párrafo en CLAUDE.md. Corre `npm run typecheck`, `npm test` y `npm run build`, y prueba la TV en 1920×1080.
9. No despliegues: deja la rama lista para staging.
```
