# Diseño de misiones secundarias

## Decisiones fijadas

Las misiones secundarias son misiones opcionales ofertadas en una ubicación. Cada partida asigna una vez sus misiones secundarias a partir de `state.seed`; no se vuelven a asignar al cambiar de jugador. Los objetivos se resuelven en ese momento y quedan guardados.

Una misión aceptada tiene un único propietario, llamado titular, y los jugadores pueden tener como máximo una misión activa cada uno. Una misión completada nunca vuelve a estar disponible. Una misión rechazada sigue disponible para todos los jugadores. Una misión caducada vuelve al conjunto disponible y su titular queda sujeto a `retryCooldownTurns`.

El límite `maxTurns` cuenta los propios turnos del titular después de aceptar, incluidos los turnos de recuperación y los turnos de deriva. Las TU bancadas no añaden turnos.

Una misión falla únicamente cuando vence su plazo. Un paso fallido puede reintentarse en una visita posterior, con un único intento por visita.

Los objetos temporales viven en `sideQuestItems`, una lista separada por jugador. No ocupan la bodega ni pasan por el inventario de bodega. Los efectos `giveQuestItem` y `takeQuestItem` actúan exclusivamente sobre `sideQuestItems`. Los objetos se eliminan al completar o caducar la misión.

Las recompensas y penalizaciones se aplican una sola vez. La puntuación y los créditos nunca bajan de cero. Al encontrar la quinta pieza, las misiones secundarias activas no conceden ni aplican nada.

La partida termina al encontrar la quinta pieza y gana el jugador que tenga la mayor puntuación efectiva. Si varios jugadores empatan con la máxima puntuación, todos son ganadores.

La misión principal sigue encontrando las cinco piezas. Las misiones secundarias no pueden reemplazarla ni cambiar su asignación.

## Estado actual que debe reutilizarse

### Turnos y tiempo

- El tiempo propio de cada jugador se guarda como `timeUnits` y empieza en `500` TU.
- `config.timeUnits.perTurn` suma hasta `500` TU al cambiar de jugador, con un máximo de `1000`.
- Los viajes y las visitas consumen TU mediante `config.timeUnits.costs`.
- `PASS_TURN` guarda al jugador activo, activa al siguiente y recarga sus TU.
- Pasar turno también gestiona recuperación en `recoveryTurns` y deriva.

Al aceptar se copia `maxTurns` en `turnsRemaining` de la asignación compartida. El turno en que se acepta no cuenta; cada turno posterior del titular disminuye el contador al pasarlo, incluidos los de recuperación y deriva. El contador no usa `timeUnits`, `absoluteDay`, `gameDay` ni el número de acciones de otros jugadores.

Las consecuencias deben ejecutarse una sola vez cuando el contador llegue a cero. Después, la misión caducada vuelve a estar disponible, su propietario pierde su misión activa y todos los objetos temporales asociados se eliminan. El mismo jugador queda bloqueado para recibirla de nuevo durante `retryCooldownTurns`; el resto de jugadores puede aceptarla según las ofertas y asignaciones existentes.

### Puntuación

- `artifactScore` pertenece a cada jugador y se captura en `characters[].gameState`.
- Las piezas principales valen `artifact.score` y `scoring.artifactCredits`.
- Los hitos, acertijos, defensas, viajes seguros y ayudas usan `config.scoring`.
- `applyEffects` normaliza cambios de puntuación y recursos y devuelve cambios reales en `fx`.
- `applyEffects` ya limita `score` y `credits` a cero.

Las recompensas secundarias se deben aplicar una sola vez al titular. Las penalizaciones deben clavar puntuación y créditos en cero. La salud puede seguir estando limitada por el máximo de salud existente. Los objetos secundarios no pasan por el sistema de bodega.

### Final de partida

