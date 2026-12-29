import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { getStarFuelCost, getStarTravelCost, getTravelCost } from '../server/game/timeUnits.js';

const content = structuredClone(loadContent());
content.config.travel.eventChance = 0;
content.config.travel.fuelCosts = { starTravel: 1, planetTravel: 1, locationTravel: 1 };
const costs = content.config.timeUnits.costs;

function startMap(seed = 'tu-seed') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' }, { type: 'CONTINUE' }, { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 }, { type: 'CONFIRM_CHARACTERS' },
    { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' }, { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

function select(state, value = 'select') {
  const action = resolvePadAction(state, content, {
    type: 'control', payload: { controlId: 'mapNavigation', value }
  });
  assert.ok(action);
  return reduce(state, action, content);
}

function landed() {
  let state = startMap();
  state = select(select(select(state)));
  assert.equal(state.stage, 'ROOM_SCENE');
  return state;
}

test('selection charges each star and planet jump once, including revisits', () => {
  let state = { ...startMap(), timeUnits: 1000 };
  const home = state.galaxy.systems.find(system => system.id === state.galaxy.homeSystemId);
  const fuel = state.fuel;
  state = select(select(select(state)));
  assert.equal(state.timeUnits, 1000);
  assert.equal(state.fuel, fuel);
  const firstPlanet = state.position.planetId;
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = select(state, 'zoomOut');
  const otherPlanet = home.planets.find(planet => planet.id !== firstPlanet && planet.locations.length);
  assert.ok(otherPlanet);
  state = select({ ...state, selectedPlanetId: otherPlanet.id }, 'zoomIn');
  assert.equal(state.timeUnits, 1000 - costs.planetTravel);
  assert.equal(state.fuel, fuel - 1);
  state = select(select(state, 'zoomOut'), 'zoomIn');
  assert.equal(state.timeUnits, 1000 - costs.planetTravel);
  assert.equal(state.fuel, fuel - 1);
  state = select(state);
  assert.equal(state.timeUnits, 1000 - costs.planetTravel);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = select(state, 'zoomOut');
  state = select({ ...state, selectedPlanetId: firstPlanet });
  assert.equal(state.timeUnits, 1000 - 2 * costs.planetTravel);
  assert.equal(state.fuel, fuel - 2);
  state = select(state);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = select(select(state, 'zoomOut'), 'zoomOut');
  const destination = state.galaxy.systems.find(system => system.id !== home.id && system.planets.length);
  const before = state;
  state = reduce({ ...state, selectedSystemId: destination.id }, { type: 'NAVIGATE_MAP', direction: 'left' }, content);
  assert.equal(state.timeUnits, before.timeUnits);
  assert.equal(state.fuel, before.fuel);
  state = select({ ...state, selectedSystemId: destination.id }, 'zoomIn');
  assert.equal(state.timeUnits, before.timeUnits - costs.starTravel);
  assert.equal(state.fuel, before.fuel - 1);
  state = select(select(state));
  assert.equal(state.timeUnits, before.timeUnits - costs.starTravel);
  assert.equal(state.fuel, before.fuel - 1);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = select(select(state, 'zoomOut'), 'zoomOut');
  state = select({ ...state, selectedSystemId: home.id });
  assert.equal(state.timeUnits, before.timeUnits - 2 * costs.starTravel);
  assert.equal(state.fuel, before.fuel - 2);
});

test('a paid jump survives changing turns without being charged again', () => {
  let state = { ...startMap('turn-in-transit'), timeUnits: 1000 };
  const system = state.galaxy.systems.find(entry => entry.id !== state.position.systemId && entry.planets.length);
  state = select({ ...state, selectedSystemId: system.id });
  const paidTime = state.timeUnits;
  const paidFuel = state.fuel;
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.stage, 'PLANET_MAP');
  assert.equal(state.position.systemId, system.id);
  assert.equal(state.fuel, paidFuel);
  const refreshedTime = state.timeUnits;
  assert.ok(refreshedTime >= paidTime);
  state = select(select(state));
  assert.equal(state.timeUnits, refreshedTime);
  assert.equal(state.fuel, paidFuel);
});

