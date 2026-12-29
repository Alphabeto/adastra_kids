import { connectSocket } from '/shared/socket.js';
import { renderControls } from '/shared/controls.js';

const status = document.querySelector('#status');
const playerResources = document.querySelector('#playerResources');
const playerName = document.querySelector('#playerName');
const characterSummary = document.querySelector('#characterSummary');
const shipSummary = document.querySelector('#shipSummary');
const questSummary = document.querySelector('#questSummary');
const headerShipImage = document.querySelector('#headerShipImage');
const headerCharacterImage = document.querySelector('#headerCharacterImage');
const characterClose = document.querySelector('#characterClose');
const characterPage = document.querySelector('#characterPage');
const shipPage = document.querySelector('#shipPage');
const questPage = document.querySelector('#questPage');
const shipStats = document.querySelector('#shipStats');
const detailShipImage = document.querySelector('#detailShipImage');
const detailCharacterImage = document.querySelector('#detailCharacterImage');
const detailCharacterName = document.querySelector('#detailCharacterName');
const detailCharacterClass = document.querySelector('#detailCharacterClass');
const characterFacts = document.querySelector('#characterFacts');
const controlsContainer = document.querySelector('#controls');
const headerPoints = document.querySelector('#headerPoints');
const headerPointsValue = headerPoints.querySelector('strong');
const headerCreditsValue = document.querySelector('#headerCredits').querySelector('strong');
let showingDetails = null;
let currentQuest = null;
let socket;
let showingStarPath = false;
status.setAttribute('role', 'status');
status.setAttribute('aria-live', 'polite');

function showDetails(page) {
  showingDetails = page;
  const show = Boolean(page);
  characterPage.hidden = page !== 'character';
  shipPage.hidden = page !== 'ship';
  questPage.hidden = page !== 'quest';
  playerResources.hidden = show;
  status.hidden = show;
  controlsContainer.hidden = show;
  characterSummary.hidden = show;
  shipSummary.hidden = show;
  questSummary.hidden = show || !currentQuest;
  characterClose.hidden = !show;
  characterSummary.setAttribute('aria-expanded', String(page === 'character'));
  shipSummary.setAttribute('aria-expanded', String(page === 'ship'));
  questSummary.setAttribute('aria-expanded', String(page === 'quest'));
}

function renderQuest(quest) {
  currentQuest = quest;
  if (!quest && showingDetails === 'quest') showDetails(null);
  questSummary.hidden = Boolean(showingDetails) || !quest;
  document.querySelector('#questTitle').textContent = quest?.title || '';
  document.querySelector('#questHint').textContent = quest?.hint || '';
  document.querySelector('#questProgress').textContent = quest
    ? `Pasos: ${quest.completed}/${quest.total} · Turnos restantes: ${quest.turnsRemaining}` : '';
  document.querySelector('#questClues').replaceChildren(...(quest?.clues || []).map(clue => {
    const item = document.createElement('li');
    item.textContent = `${clue.hint} ${clue.text}`;
    return item;
  }));
  document.querySelector('#questItems').textContent = quest?.items.length ? quest.items.join(', ') : 'Ninguno';
  document.querySelector('#questReward').textContent = quest
    ? `Recompensa: ${quest.reward.score} puntos y ${quest.reward.credits} créditos.` : '';
  document.querySelector('#questPenalty').textContent = quest
    ? `Penalización: ${quest.penalty.score} puntos, ${quest.penalty.credits} créditos y ${quest.penalty.health} de salud.` : '';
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
    if (showingDetails === 'character') showDetails(null);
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
  max = Number.isFinite(max) && max >= 0 ? max : 100;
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
  fill.style.width = `${max > 0 ? (value / max) * 100 : 0}%`;
  const amount = document.createElement('span');
  amount.className = 'tu-value';
  amount.textContent = `${value} / ${max}`;
  track.append(fill, amount);
  meter.append(label, track);
  return meter;
}

function renderPlayerResources(resources = {}) {
  headerPointsValue.textContent = String(resources.artifactScore ?? 0);
  headerCreditsValue.textContent = String(resources.credits ?? 0);
  const meters = [
    renderMeter('time', 'Tiempo', 'Unidades de tiempo', resources.timeUnits, resources.maxTimeUnits || 1000),
    renderMeter('hull', 'Nave', 'Casco de la nave', resources.hull, resources.hullMax),
    renderMeter('health', 'Salud', 'Salud', resources.health, resources.maxHealth || 100),
    renderMeter('fuel', 'Combustible', 'Combustible', resources.fuel, resources.maxFuel ?? 100)
  ];
  const animations = meters.map(meter => {
    const fill = meter.querySelector('.tu-fill');
    const previous = playerResources.querySelector(`.${fill.className.split(' ')[1]}`);
    const target = fill.style.width;
    if (previous) fill.style.width = previous.style.width;
    return { fill, target, previous };
  });
  playerResources.replaceChildren(...meters);
  for (const { fill, target, previous } of animations) {
    if (previous) requestAnimationFrame(() => { fill.style.width = target; });
  }
}

function renderShip(resources) {
  headerShipImage.src = resources.shipImage;
  detailShipImage.src = resources.shipImage;
  const level = Math.max(1, resources.engineLevel);
  const maxLevel = resources.engineMaxLevel;
  const engine = document.createElement('div');
  engine.className = 'tu-meter';
  engine.setAttribute('role', 'meter');
  engine.setAttribute('aria-label', 'Nivel de motor');
  engine.setAttribute('aria-valuemin', '1');
  engine.setAttribute('aria-valuemax', String(maxLevel));
  engine.setAttribute('aria-valuenow', String(level));
  const label = document.createElement('strong');
  label.className = 'tu-label';
  label.textContent = `Motor: nivel ${level} / ${maxLevel}`;
  const track = document.createElement('div');
  track.className = 'engine-track';
  track.style.setProperty('--engine-levels', String(maxLevel));
  for (let index = 0; index < maxLevel; index += 1) {
    const segment = document.createElement('span');
    segment.className = index < level ? 'engine-segment filled' : 'engine-segment';
    track.append(segment);
  }
  engine.append(label, track);
  const credits = document.createElement('span');
  credits.textContent = `Créditos: ${resources.credits}`;
  shipStats.replaceChildren(
    renderMeter('hull', 'Casco', 'Casco de la nave', resources.hull, resources.hullMax),
    renderMeter('fuel', 'Combustible', 'Combustible de la nave', resources.fuel, resources.maxFuel),
    engine,
    credits
  );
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
  showDetails('character');
});
shipSummary.addEventListener('click', () => {
  dismissStarPath();
  showDetails('ship');
});
questSummary.addEventListener('click', () => {
  dismissStarPath();
  if (currentQuest) showDetails('quest');
});
characterClose.addEventListener('click', () => {
  dismissStarPath();
  showDetails(null);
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
  // Keep the phone's Wi-Fi awake
  setInterval(() => {
    if (socket.connected && document.visibilityState === 'visible') {
      socket.emit('latency', () => {});
    }
  }, 500);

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
    renderShip(view.resources);
    renderCharacter(view.character);
    renderQuest(view.sideQuest || null);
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
