import { connectSocket } from '/shared/socket.js';
import { renderControls } from '/shared/controls.js';
import { renderContentImage } from '/shared/content-images.js';

const socket = connectSocket();
const padStatus = document.querySelector('#padStatus');
const connectionIndicator = document.querySelector('#connectionIndicator');
const overlay = document.querySelector('#startOverlay');
const debugPanel = document.querySelector('#debugPanel');
const debugControls = document.querySelector('#debugControls');
const qualitySelect = document.querySelector('#debugQuality');
const renderStats = document.querySelector('#renderStats');
const retryNarration = document.querySelector('#retryNarration');
const openingOverlay = document.querySelector('#openingOverlay');
const speech = window.speechSynthesis;
const openingNarration = 'La Galaxia esconde cinco artefactos arcanos de gran valor y poderes misteriosos. ¿Quién de vosotros será el primero en encontrarlos? Movéos con cuidado, mis queridos exploradores, pues la Galaxia está llena de peligros, pero también quienes están dispuestos a ayudar por un puñado de créditos.';
let spanishVoices = [];
let previousStage = null;
let narrationAttempt = 0;
let openingSpeaking = false;
let openingPending = false;
let dialogueAttempt = 0;
let dialoguePending = false;
let dialogueKey = null;
let retrySpeech = null;
let narrationMode = "female";
let debugEnabled = new URLSearchParams(window.location.search).get('debug') === '1';
let threeEnabled = new URLSearchParams(window.location.search).get('no3d') !== '1';
let director = null;
let currentView = null;
let animatedRollId = null;
let rollTimer = null;
let rollInterval = null;
let encounterKey = null;
let artifactCollectionKey = null;
let warningKey = null;
let warningTimer = null;
let shipMenuKey = null;
debugPanel.hidden = !debugEnabled;
overlay.classList.add('hidden');
document.querySelector('#openingText').textContent = openingNarration;

const FEMALE_VOICE = /\b(monica|marisol|lucia|helena|laura|elvira|ximena|paulina|sabina|dalia|paloma|victoria|camila|sofia|elena|esperanza|carmen|francisca|aria|flo|sandy|shelley|grandma|abuela)(neural)?\b|\b(female|femenino|mujer)\b|google espanol de estados unidos/i;
const MALE_VOICE = /\b(alvaro|jorge|pablo|raul|enrique|diego|juan|carlos|sergio|alonso|eddy|reed|rocko|grandpa|abuelo)(neural)?\b|\b(male|masculino|hombre)\b|^google espanol$/i;

const plainName = voice => (voice.name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const voiceLang = voice => voice.lang.replace(/_/g, '-').toLowerCase();

function loadVoices() {
  spanishVoices = speech.getVoices()
      .filter(voice => voiceLang(voice).startsWith('es'))
      // Spain first, then other Spanish variants
      .sort((a, b) => (voiceLang(b) === 'es-es') - (voiceLang(a) === 'es-es'));
}

function narrationVoice() {
  if (!speech) return null;
  loadVoices(); // the list may have arrived late

  const wanted = narrationMode === 'male' ? MALE_VOICE : FEMALE_VOICE;
  const unwanted = narrationMode === 'male' ? FEMALE_VOICE : MALE_VOICE;

  const voice = spanishVoices.find(v => wanted.test(plainName(v)))
      || spanishVoices.find(v => !unwanted.test(plainName(v)))
      || null;

  console.log('Voz elegida:', voice?.name, voice?.lang);
  return voice;
}

function setNarrationMode(mode) {
  const nextMode = ['male', 'female', 'off'].includes(mode) ? mode : 'off';
  if (narrationMode === nextMode) return;
  narrationMode = nextMode;
  if (narrationMode === 'off') {
    stopOpening();
    stopDialogue();
  }
}

if (speech && window.SpeechSynthesisUtterance) {
  loadVoices();
  speech.addEventListener('voiceschanged', loadVoices);
}

if (typeof fetch === 'function') {
  fetch('/config.json')
    .then(response => response.ok ? response.json() : null)
    .then(config => {
      if (config) setNarrationMode(config.narration);
    })
    .catch(() => {});
}

function stopOpening() {
  narrationAttempt += 1;
  if (openingPending) speech.cancel();
  openingSpeaking = false;
  openingPending = false;
  openingOverlay.hidden = true;
  if (retrySpeech?.kind === 'opening') {
    retrySpeech = null;
    retryNarration.hidden = true;
  }
}

function stopDialogue() {
  dialogueAttempt += 1;
  if (dialoguePending) speech.cancel();
  dialoguePending = false;
  if (retrySpeech?.kind === 'dialogue') {
    retrySpeech = null;
    retryNarration.hidden = true;
  }
}

function speakOpening() {
  stopDialogue();
  stopOpening();
  if (!narrationMode || narrationMode === 'off') return;
  openingOverlay.hidden = false;
  if (!speech || !window.SpeechSynthesisUtterance) {
    console.warn('La síntesis de voz no está disponible en esta pantalla.');
    return;
  }
  const attempt = narrationAttempt;
  openingPending = true;
  const utterance = new window.SpeechSynthesisUtterance(openingNarration);
  utterance.lang = 'es-ES';
  const voice = narrationVoice();
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang.replace(/_/g, '-');
  }
  if (narrationMode === 'male') utterance.pitch = 0.8;
  if (narrationMode === 'female') utterance.pitch = 1.1;
  utterance.onstart = () => {
    if (attempt !== narrationAttempt) return;
    openingSpeaking = true;
    openingOverlay.hidden = false;
    retrySpeech = null;
    retryNarration.hidden = true;
  };
  utterance.onend = () => {
    if (attempt !== narrationAttempt) return;
    openingSpeaking = false;
    openingPending = false;
    openingOverlay.hidden = true;
  };
  utterance.onerror = event => {
    if (attempt !== narrationAttempt) return;
    openingSpeaking = false;
    openingPending = false;
    console.error('No se pudo reproducir la narración:', event.error);
    if (event.error === 'not-allowed') {
      retrySpeech = { kind: 'opening' };
      retryNarration.hidden = false;
    }
  };
  speech.speak(utterance);
}