test('location changes and exploration have their own costs', () => {
  let state = { ...landed(), timeUnits: 1000 };
  const planet = state.galaxy.planets.find(entry => entry.id === state.position.planetId);
  const next = planet.locations.find(location => location.id !== state.position.locationId);
  assert.ok(next);
  state = { ...state, site: { ...state.site, occupants: {} } };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: state.site.places[0].id }, content);
  assert.equal(state.timeUnits, 1000 - costs.explore - costs.placeTravel);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = select({ ...state, selectedLocationId: next.id });
  assert.equal(state.timeUnits, 1000 - costs.explore - costs.placeTravel - costs.locationTravel);
});

test('engine multipliers apply to star jumps, including visited systems', () => {
  const state = startMap('engine-cost');
  for (const { level, effects } of [{ level: 0, effects: null }, ...content.upgrades.engine]) {
    const upgraded = { ...state, ship: { ...state.ship, engineLevel: level }, visitedStars: [state.galaxy.systems[1].id] };
    const expectedTime = effects && costs.starTravel > 0
      ? Math.max(1, Math.round(costs.starTravel * effects.timeMultiplier))
      : costs.starTravel;
    const expectedFuel = effects ? Math.max(1, Math.round(effects.fuelMultiplier)) : 1;
    assert.equal(getStarTravelCost(upgraded, content), expectedTime);
    assert.equal(getStarFuelCost(upgraded, content), expectedFuel);
  }
  const altered = structuredClone(content);
  altered.config.timeUnits.costs.starTravel = 3;
  const engine = altered.upgrades.engine[0];
  engine.effects.timeMultiplier = 0.1;
  engine.effects.fuelMultiplier = 2.6;
  const advanced = { ...state, ship: { ...state.ship, engineLevel: engine.level } };
  assert.equal(getStarTravelCost(advanced, altered), 1);
  assert.equal(getStarFuelCost(advanced, altered), 3);
  altered.config.timeUnits.costs.starTravel = 0;
  assert.equal(getStarTravelCost(advanced, altered), 0);
  const unknownLevel = Math.max(...altered.upgrades.engine.map(upgrade => upgrade.level)) + 1;
  assert.throws(() => getStarTravelCost({ ...advanced, ship: { ...advanced.ship, engineLevel: unknownLevel } }, altered), /Nivel de motor desconocido/);
});

test('unaffordable star and planet jumps explain the reason and restore the current location', () => {
  const initial = landed();
  const location = initial.position;
  const home = initial.galaxy.systems.find(system => system.id === location.systemId);
  const planet = home.planets.find(entry => entry.id !== location.planetId && entry.locations.length);
  const star = initial.galaxy.systems.find(entry => entry.id !== location.systemId && entry.planets.length);
  for (const [kind, target, poor, reason] of [
    ['star', star.id, { timeUnits: costs.starTravel - 1 }, 'tiempo'],
    ['star', star.id, { fuel: 0 }, 'combustible'],
    ['planet', planet.id, { timeUnits: costs.planetTravel - 1 }, 'tiempo'],
    ['planet', planet.id, { fuel: 0 }, 'combustible']
  ]) {
    let state = reduce({ ...initial, ...poor }, { type: 'LEAVE_LOCATION' }, content);
    state = select(state, 'zoomOut');
    if (kind === 'star') state = select(state, 'zoomOut');
    state = kind === 'star' ? { ...state, selectedSystemId: target } : { ...state, selectedPlanetId: target };
    const before = state;
    state = select(state);
    assert.equal(state.stage, 'LOCATION_MAP');
    assert.deepEqual(state.position, location);
    assert.equal(state.selectedPlanetId, location.planetId);
    assert.equal(state.selectedLocationId, location.locationId);
    assert.equal(state.timeUnits, before.timeUnits);
    assert.equal(state.fuel, before.fuel);
    assert.match(buildScreenView(state, content).travelWarning.text, new RegExp(`${reason}.*${kind === 'star' ? 'estrella' : 'planeta'}`));
  }
});

test('galaxy navigation remains available with no time and passing replenishes the next player', () => {
  let state = { ...startMap(), timeUnits: 0, fuel: 0 };
  assert.ok(buildPadView(state, content).controls.some(control => control.id === 'mapNavigation'));
  state = select(state, 'right');
  assert.equal(state.timeUnits, 0);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.timeUnits, content.config.timeUnits.start);
  const planet = state.galaxy.systems.find(system => system.id === state.galaxy.homeSystemId).planets[0];
  assert.equal(getTravelCost(state, content, planet, planet.locations[0].id), 0);
});