Actualmente, `CONTINUE` en `ROOM_RESULT` pasa a `MISSION_COMPLETE` cuando `collectedArtifacts.length === content.artifacts.length`. `MISSION_COMPLETE` ofrece reiniciar la partida y `passPlayerTurn` pasa a `ENDING` si ya no queda ningún jugador que no esté en `ENDING`.

El final competitivo debe mantener el momento existente: la quinta pieza activa inmediatamente el final al continuar el resultado. Las misiones secundarias activas no se resuelven ni modifican su contador en ese momento. Se calcula el máximo de `artifactScore` entre los jugadores y se marcan como ganadores todos los empates.

### Lugares y ofertas

Cada ubicación contiene un mapa generado por `server/game/site-map.js` a partir de la semilla, el identificador de ubicación y `places.json`.

- Los lugares tienen roles `service`, `informant`, `encounter`, `puzzle`, `key`, `board` y `hospital`.
- Los lugares visibles u ocultos están seleccionables salvo que se marquen con `selectable: false`.
- Los lugares `service` y `hospital` no pueden ofrecer misiones.
- Los lugares con cualquier otro rol son candidatos.

Una oferta secundaria coexiste con los encuentros normales del lugar y se presenta primero. Al aceptar o rechazar, el jugador continúa hasta el mapa del lugar y vuelve a seleccionarlo para atender al encuentro normal, sin pagar de nuevo por ese desplazamiento. Los ocupantes normales conservan su estado y orden. La oferta rechazada, o bloqueada por otra misión activa o por el enfriamiento, deja de aparecer para ese jugador durante la visita actual; sigue disponible para los demás y vuelve a mostrarse al regresar a la ubicación.

Las misiones se asignan una vez por partida. Cada misión tiene un dador y varios destinos resueltos desde `giver.locationTypes`, `targets` y la semilla. El lugar de ofrecimiento puede ser cualquiera visible que no sea `service` ni `hospital`, independientemente de su rol. Una misión rechazada sigue disponible para otros jugadores en su lugar o mediante la siguiente asignación común compatible.

Al abandonar una ubicación no se pierde el progreso ni los objetos temporales de la misión activa. La siguiente visita al destino correcto permite continuar desde el paso activo.

### Encuentros

Los encuentros de ubicación se reparten en `server/game/encounters.js` y se colocan en lugares compatibles. El catálogo usa eventos con peso, NPC amistosos/hostiles y efectos normalizados.

La oferta se consulta directamente en las asignaciones compartidas al seleccionar el lugar, con prioridad sobre `site.occupants`; no altera el sorteo ni elimina los ocupantes normales.

Cuando el lugar tenga una misión y un encuentro normal, el flujo ofrece primero la misión. Después puede aparecer el encuentro normal sin que una respuesta de misión cambie el sorteo.

### Acertijos

El motor actual resuelve acertijos `riddle` según el nivel `kid` o `adult` del jugador activo. Los datos viven en `puzzles.json` y contienen `question`, `choices`, `answer`, `hint`, dificultad y una valoración numérica.

Las misiones secundarias mantienen embebidos sus propios bloques `puzzle.difficulty.kid/adult`. No deben copiarse ni convertirse en registros de `puzzles.json`. El cargador puede normalizar las variantes de misiones a una estructura común, pero `data/side_quests.json` permanece sin cambios.

El formato `choice` contiene opciones con un booleano `correct`. Sus IDs deben ser únicos y debe tener exactamente una opción correcta después de la carga. Las opciones se presentan como una selección normal del mando.

Los fallos de `puzzle` o `choice` no vencen la misión ni hacen avanzar el paso. El paso se conserva y permite reintento en una visita posterior, con un único intento por visita.

### Defensas

Las defensas secundarias reutilizan la configuración compartida:

- dado de `config.encounters.diceSides`;
- objetivo de `config.encounters.defenseTarget`;
- habilidades de `config.encounters.defenseSkills`;
- modificador de `config.encounters.bonusModifier`;
- bonificación por clase o `bonusSkill`.