function speakDialogue(text) {
  stopOpening();
  stopDialogue();
  if (!narrationMode || narrationMode === 'off') return;
  if (!speech || !window.SpeechSynthesisUtterance) {
    console.warn('La síntesis de voz no está disponible en esta pantalla.');
    return;
  }
  const attempt = dialogueAttempt;
  dialoguePending = true;
  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.lang = 'es-ES';
  const voice = narrationVoice();
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang.replace(/_/g, '-');
  }
  if (narrationMode === 'male') utterance.pitch = 0.8;
  if (narrationMode === 'female') utterance.pitch = 1.1;
  utterance.onstart = () => {
    if (attempt !== dialogueAttempt) return;
    retrySpeech = null;
    retryNarration.hidden = true;
  };
  utterance.onend = () => {
    if (attempt === dialogueAttempt) dialoguePending = false;
  };
  utterance.onerror = event => {
    if (attempt !== dialogueAttempt) return;
    dialoguePending = false;
    console.error('No se pudo reproducir el diálogo:', event.error);
    if (event.error === 'not-allowed') {
      retrySpeech = { kind: 'dialogue', text };
      retryNarration.hidden = false;
    }
  };
  speech.speak(utterance);
}

retryNarration.addEventListener('click', () => {
  if (retrySpeech?.kind === 'opening') speakOpening();
  else if (retrySpeech?.kind === 'dialogue') speakDialogue(retrySpeech.text);
});

function showLocationHtml(view) {
  const isLocationView = [
    'ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT', 'ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE', 'MISSION_COMPLETE'
  ].includes(view?.stage)
    && Boolean(view.location);
  return isLocationView;
}

function updateDirector(view) {
  director?.update(showLocationHtml(view)
    ? { ...view, scene: { name: 'none' } }
    : view);
}

