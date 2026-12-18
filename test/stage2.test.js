import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadContent, validateContent } from '../server/game/content.js';
import { applyEffects } from '../server/game/effects.js';
import { generateGalaxy } from '../server/game/galaxy.js';
import { evaluateCondition } from '../server/game/conditions.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { buildPadView } from '../server/game/views.js';
import { loadSave, writeSave, SAVE_SCHEMA_VERSION } from '../server/game/save.js';

const content = loadContent();

test('effects are immutable and produce serializable state', () => {
  const state = createInitialState(content);
  const before = structuredClone(state);
  const result = applyEffects(state, [
    { do: 'hull', delta: -2 },
    { do: 'stars', delta: 3 },
    { do: 'giveItem', itemId: 'lampara_brillante' },
    { do: 'setFlag', key: 'oscuro', value: true },
    { do: 'missionProgress', key: 'fragmentos', delta: 1 }
  ], { cargoSlots: 6, maxHull: 6 });
  assert.deepEqual(state, before);
  assert.equal(result.state.hull, 4);
  assert.equal(result.state.stars, 3);
  assert.deepEqual(result.state.inventory, ['lampara_brillante']);
  assert.equal(result.state.flags.oscuro, true);
  assert.equal(result.state.missionProgress.fragmentos, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(result.state)), result.state);
});

test('resource effects clamp health, fuel, TU, and individual score to valid minima', () => {
  const state = createInitialState(content);
  const result = applyEffects(state, [
    { do: 'health', delta: -200 },
    { do: 'fuel', delta: -20 },
    { do: 'timeUnits', delta: -800 },
    { do: 'score', delta: -10 }
  ]).state;
  assert.equal(result.health, 0);
  assert.equal(result.fuel, 0);
  assert.equal(result.timeUnits, 0);
  assert.equal(result.artifactScore, 0);

  const restored = applyEffects(state, [
    { do: 'health', delta: 20 },
    { do: 'fuel', delta: 20 },
    { do: 'timeUnits', delta: 20 }
  ]).state;
  assert.equal(restored.health, content.config.player.maxHealth);
  assert.equal(restored.fuel, content.config.ship.maxFuel);
  assert.equal(restored.timeUnits, 520);
});

test('health ranges include both bounds and clamp actual healing to 100', () => {
  const state = { ...createInitialState(content), health: 50 };
  for (const [effect, expectedBounds] of [
    [{ do: 'health', minDelta: -30, maxDelta: -10 }, [-30, -9]],
    [{ do: 'health', minDelta: 10, maxDelta: 30 }, [10, 31]]
  ]) {
    for (const chooseMaximum of [false, true]) {
      const result = applyEffects(state, [effect], {
        randomInt: (min, max) => {
          assert.deepEqual([min, max], expectedBounds);
          return chooseMaximum ? max - 1 : min;
        }
      });
      assert.equal(result.state.health, 50 + (chooseMaximum ? effect.maxDelta : effect.minDelta));
    }
  }
  const healed = applyEffects({ ...state, health: 95 }, [{ do: 'health', minDelta: 10, maxDelta: 30 }]);
  assert.equal(healed.state.health, 100);
  assert.equal(healed.fx[0].delta, 5);
  const fullHealth = applyEffects({ ...state, health: 80, maxHealth: 80 }, [
    { do: 'health', delta: 10 },
    { do: 'health', delta: -10 }
  ]);
  assert.deepEqual(fullHealth.fx, [
    { type: 'health_changed', delta: 0, healingAtFullHealth: true },
    { type: 'health_changed', delta: -10 }
  ]);
  assert.throws(() => applyEffects(state, [{ do: 'health', minDelta: 30, maxDelta: 10 }]), /rango de salud/);
  assert.throws(() => applyEffects(state, [{ do: 'health', minDelta: 10 }]), /rango de salud/);
  assert.throws(() => applyEffects(state, [{ do: 'health', delta: 1, minDelta: 10, maxDelta: 30 }]), /rango de salud/);
});