El jugador elige una habilidad, el servidor tira el dado y devuelve el resultado en `lastRoll`. Las opciones de misión deben usar los mismos IDs internos: `agilidad`, `ingenio` y `labia`. La pantalla solo anima el resultado enviado por el servidor.

Un fallo de defensa es un paso fallido: se conserva el paso y puede reintentarse en otra visita. La misión caduca únicamente cuando vence `maxTurns`.

### Efectos y objetos secundarios

El motor actual usa efectos normalizados:

```json
{ "do": "health", "delta": -10 }
{ "do": "credits", "delta": -15 }
{ "do": "giveItem", "itemId": "..." }
{ "do": "removeItem", "itemId": "..." }
```

Las misiones usan efectos distintos dentro del JSON: `takeQuestItem`, `giveQuestItem`, `credits` y `health`, usando `item` para objetos y `type` para el nombre del efecto. La carga debe normalizarlos sin modificar el fichero original:

- `takeQuestItem` → operación interna sobre `sideQuestItems`;
- `giveQuestItem` → operación interna sobre `sideQuestItems`;
- `credits` y `health` → efectos normalizados con `do` y `delta`;
- `reward.score` → efecto interno `{ do: "score", delta: score }`;
- `penalty.score` → efecto interno `{ do: "score", delta: -score }`;
- `penalty.credits` → efecto interno `{ do: "credits", delta: -credits }`;
- `penalty.health` → efecto interno `{ do: "health", delta: -health }`.

Los objetos secundarios no deben validarse contra `items.json`; deben validarse como IDs únicos dentro de `side_quests.json.items`. Los efectos que den o quiten objetos solo actúan sobre `sideQuestItems`.

### Guardado

La carga usa `SAVE_SCHEMA_VERSION` y migra partidas antiguas. El estado actual de cada jugador se encuentra en `characters[].gameState`; cada jugador conserva navegación, nave, combustible, inventario, salud, progreso personal y marcadores.

La misión secundaria debe mantener como mínimo estos datos en el estado del titular:

- `activeSideQuest`: identificador aceptado y marcador del turno de aceptación;
- `sideQuestItems`: objetos temporales del jugador;
- `retryCooldowns`: misión e turnos restantes antes de volver a aceptarla;
- `sideQuestAssignments`: estado compartido con propietario, participantes, pasos completados, destinos y turnos restantes.

Las misiones completadas nunca vuelven. Los rechazos no crean instancia activa y permanecen disponibles. Las caducidades deben registrar el estado de caducidad y el enfriamiento del titular.

El esquema debe subir a 16. Las partidas con esquema 16 conservan todos los campos secundarios. Las partidas con esquema 15 y anteriores deben migrarse añadiendo campos vacíos y asignando las misiones secundarias al cargar, con la semilla y el estado de galaxia disponibles. Las asignaciones antiguas no tienen progresos ni recompensas que recuperar, por lo que no se deben conceder recompensas retroactivas.

### Mando

`pad:view` entrega `{ turn, prompt, controls, character, resources }` y el servidor valida cada control frente a la vista activa. No es seguro que el cliente mande acciones por sí solo.

Los controles secundarios pueden reutilizar botones y choices existentes:

- aceptar o rechazar una oferta;
- elegir una respuesta de puzzle o choice;
- elegir una habilidad de defensa;
- continuar después de un resultado;
- salir al mapa.

El punto único de validación sigue siendo `resolvePadAction`. Los IDs de control deben ser genéricos. Ningún nombre de acción ni condición puede contener un ID concreto de misión.

### Pantalla compartida

La pantalla ya representa narraciones, diálogos, acertijos, defensas y resultados en HTML/CSS. `buildScreenView` devuelve texto, visual, resultado, dado y ubicación.

Se reutilizarán los estados de habitación existentes siempre que sea posible. Los estados nuevos solo deben cubrir información que no encaje en ellos. El navegador no calcula tiradas, no valida respuestas ni decide el plazo.

