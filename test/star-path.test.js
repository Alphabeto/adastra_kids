import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { loadContent } from '../server/game/content.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { resolvePadAction } from '../server/game/actions.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { loadSave, writeSave } from '../server/game/save.js';
import { getGalaxyOverview, getOverviewCameraPosition, getStarPathPoints } from '../public/screen/space/star-path.js';
import { renderControls } from '../public/shared/controls.js';

const content = structuredClone(loadContent());
content.config.ship.fuel = 10;
content.config.travel.fuelCosts = { starTravel: 1, planetTravel: 1, locationTravel: 1 };
content.config.travel.eventChance = 0;

function startMap() {
  let state = createInitialState(content, 'star-path-test');
  for (const action of [
    { type: 'START_GAME' },
    { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

function padAction(state, value) {
  const action = resolvePadAction(state, content, {
    type: 'control', payload: { controlId: 'mapNavigation', value }
  });
  return action ? reduce(state, action, content) : state;
}

function land(state, system) {
  const planet = system.planets.find(entry => entry.locations.length);
  return reduce({
    ...state,
    stage: 'LOCATION_MAP',
    timeUnits: 1000,
    selectedSystemId: system.id,
    currentSystemId: system.id,
    selectedPlanetId: planet.id,
    selectedLocationId: planet.locations[0].id
  }, { type: 'SELECT_MAP_TARGET' }, content);
}

test('home and path controls are restricted to galaxy mode and dismiss the overview', () => {
  let state = startMap();
  const home = state.galaxy.homeSystemId;
  assert.deepEqual(state.visitedStars, []);
  state = padAction(state, 'right');
  const selected = state.selectedSystemId;
  assert.notEqual(selected, home);
  state = padAction(state, 'path');
  assert.equal(state.showStarPath, true);
  assert.equal(buildPadView(state, content).controls[0].showStarPath, true);
  assert.equal(buildScreenView(state, content).scene.params.showStarPath, true);
  state = padAction(state, 'path');
  assert.equal(state.showStarPath, false);
  assert.equal(state.selectedSystemId, selected);
  state = padAction(state, 'path');
  state = padAction(state, 'dismissPath');
  assert.equal(state.showStarPath, false);
  assert.equal(state.selectedSystemId, selected);
  state = padAction(state, 'path');
  const pass = resolvePadAction(state, content, {
    type: 'control', payload: { controlId: 'pass_turn', value: true }
  });
  assert.equal(pass.type, 'DISMISS_STAR_PATH');
  const afterPass = reduce(state, pass, content);
  assert.equal(afterPass.activePlayerId, state.activePlayerId);
  assert.equal(afterPass.selectedSystemId, selected);
  assert.equal(afterPass.showStarPath, false);
  state = padAction(state, 'home');
  assert.equal(state.showStarPath, false);
  assert.equal(state.selectedSystemId, home);
  state = padAction(state, 'path');
  state = padAction(state, 'select');
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.selectedSystemId, home);
  state = padAction(state, 'select');
  assert.equal(state.stage, 'PLANET_MAP');
  assert.equal(state.showStarPath, false);
  assert.equal(buildPadView(state, content).controls[0].galaxyControls, false);
  assert.equal(resolvePadAction(state, content, {
    type: 'control', payload: { controlId: 'mapNavigation', value: 'path' }
  }), null);
});

test('landing records each star once per player, in first-visit order', () => {
  let state = startMap();
  const systems = state.galaxy.systems.filter(system => system.planets.some(planet => planet.locations.length));
  const [first, second] = systems;
  const planet = second.planets.find(entry => entry.locations.length);
  const unableToLand = reduce({
    ...state,
    stage: 'LOCATION_MAP',
    timeUnits: 0,
    selectedPlanetId: planet.id,
    selectedLocationId: planet.locations[0].id
  }, { type: 'SELECT_MAP_TARGET' }, content);
  assert.deepEqual(unableToLand.visitedStars, []);
  state = land(state, first);
  state = land(state, second);
  state = land(state, first);
  assert.deepEqual(state.visitedStars, [first.id, second.id]);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.deepEqual(state.visitedStars, []);
  state = land(state, second);
  assert.deepEqual(state.visitedStars, [second.id]);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.deepEqual(state.visitedStars, [first.id, second.id]);
  assert.deepEqual(buildScreenView({ ...state, stage: 'GALAXY_MAP' }, content).scene.params.visitedStars, [first.id, second.id]);
});

test('existing saves reconstruct individual star visits without using team history', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'star-path-save-'));
  try {
    const file = path.join(directory, 'game.json');
    let state = startMap();
    const systems = state.galaxy.systems.filter(system => system.planets.some(planet => planet.locations.length));
    state = land(state, systems[0]);
    state = reduce(state, { type: 'PASS_TURN' }, content);
    state = land(state, systems[1]);
    delete state.visitedStars;
    for (const player of state.characters) delete player.gameState.visitedStars;
    writeSave(file, { ...state, showStarPath: true });
    const loaded = loadSave(file, createInitialState, content);
    assert.deepEqual(loaded.visitedStars, [systems[1].id]);
    assert.deepEqual(loaded.characters[0].gameState.visitedStars, [systems[0].id]);
    assert.deepEqual(loaded.characters[1].gameState.visitedStars, [systems[1].id]);
    assert.deepEqual(loaded.characters[2].gameState.visitedStars, []);
    assert.equal(loaded.showStarPath, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('overview fits every star in the viewport and paths follow visit order', () => {
  const systems = [
    { id: 1, position: { x: -40, y: 20, z: 15 } },
    { id: 2, position: { x: 90, y: -30, z: -50 } },
    { id: 3, position: { x: 0, y: 70, z: 80 } }
  ];
  const pathPoints = getStarPathPoints(systems, [3, 1, 999, 2], 0.18);
  assert.deepEqual(pathPoints.map(point => point.toArray()), [systems[2], systems[0], systems[1]].map(
    system => [system.position.x * 0.18, system.position.y * 0.18, system.position.z * 0.18]
  ));
  for (const aspect of [0.5, 1, 2]) {
    const camera = new THREE.PerspectiveCamera(48, aspect, 0.05, 1000);
    const { center, distance } = getGalaxyOverview(systems, 0.18, camera);
    camera.position.copy(center).add(new THREE.Vector3(0, 0, distance));
    camera.lookAt(center);
    camera.updateMatrixWorld();
    for (const point of getStarPathPoints(systems, [1, 2, 3], 0.18)) {
      const projected = point.project(camera);
      assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1);
    }
  }
});

test('star paths start at home while preserving visits and empty routes', () => {
  const systems = [
    { id: 1, position: { x: -100, y: 0, z: 0 } },
    { id: 2, position: { x: 80, y: 0, z: 0 } },
    { id: 3, position: { x: 90, y: 0, z: 0 } }
  ];
  const visits = [999, 2, 1, 3];
  const coordinates = ids => ids.map(id => systems.find(system => system.id === id).position.x);
  assert.deepEqual(getStarPathPoints(systems, visits, 1, 1).map(point => point.x), coordinates([1, 2, 1, 3]));
  assert.deepEqual(visits, [999, 2, 1, 3]);
  assert.deepEqual(getStarPathPoints(systems, [1, 2], 1, 1).map(point => point.x), coordinates([1, 2]));
  assert.deepEqual(getStarPathPoints(systems, [2], 1, 999).map(point => point.x), coordinates([2]));
  assert.deepEqual(getStarPathPoints(systems, [], 1, 1), []);
  assert.deepEqual(getStarPathPoints(systems, [999], 1, 1), []);
});

test('route overview keeps the track visible throughout an inclined circular orbit', () => {
  const systems = [
    { id: 1, position: { x: -100, y: -70, z: -30 } },
    { id: 2, position: { x: 100, y: 70, z: 30 } },
    { id: 3, position: { x: 70, y: 45, z: 10 } },
    { id: 4, position: { x: 85, y: 50, z: 20 } }
  ];
  for (const aspect of [0.5, 1, 2]) {
    const camera = new THREE.PerspectiveCamera(48, aspect, 0.05, 1000);
    const full = getGalaxyOverview(systems, 1, camera);
    const route = getGalaxyOverview(systems, 1, camera, [3, 4], 1);
    assert.ok(route.distance >= full.distance * 0.7);
    assert.ok(route.center.x < full.center.x);
    assert.ok(route.center.y < full.center.y);
    for (let seconds = 0; seconds <= 90; seconds += 1.5) {
      camera.position.copy(getOverviewCameraPosition(route.center, route.galaxyCenter, route.distance, seconds));
      camera.lookAt(route.center);
      camera.updateMatrixWorld();
      for (const point of getStarPathPoints(systems, [3, 4], 1, 1)) {
        const projected = point.project(camera);
        assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1);
      }
    }
    const start = getOverviewCameraPosition(route.center, route.galaxyCenter, route.distance, 0);
    const quarter = getOverviewCameraPosition(route.center, route.galaxyCenter, route.distance, 22.5);
    const half = getOverviewCameraPosition(route.center, route.galaxyCenter, route.distance, 45);
    const end = getOverviewCameraPosition(route.center, route.galaxyCenter, route.distance, 90);
    const startOffset = start.clone().sub(route.galaxyCenter);
    const quarterOffset = quarter.clone().sub(route.galaxyCenter);
    const halfOffset = half.clone().sub(route.galaxyCenter);
    assert.ok(Math.abs(startOffset.length() - quarterOffset.length()) < 1e-10);
    assert.ok(Math.abs(startOffset.angleTo(quarterOffset) - Math.PI / 2) < 1e-10);
    assert.ok(Math.abs(startOffset.angleTo(halfOffset) - Math.PI) < 1e-10);
    assert.ok(end.distanceTo(start) < 1e-10);
    assert.ok(Math.abs(quarter.y - start.y) > 1);
    const emptyStart = getOverviewCameraPosition(full.center, full.galaxyCenter, full.distance, 0);
    const emptyHalf = getOverviewCameraPosition(full.center, full.galaxyCenter, full.distance, 45);
    assert.ok(Math.abs(emptyStart.y - emptyHalf.y) > 1);
    assert.deepEqual(getGalaxyOverview(systems, 1, camera, [999]), full);
  }
});

test('pad renders accessible galaxy icons only at the galaxy level', () => {
  const previousDocument = globalThis.document;
  function element(tag) {
    return {
      tag, children: [], attributes: {}, classList: { add() {}, toggle() {} },
      setAttribute(name, value) { this.attributes[name] = value; },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      addEventListener(name, callback) { this[name] = callback; }
    };
  }
  globalThis.document = {
    createElement: element,
    createElementNS(_namespace, tag) { return element(tag); }
  };
  try {
    const container = element('div');
    let submitted;
    renderControls(container, [{ type: 'dpad', id: 'mapNavigation', galaxyControls: true, showStarPath: true }],
      (id, value) => { submitted = { id, value }; });
    const buttons = container.children[0].children;
    assert.equal(buttons[0].attributes['aria-label'], 'Seleccionar estrella de origen');
    assert.equal(buttons[2].attributes['aria-label'], 'Mostrar recorrido');
    assert.equal(buttons[2].attributes['aria-pressed'], 'true');
    assert.equal(buttons[0].children[0].tag, 'svg');
    for (const [index, label, value] of [
      [1, 'Arriba', 'up'], [3, 'Izquierda', 'left'], [4, 'Seleccionar', 'select'],
      [5, 'Derecha', 'right'], [7, 'Abajo', 'down']
    ]) {
      assert.equal(buttons[index].attributes['aria-label'], label);
      assert.equal(buttons[index].children[0].tag, 'svg');
      assert.equal(buttons[index].children[0].attributes['aria-hidden'], 'true');
      buttons[index].click();
      assert.deepEqual(submitted, { id: 'mapNavigation', value });
    }
    assert.equal((buttons[4].children[0].innerHTML.match(/<circle/g) || []).length, 3);
    buttons[2].click();
    assert.deepEqual(submitted, { id: 'mapNavigation', value: 'path' });
    renderControls(container, [{ type: 'dpad', id: 'mapNavigation', galaxyControls: false, disabled: { zoomOut: true } }],
      (id, value) => { submitted = { id, value }; });
    assert.equal(container.children[0].children[0].tag, 'span');
    assert.equal(container.children[0].children[2].tag, 'span');
    const levels = container.children[0].children[9].children;
    assert.equal(levels.length, 2);
    assert.deepEqual(levels.map(button => button.attributes['aria-label']), ['Alejar nivel', 'Acercar nivel']);
    assert.ok(levels.every(button => button.children[0].tag === 'svg'));
    assert.notEqual(levels[0].children[0].innerHTML, levels[1].children[0].innerHTML);
    assert.equal(levels[0].disabled, true);
    levels[1].click();
    assert.deepEqual(submitted, { id: 'mapNavigation', value: 'zoomIn' });
    renderControls(container, [{ type: 'dpad', id: 'mapNavigation', siteControls: true }],
      (id, value) => { submitted = { id, value }; });
    const siteLevels = container.children[0].children[9].children;
    assert.equal(siteLevels.length, 1);
    assert.equal(siteLevels[0].children[0].tag, 'svg');
    assert.equal(siteLevels[0].attributes['aria-label'], 'Salir al mapa');
    siteLevels[0].click();
    assert.deepEqual(submitted, { id: 'mapNavigation', value: 'zoomOut' });
  } finally {
    globalThis.document = previousDocument;
  }
});
