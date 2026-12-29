import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { loadContent } from '../server/game/content.js';
import { createInitialState } from '../server/game/state.js';
import { buildScreenView } from '../server/game/views.js';

function element() {
  const classes = new Set();
  return {
    children: [], attributes: {}, listeners: {}, style: { setProperty(key, value) { this[key] = value; } },
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    getAttribute(key) { return this.attributes[key] ?? null; },
    addEventListener(name, callback) { this.listeners[name] = callback; }
  };
}

test('ship menu overlays the location and mirrors updated selected options', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createElementNS: element,
    addEventListener() {}
  };
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const renders = [];
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document, window: { location: { search: '?no3d=1' } }, URLSearchParams, console,
    connectSocket: () => socket,
    renderControls(container, controls) { renders.push({ container, controls }); },
    renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setInterval, clearInterval, setTimeout, clearTimeout
  });
  const content = loadContent();
  const view = buildScreenView(createInitialState(content), content);
  view.stage = 'ROOM_SCENE';
  view.location = { name: 'Puerto', planet: 'Planeta', visual: {} };
  view.shipMenu = {
    title: 'Elige una mejora para la nave.',
    options: [{ id: 'hull_1', label: 'Casco reforzado', selected: true }]
  };
  view.encounter = { title: 'Servicios de la nave', text: 'Instalado', roll: null };
  listeners['screen:view'](view);
  assert.equal(document.querySelector('#shipMenu').hidden, false);
  assert.equal(document.querySelector('#locationScreen').classList.contains('has-ship-menu'), true);
  assert.equal(document.querySelector('#encounterOverlay').classList.contains('site-notice'), true);
  assert.equal(document.querySelector('#shipMenuTitle').textContent, view.shipMenu.title);
  assert.equal(renders[0].controls[0].options[0].selected, true);
  listeners['screen:view'](view);
  assert.equal(renders.length, 1);
  listeners['screen:view']({ ...view, shipMenu: null, encounter: null });
  assert.equal(document.querySelector('#shipMenu').hidden, true);
  assert.equal(document.querySelector('#locationScreen').classList.contains('has-ship-menu'), false);
  assert.equal(renders[1].controls.length, 0);
});

