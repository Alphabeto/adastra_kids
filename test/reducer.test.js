import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { getPlanetLocations } from '../server/game/locations.js';

const content = loadContent();

test('advances through setup, selection, and placeholder room flow', () => {
  let state = createInitialState();
  state = reduce(state, { type: 'START_GAME' }, content);
  state = reduce(state, { type: 'SET_LENGTH', length: 'corta' }, content);
  assert.equal(state.stage, 'CHARACTER_SELECT');

  state = reduce(state, { type: 'SELECT_CHARACTER', characterId: 'lyra_vega' }, content);
  state = reduce(state, { type: 'SELECT_CHARACTER', characterId: 'chispa_soler' }, content);
  state = reduce(state, { type: 'SELECT_CHARACTER', characterId: 'andromeda_rios' }, content);
  assert.equal(state.stage, 'MISSION_SELECT');

  state = reduce(state, { type: 'SELECT_MISSION', missionId: 'rescue' }, content);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.ok(state.galaxy);
  const mapView = buildScreenView(state, content);
  assert.equal(mapView.scene.name, 'space_nav');
  assert.equal(mapView.title, 'Exploradores Estelares');
  assert.doesNotMatch(mapView.narration, /Misión de rescate/);
  const firstPlanet = state.galaxy.planets.find(planet => !planet.decorative);
  const secondPlanet = state.galaxy.planets.find(planet => !planet.decorative && planet.id !== firstPlanet.id);
  const startingFuel = state.fuel;
  state = reduce(state, { type: 'SELECT_PLANET', planetId: firstPlanet.id }, content);
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.fuel, startingFuel);
  assert.equal(state.selectedPlanetId, firstPlanet.id);
  const firstFocusView = buildScreenView(state, content);
  assert.equal(firstFocusView.scene.params.selectedPlanetId, firstPlanet.id);
  assert.equal(firstFocusView.scene.params.focusKey, firstPlanet.id);
  assert.equal(firstFocusView.scene.params.locations.length, 3);
  const launchControl = buildPadView(state, content).controls.find(control => control.id === 'launch');
  assert.equal(launchControl.label, '🎯 Seleccionar');
  assert.equal(launchControl.disabled, false);
  state = reduce(state, { type: 'SELECT_PLANET', planetId: secondPlanet.id }, content);
  assert.equal(state.fuel, startingFuel);
  assert.equal(buildScreenView(state, content).scene.params.selectedPlanetId, secondPlanet.id);
  state = reduce(state, { type: 'SELECT_PLANET', planetId: firstPlanet.id }, content);
  assert.equal(state.fuel, startingFuel);
  assert.deepEqual(
    resolvePadAction(state, content, { type: 'control', payload: { controlId: 'launch', value: true } }),
    { type: 'TRAVEL' }
  );
  state = reduce(state, { type: 'TRAVEL' }, content);
  assert.equal(state.stage, 'PLANET_MAP');
  assert.equal(state.fuel, startingFuel - 1);
  assert.equal(state.travel.toId, firstPlanet.id);
  assert.equal(buildScreenView(state, content).scene.params.selectedPlanetId, firstPlanet.id);
  assert.equal(buildScreenView(state, content).scene.params.focusKey, null);
  const locations = getPlanetLocations(state.seed, firstPlanet);
  const planetPadView = buildPadView(state, content);
  assert.equal(planetPadView.controls.some(control => control.id === 'jump'), false);
  const locationControl = planetPadView.controls.find(control => control.id === 'location');
  assert.equal(locationControl.options.length, 3);
  assert.deepEqual(
    locationControl.options.map(option => option.color),
    locations.map(location => location.color)
  );
  assert.deepEqual(
    buildScreenView(state, content).scene.params.locations.map(location => location.color),
    locations.map(location => location.color)
  );
  assert.equal(reduce(state, { type: 'LAND' }, content), state);
  assert.equal(reduce(state, { type: 'SELECT_LOCATION', locationId: 'unknown' }, content), state);
  const landControl = planetPadView.controls.find(control => control.id === 'land');
  assert.equal(landControl.position, 'action');
  assert.equal(landControl.disabled, true);
  assert.equal(resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: 'land', value: true }
  }), null);
  assert.deepEqual(locations, getPlanetLocations(state.seed, firstPlanet));
  state = reduce(state, { type: 'SELECT_LOCATION', locationId: locations[0].id }, content);
  const selectedLocationView = buildScreenView(state, content);
  assert.equal(selectedLocationView.scene.params.selectedLocation.id, locations[0].id);
  assert.equal(buildPadView(state, content).controls.find(control => control.id === 'land').disabled, false);
  assert.deepEqual(
    resolvePadAction(state, content, { type: 'control', payload: { controlId: 'land', value: true } }),
    { type: 'LAND' }
  );
  state = reduce(state, { type: 'LAND' }, content);
  assert.equal(state.stage, 'ROOM_SCENE');
  const landingView = buildScreenView(state, content);
  assert.ok(landingView.scene.params.landingKey);
  state = reduce(state, { type: 'CONTINUE' }, content);
  const firstLocationView = buildScreenView(state, content);
  assert.equal(firstLocationView.scene.name, 'planet_location');
  assert.equal(firstLocationView.scene.params.type, 'exterior');
  assert.equal(firstLocationView.scene.params.biomeId, firstPlanet.biomeId);
  assert.equal(firstLocationView.location.planet, firstPlanet.name);
  assert.equal(firstLocationView.location.name, locations[0].name);
  assert.ok(Math.abs(locations[0].surface.x) < 1);
  assert.ok(Math.abs(locations[0].surface.y) < 1);
  assert.ok(locations[0].surface.z > 0);
  state = reduce(state, { type: 'ROOM_ACTION', skill: 'ingenio' }, content);
  assert.equal(buildScreenView(state, content).scene.name, 'planet_location');
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.stage, 'ROOM_TURN');
  assert.equal(state.turnIndex, 1);
  const secondLocationView = buildScreenView({ ...state, roomIndex: 1 }, content);
  const secondLocation = secondLocationView.scene.params;
  assert.equal(secondLocation.type, 'interior');
  assert.equal(secondLocation.interiorType, 'room');
  assert.deepEqual(secondLocationView.location, { planet: firstPlanet.name, name: locations[0].name });
  assert.equal(buildScreenView({ ...state, roomIndex: 3 }, content).scene.params.interiorType, 'hangar');
  assert.equal(buildScreenView({ ...state, roomIndex: 5 }, content).scene.params.interiorType, 'building');
});