Los turnos restantes solo se muestran mientras el jugador titular tiene el turno activo. La pestaña de misión muestra la recompensa y la penalización. La oferta muestra:

- título y narración;
- recompensa;
- penalización;
- plazo `maxTurns`;
- controles de aceptar/rechazar.

El panel central muestra el texto del paso, quién habla y el resultado. El mando muestra las opciones y el progreso aplicable. La lectura por voz usa el texto visible recibido por el servidor y cancela una narración anterior al cambiar el diálogo.

## Desajustes encontrados

### Catálogo no cargado

`server/game/content.js` carga, valida y normaliza `side_quests.json`. El ejecutor genérico resuelve sus pasos sin modificar el catálogo.

El fichero debe mantenerse sin cambios. La carga debe normalizarlo en memoria y debe ser visible solo como contenido normalizado de juego.

### Objetos temporales

Los ocho objetos del comienzo de `side_quests.json` no aparecen en `items.json` ni en la bodega. Son compatibles con un inventario separado `sideQuestItems`, no con `giveItem`/`removeItem`. El plan no debe añadirlos a `items.json`; deben seguir siendo parte del catálogo secundario normalizado.

### Formato de efectos

Los efectos secundarios usan `type` y `item`, mientras el motor usa `do` e `itemId`. Además, las recompensas y penalizaciones usan objetos de números, no listas de efectos.

La carga debe transformar el catálogo en un formato interno normalizado sin editar `data/side_quests.json`. La implementación no debe comparar nombres específicos de misión ni mantener nombres de efecto secundarios fuera del módulo normalizador.

### IDs de defensa

Las defensas secundarias coinciden con `agilidad`, `ingenio` y `labia`, que forman parte de `config.encounters.defenseSkills`. No existe un desajuste de identificadores en el catálogo actual.

Falta validar que cada opción secundaria pertenece a esa configuración. Las tiradas deben reutilizar `diceSides`, `defenseTarget`, `bonusModifier` y los modificadores de clase existentes.

### Tipos de ubicación

Los `locationTypes` usados son `Orbit`, `city`, `forest` y `sea`. Aparecen en `adastra_locations.json` y tienen catálogos propios en `places.json`.

Los tipos reales también incluyen `plain` y `mountain`, aunque ninguna misión actual los referencia. `places.json` contiene catálogos adicionales `mountains`, `desert` y `default`.

`Orbit` debe mantenerse con mayúscula; las demás claves deben coincidir exactamente con `type` de `adastra_locations.json`. Las asignaciones `same`, `different` y `any` no tienen representación actual y deben resolverse al asignar el juego:

- `same`: mismo sistema que el dador;
- `different`: un sistema distinto del dador;
- `any`: cualquier sistema;
- ningún valor: inválido.

Los objetivos deben resolverse una sola vez en la asignación inicial y persistirse. No deben cambiar al pasar entre jugadores.

### Formatos de interacción

`dialogue`, `puzzle`, `choice` y `defense` son nuevos como esquema secundario. `puzzle` y `defense` pueden reutilizar mecanismos existentes, pero `choice` necesita una normalización propia.

- Los puzzle incluyen las preguntas, opciones, respuestas y pistas en el propio JSON.
- Los choice requieren exactamente una opción con `correct: true`.
- Las defensas usan IDs comunes de habilidad.

Las respuestas correctas deben quedar fuera de `pad:view` y `screen:view`.

### Oferta y recompensa

El catálogo tiene `giver.locationTypes`, pero no contiene un lugar concreto ni tipo de lugar de dador. El asignador común elige lugares visibles que no sean `service` ni `hospital`; la oferta se consulta en el estado compartido.

Las recompensas son `{ score, credits }`. Las penalizaciones añaden `health`. Deben normalizarse a efectos internos, con restas negativas y mínimo cero. No se debe aplicar ninguna recompensa o penalización al encontrar la quinta pieza.

## Plan de archivos

### Datos y carga

