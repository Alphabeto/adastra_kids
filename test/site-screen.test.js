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
    children: [], attributes: {}, style: { setProperty(key, value) { this[key] = value; } },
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
    addEventListener() {}
  };
}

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
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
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
  listeners['debug:view']({
    state: { site: { focusPlaceId: 'one', places: [{ id: 'one', name: 'Lugar' }], placeStatus: {}, occupants: { one: [{ kind: 'service' }] } } },
    padView: { controls: [] }
  });
  assert.match(document.querySelector('#debugSite').textContent, /"kind": "service"/);
});