test('rejects invalid or out-of-stage actions without changing state', () => {
  const state = createInitialState();
  assert.equal(reduce(state, { type: 'SELECT_PLANET', planetId: 'planet-01' }, content), state);
  assert.equal(reduce(state, { type: 'SET_LENGTH', length: 'impossible' }, content), state);
});

test('rotates the first player by room and completes the configured adventure', () => {
  let state = createInitialState();
  for (const action of [
    { type: 'START_GAME' },
    { type: 'SET_LENGTH', length: 'corta' },
    { type: 'SELECT_CHARACTER', characterId: 'lyra_vega' },
    { type: 'SELECT_CHARACTER', characterId: 'chispa_soler' },
    { type: 'SELECT_CHARACTER', characterId: 'andromeda_rios' },
    { type: 'SELECT_MISSION', missionId: 'rescue' },
    { type: 'CONTINUE' },
  ]) state = reduce(state, action, content);
  state = reduce(state, {
    type: 'SELECT_PLANET',
    planetId: state.galaxy.planets.find(planet => !planet.decorative).id
  }, content);
  state = reduce(state, { type: 'TRAVEL' }, content);

  const firstRoomView = buildPadView({ ...state, stage: 'ROOM_TURN' }, content);
  assert.match(firstRoomView.turn, /Lyra Vega/);

  for (let planetIndex = 0; planetIndex < 3; planetIndex += 1) {
    if (state.stage === 'GALAXY_MAP') {
      const nextPlanet = state.galaxy.planets.find(planet => !planet.decorative && !state.visitedPlanets.includes(planet.id));
      state = reduce(state, { type: 'SELECT_PLANET', planetId: nextPlanet.id }, content);
      state = reduce(state, { type: 'TRAVEL' }, content);
    }
    for (let room = 0; room < 4; room += 1) {
      if (state.stage === 'PLANET_MAP') {
        const planet = state.galaxy.planets.find(entry => entry.id === state.currentPlanetId);
        const location = getPlanetLocations(state.seed, planet)[0];
        state = reduce(state, { type: 'SELECT_LOCATION', locationId: location.id }, content);
        state = reduce(state, { type: 'LAND' }, content);
        state = reduce(state, { type: 'CONTINUE' }, content);
      }
      for (let player = 0; player < 3; player += 1) {
        state = reduce(state, { type: 'ROOM_ACTION', skill: 'pass' }, content);
        state = reduce(state, { type: 'CONTINUE' }, content);
      }
    }
  }
  assert.equal(state.stage, 'ENDING');
  assert.equal(buildScreenView(state, content).stage, 'ENDING');
});

test('pad view offers only the controls for the current stage', () => {
  const view = buildPadView(createInitialState(), content);
  assert.equal(view.controls[0].type, 'button');
  assert.equal(view.controls[0].id, 'start');
});

test('validates control messages against the currently offered controls', () => {
  const state = createInitialState();
  assert.deepEqual(resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: 'start', value: true }
  }), { type: 'START_GAME' });
  assert.equal(resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: 'character', value: 'lyra_vega' }
  }), null);
  assert.equal(resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: 'start', value: false }
  }), null);
});