test('location map renders places, discoveries, other players and updates the same moving marker', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createElementNS: element,
    addEventListener() {}
  };
  const listeners = {};
  const emitted = [];
  const socket = { on(name, callback) { listeners[name] = callback; }, emit(...args) { emitted.push(args); } };
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document, window: { location: { search: '?no3d=1' } }, URLSearchParams, console,
    connectSocket: () => socket, renderControls() {}, renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setInterval, clearInterval, setTimeout, clearTimeout
  });

  const content = loadContent();
  const view = buildScreenView(createInitialState(content), content);
  view.stage = 'ROOM_SCENE';
  view.location = { name: 'Puerto', planet: 'Planeta', visual: {} };
  view.site = {
    type: 'Orbit', focus: 'one', hint: 'Una pista.', cost: 50,
    player: { id: 'a', placeId: 'one', image: '/one.png', color: '#123', name: 'Uno' },
    nearbyPlayers: [{ id: 'b', placeId: 'two', image: '/two.png', color: '#456', name: 'Dos' }],
    places: [
      { id: 'one', name: 'Lugar', x: 0.2, y: 0.3, icon: '/one.svg', status: 'done', selectable: true, discovery: 'clue' },
      { id: 'two', x: 0.7, y: 0.8, icon: '/two.svg', status: 'unknown', selectable: false, discovery: null }
    ]
  };
  listeners['screen:view'](view);
  assert.equal(document.querySelector('#siteMap').classList.contains('site-map-orbit'), true);
  assert.equal(document.querySelector('#sitePlaceName').textContent, 'Lugar');
  assert.equal(document.querySelector('#sitePlaceCost').textContent, '50 TU');
  assert.equal(document.querySelector('#sitePaths').children.length, 1);
  const [first, second] = document.querySelector('#sitePlaces').children;
  assert.equal(first.classList.contains('focused'), true);
  assert.equal(first.classList.contains('visited'), true);
  assert.equal(first.children[1].textContent, '◇');
  assert.equal(second.classList.contains('scenery'), true);
  assert.equal(document.querySelector('#siteNearbyPlayers').children[0].alt, 'Dos');
  const marker = document.querySelector('#sitePlayer');
  assert.equal(marker.style.left, '20%');
  listeners['screen:view']({
    ...view,
    site: { ...view.site, focus: 'two', player: { ...view.site.player, placeId: 'two' } }
  });
  assert.equal(document.querySelector('#sitePlayer'), marker);
  assert.equal(marker.style.left, '70%');
  assert.equal(marker.style.top, '80%');
  listeners['screen:view']({
    ...view,
    site: { ...view.site, places: view.site.places.map(place => place.id === 'two' ? { ...place, badge: '⚠' } : place) }
  });
  const badge = document.querySelector('#sitePlaces').children[1].children[1];
  assert.equal(badge.textContent, '⚠');
  assert.equal(badge.attributes['aria-label'], 'Peligro');
  listeners['screen:view']({
    ...view,
    stage: 'ROOM_DIALOGUE',
    encounter: { title: 'Encuentro', text: 'Hola', visual: null }
  });
  assert.equal(document.querySelector('#siteMap').hidden, false);
  assert.equal(document.querySelector('#encounterOverlay').hidden, false);
  assert.equal(document.querySelector('#encounterTitle').textContent, 'Encuentro');
  listeners['screen:view']({
    ...view,
    site: { ...view.site, places: view.site.places.map(place => place.id === 'one'
      ? { ...place, questMarkers: [{ type: 'available', title: 'Oferta' }, { type: 'target', title: 'Ruta' }] } : place) }
  });
  const questBadge = document.querySelector('#sitePlaces').children[0].children.find(child => child.className === 'site-quest');
  assert.equal(questBadge.textContent, '!◆');
  assert.match(questBadge.attributes['aria-label'], /Misión disponible: Oferta/);
  listeners['debug:view']({
    state: { sideQuestAssignments: [{ questId: 'test', status: 'available' }],
      site: { focusPlaceId: 'one', places: [{ id: 'one', name: 'Lugar' }], placeStatus: {}, occupants: { one: [{ kind: 'service' }] } } },
    padView: { controls: [] }
  });
  assert.match(document.querySelector('#debugSite').textContent, /"kind": "service"/);
  assert.match(document.querySelector('#debugSideQuests').textContent, /"questId": "test"/);
  document.querySelector('#debugSideQuestId').value = 'test';
  document.querySelector('#debugForceSideQuest').listeners.click();
  assert.deepEqual(emitted.at(-1), ['screen:debug:sideQuest:offer', 'test']);
});

