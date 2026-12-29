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

const content = structuredClone(loadContent());
content.config.ship.hull = 100;

test('effects are immutable and produce serializable state', () => {
  const state = createInitialState(content);
  const before = structuredClone(state);
  const result = applyEffects(state, [
    { do: 'hull', delta: -2 },
    { do: 'stars', delta: 3 },
    { do: 'giveItem', itemId: 'lampara_brillante' },
    { do: 'setFlag', key: 'oscuro', value: true },
    { do: 'missionProgress', key: 'fragmentos', delta: 1 }
  ], { cargoSlots: 6 });
  assert.deepEqual(state, before);
  assert.equal(result.state.ship.hull, 98);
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
  assert.equal(restored.fuel, content.config.ship.fuelMax);
  assert.equal(restored.timeUnits, 520);
});

test('ship effects clamp hull, fuel and credits using the player ship limits', () => {
  const state = {
    ...createInitialState(content),
    fuel: 3,
    ship: { hull: 30, hullMax: 80, fuelMax: 8, engineLevel: 2, credits: 5 }
  };
  const drained = applyEffects(state, [
    { do: 'hull', delta: -100 }, { do: 'fuel', delta: -100 }, { do: 'credits', delta: -100 }
  ]).state;
  assert.equal(drained.ship.hull, 0);
  assert.equal(drained.fuel, 0);
  assert.equal(drained.ship.credits, 0);
  const filled = applyEffects(state, [
    { do: 'hull', delta: 100 }, { do: 'fuel', delta: 100 }, { do: 'credits', delta: 10 }
  ]).state;
  assert.equal(filled.ship.hull, 80);
  assert.equal(filled.fuel, 8);
  assert.equal(filled.ship.credits, 15);
  assert.equal(state.ship.hull, 30);
  assert.equal(state.ship.credits, 5);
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

  for (const effect of ['hull', 'fuel', 'credits']) {
    const invalid = structuredClone(content);
    invalid.events.find(event => event.type === 'event').effects = [{ do: effect, delta: 'no' }];
    assert.throws(() => validateContent(invalid), /delta debe ser numérico/);
  }

  const invalidShip = structuredClone(content);
  invalidShip.config.ship.hull = invalidShip.config.ship.hullMax + 1;
  assert.throws(() => validateContent(invalidShip), /hull no puede superar hullMax/);
  invalidShip.config.ship.hull = 100;
  invalidShip.config.ship.fuelMax = 1;
  assert.throws(() => validateContent(invalidShip), /fuel no puede superar fuelMax/);
  delete invalidShip.config.ship.credits;
  assert.throws(() => validateContent(invalidShip), /credits/);
});

