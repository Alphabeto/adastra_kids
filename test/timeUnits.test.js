import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';

const content = loadContent();
const costs = content.config.timeUnits.costs;

function startMap(seed = 'tu-seed') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'SET_LENGTH', length: 'corta' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

function land(state, planet, locationId) {
  return reduce({
    ...state,
    stage: 'LOCATION_MAP',
    selectedSystemId: planet.systemId,
    selectedPlanetId: planet.id,
    selectedLocationId: locationId
  }, { type: 'SELECT_MAP_TARGET' }, content);
}

function pad(state) {
  return buildPadView(state, content).controls.map(control => control.id);
}

test('travel and exploration discount the right amount of time units', () => {
  let state = startMap();
  const home = state.galaxy.systems.find(system => system.id === state.galaxy.homeSystemId);
  const planet = home.planets.find(entry => entry.locations.length > 1);
  const [first, second] = planet.locations;
  state = { ...state, timeUnits: 1000 };

  state = land(state, planet, first.id);
  assert.equal(state.timeUnits, 1000 - costs.planetTravel);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.timeUnits, 1000 - costs.planetTravel - costs.explore);

  const before = state.timeUnits;
  state = land({ ...state, stage: 'LOCATION_MAP' }, planet, second.id);
  assert.equal(state.timeUnits, before - costs.locationTravel);

  const other = state.galaxy.systems.find(system => system.id !== home.id && system.planets.length);
  const far = other.planets[0];
  const farBefore = state.timeUnits;
  state = land(state, far, far.locations[0].id);
  assert.equal(state.timeUnits, farBefore - costs.starTravel);
});

test('unaffordable actions are rejected and only pass turn remains below the minimum action cost', () => {
  let state = startMap();
  const planet = state.galaxy.systems.find(system => system.id === state.galaxy.homeSystemId).planets[0];
  const locationId = planet.locations[0].id;
  const poor = { ...state, timeUnits: costs.planetTravel - 1 };
  assert.equal(land(poor, planet, locationId).stage, 'LOCATION_MAP');

  state = land({ ...state, timeUnits: costs.planetTravel + costs.explore - 1 }, planet, locationId);
  assert.equal(state.timeUnits, costs.explore - 1);
  assert.equal(pad(state).includes('continue'), false);
  assert.equal(pad(state).includes('pass_turn'), true);

  state = { ...state, timeUnits: content.config.timeUnits.minActionCost - 1 };
  assert.deepEqual(pad(state), ['pass_turn']);
  state = { ...state, stage: 'GALAXY_MAP' };
  assert.deepEqual(pad(state), ['pass_turn']);
  assert.equal(resolvePadAction(state, content, {
    type: 'control', payload: { controlId: 'mapNavigation', value: 'right' }
  }), null);
});

test('passing the turn adds time units to the next player capped at the maximum', () => {
  let state = startMap();
  const { perTurn, max, start } = content.config.timeUnits;
  assert.equal(state.timeUnits, start);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerSeat, 'kid2');
  assert.equal(state.timeUnits, start);

  state = reduce({ ...state, timeUnits: max - 10 }, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerSeat, 'kid1');
  assert.equal(state.timeUnits, Math.min(max, start + perTurn));
  state = reduce({ ...state, timeUnits: max - 10 }, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.timeUnits, max);
});