function updateLocationScreen(view) {
  const visible = showLocationHtml(view);
  const locationScreen = document.querySelector('#locationScreen');
  document.body.classList.toggle('location-active', visible);
  locationScreen.classList.toggle('in-encounter', visible && Boolean(view.encounter));
  locationScreen.classList.toggle('has-site-map', visible && Boolean(view.site));
  locationScreen.classList.toggle('has-ship-menu', visible && Boolean(view.shipMenu));
  locationScreen.hidden = !visible;
  if (!visible) return;

  const shipMenu = document.querySelector('#shipMenu');
  shipMenu.hidden = !view.shipMenu;
  const nextShipMenuKey = JSON.stringify(view.shipMenu || null);
  if (nextShipMenuKey !== shipMenuKey) {
    shipMenuKey = nextShipMenuKey;
    document.querySelector('#shipMenuTitle').textContent = view.shipMenu?.title || '';
    renderControls(document.querySelector('#shipMenuOptions'), view.shipMenu
      ? [{ type: 'choice', id: 'ship_menu_display', options: view.shipMenu.options }]
      : [], () => {});
  }

  renderContentImage(document.querySelector('#locationImage'), view.location.visual);
  document.querySelector('#locationName').textContent = view.location.name;
  document.querySelector('#locationPlanet').textContent = view.location.planet;
  const map = document.querySelector('#siteMap');
  map.hidden = !view.site;
  if (view.site) {
    for (const type of ['city', 'orbit', 'forest', 'sea']) {
      map.classList.toggle(`site-map-${type}`, view.site.type.toLowerCase() === type);
    }
    document.querySelector('#siteMapLocation').textContent = `${view.location.name} · ${view.location.planet}`;
    const focused = view.site.places.find(place => place.id === view.site.focus);
    document.querySelector('#sitePlaceName').textContent = focused?.name || 'Elige un lugar';
    document.querySelector('#sitePlaceHint').textContent = view.site.hint;
    document.querySelector('#sitePlaceCost').textContent = `${view.site.cost} TU`;
    const places = document.querySelector('#sitePlaces');
    const paths = document.querySelector('#sitePaths');
    const nearby = document.querySelector('#siteNearbyPlayers');
    places.replaceChildren();
    paths.replaceChildren();
    nearby.replaceChildren();
    for (let index = 1; index < view.site.places.length; index += 1) {
      const previous = view.site.places[index - 1];
      const place = view.site.places[index];
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', previous.x * 100);
      line.setAttribute('y1', previous.y * 100);
      line.setAttribute('x2', place.x * 100);
      line.setAttribute('y2', place.y * 100);
      paths.append(line);
    }
    for (const place of view.site.places) {
      const marker = document.createElement('div');
      marker.className = 'site-place';
      marker.classList.toggle('focused', place.id === view.site.focus);
      marker.classList.toggle('visited', place.status === 'done');
      marker.classList.toggle('scenery', !place.selectable);
      marker.classList.toggle('artifact', place.discovery === 'artifact');
      marker.classList.toggle('clue', place.discovery === 'clue');
      marker.style.left = `${place.x * 100}%`;
      marker.style.top = `${place.y * 100}%`;
      const icon = document.createElement('img');
      icon.src = place.icon;
      icon.alt = '';
      marker.append(icon);
      if (place.questMarkers?.length) {
        const questBadge = document.createElement('span');
        questBadge.className = 'site-quest';
        questBadge.textContent = `${place.questMarkers.some(quest => quest.type === 'available') ? '!' : ''}${place.questMarkers.some(quest => quest.type === 'target') ? '◆' : ''}`;
        questBadge.setAttribute('aria-label', place.questMarkers.map(quest =>
          `${quest.type === 'available' ? 'Misión disponible' : 'Objetivo de misión'}: ${quest.title}`).join(' · '));
        marker.append(questBadge);
      }
      if (place.badge) {
        const badge = document.createElement('span');
        badge.className = 'site-occupant';
        badge.textContent = place.badge;
        const labels = { '👤': 'Personaje', '⚠': 'Peligro', '❓': 'Encuentro desconocido', '✦': 'Pieza', '🎁': 'Tesoro' };
        badge.setAttribute('aria-label', labels[place.badge] || 'Ocupante');
        marker.append(badge);
      }
      if (place.discovery) {
        const symbol = document.createElement('span');
        symbol.className = 'site-discovery';
        symbol.textContent = place.discovery === 'artifact' ? '✦' : '◇';
        symbol.setAttribute('aria-label', place.discovery === 'artifact' ? 'Pieza encontrada' : 'Pista encontrada');
        marker.append(symbol);
      }
      places.append(marker);
    }
    const positionMarker = (marker, player) => {
      const position = view.site.places.find(place => place.id === player.placeId);
      marker.hidden = !position || !player.image;
      if (marker.hidden) return;
      if (marker.getAttribute('src') !== player.image) marker.setAttribute('src', player.image);
      marker.alt = player.name;
      marker.style.left = `${position.x * 100}%`;
      marker.style.top = `${position.y * 100}%`;
      marker.style.setProperty('--player-color', player.color || '#fff');
    };
    positionMarker(document.querySelector('#sitePlayer'), view.site.player);
    const nearbyCounts = new Map();
    for (const player of view.site.nearbyPlayers) {
      const marker = document.createElement('img');
      marker.className = 'site-player site-nearby-player player-marker';
      positionMarker(marker, player);
      const count = nearbyCounts.get(player.placeId) || 0;
      marker.style.setProperty('--nearby-offset', `${count * 28}px`);
      nearbyCounts.set(player.placeId, count + 1);
      nearby.append(marker);
    }
  }
}

