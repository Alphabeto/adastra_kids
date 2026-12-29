# Adastra Kids

Una aventura espacial cooperativa.

## Requisitos

- Node.js 26
- Todos los dispositivos deben estar en la misma Wi-Fi

## Instalar y ejecutar

```bash
npm install
npm run vendor
npm start
```

Abre `http://localhost:3000/screen` y `http://localhost:3000/pad` en el mismo ordenador para probar ambas vistas. En un teléfono, `localhost` apunta al propio teléfono, no al ordenador: usa la URL de red que imprime el servidor y conecta ambos dispositivos a la misma Wi-Fi. Usa estas direcciones servidas por la app; no abras los ficheros HTML directamente ni uses Live Server.

Ejemplos con la dirección local: `http://192.168.1.50:3000/screen` y `http://192.168.1.50:3000/pad`.

En Android puedes instalar la pantalla y el mando por separado desde el menú del navegador («Añadir a pantalla de inicio» o «Instalar aplicación»). Al abrirlos desde sus iconos se muestran sin la barra del navegador. Para que Chrome permita instalarlos como aplicaciones, sirve la app por HTTPS con un certificado de confianza en el teléfono; la dirección HTTP de la red local puede crear solo un acceso directo con barra de navegador. El servidor incluido sirve HTTP, por lo que HTTPS requiere un proxy inverso configurado aparte.

## Firewall de Windows

