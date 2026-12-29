import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadContent, validateContent } from '../server/game/content.js';
import { selectTravelEvent, travelEventChance } from '../server/game/encounters.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { loadSave, writeSave } from '../server/game/save.js';

const original = structuredClone(loadContent());
Object.assign(original.config.ship, { hull: 100, fuel: 10 });
original.config.travel.fuelCosts = { starTravel: 1, planetTravel: 1, locationTravel: 1 };

function fixture(outcome = { text: 'Seguís el viaje.', effects: [] }) {
  return {
    ...original,
    config: {
      ...original.config,
      travel: { ...original.config.travel, eventChance: 1, minDistance: 0.1 },
      encounters: { ...original.config.encounters, diceSides: 1, defenseTarget: 1, bonusModifier: 0 }
    },
    travelEvents: [{
      id: 'prueba', name: 'Encuentro', weight: 1, text: 'Algo aparece.',
      choices: [{ id: 'actuar', label: 'Actuar', skill: 'agilidad', success: outcome, failure: outcome }]
    }]
  };
}

function startGame(content, seed = 'jump-test') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return { ...state, timeUnits: 1000 };
}

function selectJump(state, content) {
  const planet = state.galaxy.systems.find(system => system.id !== state.position.systemId && system.planets.length).planets[0];
  const selected = {
    ...state, stage: 'LOCATION_MAP', selectedSystemId: planet.systemId, currentSystemId: planet.systemId,
    selectedPlanetId: planet.id, selectedLocationId: planet.locations[0].id
  };
  return { selected, planet, next: reduce(selected, { type: 'SELECT_MAP_TARGET' }, content) };
}

function control(state, content, controlId, value = true) {
  const action = resolvePadAction(state, content, { type: 'control', payload: { controlId, value } });
  assert.ok(action);
  return reduce(state, action, content);
}

test('travel encounter probability has the agreed threshold and linear cap', () => {
  const rules = { eventChance: 0.25, minDistance: 100 };
  assert.equal(travelEventChance(99, rules), 0);
  assert.equal(travelEventChance(100, rules), 0.25);
  assert.equal(travelEventChance(200, rules), 0.5);
  assert.equal(travelEventChance(500, rules), 1);
});

test('enemy ships are 20% more likely than the average other travel event', () => {
  const shipIds = new Set(['nave_pirata', 'caza_robotico', 'patrullera_hostil']);
  const ships = original.travelEvents.filter(event => shipIds.has(event.id));
  const others = original.travelEvents.filter(event => !shipIds.has(event.id));
  assert.equal(ships.length, shipIds.size);
  const otherWeight = others.reduce((sum, event) => sum + event.weight, 0);
  for (const ship of ships) {
    assert.equal(ship.weight * others.length * 5, otherWeight * 6);
  }
});

test('enemy ship defense choices resolve success and hull damage', () => {
  const shipIds = new Set(['nave_pirata', 'caza_robotico', 'patrullera_hostil']);
  const ships = original.travelEvents.filter(event => shipIds.has(event.id));
  const base = fixture();
  const state = startGame(base);
  for (const ship of ships) {
    assert.deepEqual(new Set(ship.choices.map(choice => choice.skill)), new Set(['agilidad', 'ingenio', 'labia']));
    for (const defenseTarget of [1, 2]) {
      const content = {
        ...base,
        config: { ...base.config, encounters: { ...base.config.encounters, defenseTarget } },
        travelEvents: [ship]
      };
      const pending = selectJump(state, content).next;
      assert.equal(pending.stage, 'TRAVEL_CHOICE');
      assert.deepEqual(buildPadView(pending, content).controls[0].options.map(option => option.id),
        ship.choices.map(choice => choice.id));
      for (const choice of ship.choices) {
        const result = control(pending, content, 'travel_choice', choice.id);
        assert.equal(result.stage, 'TRAVEL_RESULT');
        assert.equal(result.lastRoll.success, defenseTarget === 1);
        assert.match(result.lastResult, new RegExp(defenseTarget === 1 ? choice.success.text : choice.failure.text));
        if (defenseTarget === 1) {
          assert.equal(result.ship.hull, pending.ship.hull);
        } else {
          const damage = pending.ship.hull - result.ship.hull;
          assert.ok(damage >= content.config.travel.hullDamage.min);
          assert.ok(damage <= content.config.travel.hullDamage.max);
        }
      }
    }
  }
});