test('opening narration plays once per game with a late-loaded Spanish voice and can be retried', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createElementNS: element,
    addEventListener() {}
  };
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const speechListeners = {};
  const spoken = [];
  let cancelled = 0;
  let voices = [];
  const speech = {
    getVoices: () => voices,
    addEventListener(name, callback) { speechListeners[name] = callback; },
    speak(utterance) { spoken.push(utterance); },
    cancel() { cancelled += 1; }
  };
  function Utterance(text) { this.text = text; }
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document,
    window: { location: { search: '?no3d=1' }, speechSynthesis: speech, SpeechSynthesisUtterance: Utterance },
    URLSearchParams, console: { log() {}, error() {}, warn() {} },
    connectSocket: () => socket, renderControls() {}, renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setInterval, clearInterval, setTimeout, clearTimeout
  });
  const content = loadContent();
  const title = buildScreenView(createInitialState(content), content);
  const intro = { ...title, stage: 'INTRO' };
  const characterSelect = { ...title, stage: 'CHARACTER_SELECT' };
  listeners.connect();
  listeners['screen:config']({ narration: 'female' });
  listeners['screen:view'](title);
  voices = [{ lang: 'es-MX' }, { lang: 'es_ES', name: 'Castellano' }];
  speechListeners.voiceschanged();
  listeners['screen:view'](intro);
  listeners['screen:view'](intro);
  assert.equal(spoken.length, 1);
  assert.ok(spoken[0].text.length > 0);
  assert.equal(spoken[0].lang, 'es-ES');
  assert.equal(spoken[0].voice, voices[1]);
  const opening = document.querySelector('#openingOverlay');
  assert.equal(opening.hidden, false);
  assert.equal(document.querySelector('#openingText').textContent, spoken[0].text);

  spoken[0].onerror({ error: 'not-allowed' });
  const retry = document.querySelector('#retryNarration');
  assert.equal(retry.hidden, false);
  retry.listeners.click();
  assert.equal(spoken.length, 2);
  spoken[1].onstart();
  assert.equal(retry.hidden, true);
  assert.equal(opening.hidden, false);
  listeners['screen:intro']();
  assert.equal(cancelled, 1);
  assert.equal(spoken.length, 3);
  spoken[1].onend();
  assert.equal(opening.hidden, false);
  listeners['screen:intro']();
  assert.equal(cancelled, 2);
  assert.equal(spoken.length, 4);
  spoken[3].onstart();
  spoken[3].onend();
  assert.equal(opening.hidden, true);
  listeners['screen:intro']();
  assert.equal(spoken.length, 5);
  assert.equal(opening.hidden, false);
  spoken[4].onstart();
  listeners['screen:view'](characterSelect);
  assert.equal(opening.hidden, false);
  listeners['screen:intro']();
  assert.equal(spoken.length, 5);
  spoken[4].onend();
  assert.equal(opening.hidden, true);

  listeners.connect();
  listeners['screen:config']({ narration: 'female' });
  listeners['screen:view'](characterSelect);
  assert.equal(spoken.length, 5);
  listeners['screen:view'](title);
  listeners['screen:view'](intro);
  assert.equal(spoken.length, 6);
  assert.equal(opening.hidden, false);
  spoken[0].onerror({ error: 'not-allowed' });
  assert.equal(retry.hidden, true);

  voices = [];
  speechListeners.voiceschanged();
  listeners['screen:view'](title);
  assert.equal(cancelled, 3);
  assert.equal(opening.hidden, true);
  spoken[5].onstart();
  assert.equal(opening.hidden, true);
  listeners['screen:view'](intro);
  assert.equal(spoken.length, 7);
  assert.equal(spoken[6].lang, 'es-ES');
  assert.equal(spoken[6].voice, undefined);
});

