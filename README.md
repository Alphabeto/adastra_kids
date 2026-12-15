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

La navegación espacial genera una galaxia reproducible en el servidor y la presenta en Three.js servido desde `public/vendor/three/`; no necesita CDN. `npm run vendor` copia los módulos y su licencia MIT desde la versión fijada en `package.json`. La tecla `3` permite alternar la escena; con `?no3d=1`, WebGL no disponible o un error de renderizado, se oculta la escena 3D. En modo depuración puedes cambiar la calidad y regenerar la galaxia con una semilla.

En el mapa, seleccionar un planeta solo mueve el foco 3D; permite recorrer los planetas y sus marcadores sin gastar combustible. «Seleccionar» inicia el viaje al planeta enfocado y descuenta combustible. Al llegar, se puede escoger una ubicación; su marcador 3D es determinista para la semilla de la aventura. «Aterrizar» muestra la escena 3D de esa ubicación con una transición. El servidor controla las elecciones; las animaciones solo las representan. Las salas alternan entre exteriores e interiores como representación visual provisional y todavía no implementan movimiento ni exploración.
