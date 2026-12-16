# Exploradores Estelares

Andamiaje técnico local para una aventura espacial cooperativa.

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

## Firewall de Windows

Permite el puerto `3000` en el firewall privado de Windows para conexiones TCP. Si cambias el puerto, usa `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).

## Carpetas

- `server/`: Express, Socket.IO y estado de juego.
- `server/game/`: lógica determinista, vistas y generación de galaxias.
- `public/`: páginas, controles compartidos y renderizado 3D.
- `shared/`: utilidades compartidas por navegador y servidor, como el generador aleatorio con semilla.
- `data/`: contenido JSON editable.
- `saves/`: partidas guardadas en ejecución.
- `test/`: pruebas del núcleo.

## Contenido JSON

Los ficheros de `data/` son el catálogo editable. `server/game/content.js` los carga y valida al inicio; no se usa una base de datos. Los textos descriptivos vacíos son marcadores para completar más adelante.

`puzzles.json` contiene una lista vacía. Cuando se añadan puzles, cada entrada tendrá `id`, `type`, `difficulty` y `data`. `difficulty` podrá definir una dificultad adecuada para cada edad, por ejemplo `{ "6": 1, "8": 2 }`; `data` contendrá los datos específicos del tipo de puzle.

La validación comprueba los campos esenciales, IDs únicos, referencias entre catálogos, paletas y nombres de galaxia. Los nombres de planeta pueden ser texto o un objeto con `name` y, opcionalmente, `biome` y `emoji`.

## Protocolo del mando

El servidor envía `pad:view` con `{ turn, prompt, controls }`. El mando solo representa los controles; al interactuar envía `{ type: "control", payload: { controlId, value } }`. El servidor valida el control y su valor contra la vista actual antes de cambiar el estado. El flujo de prueba incluye duración, selección de personajes y misión, elección de planetas y turnos de sala; los resultados son texto provisional.

## Depuración en pantalla

En `/screen`, pulsa `D` para abrir o cerrar la depuración, o añade `?debug=1` a la URL. El panel muestra el estado del servidor y la vista actual del mando; sus controles simulan el pad y pasan por la misma validación del servidor. «Restablecer partida» vuelve al título.

La navegación espacial usa los datos locales de `data/adastra_systems.json`, `data/adastra_bodies.json` y `data/adastra_locations.json`. Cada partida elige un sistema de inicio reproducible a partir de su semilla y muestra ese sistema junto con sus 19 vecinos más próximos con planetas, calculados con las coordenadas x/y/z. Los cuerpos sin tipo usan una textura rocosa y el bioma provisional `luna_caramelo`; los demás tipos se asignan a las paletas de bioma disponibles. Las texturas de los planetas se sirven desde `public/screen/space/images/planets/`, sin CDN.

El mapa 3D usa Three.js servido desde `public/vendor/three/`; `npm run vendor` copia los módulos y su licencia MIT desde la versión fijada en `package.json`. La tecla `3` permite alternar la escena; con `?no3d=1`, WebGL no disponible o un error de renderizado, se oculta la escena 3D. En modo depuración puedes cambiar la calidad y regenerar el mapa con otra semilla.

El mando recorre tres niveles con cuatro flechas y el botón «Seleccionar»: sistema estelar, planeta y ubicación. Las flechas mueven el foco en la dirección indicada y continúan desde el extremo opuesto cuando se llega al borde. El mando no muestra nombres de estrellas ni planetas; la pantalla muestra únicamente la etiqueta del objeto enfocado. No hay controles de ratón en el mapa. Al elegir una ubicación comienza la visita al planeta y se consume combustible; al terminar las salas, se vuelve al mapa. La duración corta/normal/larga determina cuántas salas se juegan por planeta, sin un límite de planetas visitados. La aventura termina al completar las salas actuales cuando ya no queda combustible. Las salas alternan entre exteriores e interiores como representación visual provisional y todavía no implementan movimiento ni exploración.