function updateEncounterScreen(view) {
  const encounter = view.encounter;
  const panel = document.querySelector('#encounterOverlay');
  const artifactGlow = document.querySelector('#artifactGlow');
  const dial = document.querySelector('#rollDial');
  const isArtifact = encounter?.visual?.celebration === 'artifact';
  panel.hidden = !encounter;
  panel.classList.toggle('artifact-found', isArtifact);
  panel.classList.toggle('has-roll', Boolean(encounter?.roll));
  panel.classList.toggle('site-notice', Boolean((view.site || view.shipMenu) && view.stage === 'ROOM_SCENE' && !encounter?.roll));
  const nextKey = encounter ? JSON.stringify([view.stage, encounter.title, encounter.text, encounter.visual, encounter.roll?.id]) : null;
  if (nextKey !== encounterKey) {
    encounterKey = nextKey;
    panel.classList.remove('arriving');
    artifactGlow.classList.remove('celebrating');
    if (encounter) {
      void panel.offsetWidth;
      panel.classList.add('arriving');
      if (isArtifact) {
        void artifactGlow.offsetWidth;
        artifactGlow.classList.add('celebrating');
      }
    }
  }
  renderContentImage(document.querySelector('#encounterImage'), encounter?.visual);
  renderContentImage(document.querySelector('#encounterSecondaryImage'), encounter?.secondaryVisual);
  if (!encounter) {
    if (dialogueKey !== null) stopDialogue();
    dialogueKey = null;
    clearInterval(rollInterval);
    clearTimeout(rollTimer);
    animatedRollId = null;
    dial.onanimationend = null;
    dial.classList.remove('scanning');
    return;
  }

  document.querySelector('#encounterTitle').textContent = encounter.title || '';
  const showText = displayedEncounter => {
    document.querySelector('#encounterText').textContent = displayedEncounter.text || '';
    const nextDialogueKey = displayedEncounter.text?.trim() ? JSON.stringify([displayedEncounter.title, displayedEncounter.text]) : null;
    if (nextDialogueKey !== dialogueKey) {
      dialogueKey = nextDialogueKey;
      if (nextDialogueKey) speakDialogue(displayedEncounter.text);
      else stopDialogue();
    }
  };
  const roll = encounter.roll;
  dial.hidden = !roll;
  if (!roll) {
    clearInterval(rollInterval);
    clearTimeout(rollTimer);
    animatedRollId = null;
    dial.onanimationend = null;
    dial.classList.remove('scanning');
    showText(encounter);
    return;
  }

  const number = document.querySelector('#rollNumber');
  const details = document.querySelector('#rollDetails');
  const rollId = `${view.activePlayer?.name || ''}:${roll.id}`;
  if (animatedRollId !== rollId) {
    animatedRollId = rollId;
    clearTimeout(rollTimer);
    clearInterval(rollInterval);
    if (dialogueKey !== null) stopDialogue();
    dialogueKey = null;
    document.querySelector('#encounterText').textContent = '';
    dial.onanimationend = null;
    dial.classList.remove('scanning');
    const finishRoll = () => {
      clearTimeout(rollTimer);
      clearInterval(rollInterval);
      dial.onanimationend = null;
      dial.classList.remove('scanning');
      const latestEncounter = currentView.encounter;
      const latestRoll = latestEncounter.roll;
      number.textContent = String(latestRoll.roll);
      details.textContent = `${latestRoll.roll} + ${latestRoll.modifier} = ${latestRoll.total} · objetivo ${latestRoll.target} · ${latestRoll.success ? '¡Éxito!' : '¡Fallido!'}`;
      showText(latestEncounter);
    };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      finishRoll();
      return;
    }
    number.textContent = String(Math.floor(Math.random() * roll.sides) + 1);
    details.textContent = 'Calculando…';
    void dial.offsetWidth;
    dial.classList.add('scanning');
    dial.onanimationend = event => {
      if (event.animationName === 'roll-scan') finishRoll();
    };
    rollInterval = setInterval(() => {
      number.textContent = String(Math.floor(Math.random() * roll.sides) + 1);
    }, 90);
    rollTimer = setTimeout(finishRoll, 1800);
    return;
  }
  if (dial.classList.contains('scanning')) return;
  number.textContent = String(roll.roll);
  details.textContent = `${roll.roll} + ${roll.modifier} = ${roll.total} · objetivo ${roll.target} · ${roll.success ? '¡Éxito!' : '¡Fallido!'}`;
  showText(encounter);
}

