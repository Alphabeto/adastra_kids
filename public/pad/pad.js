import { connectSocket } from '/shared/socket.js';
import { renderControls } from '/shared/controls.js';

const status = document.querySelector('#status');
const playerResources = document.querySelector('#playerResources');
const playerName = document.querySelector('#playerName');
const characterSummary = document.querySelector('#characterSummary');
const headerCharacterImage = document.querySelector('#headerCharacterImage');
const characterClose = document.querySelector('#characterClose');
const characterPage = document.querySelector('#characterPage');
const detailCharacterImage = document.querySelector('#detailCharacterImage');
const detailCharacterName = document.querySelector('#detailCharacterName');
const detailCharacterClass = document.querySelector('#detailCharacterClass');
const characterFacts = document.querySelector('#characterFacts');
const controlsContainer = document.querySelector('#controls');
let showingCharacter = false;
let socket;
let showingStarPath = false;
status.setAttribute('role', 'status');
status.setAttribute('aria-live', 'polite');

function showCharacterDetails(show) {
  showingCharacter = show;
  characterPage.hidden = !show;
  status.hidden = show;
  controlsContainer.hidden = show;
  characterSummary.hidden = show;
  characterClose.hidden = !show;
  characterSummary.setAttribute('aria-expanded', String(show));
}

function renderCharacter(character) {
  characterSummary.disabled = !character;
  playerName.textContent = character?.name || 'Equipo';
  headerCharacterImage.hidden = !character?.image;
  if (!character) {
    characterFacts.replaceChildren();
    detailCharacterImage.removeAttribute('src');
    detailCharacterName.textContent = '';
    detailCharacterClass.textContent = '';
    if (showingCharacter) showCharacterDetails(false);
    return;
  }

  headerCharacterImage.src = character.image;
  detailCharacterImage.src = character.image;
  detailCharacterImage.alt = character.name;
  detailCharacterName.textContent = character.name;
  detailCharacterClass.textContent = character.className;
  characterSummary.style.setProperty('--character-color', character.color || '#54c8e8');
  characterFacts.replaceChildren();

  const facts = [
    ['Habilidad', character.ability],
    ['Descripción', character.abilityDescription],
    ['Biografía', character.bio],
    ['Rasgo', character.trait],
    ['Frase', character.catchphrase],
    ['Línea de BIP', character.bipLine]
  ].filter(([, value]) => value);
  for (const [label, value] of facts) {
    const term = document.createElement('dt');
    term.textContent = label;
    const description = document.createElement('dd');
    description.textContent = value;
    characterFacts.append(term, description);
  }
}

function renderMeter(name, labelText, accessibleLabel, value, max) {
  max = max > 0 ? max : 100;
  value = Math.max(0, Math.min(max, value ?? 0));
  const meter = document.createElement('div');
  meter.className = `tu-meter ${name}-meter`;
  meter.setAttribute('role', 'meter');
  meter.setAttribute('aria-label', accessibleLabel);
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', String(max));
  meter.setAttribute('aria-valuenow', String(value));
  const label = document.createElement('strong');
  label.className = 'tu-label';
  label.textContent = labelText;
  const track = document.createElement('div');
  track.className = 'tu-track';
  const fill = document.createElement('div');
  fill.className = `tu-fill ${name}-fill`;
  fill.style.width = `${(value / max) * 100}%`;
  const amount = document.createElement('span');
  amount.className = 'tu-value';
  amount.textContent = `${value} / ${max}`;
  track.append(fill, amount);
  meter.append(label, track);
  return meter;
}

function renderPlayerResources(resources = {}) {
  const values = [
    ['Combustible', resources.fuel ?? 0],
    ['Estrellas', resources.stars ?? 0],
    ['Piezas', `${resources.artifactsFound ?? 0}/${resources.artifactsTotal ?? 0}`],
    ['Puntos', resources.artifactScore ?? 0],
    ['Objetos', resources.items ?? 0]
  ];
  const meters = [
    renderMeter('time', 'TU', 'Unidades de tiempo', resources.timeUnits, resources.maxTimeUnits || 1000),
    renderMeter('health', 'Salud', 'Salud', resources.health, resources.maxHealth || 100)
  ];
  const animations = meters.map(meter => {
    const fill = meter.querySelector('.tu-fill');
    const previous = playerResources.querySelector(`.${fill.className.split(' ')[1]}`);
    const target = fill.style.width;
    if (previous) fill.style.width = previous.style.width;
    return { fill, target, previous };
  });
  playerResources.replaceChildren(...meters, ...values.map(([label, value]) => {
    const entry = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = `${label}: `;
    entry.append(name, document.createTextNode(String(value)));
    return entry;
  }));
  for (const { fill, target, previous } of animations) {
    if (previous) requestAnimationFrame(() => { fill.style.width = target; });
  }
}

function dismissStarPath() {
  if (showingStarPath) {
    socket.emit('pad:action', {
      type: 'control',
      payload: { controlId: 'mapNavigation', value: 'dismissPath' }
    });
  }
}

characterSummary.addEventListener('click', () => {
  dismissStarPath();
  showCharacterDetails(true);
});
characterClose.addEventListener('click', () => {
  dismissStarPath();
  showCharacterDetails(false);
});

if (typeof window.io !== 'function') {
  status.textContent = 'No se ha podido cargar la conexión. Abre /pad desde el servidor del juego.';
  console.error('Socket.IO client script was not loaded.');
} else {
  socket = connectSocket();
  let token = localStorage.getItem('padToken');
  if (!token) {
    if (typeof crypto.randomUUID === 'function') {
      token = crypto.randomUUID();
    } else {
      const randomPart = new Uint32Array(2);
      crypto.getRandomValues(randomPart);
      token = `pad-${Date.now()}-${randomPart[0].toString(36)}${randomPart[1].toString(36)}`;
    }
  }
  localStorage.setItem('padToken', token);
  let joinTimer;

  socket.on('connect', () => {
    status.textContent = 'Conectado; preparando el mando…';
    socket.emit('pad:join', { token });
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => {
      status.textContent = 'El servidor responde, pero no llega la vista del mando. Recarga /pad en la misma dirección que la pantalla.';
      console.error('Connected to Socket.IO, but the server did not send pad:view after pad:join.');
    }, 5000);
  });
  socket.on('disconnect', () => {
    clearTimeout(joinTimer);
    status.textContent = 'Conexión perdida. Intentando reconectar…';
    controlsContainer.replaceChildren();
  });
  socket.on('connect_error', error => {
    clearTimeout(joinTimer);
    status.textContent = `No se puede conectar. Comprueba que ${window.location.origin} corresponde al servidor del juego y que sigue activo.`;
    controlsContainer.replaceChildren();
    console.error('Pad Socket.IO connection failed:', error.message);
  });
  socket.on('pad:view', view => {
    clearTimeout(joinTimer);
    status.textContent = view.prompt;
    renderPlayerResources(view.resources);
    renderCharacter(view.character);
    showingStarPath = Boolean(view.controls?.find(control => control.id === 'mapNavigation')?.showStarPath);
    renderControls(controlsContainer, view.controls || [], (controlId, value) => {
      socket.emit('pad:action', {
        type: 'control',
        payload: { controlId, value }
      });
    });
  });
  socket.on('pad:replaced', () => {
    status.textContent = 'Este mando fue sustituido por otro móvil.';
    controlsContainer.replaceChildren();
  });
}

if ('wakeLock' in navigator) {
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') await navigator.wakeLock.request('screen').catch(() => {});
  });
}
