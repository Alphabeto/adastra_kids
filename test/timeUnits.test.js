import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { getFuelCost, getTravelCost } from '../server/game/timeUnits.js';

const content = loadContent();
const costs = content.config.timeUnits.costs;

function startMap(seed = 'tu-seed') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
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

test('engine levels change inter-system costs but not same-system travel or revisits', () => {
  const initial = startMap('engine-cost');
  const home = initial.galaxy.systems.find(system => system.id === initial.galaxy.homeSystemId);
  const local = home.planets[0];
  const far = initial.galaxy.systems.find(system => system.id !== home.id && system.planets.length).planets[0];
  const locationId = far.locations[0].id;
  for (const [level, expected] of [[0, 400], [1, 400], [2, 300], [3, 220]]) {
    const state = { ...initial, ship: { ...initial.ship, engineLevel: level }, timeUnits: 1000 };
    assert.equal(getTravelCost(state, content, far, locationId), expected);
    assert.equal(getFuelCost(state, content, far), 1);
    assert.equal(getTravelCost(state, content, local, local.locations[0].id), costs.planetTravel);
    assert.equal(getFuelCost(state, content, local), 1);
    assert.equal(getFuelCost({ ...state, visitedPlanets: [far.id] }, content, far), 0);

    const selected = {
      ...state, stage: 'LOCATION_MAP', selectedPlanetId: far.id, selectedLocationId: locationId
    };
    assert.equal(buildPadView(selected, content).prompt, `Viaje: ${expected} TU y 1 de combustible.`);
    const landed = land(state, far, locationId);
    assert.equal(landed.timeUnits, 1000 - expected);
    assert.equal(landed.fuel, state.fuel - 1);
    const revisit = land({ ...state, fuel: 0, visitedPlanets: [far.id] }, far, locationId);
    assert.equal(revisit.fuel, 0);
    assert.equal(revisit.stage, 'ROOM_SCENE');
  }
});

test('engine costs round, respect the minimum and are used for affordability', () => {
  const state = startMap('engine-rounding');
  const far = state.galaxy.systems.find(system => system.id !== state.galaxy.homeSystemId && system.planets.length).planets[0];
  const locationId = far.locations[0].id;
  const altered = structuredClone(content);
  altered.config.timeUnits.costs.starTravel = 3;
  altered.upgrades.engine[2].effects.timeMultiplier = 0.1;
  altered.upgrades.engine[2].effects.fuelMultiplier = 0.1;
  const advanced = { ...state, ship: { ...state.ship, engineLevel: 3 }, timeUnits: 1 };
  assert.equal(getTravelCost({ ...advanced, ship: { ...advanced.ship, engineLevel: 2 } }, altered, far, locationId), 2);
  assert.equal(getTravelCost(advanced, altered, far, locationId), 1);
  assert.equal(getFuelCost(advanced, altered, far), 1);
  assert.equal(getTravelCost({ ...advanced, ship: { ...advanced.ship, engineLevel: 0 } }, altered, far, locationId), 3);
  altered.upgrades.engine[2].effects.fuelMultiplier = 2.6;
  assert.equal(getFuelCost(advanced, altered, far), 3);

  const selected = {
    ...advanced, stage: 'LOCATION_MAP', selectedPlanetId: far.id, selectedLocationId: locationId, fuel: 2, timeUnits: 51
  };
  assert.equal(buildPadView(selected, altered).controls[0].disabled.select, true);
  assert.equal(reduce(selected, { type: 'SELECT_MAP_TARGET' }, altered), selected);
  const enough = { ...selected, fuel: 3, timeUnits: 1 };
  assert.equal(buildPadView(enough, altered).controls[0].disabled.select, false);
  assert.equal(buildPadView(enough, altered).prompt, 'Viaje: 1 TU y 3 de combustible.');
  assert.equal(reduce(enough, { type: 'SELECT_MAP_TARGET' }, altered).fuel, 0);
  assert.throws(() => getTravelCost({ ...advanced, ship: { ...advanced.ship, engineLevel: 4 } }, altered, far, locationId), /Nivel de motor desconocido/);
});

test('unaffordable actions are rejected while service controls respect their own costs', () => {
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
  assert.deepEqual(pad(state), ['leave_location', 'open_services', 'open_upgrades', 'pass_turn']);
  const action = resolvePadAction(state, content, { type: 'control', payload: { controlId: 'open_services', value: true } });
  const services = reduce(state, action, content);
  assert.ok(buildPadView(services, content).controls.filter(control => ['repair', 'refuel', 'emergency_repair'].includes(control.id))
    .every(control => control.disabled));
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
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.timeUnits, start);

  state = reduce({ ...state, timeUnits: max - 10 }, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerId, 'player-1');
  assert.equal(state.timeUnits, Math.min(max, start + perTurn));
  state = reduce({ ...state, timeUnits: max - 10 }, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.timeUnits, max);
});
