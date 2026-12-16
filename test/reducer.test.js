import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { getPlanetLocations } from '../server/game/locations.js';

const content = loadContent();

function startMap(seed = 'test-map-seed') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'SET_LENGTH', length: 'corta' },
    { type: 'SELECT_CHARACTER', characterId: 'lyra_vega' },
    { type: 'SELECT_CHARACTER', characterId: 'chispa_soler' },
    { type: 'SELECT_CHARACTER', characterId: 'andromeda_rios' },
    { type: 'SELECT_MISSION', missionId: 'rescue' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

function selectMapTarget(state) {
  return reduce(state, resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: 'mapNavigation', value: 'select' }
  }), content);
}

function changeMapLevel(state, value) {
  const action = resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: 'mapNavigation', value }
  });
  return action ? reduce(state, action, content) : state;
}

function completeCurrentPlanet(state) {
  let safety = 0;
  while (['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT', 'LOCATION_MAP'].includes(state.stage)) {
    if (safety++ > 40) throw new Error('Room flow did not return to map navigation.');
    if (state.stage === 'LOCATION_MAP') {
      state = selectMapTarget(state);
    } else if (state.stage === 'ROOM_SCENE') {
      state = reduce(state, { type: 'CONTINUE' }, content);
    } else if (state.stage === 'ROOM_TURN') {
      state = reduce(state, { type: 'ROOM_ACTION', skill: 'ingenio' }, content);
    } else {
      state = reduce(state, { type: 'CONTINUE' }, content);
    }
  }
  return state;
}

test('pad navigates systems, planets, and source locations without showing their names', () => {
  let state = startMap();
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.galaxy.systems.length, 20);
  assert.equal(state.selectedSystemId, state.galaxy.homeSystemId);
  assert.equal(buildScreenView(state, content).scene.params.navigationLevel, 'system');

  const dpad = buildPadView(state, content).controls[0];
  assert.equal(dpad.type, 'dpad');
  const homeName = state.galaxy.systems.find(system => system.id === state.selectedSystemId).name;
  assert.equal(JSON.stringify(buildPadView(state, content)).includes(homeName), false);
  const nextSystem = resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: dpad.id, value: 'right' }
  });
  assert.equal(nextSystem.type, 'NAVIGATE_MAP');
  state = reduce(state, nextSystem, content);
  assert.notEqual(state.selectedSystemId, state.galaxy.homeSystemId);

  state = selectMapTarget(state);
  assert.equal(state.stage, 'PLANET_MAP');
  assert.equal(state.currentSystemId, state.selectedSystemId);
  assert.equal(buildScreenView(state, content).scene.params.navigationLevel, 'planet');
  const system = state.galaxy.systems.find(entry => entry.id === state.currentSystemId);
  const firstPlanet = system.planets[0];
  assert.equal(state.selectedPlanetId, firstPlanet.id);
  state = selectMapTarget(state);
  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(buildScreenView(state, content).scene.params.navigationLevel, 'location');
  const selectedPlanet = state.galaxy.planets.find(entry => entry.id === state.selectedPlanetId);
  const locations = getPlanetLocations(selectedPlanet);
  assert.equal(locations.length, selectedPlanet.locations.length);
  assert.ok(locations.every(location => Math.abs(Math.hypot(
    location.surface.x,
    location.surface.y,
    location.surface.z
  ) - 1) < 1e-10));
  const padJson = JSON.stringify(buildPadView(state, content));
  assert.equal(padJson.includes(selectedPlanet.name), false);
  assert.equal(padJson.includes(locations[0].name), false);

  const selectedLocation = locations[0];
  state = selectMapTarget(state);
  assert.equal(state.stage, 'ROOM_SCENE');
  assert.equal(state.currentPlanetId, selectedPlanet.id);
  assert.equal(state.currentLocationId, selectedLocation.id);
  assert.equal(state.fuel, content.config.ship.fuel - 1);
  assert.deepEqual(state.visitedPlanets, [selectedPlanet.id]);
  assert.ok(buildScreenView(state, content).scene.params.landingKey);
  assert.equal(buildScreenView(state, content).location.name, selectedLocation.name);
});