test('invalid effects and conditions throw clear validation errors', () => {
  assert.throws(() => applyEffects(createInitialState(content), [{ do: 'inventar' }]), /Efecto desconocido "inventar"/);
  assert.throws(() => evaluateCondition(createInitialState(content), { inventar: true }), /Condición desconocida "inventar"/);

  const bad = JSON.parse(JSON.stringify(content));
  bad.items[0].effects = [{ do: 'inventar' }];
  assert.throws(() => validateContent(bad), /Efecto desconocido "inventar"/);

  const badCondition = JSON.parse(JSON.stringify(content));
  badCondition.adastra_bodies[0].hotspots = [{ visibleIf: { inventar: true } }];
  assert.throws(() => validateContent(badCondition), /Condición desconocida "inventar"/);
});

test('conditions evaluate item tags, flags, mission progress, hull and combinators', () => {
  let state = createInitialState(content);
  state = applyEffects(state, [
    { do: 'giveItem', itemId: 'lampara_brillante' },
    { do: 'setFlag', key: 'cueva_leida', value: true },
    { do: 'missionProgress', key: 'fragmentos', value: 2 },
    { do: 'hull', delta: -4 }
  ], { cargoSlots: 6, maxHull: 6 }).state;
  assert.equal(evaluateCondition(state, { hasTag: 'light' }, { content }), true);
  assert.equal(evaluateCondition(state, { flag: 'cueva_leida' }, { content }), true);
  assert.equal(evaluateCondition(state, { missionProgressAtLeast: 2, key: 'fragmentos' }, { content }), true);
  assert.equal(evaluateCondition(state, { hullAtMost: 3 }, { content }), true);
  assert.equal(evaluateCondition(state, { all: [{ hasTag: 'light' }, { not: { flag: 'ausente' } }] }, { content }), true);
});

test('inventory is limited to cargo slots and full pickup creates a drop interaction', () => {
  let state = { ...createInitialState(content), inventory: [
    'escudo_burbuja', 'iman', 'rayo_cosquillas', 'paraguas_espacial', 'celda_combustible', 'llave_cristal'
  ] };
  const before = structuredClone(state);
  const result = applyEffects(state, [{ do: 'giveItem', itemId: 'lampara_brillante' }], { cargoSlots: 6 });
  assert.deepEqual(state, before);
  assert.deepEqual(result.state.inventory, before.inventory);
  assert.equal(result.state.interaction.type, 'drop_item');
  assert.equal(result.state.interaction.itemId, 'lampara_brillante');

  state = reduce(result.state, { type: 'DROP_ITEM', itemId: 'iman' }, content);
  assert.equal(state.interaction, null);
  assert.equal(state.inventory.includes('iman'), false);
  assert.equal(state.inventory.includes('lampara_brillante'), true);
  assert.equal(state.inventory.length, 6);
});

test('character selection stores senior, junior and adult age tiers', () => {
  let state = createInitialState(content);
  state = reduce(state, { type: 'START_GAME' }, content);
  state = reduce(state, { type: 'SELECT_CHARACTER', characterId: 1 }, content);
  state = reduce(state, { type: 'SELECT_CHARACTER', characterId: 3 }, content);
  state = reduce(state, { type: 'SELECT_CHARACTER', characterId: 9 }, content);
  assert.deepEqual(state.characters.map(player => player.ageTier), ['senior', 'junior', 'adult']);
});

test('pad view includes details for the active character', () => {
  const state = {
    ...createInitialState(content),
    stage: 'ROOM_TURN',
        characters: [{ seat: 'kid1', characterId: 1 }],
    roomIndex: 0,
    turnIndex: 0
  };
  const view = buildPadView(state, content);

  assert.equal(view.character.name, 'Aldebaran');
  assert.equal(view.character.image, '/img/character/aldebaran.jpg');
  assert.equal(view.character.className, 'Piloto');
  assert.equal(view.character.ability, 'Vuelo preciso');
});

test('items include tags uses consumable and the two key items', () => {
  const lamp = content.items.find(item => item.id === 'lampara_brillante');
  assert.ok(lamp.tags.includes('light'));
  assert.equal(lamp.uses, null);
  assert.equal(lamp.consumable, false);
  assert.ok(content.items.find(item => item.id === 'llave_cristal').tags.includes('key'));
  assert.ok(content.items.find(item => item.id === 'tarjeta_acceso').tags.includes('key'));
});

