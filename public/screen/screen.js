import { connectSocket } from '/shared/socket.js';
import { renderControls } from '/shared/controls.js';

const socket = connectSocket();
const qrImage = document.querySelector('#qrImage');
const padUrl = document.querySelector('#padUrl');
const padStatus = document.querySelector('#padStatus');
const overlay = document.querySelector('#startOverlay');
const debugPanel = document.querySelector('#debugPanel');
const debugControls = document.querySelector('#debugControls');
const fallbackPlanets = document.querySelector('#fallbackPlanets');
const toggle3dButton = document.querySelector('#toggle3d');
const qualitySelect = document.querySelector('#debugQuality');
const renderStats = document.querySelector('#renderStats');
let debugEnabled = new URLSearchParams(window.location.search).get('debug') === '1';
let threeEnabled = new URLSearchParams(window.location.search).get('no3d') !== '1';
let director = null;
let currentView = null;
debugPanel.hidden = !debugEnabled;

document.querySelector('#startButton').addEventListener('click', () => overlay.classList.add('hidden'));
document.querySelector('#debugClose').addEventListener('click', () => setDebugEnabled(false));
document.querySelector('#debugReset').addEventListener('click', () => socket.emit('screen:debug:reset'));
document.querySelector('#regenerateGalaxy').addEventListener('click', () => {
  socket.emit('screen:debug:regenerate', document.querySelector('#debugSeed').value.trim());
});
qualitySelect.addEventListener('change', () => director?.setRenderQuality(qualitySelect.value));
toggle3dButton.addEventListener('click', () => set3dEnabled(!threeEnabled));
toggle3dButton.setAttribute('aria-pressed', String(threeEnabled));

function setDebugEnabled(enabled) {
  debugEnabled = enabled;
  debugPanel.hidden = !enabled;
  socket.emit('screen:debug', enabled);
}

function set3dEnabled(enabled) {
  if (enabled && director && !director.getStats().available) return;
  threeEnabled = enabled;
  toggle3dButton.textContent = `3D: ${enabled ? 'Sí' : 'No'}`;
  toggle3dButton.setAttribute('aria-pressed', String(enabled));
  director?.setEnabled(enabled);
  if (currentView && !director) showFlatFallback(currentView);
}

function showFlatFallback(view) {
  const active = view.scene?.name === 'space_nav';
  fallbackPlanets.hidden = !active;
  fallbackPlanets.replaceChildren(...(active ? view.fallbackPlanets : []).map(planet => {
    const item = document.createElement('div');
    item.className = `fallback-planet${planet.visited ? ' visited' : ''}`;
    item.textContent = `${planet.visited ? '✔ ' : ''}${planet.emoji} ${planet.name}`;
    return item;
  }));
}

document.addEventListener('keydown', event => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (event.key.toLowerCase() === 'd') setDebugEnabled(!debugEnabled);
  if (event.key === '3') set3dEnabled(!threeEnabled);
});

toggle3dButton.textContent = `3D: ${threeEnabled ? 'Sí' : 'No'}`;
import('./space/director.js').then(spaceDirector => {
  director = spaceDirector;
  director.mount(
    document.querySelector('#spaceContainer'),
    fallbackPlanets,
    () => {
      threeEnabled = false;
      toggle3dButton.textContent = '3D no disponible';
      toggle3dButton.setAttribute('aria-pressed', 'false');
    toggle3dButton.disabled = true;
    },
    stats => {
      renderStats.textContent = `FPS ${stats.fps} · Llamadas ${stats.calls} · Triángulos ${stats.triangles}`;
    }
  );
  director.setEnabled(threeEnabled);
  if (currentView) director.update(currentView);
}).catch(error => {
  console.error('Could not load local Three.js scene; using the flat planet list.', error);
  threeEnabled = false;
  toggle3dButton.textContent = '3D no disponible';
  toggle3dButton.setAttribute('aria-pressed', 'false');
  toggle3dButton.disabled = true;
  if (currentView) showFlatFallback(currentView);
});

fetch('/api/qr')
  .then(response => response.json())
  .then(({ url, dataUrl }) => {
    qrImage.src = dataUrl;
    padUrl.href = url;
    padUrl.textContent = url;
  });

socket.on('connect', () => {
  socket.emit('screen:join');
  socket.emit('screen:debug', debugEnabled);
});
socket.on('screen:view', view => {
  currentView = view;
  document.body.classList.toggle('space-active', view.scene?.name === 'space_nav');
  document.querySelector('#gameTitle').textContent = view.title;
  document.querySelector('#narration').textContent = view.narration;
  document.querySelector('#sceneEmoji').textContent = view.emoji;
  document.querySelector('#hull').textContent = view.status.hull;
  document.querySelector('#fuel').textContent = view.status.fuel;
  document.querySelector('#stars').textContent = view.status.stars;
  document.querySelector('#cargo').textContent = view.status.cargo;
  document.querySelector('#turnBanner').textContent = view.activePlayer
    ? `Turno de ${view.activePlayer.name}`
    : '';
  document.querySelector('#turnBanner').style.color = view.activePlayer?.color || '';
  document.querySelector('#progress').textContent = view.progress.planetTarget
    ? `Planetas ${view.progress.visitedPlanets}/${view.progress.planetTarget} · Sala ${view.progress.room}/${view.progress.roomTarget}`
    : '';
  document.querySelector('#seedCode').textContent = view.seed ? `Semilla: ${view.seed}` : '';
  padStatus.textContent = view.padConnected ? '¡Mando conectado!' : 'Esperando al mando compartido…';
  director?.update(view);
  if (!director) showFlatFallback(view);
});
socket.on('debug:view', ({ state, padView }) => {
  document.querySelector('#debugState').textContent = JSON.stringify(state, null, 2);
  document.querySelector('#debugPadView').textContent = JSON.stringify(padView, null, 2);
  renderControls(debugControls, padView.controls || [], (controlId, value) => {
    socket.emit('screen:debug:action', {
      type: 'control',
      payload: { controlId, value }
    });
  });
});