test('leave location returns to its selected planet on the location map', () => {
  let state = startMap('leave-location-seed');
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  assert.equal(state.stage, 'ROOM_SCENE');

  const leaveButton = buildPadView(state, content).controls.find(control => control.id === 'leave_location');
  assert.equal(leaveButton.label, '🚪 Salir al mapa');
  const leaveAction = resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: leaveButton.id, value: true }
  });
  assert.equal(leaveAction.type, 'LEAVE_LOCATION');
  const selectedPlanetId = state.currentPlanetId;
  const selectedLocationId = state.currentLocationId;
  const fuel = state.fuel;
  state = reduce(state, leaveAction, content);

  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(state.selectedPlanetId, selectedPlanetId);
  assert.equal(state.selectedLocationId, selectedLocationId);
  assert.equal(state.fuel, fuel);
  assert.equal(buildScreenView(state, content).scene.name, 'space_nav');
  assert.equal(buildScreenView(state, content).scene.params.navigationLevel, 'location');
  assert.ok(buildPadView(state, content).controls.some(control => control.type === 'dpad'));
});

test('pad plus and minus navigate map levels without selecting a destination', () => {
  let state = startMap('map-level-controls');
  const initialSystemId = state.selectedSystemId;
  const initialFuel = state.fuel;

  const systemControls = buildPadView(state, content).controls[0];
  assert.equal(systemControls.disabled.zoomOut, true);
  assert.equal(systemControls.disabled.zoomIn, false);
  state = changeMapLevel(state, 'zoomIn');
  assert.equal(state.stage, 'PLANET_MAP');
  assert.equal(state.currentSystemId, initialSystemId);

  state = changeMapLevel(state, 'zoomIn');
  assert.equal(state.stage, 'LOCATION_MAP');
  const selectedPlanetId = state.selectedPlanetId;
  assert.equal(buildPadView(state, content).controls[0].disabled.zoomIn, true);

  state = changeMapLevel(state, 'zoomOut');
  assert.equal(state.stage, 'PLANET_MAP');
  assert.equal(state.selectedPlanetId, selectedPlanetId);
  state = changeMapLevel(state, 'zoomOut');
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.selectedSystemId, initialSystemId);
  assert.equal(state.fuel, initialFuel);
  assert.deepEqual(state.visitedPlanets, []);
});

test('repeating the same arrow cycles through every system and planet', () => {
  let state = startMap('direction-cycle-seed');
  const systemIds = new Set([state.selectedSystemId]);
  for (let index = 0; index < state.galaxy.systems.length + 1; index += 1) {
    state = reduce(state, { type: 'NAVIGATE_MAP', direction: 'right' }, content);
    systemIds.add(state.selectedSystemId);
  }
  assert.equal(systemIds.size, state.galaxy.systems.length);

  const system = state.galaxy.systems.find(entry => entry.planets.length > 1);
  state = {
    ...state,
    stage: 'PLANET_MAP',
    currentSystemId: system.id,
    selectedPlanetId: system.planets[0].id,
    mapNavigation: null
  };
  const planetIds = new Set([state.selectedPlanetId]);
  for (let index = 0; index < system.planets.length + 1; index += 1) {
    state = reduce(state, { type: 'NAVIGATE_MAP', direction: 'right' }, content);
    planetIds.add(state.selectedPlanetId);
  }
  assert.equal(planetIds.size, system.planets.length);
});

test('adventure length controls rooms, not a planet visit quota', () => {
  const firstSystemMap = startMap('repeatable-seed');
  const secondSystemMap = startMap('repeatable-seed');
  assert.deepEqual(firstSystemMap.galaxy, secondSystemMap.galaxy);
  const firstSystem = firstSystemMap.galaxy.systems[0];
  let state = selectMapTarget(firstSystemMap);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  assert.equal(state.stage, 'ROOM_SCENE');

  state = completeCurrentPlanet(state);
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.visitedPlanets.length, 1);
  assert.equal(state.fuel, content.config.ship.fuel - 1);
  assert.equal(state.currentPlanetId, null);
  assert.equal(state.selectedSystemId, firstSystem.id);
  assert.equal(content.config.lengths.corta.rooms, 4);
});

test('run ends after the final room when fuel is exhausted', () => {
  let state = startMap('fuel-seed');
  state = { ...state, fuel: 1 };
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  assert.equal(state.fuel, 0);
  state = completeCurrentPlanet(state);
  assert.equal(state.stage, 'ENDING');
  assert.equal(buildPadView(state, content).controls[0].id, 'continue');
});

test('rejects invalid map controls and out-of-stage actions', () => {
  const initial = createInitialState(content, 'invalid-actions');
  assert.equal(reduce(initial, { type: 'SELECT_MAP_TARGET' }, content), initial);
  assert.equal(resolvePadAction(initial, content, {
    type: 'control',
    payload: { controlId: 'mapNavigation', value: 'not-a-direction' }
  }), null);

  const state = startMap();
  assert.equal(reduce(state, { type: 'NAVIGATE_MAP', direction: 'diagonal' }, content), state);
});