test('save with another schema version starts a new game with Spanish notice', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-'));
  const file = path.join(directory, 'game.json');
  const state = createInitialState(content);
  writeSave(file, { ...state, schemaVersion: SAVE_SCHEMA_VERSION - 6 });
  const loaded = loadSave(file, createInitialState, content);
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.match(loaded.saveMessage, /versión anterior/);
  rmSync(directory, { recursive: true, force: true });
});

test('version 3 saves migrate the shared travel and ship state to each player', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-migration-'));
  const file = path.join(directory, 'game.json');
  const state = {
    ...createInitialState(content),
    schemaVersion: 3,
    stage: 'LOCATION_MAP',
    selectedSystemId: 12,
    currentSystemId: 12,
    selectedPlanetId: 4,
    selectedLocationId: 9,
    currentPlanetId: 4,
    currentLocationId: 9,
    fuel: 3,
    visitedPlanets: [4],
    inventory: ['lampara_brillante'],
    characters: [
      { seat: 'kid1', characterId: 1 },
      { seat: 'kid2', characterId: 2 }
    ]
  };
  writeSave(file, state);
  const loaded = loadSave(file, createInitialState, content);
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(loaded.activePlayerSeat, 'kid1');
  assert.equal(loaded.characters[0].gameState.stage, 'LOCATION_MAP');
  assert.equal(loaded.characters[0].gameState.currentLocationId, 9);
  assert.equal(loaded.characters[1].gameState.currentLocationId, 9);
  assert.equal(loaded.characters[0].gameState.fuel, 3);
  assert.deepEqual(loaded.characters[1].gameState.inventory, ['lampara_brillante']);
  assert.equal(loaded.absoluteDay, 3546);
  assert.equal(loaded.gameDay, 1);
  rmSync(directory, { recursive: true, force: true });
});

test('version 4 saves gain stable key-event placements and new player stats', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v4-'));
  const file = path.join(directory, 'game.json');
  const state = {
    ...createInitialState(content, 'v4-migration'),
    schemaVersion: 4,
    stage: 'GALAXY_MAP',
    galaxy: generateGalaxy('v4-migration', content),
    characters: [{
      seat: 'kid1',
      characterId: 1,
      gameState: { stage: 'GALAXY_MAP', fuel: 2, inventory: [] }
    }]
  };
  writeSave(file, state);
  const loaded = loadSave(file, createInitialState, content);
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(loaded.keyEventAssignments.length, content.artifacts.length + content.clues.length);
  assert.equal(loaded.characters[0].gameState.health, content.config.player.health);
  assert.equal(loaded.characters[0].gameState.maxFuel, content.config.ship.maxFuel);
  assert.equal(loaded.characters[0].gameState.artifactScore, 0);
  rmSync(directory, { recursive: true, force: true });
});

test('version 6 health is scaled per player and a zero-health player enters recovery', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v6-'));
  const file = path.join(directory, 'game.json');
  try {
    const galaxy = generateGalaxy('v6-migration', content);
    const state = {
      ...createInitialState(content),
      schemaVersion: 6,
      galaxy,
      health: 2,
      maxHealth: 4,
      characters: [
        { seat: 'kid1', gameState: { stage: 'GALAXY_MAP', health: 2, maxHealth: 4 } },
        { seat: 'kid2', gameState: { stage: 'ROOM_RESULT', health: 0, maxHealth: 4 } }
      ]
    };
    writeSave(file, state);
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.health, 50);
    assert.equal(loaded.maxHealth, 100);
    assert.equal(loaded.characters[0].gameState.health, 50);
    assert.equal(loaded.characters[1].gameState.health, 0);
    assert.equal(loaded.characters[1].gameState.recoveryTurns, 2);
    assert.equal(loaded.characters[1].gameState.selectedSystemId, galaxy.homeSystemId);
    assert.equal('galaxy' in loaded.characters[1].gameState, false);

    writeSave(file, loaded);
    const reloaded = loadSave(file, createInitialState, content);
    assert.equal(reloaded.characters[1].gameState.recoveryTurns, 2);
    assert.equal(reloaded.characters[1].gameState.recoveryPendingStart, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('version 7 saves migrate without the removed mission length setting', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v7-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, {
      ...createInitialState(content),
      schemaVersion: 7,
      length: 'legacy'
    });
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.equal(Object.hasOwn(loaded, 'length'), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