document.querySelector('#startButton').addEventListener('click', () => overlay.classList.add('hidden'));
document.querySelector('#debugClose').addEventListener('click', () => setDebugEnabled(false));
document.querySelector('#debugReset').addEventListener('click', () => socket.emit('screen:debug:reset'));
document.querySelector('#regenerateGalaxy').addEventListener('click', () => {
  socket.emit('screen:debug:regenerate', document.querySelector('#debugSeed').value.trim());
});
document.querySelector('#debugAddItem').addEventListener('click', () => {
  socket.emit('screen:debug:item:add', document.querySelector('#debugItemId').value);
});
document.querySelector('#debugRemoveItem').addEventListener('click', () => {
  socket.emit('screen:debug:item:remove', document.querySelector('#debugItemId').value);
});
document.querySelector('#debugForceSideQuest').addEventListener('click', () => {
  socket.emit('screen:debug:sideQuest:offer', document.querySelector('#debugSideQuestId').value);
});
qualitySelect.addEventListener('change', () => director?.setRenderQuality(qualitySelect.value));

function setDebugEnabled(enabled) {
  debugEnabled = enabled;
  debugPanel.hidden = !enabled;
  socket.emit('screen:debug', enabled);
}

function set3dEnabled(enabled) {
  if (enabled && director && !director.getStats().available) return;
  threeEnabled = enabled;
  director?.setEnabled(enabled);
  if (currentView) {
    updateLocationScreen(currentView);
    updateDirector(currentView);
  }
}

document.addEventListener('keydown', event => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (event.key.toLowerCase() === 'd') setDebugEnabled(!debugEnabled);
  if (event.key === '3') set3dEnabled(!threeEnabled);
});

import('./space/director.js').then(spaceDirector => {
  director = spaceDirector;
  director.mount(
    document.querySelector('#spaceContainer'),
    () => {
      threeEnabled = false;
      if (currentView) {
        updateLocationScreen(currentView);
        updateDirector(currentView);
      }
    },
    stats => {
      renderStats.textContent = `FPS ${stats.fps} · Llamadas ${stats.calls} · Triángulos ${stats.triangles}`;
    }
  );
  director.setEnabled(threeEnabled);
  if (currentView) updateDirector(currentView);
}).catch(error => {
  console.error('Could not load the local Three.js scene.', error);
  threeEnabled = false;
  if (currentView) updateLocationScreen(currentView);
});

socket.on("connection", (socket) => {
  socket.on("latency", (ack) => ack());
});