test('travel health effects apply and report damage, healing and clamped values', () => {
  for (const [effect, health, expected, message] of [
    [{ do: 'health', delta: -25 }, 80, 55, /Pierdes 25 de salud/],
    [{ do: 'health', delta: 25 }, 90, 100, /Recuperas 10 de salud/],
    [{ do: 'health', delta: 25 }, 100, 100, /Ya tienes la salud al máximo/],
    [{ do: 'health', minDelta: -12, maxDelta: -12 }, 80, 68, /Pierdes 12 de salud/]
  ]) {
    const content = fixture({ text: 'Seguís el viaje.', effects: [effect] });
    assert.doesNotThrow(() => validateContent(content));
    const initial = { ...startGame(content), health };
    const { next } = selectJump(initial, content);
    const result = control(next, content, 'travel_choice', 'actuar');
    assert.equal(result.health, expected);
    assert.match(result.lastResult, message);
    assert.match(buildScreenView(result, content).encounter.text, message);
  }
});

test('travel health loss to zero returns the player home for recovery', () => {
  const content = fixture({ text: 'La tripulación resulta herida.', effects: [{ do: 'health', delta: -25 }] });
  const initial = { ...startGame(content), health: 10 };
  const { next, planet } = selectJump(initial, content);
  const result = control(next, content, 'travel_choice', 'actuar');
  assert.equal(result.health, 0);
  assert.equal(result.position.systemId, result.galaxy.homeSystemId);
  assert.equal(result.visitedPlanets.includes(planet.id), false);
  assert.equal(result.recoveryTurns, 2);
  assert.match(result.lastResult, /Pierdes 10 de salud/);
  assert.deepEqual(buildPadView(result, content).controls.map(entry => entry.id), ['pass_turn']);
});

test('travel damage that depletes both health and hull shows adrift before recovery', () => {
  const content = fixture({
    text: 'El ataque alcanza la nave.', hullDamage: true, effects: [{ do: 'health', delta: -25 }]
  });
  const initial = startGame(content);
  const state = { ...initial, health: 10, ship: { ...initial.ship, hull: 5 } };
  const { next } = selectJump(state, content);
  const result = control(next, content, 'travel_choice', 'actuar');
  assert.equal(result.stage, 'TRAVEL_RESULT');
  assert.equal(result.health, 0);
  assert.equal(result.recoveryTurns, 2);
  assert.equal(result.ship.hull, content.config.travel.adrift.hull);
  assert.match(result.lastResult, /Pierdes 10 de salud/);
  assert.match(result.lastResult, /a la deriva/);
  const adrift = control(result, content, 'continue');
  assert.equal(adrift.stage, 'TRAVEL_ADRIFT');
  assert.deepEqual(buildPadView(adrift, content).controls.map(entry => entry.id), ['pass_turn']);
});

test('seed and jump counter reproduce event, defense roll and hull damage', () => {
  const content = {
    ...original,
    config: { ...original.config, travel: { ...original.config.travel, eventChance: 1, minDistance: 0.1 } }
  };
  const state = startGame(content, 'reproducible');
  const destination = state.galaxy.systems.find(system => system.id !== state.position.systemId);
  const selectedIds = new Set();
  for (let counter = 0; counter < 30; counter += 1) {
    const jump = { ...state, jumpCounter: counter };
    const first = selectTravelEvent(jump, content, destination.id);
    assert.deepEqual(selectTravelEvent(jump, content, destination.id), first);
    selectedIds.add(first.id);
  }
  assert.ok(selectedIds.size > 1);
  const first = selectJump(state, content).next;
  const second = selectJump(structuredClone(state), content).next;
  assert.equal(first.interaction.eventId, second.interaction.eventId);
  const choice = content.travelEvents.find(entry => entry.id === first.interaction.eventId).choices[0].id;
  const firstResult = control(first, content, 'travel_choice', choice);
  const secondResult = control(second, content, 'travel_choice', choice);
  assert.deepEqual(firstResult, secondResult);
  const damageContent = fixture({ text: 'Una roca roza la nave.', hullDamage: true, effects: [] });
  const firstDamage = control(selectJump(startGame(damageContent, 'damage-seed'), damageContent).next, damageContent, 'travel_choice', 'actuar');
  const secondDamage = control(selectJump(startGame(damageContent, 'damage-seed'), damageContent).next, damageContent, 'travel_choice', 'actuar');
  assert.deepEqual(firstDamage.lastRoll, secondDamage.lastRoll);
  assert.equal(firstDamage.ship.hull, secondDamage.ship.hull);
  assert.ok(firstDamage.ship.hull >= 70 && firstDamage.ship.hull <= 90);
});