test('conditions evaluate item tags, flags, mission progress, hull and combinators', () => {
  let state = createInitialState(content);
  state = applyEffects(state, [
    { do: 'giveItem', itemId: 'lampara_brillante' },
    { do: 'setFlag', key: 'cueva_leida', value: true },
    { do: 'missionProgress', key: 'fragmentos', value: 2 },
    { do: 'hull', delta: -98 }
  ], { cargoSlots: 6 }).state;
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

test('pad view includes details for the active character', () => {
  const state = {
    ...createInitialState(content),
    stage: 'ROOM_TURN',
    characters: [{ id: 'player-1', characterId: 1 }],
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
  writeSave(file, { ...state, schemaVersion: 2 });
  const loaded = loadSave(file, createInitialState, content);
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.match(loaded.saveMessage, /versión anterior/);
  rmSync(directory, { recursive: true, force: true });
});

test('saved artifact IDs migrate without losing placements, progress, or queued encounters', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-artifacts-'));
  const file = path.join(directory, 'game.json');
  try {
    const state = {
      ...createInitialState(content),
      keyEventAssignments: [
        { id: 'artifact:engranaje_lunar', type: 'artifact', contentId: 'engranaje_lunar', locationId: 7, planetId: 8 },
        { id: 'artifact:nucleo_azul', type: 'artifact', contentId: 'nucleo_azul', locationId: 9, planetId: 10 }
      ],
      collectedArtifacts: ['engranaje_lunar'],
      resolvedKeyEvents: ['artifact:engranaje_lunar', 'clue:blue_orb_clue'],
      clueLevels: { nucleo_azul: 2 },
      interactionQueue: [{ type: 'key', keyEventId: 'artifact:nucleo_azul' }],
      characters: [{
        id: 'player-1',
        gameState: {
          interactionQueue: [{ type: 'key', keyEventId: 'artifact:nucleo_azul' }],
          resultVisual: { category: 'item', id: 'engranaje_lunar' },
          artifactScore: 10
        }
      }]
    };
    writeSave(file, state);
    const loaded = loadSave(file, createInitialState, content);
    assert.deepEqual(loaded.collectedArtifacts, ['time_cube']);
    assert.deepEqual(loaded.resolvedKeyEvents, ['artifact:time_cube', 'clue:blue_orb_clue']);
    assert.deepEqual(loaded.clueLevels, { blue_orb: 2 });
    assert.deepEqual(loaded.keyEventAssignments[0], {
      id: 'artifact:time_cube', type: 'artifact', contentId: 'time_cube', locationId: 7, planetId: 8
    });
    assert.equal(loaded.interactionQueue[0].keyEventId, 'artifact:blue_orb');
    assert.equal(loaded.characters[0].gameState.interactionQueue[0].keyEventId, 'artifact:blue_orb');
    assert.deepEqual(loaded.characters[0].gameState.resultVisual, {
      category: 'item', id: 'time_cube', image: '/img/item/time_cube.png', celebration: 'artifact'
    });
    assert.equal(loaded.characters[0].gameState.artifactScore, 10);
    writeSave(file, loaded);
    assert.deepEqual(loadSave(file, createInitialState, content), loaded);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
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
  assert.equal(loaded.activePlayerId, 'player-1');
  assert.equal(loaded.characters[0].gameState.stage, 'LOCATION_MAP');
  assert.equal(loaded.characters[0].gameState.currentLocationId, 9);
  assert.equal(loaded.characters[1].gameState.currentLocationId, 9);
  assert.equal(loaded.characters[0].gameState.fuel, 3);
  assert.deepEqual(loaded.characters[1].gameState.inventory, ['lampara_brillante']);
  assert.equal(loaded.absoluteDay, 3546);
  assert.equal(loaded.gameDay, 1);
  rmSync(directory, { recursive: true, force: true });
});

test('version 13 saves migrate active players and unfinished character selection', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v13-'));
  const file = path.join(directory, 'game.json');
  try {
    const base = createInitialState(content);
    const characters = [
      { seat: 'kid1', characterId: 1, ageTier: 'senior', gameState: { stage: 'GALAXY_MAP', fuel: 2 } },
      { seat: 'kid2', characterId: 3, ageTier: 'junior', gameState: { stage: 'GALAXY_MAP', fuel: 4 } },
      { seat: 'captain', characterId: 9, ageTier: 'adult', gameState: { stage: 'GALAXY_MAP', fuel: 5 } }
    ];
    writeSave(file, { ...base, schemaVersion: 13, stage: 'GALAXY_MAP', activePlayerSeat: 'kid2', characters });
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.activePlayerId, 'player-2');
    assert.deepEqual(loaded.characters.map(player => player.id), ['player-1', 'player-2', 'player-3']);
    assert.equal(loaded.characters[1].gameState.fuel, 4);
    assert.equal('activePlayerSeat' in loaded, false);
    assert.ok(loaded.characters.every(player => !('seat' in player) && !('ageTier' in player)));
    writeSave(file, loaded);
    assert.deepEqual(loadSave(file, createInitialState, content), loaded);

    writeSave(file, { ...base, schemaVersion: 13, stage: 'CHARACTER_SELECT', characters: characters.slice(0, 1) });
    const setup = loadSave(file, createInitialState, content);
    assert.equal(setup.activePlayerId, null);
    assert.ok(buildPadView(setup, content).controls.find(control => control.id === 'character').options.some(option => option.id === 9));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('version 14 setup saves resume character selection without a fixed player count', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v14-'));
  const file = path.join(directory, 'game.json');
  try {
    const base = createInitialState(content);
    writeSave(file, { ...base, schemaVersion: 14, stage: 'PLAYER_COUNT_SELECT', playerCount: null });
    let loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.stage, 'CHARACTER_SELECT');
    assert.equal(buildPadView(loaded, content).controls.find(control => control.id === 'confirm_characters').disabled, true);

    writeSave(file, { ...base, schemaVersion: 14, stage: 'CHARACTER_SELECT', playerCount: 6,
      characters: [{ id: 'player-1', characterId: 1 }] });
    loaded = loadSave(file, createInitialState, content);
    assert.equal('playerCount' in loaded, false);
    assert.equal(loaded.characters[0].characterId, 1);
    loaded = reduce(loaded, { type: 'CONFIRM_CHARACTERS' }, content);
    assert.equal(loaded.stage, 'MISSION_SELECT');
    writeSave(file, loaded);
    assert.deepEqual(loadSave(file, createInitialState, content), loaded);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('intro step survives saving and still offers replay and continuation', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-intro-'));
  const file = path.join(directory, 'game.json');
  try {
    const state = reduce(createInitialState(content), { type: 'START_GAME' }, content);
    writeSave(file, state);
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.stage, 'INTRO');
    assert.deepEqual(buildPadView(loaded, content).controls.map(control => control.id), ['intro', 'continue']);
    assert.equal(reduce(loaded, { type: 'CONTINUE' }, content).stage, 'CHARACTER_SELECT');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('six-player setup and turn state survive saving', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-six-players-'));
  const file = path.join(directory, 'game.json');
  try {
    let state = reduce(createInitialState(content, 'six-players'), { type: 'START_GAME' }, content);
    state = reduce(state, { type: 'CONTINUE' }, content);
    for (const character of content.characters.slice(0, 3)) {
      state = reduce(state, { type: 'SELECT_CHARACTER', characterId: character.id }, content);
    }
    writeSave(file, state);
    state = loadSave(file, createInitialState, content);
    assert.equal(state.characters.length, 3);
    for (const character of content.characters.slice(3, 6)) {
      state = reduce(state, { type: 'SELECT_CHARACTER', characterId: character.id }, content);
    }
    state = reduce(state, { type: 'CONFIRM_CHARACTERS' }, content);
    state = reduce(state, { type: 'SELECT_MISSION', missionId: content.missions[0].id }, content);
    state = reduce(state, { type: 'CONTINUE' }, content);
    for (let index = 0; index < 5; index += 1) state = reduce(state, { type: 'PASS_TURN' }, content);
    writeSave(file, state);
    state = loadSave(file, createInitialState, content);
    assert.equal(state.activePlayerId, 'player-6');
    assert.equal(reduce(state, { type: 'PASS_TURN' }, content).activePlayerId, 'player-1');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('version 4 saves gain stable key-event placements and new player stats', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v4-'));
  const file = path.join(directory, 'game.json');
  const state = {
    ...createInitialState(content, 'v4-migration'),
    schemaVersion: 4,
    stage: 'GALAXY_MAP',
    galaxy: generateGalaxy('v4-migration', content),
    characters: [
      { seat: 'kid1', characterId: 1, gameState: { stage: 'GALAXY_MAP', fuel: 2, inventory: [] } },
      { seat: 'kid2', characterId: 3 }
    ]
  };
  writeSave(file, state);
  const loaded = loadSave(file, createInitialState, content);
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(loaded.keyEventAssignments.length, content.artifacts.length + content.clues.length);
  assert.equal(loaded.characters[0].gameState.health, content.config.player.health);
  assert.equal(loaded.characters[0].gameState.ship.fuelMax, content.config.ship.fuelMax);
  assert.deepEqual(loaded.characters[1].gameState.ship, loaded.ship);
  assert.equal(loaded.characters[0].gameState.artifactScore, 0);
  rmSync(directory, { recursive: true, force: true });
});

test('version 8 ship migration preserves each player and does not reset health recovery', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'exploradores-save-v8-'));
  const file = path.join(directory, 'game.json');
  try {
    const state = createInitialState(content);
    delete state.ship;
    const oldPlayer = (hull, fuel, maxFuel, health) => ({
      hull, maxHull: 6, fuel, maxFuel, health, maxHealth: 100,
      recoveryTurns: health === 0 ? 1 : 0, recoveryPendingStart: false
    });
    writeSave(file, {
      ...state, ...oldPlayer(3, 8, 9, 75), schemaVersion: 8,
      activePlayerSeat: 'kid1',
      characters: [
        { seat: 'kid1', gameState: oldPlayer(3, 8, 9, 75) },
        { seat: 'kid2', gameState: oldPlayer(6, 2, 9, 0) },
        { seat: 'captain', gameState: { fuel: 2 } }
      ]
    });
    const loaded = loadSave(file, createInitialState, content);
    assert.deepEqual(loaded.ship, { hull: 50, hullMax: 100, fuelMax: content.config.ship.fuelMax, engineLevel: 0, hullLevel: 0, tankLevel: 0, shieldsLevel: 0, scannerLevel: 0, credits: content.config.ship.credits });
    assert.deepEqual(loaded.characters[0].gameState.ship, loaded.ship);
    assert.equal(loaded.characters[0].gameState.fuel, 8);
    assert.equal(loaded.characters[1].gameState.ship.hull, 100);
    assert.equal(loaded.characters[1].gameState.recoveryTurns, 1);
    assert.deepEqual(loaded.characters[2].gameState.ship, {
      hull: 100, hullMax: 100, fuelMax: content.config.ship.fuelMax, engineLevel: 0, hullLevel: 0, tankLevel: 0, shieldsLevel: 0, scannerLevel: 0, credits: content.config.ship.credits
    });
    assert.equal(Object.hasOwn(loaded, 'hull'), false);
    assert.equal(Object.hasOwn(loaded.characters[0].gameState, 'maxFuel'), false);
    writeSave(file, loaded);
    assert.deepEqual(loadSave(file, createInitialState, content), loaded);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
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