- `data/side_quests.json`: conservarse exactamente como está. No modificarlo ni añadirle campos.
- `server/game/content.js`:
  - añadir `side_quests` a `contentFiles`;
  - validar IDs únicos, títulos y narraciones;
  - validar `giver.locationTypes` y `targets[].locationTypes` contra ubicaciones conocidas;
  - validar `system` entre `same`, `different` y `any`;
  - validar los ocho IDs de objeto temporal;
  - validar pasos, destinos, requisitos, efectos, recompensas y penalizaciones;
  - exigir exactamente una opción correcta en cada `choice`;
  - mantener los puzzles embebidos en su formato normalizado;
  - validar opciones de defensa contra `config.encounters.defenseSkills`;
  - normalizar efectos y recompensas en memoria.
- `data/items.json`: no añadir objetos secundarios; se mantienen fuera de la bodega.

### Núcleo de juego

- Crear `server/game/side-quests.js`:
  - cargar y normalizar el catálogo sin referirse a una misión concreta;
  - asignar todas las misiones una vez por partida desde `state.seed`;
  - resolver y persistir dador y destinos;
  - elegir lugares visibles compatibles para ofrecer cada misión;
  - crear una instancia activa por titular;
  - controlar rechazos, completados, caducidades y enfriamientos;
  - resolver diálogo, puzzle, choice y defensa;
  - mantener un único intento por visita;
  - aplicar efectos secundarios solo a `sideQuestItems` o al titular;
  - retirar objetos al completar o caducar.
  - No comparar ningún ID concreto de misión.
- `server/game/state.js`:
  - añadir campos secundarios iniciales;
  - incluirlos en `capturePlayerState` y `activatePlayer`;
  - mantenerlos por jugador;
  - conservar las asignaciones y estados globales una vez por partida.
- `server/game/save.js`:
  - subir `SAVE_SCHEMA_VERSION` a 16;
  - migrar esquema 15 y anteriores con campos vacíos;
  - asignar misiones en carga sin conceder recompensas retroactivas;
  - conservar partidas esquema 16 sin cambiar el estado secundario.
- `server/game/reducer.js`:
  - añadir acciones genéricas de oferta, aceptación, rechazo y resolución;
  - resolver la oferta antes que los encuentros normales;
  - descontar un turno secundario solo al titular activo en `PASS_TURN`, recuperación o deriva;
  - prohibir toda consecuencia secundaria al encontrar la quinta pieza;
  - mantener la comprobación competitiva de la misión principal;
  - terminar empates con todos los máximos como ganadores.
- `server/game/actions.js`:
  - validar los controles secundarios contra `buildPadView`;
  - mapear a acciones genéricas sin IDs concretos.
- `server/game/effects.js`:
  - reutilizar los límites normales de puntuación y créditos;
  - evitar que objetos secundarios entren en el inventario;
  - devolver cambios reales para el resultado.
- `server/game/views.js`:
  - incluir misión activa, objeto secundario y plazo solo en el contexto del titular;
  - mostrar turnos restantes únicamente durante el turno del titular;
  - mostrar recompensa y penalización en oferta y pestaña de misión;
  - no enviar respuestas correctas al mando ni a la pantalla.
- `server/game/encounters.js`:
  - reutilizar el generador determinista;
  - permitir que la oferta coexista con los encuentros sorteados;
  - hacer que la resolución secundaria sea anterior al encuentro normal.
- `server/game/content.js` y `server/game/reducer.js` deben compartir validación de tiempo, créditos, salud y objetos.

### Protocolo y navegador

- `public/shared/controls.js`: reutilizar botones y choices existentes.
- `public/pad/pad.js`: mostrar controles, recompensa, penalización y turnos solo según `pad:view`.
- `public/pad/pad.css`: aplicar estilos genéricos a ofertas y progreso.
- `public/screen/screen.js`: reutilizar el panel central y el sistema de voz existente.
- `public/screen/screen.css`: añadir estilos genéricos para ofertas y pestaña de misión.
- `public/screen/index.html` y `public/pad/index.html`: reutilizar contenedores existentes; añadir uno solo si el diseño lo exige.
- `public/shared/content-images.js`: no añadir lógica específica por misión; usar imágenes normales si el catálogo las incluye.