test('jump costs are atomic and outcome resources do not prevent an already paid landing', () => {
  const content = fixture({
    text: 'El viaje continúa.',
    effects: [
      { do: 'fuel', delta: -100 }, { do: 'timeUnits', delta: -1000 },
      { do: 'credits', delta: 7 }, { do: 'score', delta: 5 }, { do: 'setFlag', key: 'ayuda' }
    ]
  });
  const initial = startGame(content);
  const state = {
    ...initial,
    timeUnits: Math.max(initial.timeUnits, content.config.timeUnits.costs.starTravel),
    fuel: Math.max(initial.fuel, 1),
    ship: { ...initial.ship, engineLevel: 0 }
  };
  const { selected, next, planet } = selectJump(state, content);
  assert.equal(next.stage, 'TRAVEL_CHOICE');
  assert.equal(next.jumpCounter, 1);
  assert.deepEqual(next.position, state.position);
  assert.equal(next.timeUnits, state.timeUnits - content.config.timeUnits.costs.starTravel);
  assert.equal(next.fuel, state.fuel - 1);
  assert.equal(next.visitedPlanets.includes(planet.id), false);
  assert.equal(resolvePadAction(next, content, { type: 'control', payload: { controlId: 'travel_choice', value: 'falso' } }), null);
  assert.equal(reduce(next, { type: 'PASS_TURN' }, content), next);
  assert.equal(buildScreenView(next, content).encounter.text, 'Algo aparece.');
  const result = control(next, content, 'travel_choice', 'actuar');
  assert.equal(result.stage, 'TRAVEL_RESULT');
  assert.equal(result.fuel, 0);
  assert.equal(result.timeUnits, 0);
  assert.equal(result.ship.credits, state.ship.credits + 7);
  assert.equal(result.artifactScore, 5 + content.config.scoring.safeTravel);
  assert.equal(result.flags.ayuda, true);
  assert.match(buildScreenView(result, content).encounter.text, /El viaje continúa\..*\+5 puntos por el encuentro de viaje.*puntos por viajar sin daños/);
  const landed = control(result, content, 'continue');
  assert.equal(landed.stage, 'ROOM_SCENE');
  assert.equal(landed.position.systemId, planet.systemId);
  assert.equal(landed.fuel, 0);
  assert.equal(landed.timeUnits, 0);
  assert.equal(landed.visitedPlanets.includes(planet.id), true);
  const poorStates = [{ ...selected, fuel: 0 }];
  if (content.config.timeUnits.costs.starTravel > 0) {
    poorStates.push({ ...selected, timeUnits: content.config.timeUnits.costs.starTravel - 1 });
  }
  for (const poor of poorStates) {
    const failed = reduce(poor, { type: 'SELECT_MAP_TARGET' }, content);
    assert.equal(failed.stage, 'GALAXY_MAP');
    assert.equal(failed.timeUnits, poor.timeUnits);
    assert.equal(failed.fuel, poor.fuel);
    assert.ok(failed.travelWarning);
  }
});

