import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, validateContent } from '../server/game/content.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { resolvePadAction } from '../server/game/actions.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { loadSave, writeSave } from '../server/game/save.js';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const content = loadContent();

function landed(type = 'Orbit') {
  let state = createInitialState(content, 'service-test');
  for (const action of [
    { type: 'START_GAME' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  const matches = location => type === null
    ? !content.config.services.locationTypes.includes(location.type)
    : location.type === type;
  const planet = state.galaxy.planets.find(entry => entry.systemId === state.position.systemId
    && entry.locations.some(matches));
  const location = planet.locations.find(matches);
  state = reduce({
    ...state, stage: 'LOCATION_MAP', currentSystemId: planet.systemId,
    selectedSystemId: planet.systemId, selectedPlanetId: planet.id, selectedLocationId: location.id
  }, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(state.stage, 'ROOM_SCENE');
  return { ...state, timeUnits: 500, fuel: 2, ship: { ...state.ship, hull: 80, credits: 50 } };
}

function padAction(state, controlId, value = true) {
  return resolvePadAction(state, content, { type: 'control', payload: { controlId, value } });
}

test('services charge credits and time, show results and preserve the encounter queue', () => {
  for (const type of ['Orbit', 'city']) {
    const state = landed(type);
    const repair = buildPadView(state, content).controls.find(entry => entry.id === 'repair');
    assert.match(repair.label, /10.*20 créditos.*10 TU/);
    const repaired = reduce(state, padAction(state, 'repair'), content);
    assert.equal(repaired.ship.hull, 90);
    assert.equal(repaired.ship.credits, 30);
    assert.equal(repaired.timeUnits, 490);
    assert.deepEqual(repaired.interactionQueue, state.interactionQueue);
    assert.match(buildScreenView(repaired, content).encounter.text, /recuperas 10 de casco.*20 créditos.*10 TU/);
    const refueled = reduce(repaired, padAction(repaired, 'refuel'), content);
    assert.equal(refueled.fuel, 3);
    assert.equal(refueled.ship.credits, 20);
    assert.equal(refueled.timeUnits, 480);
    assert.match(buildScreenView(refueled, content).encounter.text, /1 de combustible/);
    assert.equal(refueled.characters.find(player => player.seat === refueled.activePlayerSeat).gameState.fuel, 3);
  }
});

test('affordability, time and capacity are enforced by both pad and reducer', () => {
  const initial = landed();
  for (const [serviceId, state] of [
    ['repair', { ...initial, ship: { ...initial.ship, credits: 19 } }],
    ['refuel', { ...initial, ship: { ...initial.ship, credits: 9 } }],
    ['repair', { ...initial, timeUnits: 9 }],
    ['refuel', { ...initial, timeUnits: 9 }],
    ['emergency_repair', { ...initial, timeUnits: 199 }],
    ['repair', { ...initial, ship: { ...initial.ship, hull: initial.ship.hullMax } }],
    ['emergency_repair', { ...initial, ship: { ...initial.ship, hull: initial.ship.hullMax } }],
    ['refuel', { ...initial, fuel: initial.ship.fuelMax }]
  ]) {
    assert.equal(buildPadView(state, content).controls.find(entry => entry.id === serviceId).disabled, true);
    assert.equal(padAction(state, serviceId), null);
    assert.equal(reduce(state, { type: 'SHIP_SERVICE', serviceId }, content), state);
  }
  assert.equal(padAction(initial, 'repair', 'yes'), null);
  assert.equal(reduce(initial, { type: 'SHIP_SERVICE', serviceId: 'fake' }, content), initial);
});

test('partial repairs cost only the points restored and emergency repairs are free', () => {
  const initial = landed();
  const almostFull = { ...initial, ship: { ...initial.ship, hull: 97, credits: 6 }, timeUnits: 10 };
  const repaired = reduce(almostFull, padAction(almostFull, 'repair'), content);
  assert.equal(repaired.ship.hull, 100);
  assert.equal(repaired.ship.credits, 0);
  assert.equal(repaired.timeUnits, 0);
  const emergency = { ...initial, ship: { ...initial.ship, hull: 95, credits: 0 }, timeUnits: 200 };
  const fixed = reduce(emergency, padAction(emergency, 'emergency_repair'), content);
  assert.equal(fixed.ship.hull, 100);
  assert.equal(fixed.ship.credits, 0);
  assert.equal(fixed.timeUnits, 0);
  assert.match(buildScreenView(fixed, content).encounter.text, /Reparación de fortuna.*5 de casco.*0 créditos/);
});

test('service amounts, prices and time follow configuration', () => {
  const custom = structuredClone(content);
  custom.config.services.refuel = { amount: 3, creditsPerUnit: 4, timeUnits: 25 };
  validateContent(custom);
  const initial = { ...landed(), fuel: 4, timeUnits: 25, ship: { ...landed().ship, credits: 8 } };
  const action = resolvePadAction(initial, custom, { type: 'control', payload: { controlId: 'refuel', value: true } });
  const result = reduce(initial, action, custom);
  assert.equal(result.fuel, 6);
  assert.equal(result.ship.credits, 0);
  assert.equal(result.timeUnits, 0);
});

test('serviced resources survive saving and switching players', () => {
  const initial = landed();
  const repaired = reduce(initial, padAction(initial, 'repair'), content);
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-services-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, repaired);
    let restored = loadSave(file, createInitialState, content);
    assert.equal(restored.ship.hull, 90);
    assert.equal(restored.ship.credits, 30);
    assert.match(buildScreenView(restored, content).encounter.text, /Reparar casco/);
    for (let turn = 0; turn < 3; turn += 1) restored = reduce(restored, { type: 'PASS_TURN' }, content);
    assert.equal(restored.activePlayerSeat, repaired.activePlayerSeat);
    assert.equal(restored.ship.hull, 90);
    assert.equal(restored.ship.credits, 30);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('services require an actual eligible location, not a selected or forged one', () => {
  const initial = landed();
  const wrongType = landed(null);
  const invalidStates = [
    wrongType,
    { ...initial, stage: 'LOCATION_MAP' },
    { ...initial, position: { ...initial.position, locationId: null } },
    { ...initial, position: { ...initial.position, planetId: -1 } },
    { ...initial, currentLocationId: -1 },
    { ...initial, inventoryOpen: true }
  ];
  for (const state of invalidStates) {
    for (const serviceId of ['repair', 'refuel', 'emergency_repair']) {
      assert.equal(padAction(state, serviceId), null);
      assert.equal(reduce(state, { type: 'SHIP_SERVICE', serviceId }, content), state);
    }
  }
});

test('configured event rewards increase the active player credits and appear on screen', () => {
  for (const [eventId, amount] of [['senal_misteriosa', 20], ['refugio_calido', 10]]) {
    const initial = landed();
    const state = { ...initial, interactionQueue: [{ type: 'event', eventId }] };
    const result = reduce(state, { type: 'CONTINUE' }, content);
    assert.equal(result.ship.credits, state.ship.credits + amount);
    assert.match(buildScreenView(result, content).encounter.text, new RegExp(`${amount} créditos`));
  }
});

test('service configuration validates types, required fields and prices', () => {
  for (const change of [
    rules => { delete rules.repair.amount; },
    rules => { rules.refuel.creditsPerUnit = -1; },
    rules => { rules.emergencyRepair.timeUnits = 0; },
    rules => { rules.emergencyRepair.timeUnits = 1001; },
    rules => { rules.repair.amount = 0.5; },
    rules => { rules.locationTypes = ['no_existe']; },
    rules => { rules.locationTypes = ['Orbit', 'Orbit']; },
    rules => { rules.repair.amount = Number.MAX_SAFE_INTEGER; }
  ]) {
    const invalid = structuredClone(content);
    change(invalid.config.services);
    assert.throws(() => validateContent(invalid), /config\.json\.services/);
  }
});