socket.on('connect', () => {
  previousStage = null;
  socket.emit('screen:join');
  socket.emit('screen:debug', debugEnabled);
});
socket.on('screen:config', config => {
  setNarrationMode(config?.narration);
});
socket.on('screen:intro', () => {
  if (currentView?.stage === 'INTRO') speakOpening();
});
socket.on('screen:view', view => {
  if (view.stage === 'TITLE' && previousStage !== 'TITLE') {
    stopOpening();
    stopDialogue();
  }
  if (previousStage === 'TITLE' && view.stage === 'INTRO') speakOpening();
  if (view.stage !== 'INTRO' && !openingSpeaking) openingOverlay.hidden = true;
  previousStage = view.stage;
  const previousView = currentView;
  currentView = view;
  const questBanner = document.querySelector('#questProgressBanner');
  questBanner.hidden = !view.sideQuest;
  questBanner.textContent = view.sideQuest
    ? `${view.sideQuest.title} · ${view.sideQuest.completed}/${view.sideQuest.total} · ${view.sideQuest.turnsRemaining} turnos. ${view.sideQuest.hint}`
    : '';
  const warning = document.querySelector('#travelWarning');
  const nextWarningKey = view.travelWarning ? `${view.activePlayer?.name}:${view.travelWarning.id}` : null;
  if (nextWarningKey !== warningKey) {
    warningKey = nextWarningKey;
    clearTimeout(warningTimer);
    warning.hidden = !view.travelWarning;
    if (view.travelWarning) {
      warning.textContent = view.travelWarning.text;
      warningTimer = setTimeout(() => { warning.hidden = true; }, 4000);
    }
  }
  document.body.classList.toggle('space-active', view.scene?.name === 'space_nav');
  updateLocationScreen(view);
  const journal = document.querySelector('#clueJournal');
  const clues = view.clueJournal || [];
  journal.hidden = !['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'].includes(view.stage)
    || (!clues.length && !view.sideQuest);
  const entries = clues.map(clue => {
    const item = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = `${clue.artifact}: `;
    item.append(name, document.createTextNode(clue.destination));
    return item;
  });
  if (view.sideQuest) {
    const quest = view.sideQuest;
    const item = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = `${quest.title}: `;
    item.append(name, document.createTextNode(`${quest.hint} Pasos: ${quest.completed}/${quest.total}. Turnos: ${quest.turnsRemaining}. Recompensa: ${quest.reward.score} puntos y ${quest.reward.credits} créditos. Penalización: ${quest.penalty.score} puntos, ${quest.penalty.credits} créditos y ${quest.penalty.health} de salud.`));
    entries.push(item);
  }
  document.querySelector('#clueJournalList').replaceChildren(...entries);
  document.querySelector('#health').textContent = `${view.status.health}/${view.status.maxHealth}`;
  const healthMeter = document.querySelector('#healthMeter');
  const healthMax = view.status.maxHealth > 0 ? view.status.maxHealth : 100;
  const health = Math.max(0, Math.min(healthMax, view.status.health));
  healthMeter.setAttribute('aria-valuemax', String(healthMax));
  healthMeter.setAttribute('aria-valuenow', String(health));
  document.querySelector('#healthFill').style.width = `${health / healthMax * 100}%`;
  const hullMeter = document.querySelector('#hullMeter');
  const hullMax = view.status.hullMax;
  const hull = Math.max(0, Math.min(hullMax, view.status.hull));
  document.querySelector('#hull').textContent = `${hull}/${hullMax}`;
  hullMeter.setAttribute('aria-valuemax', String(hullMax));
  hullMeter.setAttribute('aria-valuenow', String(hull));
  document.querySelector('#hullFill').style.width = `${hull / hullMax * 100}%`;
  const fuelMeter = document.querySelector('#fuelMeter');
  const fuelMax = view.status.fuelMax > 0 ? view.status.fuelMax : 1;
  const fuel = Math.max(0, Math.min(fuelMax, view.status.fuel));
  document.querySelector('#fuel').textContent = `${fuel}/${fuelMax}`;
  fuelMeter.setAttribute('aria-valuemax', String(fuelMax));
  fuelMeter.setAttribute('aria-valuenow', String(fuel));
  document.querySelector('#fuelFill').style.width = `${fuel / fuelMax * 100}%`;
  document.querySelector('#screenCredits strong').textContent = String(view.status.credits);
  document.querySelector('#screenPoints strong').textContent = String(view.status.artifactScore ?? 0);
  const timeMeter = document.querySelector('#timeMeter');
  const timeMax = view.status.maxTimeUnits > 0 ? view.status.maxTimeUnits : 1000;
  const timeUnits = Math.max(0, Math.min(timeMax, view.status.timeUnits));
  if (previousView && previousView.activePlayer?.name === view.activePlayer?.name
    && view.status.timeUnits < previousView.status.timeUnits) {
    timeMeter.classList.remove('spent');
    void timeMeter.offsetWidth;
    timeMeter.classList.add('spent');
  }
  document.querySelector('#timeUnits').textContent = `${timeUnits}/${timeMax}`;
  timeMeter.setAttribute('aria-valuemax', String(timeMax));
  timeMeter.setAttribute('aria-valuenow', String(timeUnits));
  document.querySelector('#timeFill').style.width = `${timeUnits / timeMax * 100}%`;
  const activeCharacterBadge = document.querySelector('#activeCharacterBadge');
  const activeCharacterImage = document.querySelector('#activeCharacterImage');
  activeCharacterBadge.hidden = !view.activePlayer?.image;
  if (view.activePlayer?.image) {
    activeCharacterImage.src = view.activePlayer.image;
    activeCharacterImage.alt = view.activePlayer.name;
    activeCharacterBadge.style.setProperty('--character-color', view.activePlayer.color || '#54c8e8');
  }
  document.querySelector('#shipUpgrades').replaceChildren(...view.status.upgrades.map(upgrade => {
    const icon = document.createElement('span');
    icon.className = 'ship-upgrade';
    icon.textContent = `${upgrade.name} ${upgrade.level}`;
    icon.title = `${upgrade.name} · nivel ${upgrade.level}`;
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', icon.title);
    return icon;
  }));
  const nextArtifactCollectionKey = JSON.stringify(view.artifacts);
  if (nextArtifactCollectionKey !== artifactCollectionKey) {
    artifactCollectionKey = nextArtifactCollectionKey;
    document.querySelector('#artifactCollection').replaceChildren(...view.artifacts.map(artifact => {
      const image = document.createElement('img');
      image.className = 'artifact-collection-image';
      image.classList.toggle('found', artifact.found);
      image.alt = `${artifact.name}: ${artifact.found ? 'encontrada' : 'por encontrar'}`;
      image.title = image.alt;
      renderContentImage(image, artifact.visual);
      return image;
    }));
  }
  document.querySelector('#turnBanner').textContent = view.activePlayer
    ? view.activePlayer.name
    : '';
  document.querySelector('#turnBanner').style.color = view.activePlayer?.color || '';
  document.querySelector('#progress').textContent = view.location
    ? `${view.location.planet} · ${view.location.name}`
    : '';
  const orderedPlayerScores = [...(view.playerScores || [])].sort((a, b) => b.score - a.score);
  document.querySelector('#teamScores').replaceChildren(...orderedPlayerScores.map(player => {
    const score = document.createElement('span');
    score.className = 'team-score';
    score.title = `${player.name}: ${player.score} puntos`;
    score.setAttribute('aria-label', score.title);

    const roundel = document.createElement('span');
    roundel.className = 'team-score-roundel';
    const playerColor = player.color || '#ffffff';
    roundel.style.setProperty('--player-color', playerColor);
    if (player.image) {
      const image = document.createElement('img');
      image.src = player.image;
      image.alt = '';
      roundel.append(image);
    }
    score.append(roundel);

    const value = document.createElement('strong');
    value.textContent = String(player.score);
    score.append(value);
    return score;
  }));
  padStatus.textContent = view.padConnected ? 'Mando conectado' : 'Esperando al mando';
  connectionIndicator.classList.toggle('connected', view.padConnected);
  updateDirector(view);
  updateEncounterScreen(view);
});
socket.on('debug:view', ({ state, padView }) => {
  document.querySelector('#debugState').textContent = JSON.stringify(state, null, 2);
  document.querySelector('#debugPadView').textContent = JSON.stringify(padView, null, 2);
  document.querySelector('#debugSideQuests').textContent = JSON.stringify({
    assignments: state.sideQuestAssignments || [],
    active: state.activeSideQuest || null,
    items: state.sideQuestItems || [],
    cooldowns: state.retryCooldowns || {}
  }, null, 2);
  const questSelect = document.querySelector('#debugSideQuestId');
  const previousQuestId = questSelect.value;
  const availableQuests = (state.sideQuestAssignments || []).filter(entry => entry.status === 'available');
  questSelect.replaceChildren(...availableQuests.map(entry => {
    const option = document.createElement('option');
    option.value = entry.questId;
    option.textContent = entry.questId;
    return option;
  }));
  if (availableQuests.some(entry => entry.questId === previousQuestId)) questSelect.value = previousQuestId;
  document.querySelector('#debugForceSideQuest').disabled = availableQuests.length === 0;
  document.querySelector('#debugSite').textContent = JSON.stringify(state.site && {
    focusPlaceId: state.site.focusPlaceId,
    currentPlaceId: state.site.currentPlaceId,
    places: state.site.places.map(place => ({
      ...place, status: state.site.placeStatus[place.id], occupants: state.site.occupants[place.id] || []
    }))
  }, null, 2);
  renderControls(debugControls, padView.controls || [], (controlId, value) => {
    socket.emit('screen:debug:action', {
      type: 'control',
      payload: { controlId, value }
    });
  });
});