test('opening overlay uses Cassiopea image inside the stage', () => {
  const html = readFileSync(new URL('../public/screen/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="stageArea"[\s\S]*id="openingOverlay"[\s\S]*src="\/img\/character\/cassiopea\.jpg"[\s\S]*<\/section>\s*<footer/);
});

test('dialogues speak once per displayed text, prefer Spanish male voices, and stop when replaced', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createElementNS: element,
    addEventListener() {}
  };
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const speechListeners = {};
  const spoken = [];
  let cancelled = 0;
  let voices = [];
  const speech = {
    getVoices: () => voices,
    addEventListener(name, callback) { speechListeners[name] = callback; },
    speak(utterance) { spoken.push(utterance); },
    cancel() { cancelled += 1; }
  };
  function Utterance(text) { this.text = text; }
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document,
    window: { location: { search: '?no3d=1' }, speechSynthesis: speech, SpeechSynthesisUtterance: Utterance },
    URLSearchParams, console: { log() {}, error() {}, warn() {} },
    connectSocket: () => socket, renderControls() {}, renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setInterval, clearInterval, setTimeout, clearTimeout
  });
  const content = loadContent();
  const title = buildScreenView(createInitialState(content), content);
  listeners.connect();
  listeners['screen:config']({ narration: 'male' });
  listeners['screen:view'](title);
  voices = [
    { lang: 'es-ES', name: 'Microsoft Helena' },
    { lang: 'es-MX', name: 'Male' },
    { lang: 'es_ES', name: 'Microsoft Álvaro Online (Natural)' }
  ];
  speechListeners.voiceschanged();
  listeners['screen:view']({ ...title, stage: 'INTRO' });
  spoken[0].onstart();

  const dialogue = {
    ...title, stage: 'ROOM_DIALOGUE',
    encounter: { title: 'Personaje', text: 'Bienvenidos, viajeros.', visual: null }
  };
  listeners['screen:view'](dialogue);
  assert.equal(cancelled, 1);
  assert.equal(document.querySelector('#openingOverlay').hidden, true);
  assert.equal(spoken[1].text, dialogue.encounter.text);
  assert.equal(spoken[1].lang, 'es-ES');
  assert.equal(spoken[1].voice, voices[2]);
  spoken[1].onstart();
  listeners['screen:view']({ ...dialogue, stage: 'ROOM_RIDDLE', encounter: { ...dialogue.encounter, visual: { id: 'new' } } });
  assert.equal(spoken.length, 2);

  const updated = { ...dialogue, encounter: { ...dialogue.encounter, text: 'Otra pista.' } };
  listeners['screen:view'](updated);
  assert.equal(cancelled, 2);
  assert.equal(spoken[2].text, 'Otra pista.');
  spoken[1].onend();
  spoken[2].onerror({ error: 'not-allowed' });
  const retry = document.querySelector('#retryNarration');
  assert.equal(retry.hidden, false);
  retry.listeners.click();
  assert.equal(spoken[3].text, 'Otra pista.');
  spoken[3].onstart();
  assert.equal(retry.hidden, true);
  listeners['screen:view']({ ...dialogue, encounter: null });
  assert.equal(cancelled, 3);
  spoken[3].onerror({ error: 'not-allowed' });
  assert.equal(retry.hidden, true);

  listeners['screen:view'](updated);
  assert.equal(spoken.length, 5);
  spoken[4].onend();
  voices = [{ lang: 'es-ES', name: 'Microsoft Helena' }];
  speechListeners.voiceschanged();
  listeners['screen:view'](dialogue);
  assert.equal(spoken[5].voice, undefined);
  assert.equal(spoken[5].pitch, 0.8);
  voices = [];
  speechListeners.voiceschanged();
  listeners['screen:view'](updated);
  assert.equal(spoken[6].voice, undefined);
  assert.equal(spoken[6].lang, 'es-ES');
  assert.equal(spoken[6].pitch, 0.8);
  listeners['screen:view']({
    ...title, stage: 'GALAXY_MAP',
    encounter: { title: 'Misión secundaria', text: 'La misión ha caducado.', roll: null }
  });
  assert.equal(document.querySelector('#encounterOverlay').hidden, false);
  assert.equal(spoken[7].text, 'La misión ha caducado.');
  listeners['screen:view'](dialogue);
  assert.equal(spoken[8].text, dialogue.encounter.text);
});