Permite el puerto `3000` en el firewall privado de Windows para conexiones TCP. Si cambias el puerto, usa `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).

## Carpetas

- `server/`: Express, Socket.IO y estado de juego.
- `server/game/`: lógica determinista, vistas y generación de galaxias.
- `public/`: páginas, controles compartidos y renderizado 3D.
- `shared/`: utilidades compartidas por navegador y servidor, como el generador aleatorio con semilla.
- `data/`: contenido JSON editable que contiene el catálogo del juego.
- `saves/`: partidas guardadas en ejecución.
- `test/`: pruebas del núcleo.

## Contenido JSON

Los ficheros de `data/` son el catálogo editable. `server/game/content.js` los carga y valida al inicio; no se usa una base de datos. `artifacts.json` define las cinco piezas compartidas y sus puntos; `clues.json` define pistas fijas, el NPC que las da y, opcionalmente, el acertijo asociado. `npcs.json` contiene diálogos de amigos y enemigos; `events.json` pondera eventos de recursos y apariciones de NPC; `puzzles.json` contiene acertijos con respuestas múltiples. `config.json` controla las ubicaciones explorables por planeta, la salud, los dados, la dificultad de defensa y los efectos. Los textos que ve el jugador deben escribirse en español de España, con tuteo y vosotros.

Cada acertijo tiene `id`, `type`, `difficulty` y `data`; los acertijos de tipo `riddle` incluyen `question`, `choices`, `answer` y `hint`. El nivel se indica con una clave de `difficulty`: `kid` para niños y `adult` para adultos. El valor numérico 1, 2 o 3 es el multiplicador de puntos; hay una distribución equilibrada de los tres valores en ambos niveles. Mantén las preguntas y opciones sencillas para la edad objetivo.

Al elegir cada personaje en el mando, aparece una opción inmediata para asignarle `Niño` o `Adulto`. Los encuentros aleatorios y las pistas con acertijo usan únicamente los acertijos compatibles con la categoría del jugador activo.

La validación comprueba los campos esenciales, IDs únicos y referencias entre catálogos, incluidas las relaciones entre sistemas, cuerpos y ubicaciones.

`places.json` define los lugares del mapa de cada ubicación. Cada tipo de ubicación tiene un rango inclusivo `count` y una lista `places` con ID, nombre, icono SVG y tipos de interacción; `default` sirve de reserva para tipos no definidos. Un lugar puede incluir `hidden: true`. Los tipos admitidos son `service`, `informant`, `encounter`, `puzzle`, `key`, `board` y `hospital`. Cada catálogo necesita dos lugares compatibles con `key`; Orbit y city también necesitan uno con `service`. Los nombres pueden incluir `{location}` y `{planet}` para su futura sustitución. Los iconos se guardan en `public/img/places/`.

`server/game/site-map.js` genera mapas reproducibles a partir de la semilla y la ubicación, con un margen mínimo del 6 % y separación adaptada a la cantidad de lugares. Cada jugador navega y selecciona lugares con el mando; los encuentros aparecen sobre el mapa y un lugar puede contener varios. Cada mapa tiene un lugar oculto adicional; su revelación es compartida y las pistas fijas pendientes permanecen en el mismo lugar. Visitar todos los lugares seleccionables de una ubicación concede, una vez por jugador y ubicación, los puntos `scoring.completePlaces` de `config.json`.

El escáner muestra en la pantalla indicios generales de los ocupantes de lugares no visitados y, a mayor nivel, revela los lugares ocultos para el equipo. `scanner.occupantBadgeMinLevel` y `scanner.hiddenRevealMinLevel` en `config.json` fijan los niveles necesarios; las probabilidades de pistas extra se mantienen en `upgrades.json`. Los indicadores no revelan respuestas ni se envían al mando.

Los encuentros amistosos requieren un `payoff` de tipo `cluePrecision`, `referral`, `credits`, `score` o `item`. Los informantes permiten preguntar por las piezas o un lugar oculto, o ayudarles; si una pista ya no puede mejorar, indican dónde encontrar a su verdadero informante. Las referencias comparten marcadores y admiten como máximo dos saltos por pista. `informants.cluePrice` y `informants.paidClueChance` configuran el precio y la probabilidad de pedir créditos por una pista. El tipo `missionOffer` queda pendiente de un flujo de ofertas de misiones.

## Protocolo del mando

El servidor envía `pad:view` con `{ turn, prompt, controls }` y actualiza esa vista después de cada acción y cambio de jugador. El mando solo representa los controles; al interactuar envía `{ type: "control", payload: { controlId, value } }`. El servidor valida el control y su valor contra la vista del jugador activo antes de cambiar el estado. La misión y su progreso son compartidos; cada jugador conserva su navegación, ubicación, nave, combustible e inventario.

Al empezar, el mando ofrece «Intro» para repetir la introducción tantas veces como queráis y «Continuar» para elegir personajes. Después, elegid entre 1 y 6 personajes en el mando y pulsad «Empezar partida». Cada personaje elegido representa a un jugador; no se puede repetir ni hay personajes reservados.

Al comenzar la introducción, la pantalla muestra a Cassiopea y el texto de la narración inicial mientras la reproduce mediante la voz española (es-ES) del navegador, si está disponible. «Intro» vuelve a empezar la narración, incluso si aún se estaba reproduciendo. Si el navegador bloquea la reproducción automática, pulsa «Escuchar narración» en la pantalla compartida; la interacción con el mando no desbloquea el audio de otro dispositivo. La disponibilidad y el sonido de las voces dependen del navegador y del sistema.

## Depuración en pantalla

En `/screen`, pulsa `D` para abrir o cerrar la depuración, o añade `?debug=1` a la URL. El panel muestra el estado del servidor y la vista actual del mando; sus controles simulan el pad y pasan por la misma validación del servidor. «Restablecer partida» vuelve al título.

La navegación espacial usa los datos locales de `data/adastra_systems.json`, `data/adastra_bodies.json` y `data/adastra_locations.json`. Cada partida elige un sistema de inicio reproducible a partir de su semilla y muestra ese sistema junto con sus nueve vecinos más próximos con planetas, calculados con las coordenadas x/y/z. La textura y el color del resplandor de cada planeta dependen del tipo de cuerpo; los tipos desconocidos o ausentes usan una textura rocosa y un resplandor gris. Las texturas de los planetas se sirven desde `public/screen/space/images/planets/`, sin CDN.

El mapa 3D usa Three.js servido desde `public/vendor/three/`; `npm run vendor` copia los módulos y su licencia MIT desde la versión fijada en `package.json`. La tecla `3` permite alternar la escena; con `?no3d=1`, WebGL no disponible o un error de renderizado, se oculta la escena 3D. En modo depuración puedes cambiar la calidad y regenerar el mapa con otra semilla.

En la navegación espacial, las estrellas decorativas forman una esfera centrada en la cámara y se dibujan detrás del mapa, por lo que cubren la vista aunque la cámara se desplace o aleje. Su distribución es reproducible con la semilla y su cantidad depende de la calidad gráfica.

Al enfocar una estrella en el nivel de galaxia, la cámara gira lentamente a su alrededor en una órbita circular inclinada, manteniéndola centrada.

El mando recorre tres niveles con cuatro flechas y el botón «Seleccionar»: sistema estelar, planeta y ubicación. Las flechas mueven el foco en la dirección indicada y continúan desde el extremo opuesto cuando se llega al borde. El mando no muestra nombres de estrellas ni planetas; la pantalla muestra únicamente la etiqueta del objeto enfocado. No hay controles de ratón en el mapa. Un círculo amarillo anaranjado señala el sistema de origen. Las ubicaciones visitadas por cualquier jugador aparecen con el marcador gris; cuando se han visitado todas las ubicaciones de un planeta, su etiqueta se vuelve gris, al igual que la del sistema cuando se han explorado todos sus planetas con ubicaciones. Los símbolos de piezas encontradas o pistas siguen visibles. Al pasar el turno, la pantalla y los controles restauran la navegación o ubicación guardada del siguiente jugador. El historial de exploración del mapa es compartido, pero el progreso individual es propio de cada jugador. En partidas guardadas anteriores se recuperan las ubicaciones completadas y las últimas visitadas que sigan registradas, pero no las visitas que no se guardaron en ese historial.

En el nivel de galaxia, el icono de casa selecciona el sistema de origen y el icono de recorrido muestra una vista general que se acerca al recorrido y gira lentamente en una órbita inclinada alrededor del centro de la galaxia. Conecta, en orden de primera visita, los sistemas donde ha aterrizado el jugador activo y muestra sus nombres. Al pulsar otro control de juego se cierra el recorrido y se recupera el último sistema enfocado; la excepción es el icono de casa, que enfoca directamente el sistema de origen. Una estrella solo se añade una vez por jugador, al aterrizar en una de sus ubicaciones. En partidas anteriores, el recorrido se reconstruye a partir de los planetas visitados y las ubicaciones que todavía consten en el historial individual; el orden anterior no se puede recuperar por completo.

Al comenzar una partida, el motor usa la semilla para repartir las cinco piezas y las pistas en ubicaciones distintas del mapa generado. Las pistas forman una cadena (`order` en `clues.json`): la primera está en el sistema de origen o en los más cercanos (`keyEvents.firstClueMaxSystemDistance` en `config.json`); cada pieza está en un sistema distinto y la pista siguiente está en ese mismo sistema (al encontrar una pieza se muestra `keyEvents.chainHint`). En cada visita se reparten entre lugares compatibles los hallazgos o pistas fijas pendientes y los encuentros sorteados según los pesos de `events.json`. `encounters.perLocationVisit` y `encounters.maxPerPlace` en `config.json` fijan respectivamente la cantidad de encuentros aleatorios por visita y el máximo por lugar; ambos admiten cero. Si no hay capacidad suficiente en los lugares compatibles, se asignan tantos como quepan. Los encuentros se reparten primero entre los lugares vacíos y ningún lugar sin visitar se genera sin contenido (las revisitas sí pueden quedar vacías): los que sigan vacíos reciben un encuentro extra (fuera de esos límites), y los ocultos sin pista fija, un tesoro que da una pista o bien puntos, combustible o créditos. Los encuentros se sortean sin repetir hasta agotar el catálogo y se vuelven a generar al regresar a la ubicación. Además, mientras queden piezas sin localizar con precisión, cada visita tiene una probabilidad de un tercio de ofrecer una pista adicional, aumentada por el escáner. Los hallazgos y pistas fijas pendientes permanecen en el mismo lugar hasta resolverse, aunque se abandone la ubicación. Estas pistas pueden indicar el grupo de estrellas, el sistema, el planeta o, raramente, la ubicación exacta; una nueva pista sobre la misma pieza siempre mejora la precisión. Las pistas fijas siguen revelando la ubicación exacta. La pantalla conserva un registro compartido de las pistas pendientes en el mapa.

Cada encuentro con un enemigo tiene un peso un 20 % mayor que el peso medio de los demás encuentros de ubicación. El sorteo sin repetición modifica las probabilidades a medida que se eligen encuentros.

Las piezas encontradas marcan en verde con ✦ su sistema, planeta y ubicación; las pistas marcan en verde claro con ◇ solo los niveles concretos que han revelado. El servidor calcula estos datos (`artifactMarkers`) y la escena 3D solo los dibuja. La asignación, las pistas y las piezas recogidas son compartidas por el equipo; los puntos por piezas se anotan al jugador que las encuentra y la pantalla muestra el marcador individual del equipo. Se puede salir al mapa incluso durante un diálogo, acertijo o defensa, sin perder una pista fija aún sin resolver; viajar sigue sujeto al coste de TU y combustible habitual. Las pistas con acertijo se resuelven desde el mando. Contra un enemigo, el jugador elige una defensa; el servidor tira el dado y aplica el modificador de la clase. La animación del dial de la pantalla solo representa el resultado que envía el servidor y no calcula la tirada. Los efectos de evento admiten `health`, `fuel` y `timeUnits` junto con los demás efectos definidos en `server/game/effects.js`.

Además de las pistas fijas, `puzzles.perLocationVisit` configura cuántos acertijos aleatorios se reparten entre lugares visibles compatibles en cada visita (cero los desactiva). Se sortean sin repetir hasta agotar los acertijos de `puzzles.json`, incluidos los de pistas fijas, y se regeneran al regresar. Al revelar un acertijo aleatorio se elige con igual probabilidad si es amistoso u hostil; `puzzles.friendlyImage` y `puzzles.hostileImage` configuran sus imágenes, pendientes de añadir. Acertar uno amistoso otorga entre 25 y 50 puntos y, con la misma probabilidad, entre 25 y 50 créditos o entre 5 y 10 puntos de salud, sin superar la salud máxima. Acertar uno hostil evita el castigo, sin recompensa; fallarlo resta entre 10 y 30 puntos de salud y 50 unidades de tiempo, hasta un mínimo de cero. Estos acertijos no revelan pistas ni cambian los acertijos fijos. Cada encuentro admite un solo intento por visita; si se falla, desaparece durante esa visita. Una pista fija fallida permanece pendiente y reaparece al regresar.

Cada pieza da 50 puntos y 50 créditos a quien la encuentra. `config.json` define los puntos por visitar por primera vez un planeta o sistema, visitar todas las ubicaciones de un planeta o sistema, resolver acertijos, ganar defensas, superar encuentros de viaje sin daño al casco y elegir «Ayudar» con un personaje amistoso. Los acertijos multiplican la puntuación configurada por el valor más alto de `difficulty`. Algunos eventos también dan puntos mediante un efecto `score` entero y, en ocasiones, créditos. Los hitos de exploración se cuentan una sola vez por jugador; los encuentros pueden volver a dar recompensas.

Al cargar partidas anteriores no se conceden puntos retroactivos: se recuperan los planetas y sistemas visitados y las ubicaciones completadas o últimas visitadas que sigan guardadas. No se pueden reconstruir otras ubicaciones antiguas, por lo que quizá haya que visitarlas de nuevo para completar un planeta o sistema.

Los diálogos y el dial se dibujan como HTML/CSS/JavaScript normal en `/screen`; no forman parte del motor de reglas ni del renderizador Three.js. El estado del encuentro, la respuesta correcta y las tiradas se deciden y validan en `server/game/`; las vistas envían al navegador solo el texto, las opciones disponibles y el resultado que debe presentar.

Durante encuentros, acertijos, resultados y la finalización de la misión, el texto aparece en el panel central de la pantalla compartida, no en el mando. El mando conserva los botones y las opciones de respuesta. Tras una respuesta incorrecta, la pantalla muestra el resultado y el mando permite continuar o salir al mapa.

La pantalla lee esos diálogos al aparecer y al cambiar su texto; al cerrarlos o pasar a otro, se interrumpe la lectura anterior. Se intenta elegir una voz masculina es-ES por su nombre; Web Speech no indica el género de las voces, así que, si no se reconoce ninguna, se usa una voz española disponible con tono más grave. El resultado depende de las voces instaladas en el dispositivo. Si se bloquea el audio, «Escuchar narración» permite reintentar el diálogo visible.

Al encontrar una pieza, la pantalla destaca su imagen y muestra un resplandor de colores que se desvanece. Si el dispositivo prefiere movimiento reducido, se conserva la imagen destacada sin animación.

La barra superior de la pantalla muestra las cinco piezas para toda la tripulación: las pendientes aparecen semitransparentes y las encontradas, opacas.

Las partidas guardadas con los identificadores anteriores de las cinco piezas se adaptan al catálogo actual al cargarlas, conservando su ubicación y progreso.

### Imágenes de contenido

La pantalla muestra imágenes de ubicaciones, piezas y objetos encontrados, eventos, NPC y acertijos. Para añadir una imagen, coloca un PNG con el ID del registro como nombre: `public/img/item/<id>.png` para `artifacts.json` e `items.json`, `encounter/<id>.png` para `events.json`, `npc/<id>.png` para `npcs.json` y `riddle/<id>.png` para `puzzles.json`. Para ubicaciones, guarda el archivo en `public/img/locations/` y asigna su ruta o nombre base en `adastra_locations.json`. Por ejemplo, `public/img/item/blue_orb.png`. Alternativamente, añade al registro un campo `"image": "/img/item/blue_orb.png"` con la ruta pública exacta; se admiten PNG, JPG, JPEG, WebP y SVG. En un evento con NPC, la imagen explícita del evento tiene prioridad sobre la del NPC. Un acertijo usa su propia imagen; al encontrar un objeto mediante un evento se muestra la imagen del objeto.

En `events.json`, añade por ejemplo `"image": "/img/encounter/meteoritos.jpg"` al evento y coloca el archivo correspondiente en `public/img/encounter/`. Si la ruta no es válida o la imagen no se puede cargar, se conserva la imagen que se mostraría sin ese campo: la imagen automática por ID para un evento normal o la imagen del NPC para un encuentro con personaje, seguida de la reserva de categoría si también falla.

Si falta o no se puede cargar la imagen específica, se usa `public/img/<categoría>/default.jpg` para objetos, encuentros, NPC, acertijos y habitaciones; las imágenes de reserva para objetos, NPC, acertijos y habitaciones se añadirán más adelante. Las ubicaciones usan `public/img/locations/aurora.jpg`. Todas las imágenes de ubicaciones se guardan en `public/img/locations/`; se pueden asignar explícitamente con una ruta `/img/locations/...` o con el nombre base del archivo. Las ubicaciones se muestran según el campo `type` de `adastra_locations.json`: `Orbit` usa `orbit.jpeg`, `city` alterna entre las dos imágenes de ciudad, `forest` alterna entre bosque y selva, y `sea` usa `pegasus.jpeg`. Los tipos sin imagen siguen usando Aurora. Las imágenes de reserva se pueden sustituir conservando sus rutas. El catálogo incluye la categoría `room` (`public/img/room/<id>.png` y `public/img/room/default.jpg`) para cuando existan habitaciones identificadas en el flujo de juego; la escena actual usa ubicaciones, no registros de `rooms.json`. Para ampliar categorías, edita el registro de `public/shared/content-images.js` y envía a la pantalla un `visual` con `category`, `id`, `locationType` y, opcionalmente, `image`.

Los seis retratos `char1.png`–`char6.png` están asignados a Bruno, Luma, Tiko, Zorak, Vortex y el Centinela, respectivamente; todos pueden aparecer en encuentros. BIP conserva la imagen de reserva. Los acertijos usan el cubo como ilustración provisional y muestran también el retrato del NPC que plantea la pista. Las cinco piezas tienen imágenes asignadas; los objetos sin correspondencia conservan la imagen de reserva.

Cada jugador tiene sus propias unidades de tiempo (TU), combustible, salud, puntuación e inventario; esos contadores se muestran en el mando y se restauran al cambiar de jugador. El mando inicia el turno con 500 TU. La pantalla principal muestra el día absoluto y el día de la aventura (3546 · Día 1); pasar el turno consume cinco días y repone 500 TU al siguiente jugador. La conversión prevista es 100 TU por día.

Cada nave tiene casco, capacidad de combustible, nivel de motor y créditos propios. Con la configuración actual, el casco empieza en 100/100, el combustible en 10/10, el motor en 0 y los créditos en 50. El mando y la pantalla muestran el casco y los créditos. Al cargar una partida anterior, el casco se convierte proporcionalmente y se conserva la capacidad de combustible anterior.

En ubicaciones de tipo `Orbit` o `city`, un lugar ofrece los servicios de la nave, agrupados en «Reparar y repostar» y «Mejorar nave». Reparar recupera hasta 10 puntos de casco por 2 créditos cada uno; repostar recupera 1 unidad de combustible por 10 créditos. Cada servicio cuesta 10 TU. La reparación de fortuna recupera hasta 10 puntos de casco sin créditos, pero cuesta 200 TU. Los tipos, cantidades, precios y tiempos se configuran en `config.json`. Algunos encuentros otorgan créditos al jugador activo.

Cada ciudad tiene un hospital y la mitad de las ubicaciones orbitales de la galaxia lo tienen, elegidas de forma reproducible (si son impares, se redondea hacia abajo); no aparecen en otros tipos de ubicación. El mando ofrece tres tratamientos configurables en `config.json`, con precios fijos incluso si se recupera menos por alcanzar la salud máxima: hasta 20 puntos por 10 créditos y 20 TU, hasta 30 por 20 créditos y 20 TU, o hasta 40 por 1 crédito y 200 TU. Visitar el hospital cuesta las mismas TU que visitar otros servicios.

Mientras el menú del hospital está abierto, la pantalla muestra el fondo `public/img/locations/hospital.png`.

`upgrades.json` define mejoras de motor, casco, depósito, escudos y escáner con niveles ordenados y precios. En una ubicación con servicios, el mando muestra la siguiente mejora disponible de cada tipo; se paga con los créditos del jugador. Las mejoras de casco y depósito aumentan la capacidad sin rellenarla. Los escudos reducen el daño de los encuentros de viaje, redondeado hacia arriba; el escáner aumenta la probabilidad de pista extra por visita. La pantalla muestra los iconos y niveles de las mejoras del jugador activo. El nivel interno 0 del motor conserva el coste original y se muestra como nivel 1; los niveles 1, 2 y 3 usan sus multiplicadores de tiempo y combustible para viajar entre sistemas. Los costes se redondean y, si hay consumo, nunca bajan de 1. El mando muestra el coste del destino seleccionado y permite consultar la nave desde su imagen.

Explorar la galaxia con las flechas es gratis. Al seleccionar otra estrella se paga `starTravel` y combustible, incluso si ya se visitó; el primer planeta del sistema no cuesta nada. Después, seleccionar otro planeta cuesta `planetTravel` y una unidad de combustible, también en las revisitas. Cambiar de ubicación en el mismo planeta cuesta `locationTravel`. El mando permite mover el foco por el mapa de lugares gratis; seleccionar un lugar cuesta `placeTravel` y nada de combustible, incluso si está vacío. Volver a seleccionar el lugar actual es gratis si ya está completado (gris) o tiene un hospital o servicio de nave; si quedan encuentros en otro tipo de lugar, se paga `placeTravel`. La primera exploración no relacionada con servicios de cada visita cuesta además `explore`. La pantalla muestra el nombre del lugar enfocado. Los valores de TU se configuran en `config.json`. Si faltan recursos, la pantalla indica el motivo.

El mapa de la ubicación conserva la imagen de fondo y muestra el lugar enfocado, su coste, los jugadores presentes y las piezas o pistas ya descubiertas en la visita. Los lugares visitados aparecen en gris. El botón «−» del mando vuelve al mapa del planeta. El panel de depuración muestra los lugares y sus ocupantes y permite usar los controles del mando desde la pantalla.

En un salto entre sistemas puede aparecer un encuentro de `travelEvents.json`. La distancia usa las coordenadas de las estrellas: por debajo de `travel.minDistance` no hay encuentro; desde esa distancia la probabilidad es `min(1, eventChance × distancia / minDistance)`. La selección, la tirada y el daño usan la semilla y el contador de saltos de la partida. Las naves enemigas ofrecen opciones de defensa con agilidad, ingenio o labia; cada tipo tiene un peso un 20 % mayor que el peso medio de los demás encuentros de viaje. El mando ofrece las opciones y la pantalla muestra el encuentro y el resultado. Los costes del salto se pagan antes del encuentro; si se acaba el combustible o el tiempo durante este, el salto ya pagado se completa.

Cada opción del catálogo indica una habilidad y sus resultados `success` y `failure`, con texto y una lista `effects`. Los efectos de `health` pueden usar `delta` o un rango `minDelta`–`maxDelta`; el resultado muestra el cambio real de salud. Un resultado con `hullDamage: true` aplica una pérdida aleatoria entera dentro de `travel.hullDamage` mediante el efecto `hull`. La imagen opcional sigue las mismas reglas que la de los eventos de ubicación. Si el casco llega a 0, la nave vuelve al sistema de origen, pierde hasta las TU y el combustible configurados en `travel.adrift` y recupera el casco mínimo indicado allí. Tras ver el resultado y el aviso, el mando solo permite pasar el turno; no se aplica la recuperación por falta de salud salvo que esta también llegue a 0.

La salud empieza en 100 y se muestra en una barra verde tanto en el mando como en la pantalla. Los eventos que dañan o curan y los fallos de defensa aplican una cantidad entera aleatoria entre 10 y 30, limitada al intervalo 0–100; el resultado muestra el cambio real. Al llegar a 0, el jugador vuelve al sistema de origen y termina su turno actual. En cada uno de sus dos turnos siguientes, el mando indica la recuperación y solo permite pasar; al terminar el segundo recupera 100 de salud. Las partidas anteriores convierten proporcionalmente la salud de cada jugador a la nueva escala.