### Pruebas

- `test/content.test.js`:
  - cargar y validar el catálogo secundario normalizado;
  - verificar IDs, tipos, sistemas, efectos, objetos, recompensas y penalizaciones;
  - comprobar exactamente una opción correcta en `choice`.
- Crear `test/side-quests.test.js`:
  - asignación única determinista por semilla;
  - resolución única de objetivos;
  - ofertas visibles sin `service` ni `hospital`;
  - prioridad de oferta sobre encuentros normales;
  - aceptación, rechazo y disponibilidad compartida;
  - una misión activa por jugador;
  - completado global y caducidad;
  - enfriamiento del titular caducado;
  - turnos de recuperación y deriva;
  - reintento fallido una vez por visita;
  - objetos separados y retirada al finalizar;
  - puzzle embebido por nivel;
  - choice correcto/incorrecto;
  - defensa con dado común;
  - mínimo cero de puntuación y créditos;
  - quinta pieza sin efectos secundarios;
  - empatados como ganadores;
  - persistencia y migración 16.
- Actualizar `test/reducer.test.js`, `test/scoring.test.js`, `test/pad-ship.test.js` y las pruebas de guardado:
  - evitar regresiones de navegación, turnos, puntuación y migración;
  - comprobar que toda partida sin misiones secundarias conserva el comportamiento.

## Contradicciones restantes con el código

- `server/game/state.js` ya define `SAVE_SCHEMA_VERSION = 16`.
- `server/game/save.js` carga esquemas antiguos y asigna misiones secundarias al migrarlos; conserva aceptación, turnos y enfriamientos en el esquema 16.
- `server/game/content.js` carga, valida y normaliza `side_quests.json`; el ejecutor usa ese contenido para resolver los pasos.
- El `README.md` indica que `missionOffer` queda pendiente, que coincide con la funcionalidad todavía inexistente.
- `server/game/state.js` conserva `activeSideQuest`, `sideQuestItems` y cooldowns por jugador; las asignaciones y sus estados son compartidos.
- `PASS_TURN` descuenta turnos posteriores a la aceptación, incluso durante recuperación o deriva; la caducidad aplica la penalización y libera la oferta.
- `applyEffects` concede los objetos de aceptación; al completar o caducar se retiran los objetos temporales.
- `buildPadView` ofrece aceptar y rechazar, y muestra la pista del paso activo, pero todavía no tiene pestaña de misión secundaria.
- `buildScreenView` muestra la oferta y la pista del paso activo, pero no los cooldowns, y solo clasifica por `artifactScore` ya acumulado.
- `ROOM_RESULT` no distingue una misión secundaria activa ni la quinta pieza; el final ocurre al continuar y no calcula empates.
- `finishSiteInteraction` solo elimina ocupantes normales; la oferta prioritaria se consulta por separado y no consume ninguno.
- Las ofertas se asignan a lugares visibles que no son `service` ni `hospital`, incluidos los ya marcados como visitados.
- `data/config.json` incluye `sideQuests.retryCooldownTurns: 2`; el catálogo puede seguir sin ese campo porque el archivo debe permanecer sin cambios.
- El catálogo conserva efectos `takeQuestItem`/`giveQuestItem` y objetos de recompensa/penalización; `content.js` los normaliza a efectos internos sin modificar el fichero.
- `choice` usa el control de selección existente y se resuelve mediante el registro de interacciones secundarias.
- Los puzzle embebidos no son registros de `puzzles.json`; el motor secundario debe mantenerlos durante la carga normalizada.
- Las defensas secundarias pueden reutilizar el dado y los modificadores existentes; no deben crear otra tirada propia.