test('roll result and narration wait for the scan and follow the latest encounter', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createElementNS: element,
    addEventListener() {}
  };
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const spoken = [];
  let cancelled = 0;
  const speech = {
    getVoices: () => [],
    addEventListener() {},
    speak(utterance) { spoken.push(utterance.text); },
    cancel() { cancelled += 1; }
  };
  const timers = new Map();
  const intervals = new Map();
  let nextTimer = 0;
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document,
    window: { location: { search: '?no3d=1' }, speechSynthesis: speech, SpeechSynthesisUtterance: function (text) { this.text = text; } },
    URLSearchParams, console: { log() {}, error() {}, warn() {} },
    connectSocket: () => socket, renderControls() {}, renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(callback) { const id = ++nextTimer; intervals.set(id, callback); return id; },
    clearInterval(id) { intervals.delete(id); }
  });
  const content = loadContent();
  const base = buildScreenView(createInitialState(content), content);
  const roll = { id: 1, sides: 20, roll: 12, modifier: 2, total: 14, target: 10, success: true };
  const view = { ...base, stage: 'ROOM_RESULT', encounter: { title: 'Tirada', text: 'Primer resultado', roll } };
  const send = next => listeners['screen:view'](next);
  const finish = () => {
    document.querySelector('#rollDial').onanimationend({ animationName: 'roll-scan' });
  };

  send({ ...view, encounter: { title: 'Antes', text: 'Diálogo anterior', roll: null } });
  send(view);
  assert.equal(cancelled, 1);
  assert.equal(document.querySelector('#encounterText').textContent, '');
  assert.equal(document.querySelector('#rollDetails').textContent, 'Calculando…');
  assert.equal(document.querySelector('#rollDial').classList.contains('scanning'), true);
  assert.deepEqual(spoken, ['Diálogo anterior']);

  const updated = { ...view, encounter: { ...view.encounter, text: 'Resultado actualizado', roll: { ...roll, total: 15 } } };
  send(updated);
  assert.equal(document.querySelector('#encounterText').textContent, '');
  assert.equal(timers.size, 1);
  document.querySelector('#rollDial').onanimationend({ animationName: 'roll-pulse' });
  assert.equal(document.querySelector('#encounterText').textContent, '');
  finish();
  assert.equal(timers.size, 0);
  assert.equal(intervals.size, 0);
  assert.equal(document.querySelector('#rollNumber').textContent, '12');
  assert.match(document.querySelector('#rollDetails').textContent, /15.*¡Éxito!/);
  assert.equal(document.querySelector('#encounterText').textContent, 'Resultado actualizado');
  assert.deepEqual(spoken, ['Diálogo anterior', 'Resultado actualizado']);
  send(updated);
  assert.equal(timers.size, 0);
  assert.equal(spoken.length, 2);

  send({ ...view, encounter: { ...view.encounter, roll: { ...roll, id: 2 } } });
  send({ ...view, encounter: { ...view.encounter, text: 'Nueva tirada', roll: { ...roll, id: 3 } } });
  assert.equal(timers.size, 1);
  assert.equal(intervals.size, 1);
  finish();
  assert.equal(document.querySelector('#encounterText').textContent, 'Nueva tirada');
  assert.equal(spoken.at(-1), 'Nueva tirada');

  send({ ...view, encounter: { ...view.encounter, roll: { ...roll, id: 4 } } });
  send({ ...view, encounter: { title: 'Después', text: 'Sin tirada', roll: null } });
  assert.equal(timers.size, 0);
  assert.equal(intervals.size, 0);
  assert.equal(document.querySelector('#encounterText').textContent, 'Sin tirada');
  assert.equal(spoken.at(-1), 'Sin tirada');
  send({ ...view, encounter: { ...view.encounter, roll: { ...roll, id: 4 } } });
  send({ ...view, encounter: null });
  assert.equal(timers.size, 0);
  assert.equal(intervals.size, 0);
});

test('reduced motion reveals a roll result immediately', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createElementNS: element,
    addEventListener() {}
  };
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document, window: { location: { search: '?no3d=1' }, matchMedia: () => ({ matches: true }) },
    URLSearchParams, console: { warn() {}, error() {} },
    connectSocket: () => socket, renderControls() {}, renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setInterval, clearInterval, setTimeout, clearTimeout
  });
  const content = loadContent();
  const view = buildScreenView(createInitialState(content), content);
  listeners['screen:view']({
    ...view, stage: 'ROOM_RESULT',
    encounter: { title: 'Tirada', text: 'Resultado', roll: { id: 1, sides: 20, roll: 9, modifier: 0, total: 9, target: 10, success: false } }
  });
  assert.equal(document.querySelector('#encounterText').textContent, 'Resultado');
  assert.equal(document.querySelector('#rollNumber').textContent, '9');
  assert.equal(document.querySelector('#rollDial').classList.contains('scanning'), false);
});