test('star selection pays before an encounter and completes the jump even if resources run out', () => {
  const content = fixture({ text: 'Seguís el viaje.', effects: [
    { do: 'fuel', delta: -100 }, { do: 'timeUnits', delta: -1000 }
  ] });
  const state = startGame(content);
  const system = state.galaxy.systems.find(entry => entry.id !== state.position.systemId && entry.planets.length);
  const pending = reduce({ ...state, selectedSystemId: system.id }, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(pending.stage, 'TRAVEL_CHOICE');
  assert.equal(pending.timeUnits, state.timeUnits - content.config.timeUnits.costs.starTravel);
  assert.equal(pending.fuel, state.fuel - 1);
  assert.equal(pending.position.systemId, state.position.systemId);
  const result = control(pending, content, 'travel_choice', 'actuar');
  const arrived = control(result, content, 'continue');
  assert.equal(arrived.stage, 'PLANET_MAP');
  assert.deepEqual(arrived.position, { systemId: system.id, planetId: null, locationId: null });
  assert.equal(arrived.timeUnits, 0);
  assert.equal(arrived.fuel, 0);
  const planet = control(arrived, content, 'mapNavigation', 'select');
  const landed = control(planet, content, 'mapNavigation', 'select');
  assert.equal(landed.stage, 'ROOM_SCENE');
  assert.equal(landed.timeUnits, 0);
  assert.equal(landed.fuel, 0);
});

test('hull damage clamps and adrift shows a result before requiring pass turn', () => {
  const content = fixture({ text: 'Una roca alcanza la nave.', hullDamage: true, effects: [] });
  content.config.travel.hullDamage = { min: 30, max: 30 };
  const initial = startGame(content);
  const state = {
    ...initial,
    timeUnits: Math.max(initial.timeUnits, content.config.timeUnits.costs.starTravel),
    fuel: Math.max(initial.fuel, 1),
    ship: { ...initial.ship, engineLevel: 0 }
  };
  const { planet, next } = selectJump({ ...state, ship: { ...state.ship, hull: 10 } }, content);
  const result = control(next, content, 'travel_choice', 'actuar');
  assert.equal(result.stage, 'TRAVEL_RESULT');
  assert.match(result.lastResult, /pierde 10 de casco/);
  assert.match(result.lastResult, /a la deriva/);
  assert.equal(result.ship.hull, content.config.travel.adrift.hull);
  assert.equal(result.timeUnits, Math.max(0, next.timeUnits - content.config.travel.adrift.timeUnits));
  assert.equal(result.fuel, Math.max(0, next.fuel - content.config.travel.adrift.fuel));
  assert.equal(result.position.systemId, result.galaxy.homeSystemId);
  assert.equal(result.visitedPlanets.includes(planet.id), false);
  assert.equal(result.recoveryTurns, 0);
  assert.equal(buildScreenView(result, content).encounter.roll.roll, 1);
  assert.deepEqual(buildPadView(result, content).controls.map(entry => entry.id), ['continue']);
  const adrift = control(result, content, 'continue');
  assert.equal(adrift.stage, 'TRAVEL_ADRIFT');
  assert.match(buildPadView(adrift, content).prompt, /Tu turno ha terminado porque/);
  assert.match(buildScreenView(adrift, content).encounter.text, /Tu turno ha terminado porque/);
  assert.deepEqual(buildPadView(adrift, content).controls.map(entry => entry.id), ['pass_turn']);
  assert.equal(reduce(adrift, { type: 'SELECT_MAP_TARGET' }, content), adrift);
  const nextPlayer = control(adrift, content, 'pass_turn');
  assert.equal(nextPlayer.activePlayerId, 'player-2');
  const saved = nextPlayer.characters.find(entry => entry.id === 'player-1').gameState;
  assert.equal(saved.stage, 'GALAXY_MAP');
  assert.equal(saved.position.systemId, nextPlayer.galaxy.homeSystemId);
  assert.equal(saved.ship.hull, content.config.travel.adrift.hull);
  assert.equal(saved.recoveryTurns, 0);
});

test('shields reduce seeded travel damage and round remaining damage upwards', () => {
  const content = fixture({ text: 'Una roca alcanza la nave.', hullDamage: true, effects: [] });
  content.config.travel.hullDamage = { min: 21, max: 21 };
  for (const [level, expectedDamage] of [[0, 21], [1, 16], [2, 11]]) {
    const state = startGame(content, 'shield-test');
    const upgraded = { ...state, ship: { ...state.ship, shieldsLevel: level } };
    const result = control(selectJump(upgraded, content).next, content, 'travel_choice', 'actuar');
    assert.equal(result.ship.hull, 100 - expectedDamage);
    assert.match(result.lastResult, new RegExp(`pierde ${expectedDamage} de casco`));
  }
});

test('hull damage outside a jump also sends the player adrift without health recovery', () => {
  const content = fixture();
  const state = startGame(content);
  const result = reduce({ ...state, ship: { ...state.ship, hull: 4 } }, {
    type: 'EFFECTS', effects: [{ do: 'hull', delta: -20 }]
  }, content);
  assert.equal(result.stage, 'TRAVEL_RESULT');
  assert.equal(result.travel.type, 'adrift');
  assert.equal(result.ship.hull, content.config.travel.adrift.hull);
  assert.equal(result.health, state.health);
  assert.equal(result.recoveryTurns, 0);
});

test('adrift penalties never make remaining resources negative', () => {
  const content = fixture({ text: 'Una roca alcanza la nave.', hullDamage: true, effects: [] });
  content.config.travel.hullDamage = { min: 10, max: 10 };
  const state = startGame(content);
  const { next } = selectJump({ ...state, timeUnits: 400, fuel: 1, ship: { ...state.ship, hull: 1 } }, content);
  const result = control(next, content, 'travel_choice', 'actuar');
  assert.equal(result.fuel, 0);
  assert.equal(result.timeUnits, 0);
  assert.equal(result.ship.hull, content.config.travel.adrift.hull);
});

test('simultaneous health and hull loss shows adrift before health recovery', () => {
  const content = fixture();
  const state = startGame(content);
  const result = reduce({ ...state, health: 1, ship: { ...state.ship, hull: 1 } }, {
    type: 'EFFECTS', effects: [{ do: 'hull', delta: -10 }, { do: 'health', delta: -10 }]
  }, content);
  assert.equal(result.stage, 'TRAVEL_RESULT');
  assert.equal(result.recoveryTurns, 2);
  assert.deepEqual(buildPadView(result, content).controls.map(entry => entry.id), ['continue']);
  const adrift = control(result, content, 'continue');
  assert.deepEqual(buildPadView(adrift, content).controls.map(entry => entry.id), ['pass_turn']);
  const next = control(adrift, content, 'pass_turn');
  const saved = next.characters.find(entry => entry.id === 'player-1').gameState;
  assert.equal(saved.recoveryTurns, 2);
  assert.equal(saved.recoveryPendingStart, false);
});

test('no event and same-system travel preserve normal landing and jump counting', () => {
  const content = fixture();
  content.config.travel.eventChance = 0;
  const state = startGame(content);
  const jump = selectJump(state, content).next;
  assert.equal(jump.stage, 'ROOM_SCENE');
  assert.equal(jump.jumpCounter, 1);
  const localPlanet = state.galaxy.systems.find(system => system.id === state.position.systemId).planets[0];
  const local = reduce({
    ...state, stage: 'LOCATION_MAP', selectedPlanetId: localPlanet.id, selectedLocationId: localPlanet.locations[0].id
  }, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(local.stage, 'ROOM_SCENE');
  assert.equal(local.jumpCounter, 0);
});

test('pending encounters survive saving and version 9 saves get a jump counter', () => {
  const content = fixture({ text: 'Una roca golpea la nave.', hullDamage: true, effects: [] });
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-travel-'));
  const file = path.join(directory, 'game.json');
  try {
    const initial = startGame(content);
    const system = initial.galaxy.systems.find(entry => entry.id !== initial.position.systemId && entry.planets.length);
    const pending = reduce({ ...initial, selectedSystemId: system.id }, { type: 'SELECT_MAP_TARGET' }, content);
    writeSave(file, pending);
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.jumpCounter, 1);
    const loadedResult = control(loaded, content, 'travel_choice', 'actuar');
    assert.deepEqual(loadedResult, control(pending, content, 'travel_choice', 'actuar'));
    assert.equal(control(loadedResult, content, 'continue').position.systemId, system.id);
    const old = { ...startGame(content), schemaVersion: 9 };
    delete old.jumpCounter;
    writeSave(file, old);
    assert.equal(loadSave(file, createInitialState, content).jumpCounter, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('travel catalog validates choices, outcomes and configuration', () => {
  for (const [change, error] of [
    [copy => { copy.travelEvents[1].id = copy.travelEvents[0].id; }, /id duplicado/],
    [copy => { copy.travelEvents[0].weight = 0; }, /weight debe ser positivo/],
    [copy => { copy.travelEvents[0].choices[0].skill = 'magia'; }, /skill no es válida/],
    [copy => { copy.travelEvents[0].choices[0].failure.effects = [{ do: 'credits', delta: 'muchos' }]; }, /delta debe ser numérico/],
    [copy => { copy.travelEvents[0].choices[0].failure.effects = [{ do: 'health', minDelta: 1, maxDelta: -1 }]; }, /rango de salud entero válido/],
    [copy => { copy.travelEvents[0].choices[0].failure.hullDamage = 'sí'; }, /hullDamage debe ser booleano/],
    [copy => { const outcome = copy.travelEvents[0].choices[0].failure; delete outcome.hullDamage; outcome.effects = [{ do: 'hull', delta: -2 }]; }, /daño al casco debe usar hullDamage/],
    [copy => { copy.travelEvents[0].choices[0].failure.effects = [{ do: 'hull', delta: 2 }]; }, /no puede combinar hullDamage/],
    [copy => { copy.config.travel.eventChance = 2; }, /eventChance debe estar entre/],
    [copy => { copy.config.travel.minDistance = 0; }, /minDistance debe ser positivo/],
    [copy => { copy.config.travel.hullDamage.max = 1; }, /hullDamage debe tener un rango/],
    [copy => { copy.config.travel.adrift.hull = 0; }, /adrift.hull debe estar entre/]
  ]) {
    const copy = structuredClone(original);
    change(copy);
    assert.throws(() => validateContent(copy), error);
  }
});
