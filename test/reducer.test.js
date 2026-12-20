import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { getPlanetLocations } from '../server/game/locations.js';

const content = loadContent();

test('starting opens character selection and requires at least one player', () => {
  let state = createInitialState(content);
  state = reduce(state, { type: 'START_GAME' }, content);
  assert.equal(state.stage, 'CHARACTER_SELECT');
  assert.equal(buildPadView(state, content).controls.find(control => control.id === 'confirm_characters').disabled, true);
  assert.equal(reduce(state, { type: 'CONFIRM_CHARACTERS' }, content), state);
  assert.equal(resolvePadAction(state, content, {
    type: 'control', payload: { controlId: 'confirm_characters', value: true }
  }), null);
});

test('one to six equal players select distinct characters and take turns', () => {
  const captain = content.characters.find(character => character.class === 'capitan');
  const choices = [captain, ...content.characters.filter(character => character.id !== captain.id).slice(0, 5)];
  for (let count = 1; count <= 6; count += 1) {
    let state = reduce(createInitialState(content, `players-${count}`), { type: 'START_GAME' }, content);
    for (let index = 0; index < count; index += 1) {
      const options = buildPadView(state, content).controls.find(control => control.id === 'character').options;
      assert.deepEqual(options.map(option => option.id),
        content.characters.filter(character => !choices.slice(0, index).some(chosen => chosen.id === character.id)).map(character => character.id));
      assert.match(buildScreenView(state, content).narration, new RegExp(`${index}/6`));
      if (index) {
        assert.equal(reduce(state, { type: 'SELECT_CHARACTER', characterId: choices[0].id }, content), state);
        assert.equal(resolvePadAction(state, content, {
          type: 'control', payload: { controlId: 'character', value: choices[0].id }
        }), null);
      }
      state = reduce(state, { type: 'SELECT_CHARACTER', characterId: choices[index].id }, content);
    }
    assert.equal(state.stage, 'CHARACTER_SELECT');
    assert.equal(buildPadView(state, content).controls.find(control => control.id === 'confirm_characters').disabled, false);
    if (count === 6) {
      assert.equal(buildPadView(state, content).controls.some(control => control.id === 'character'), false);
      const extra = content.characters.find(character => !choices.some(chosen => chosen.id === character.id));
      assert.equal(reduce(state, { type: 'SELECT_CHARACTER', characterId: extra.id }, content), state);
    }
    const action = resolvePadAction(state, content, {
      type: 'control', payload: { controlId: 'confirm_characters', value: true }
    });
    state = reduce(state, action, content);
    assert.equal(state.stage, 'MISSION_SELECT');
    assert.deepEqual(state.characters.map(player => player.characterId), choices.slice(0, count).map(character => character.id));
    state = reduce(state, { type: 'SELECT_MISSION', missionId: content.missions[0].id }, content);
    state = reduce(state, { type: 'CONTINUE' }, content);
    for (let index = 0; index < count * 2; index += 1) {
      assert.equal(state.activePlayerId, `player-${index % count + 1}`);
      state = reduce(state, { type: 'PASS_TURN' }, content);
    }
  }
});

function startMap(seed = 'test-map-seed') {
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

function passTurn(state) {
  const control = buildPadView(state, content).controls.find(entry => ['pass', 'pass_turn'].includes(entry.id));
  if (!control) throw new Error(`No pass-turn control for ${state.activePlayerId} in ${state.stage}.`);
  const action = resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId: control.id, value: true }
  });
  return action ? reduce(state, action, content) : state;
}

function completeCurrentPlanet(state) {
  const playerSeat = state.activePlayerId;
  const locations = state.galaxy.planets.find(entry => entry.id === state.currentPlanetId).locations;
  for (let index = 0; index < locations.length; index += 1) {
    let turns = 0;
    while (state.activePlayerId !== playerSeat && turns < state.characters.length * 2) {
      turns += 1;
      state = passTurn(state);
    }
    if (state.activePlayerId !== playerSeat
      || state.characters.find(player => player.id === playerSeat)?.gameState?.stage === 'ENDING') break;
    if (state.stage === 'LOCATION_MAP') state = selectMapTarget({ ...state, timeUnits: 1000 });
    state = { ...state, timeUnits: 1000 };
    let safety = 0;
    while (state.activePlayerId === playerSeat && safety < 20) {
      safety += 1;
      state = { ...state, health: state.maxHealth };
      if (state.stage === 'ROOM_SCENE') {
        state = reduce(state, { type: 'FINISH_SITE' }, content);
      } else if (state.stage === 'ROOM_DIALOGUE' || state.stage === 'ROOM_RESULT') {
        state = reduce(state, { type: 'CONTINUE' }, content);
      } else if (state.stage === 'ROOM_RIDDLE') {
        const puzzle = content.puzzles.find(entry => entry.id === state.interaction.puzzleId);
        state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content);
      } else if (state.stage === 'ROOM_DEFENSE') {
        state = reduce(state, { type: 'RESOLVE_DEFENSE', skill: 'agilidad' }, content);
      } else {
        break;
      }
    }
    if (state.activePlayerId === playerSeat) state = reduce(state, { type: 'PASS_TURN' }, content);
  }
  return state;
}

test('pad navigates systems, planets, and source locations without showing their names', () => {
  let state = startMap();
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.galaxy.systems.length, 10);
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
  assert.equal(buildScreenView(state, content).location.name, selectedLocation.name);
});

test('leave location returns to its selected planet on the location map', () => {
  let state = startMap('leave-location-seed');
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  assert.equal(state.stage, 'ROOM_SCENE');

  const leaveButton = buildPadView(state, content).controls.find(control => control.id === 'leave_location');
  assert.equal(leaveButton.label, 'Salir al mapa');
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

test('players can navigate to and revisit a previously visited planet', () => {
  let state = startMap('planet-revisit');
  const system = state.galaxy.systems.find(entry => entry.planets.length > 0);
  const planet = system.planets[0];
  state = {
    ...state,
    stage: 'PLANET_MAP',
    selectedSystemId: system.id,
    currentSystemId: system.id,
    selectedPlanetId: planet.id,
    visitedPlanets: [planet.id],
    selectedLocationId: planet.locations[0].id,
    fuel: 0,
    completedLocations: [planet.locations[0].id],
    currentPlanetId: null,
    currentLocationId: null
  };

  const dpad = buildPadView(state, content).controls.find(control => control.type === 'dpad');
  assert.equal(dpad.disabled.zoomIn, false);
  assert.equal(dpad.disabled.select, false);
  assert.deepEqual(buildPadView(state, content).resources, {
    timeUnits: 500,
    maxTimeUnits: 1000,
    fuel: 0,
    maxFuel: 6,
    hull: 100,
    hullMax: 100,
    credits: 0,
    engineLevel: 0,
    engineMaxLevel: 3,
    shipImage: content.config.ship.image,
    stars: 0,
    items: 0,
    health: 100,
    maxHealth: 100,
    artifactScore: 0,
    artifactsFound: 0,
    artifactsTotal: 5
  });

  state = changeMapLevel(state, 'zoomIn');
  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(state.selectedPlanetId, planet.id);
  state = selectMapTarget(state);

  assert.equal(state.stage, 'ROOM_SCENE');
  assert.equal(state.currentPlanetId, planet.id);
  assert.equal(state.fuel, 0);
  assert.deepEqual(state.visitedPlanets, [planet.id]);
  assert.deepEqual(state.completedLocations, [planet.locations[0].id]);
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

test('galaxy arrows navigate groups before moving to the next group', () => {
  let state = startMap('direction-cycle-seed');
  const systems = [
    { id: 1, name: 'Alpha Cygni', position: { x: 0, y: 0 } },
    { id: 2, name: 'Alpha Andromedae', position: { x: 1, y: 1 } },
    { id: 3, name: 'Beta Cygni', position: { x: 2, y: 2 } }
  ];
  state = { ...state, galaxy: { ...state.galaxy, systems }, selectedSystemId: 1, mapNavigation: null };
  state = reduce(state, { type: 'NAVIGATE_MAP', direction: 'right' }, content);
  assert.equal(state.selectedSystemId, 3);
  state = reduce(state, { type: 'NAVIGATE_MAP', direction: 'right' }, content);
  assert.equal(state.selectedSystemId, 2);
  state = reduce(state, { type: 'NAVIGATE_MAP', direction: 'left' }, content);
  assert.equal(state.selectedSystemId, 3);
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

test('location progress is tracked independently for each player', () => {
  const firstSystemMap = startMap('repeatable-seed');
  const secondSystemMap = startMap('repeatable-seed');
  assert.deepEqual(firstSystemMap.galaxy, secondSystemMap.galaxy);
  const firstSystem = firstSystemMap.galaxy.systems[0];
  let state = selectMapTarget(firstSystemMap);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  assert.equal(state.stage, 'ROOM_SCENE');

  state = completeCurrentPlanet(state);
  const firstPlayer = state.characters.find(player => player.id === 'player-1').gameState;
  assert.equal(firstPlayer.stage, 'GALAXY_MAP');
  assert.equal(firstPlayer.visitedPlanets.length, 1);
  assert.equal(firstPlayer.currentPlanetId, null);
  assert.equal(firstPlayer.selectedSystemId, firstSystem.id);
  assert.equal(state.activePlayerId, 'player-2');
  assert.deepEqual(
    new Set(firstPlayer.completedLocations),
    new Set(firstSystem.planets[0].locations.map(location => location.id))
  );
});

test('a player can keep exploring the current planet after fuel is exhausted', () => {
  let state = startMap('fuel-seed');
  state = { ...state, fuel: 0 };
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  assert.equal(state.fuel, 0);
  state = reduce(state, { type: 'FINISH_SITE' }, content);
  assert.equal(state.stage, 'LOCATION_MAP');
  state = selectMapTarget({ ...state, timeUnits: 1000 });
  assert.equal(state.stage, 'ROOM_SCENE');
  assert.equal(state.fuel, 0);
});

test('players keep independent map, ship, and inventory state while mission progress is shared', () => {
  let state = startMap('independent-player-seed');
  const firstSystemId = state.selectedSystemId;
  state = reduce(state, { type: 'NAVIGATE_MAP', direction: 'right' }, content);
  const firstPlayerSystemId = state.selectedSystemId;
  assert.notEqual(firstPlayerSystemId, firstSystemId);
  state = reduce(state, { type: 'DEBUG_ADD_ITEM', itemId: 'lampara_brillante' }, content);
  state = { ...state, ship: { ...state.ship, engineLevel: 2, hullMax: 120, fuelMax: 8 } };
  state = reduce(state, {
    type: 'EFFECTS',
    effects: [
      { do: 'fuel', delta: -2 },
      { do: 'hull', delta: -30 },
      { do: 'credits', delta: 7 },
      { do: 'stars', delta: 8 },
      { do: 'missionProgress', key: 'fragmentos', value: 1 }
    ]
  }, content);
  state = { ...state, timeUnits: 237 };
  assert.equal(buildPadView(state, content).resources.timeUnits, 237);
  state = passTurn(state);

  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.selectedSystemId, firstSystemId);
  assert.equal(state.fuel, content.config.ship.fuel);
  assert.deepEqual(state.ship, { hull: 100, hullMax: 100, fuelMax: 6, engineLevel: 0, hullLevel: 0, tankLevel: 0, shieldsLevel: 0, scannerLevel: 0, credits: 0 });
  assert.deepEqual(state.inventory, []);
  assert.equal(state.missionProgress.fragmentos, 1);
  assert.equal(buildPadView(state, content).character.name, 'Leia');
  assert.equal(buildPadView(state, content).controls.some(control => control.id === 'pass_turn'), true);
  assert.deepEqual(buildPadView(state, content).resources, {
    timeUnits: 500,
    maxTimeUnits: 1000,
    fuel: content.config.ship.fuel,
    maxFuel: 6,
    hull: 100,
    hullMax: 100,
    credits: 0,
    engineLevel: 0,
    engineMaxLevel: 3,
    shipImage: content.config.ship.image,
    stars: 0,
    items: 0,
    health: 100,
    maxHealth: 100,
    artifactScore: 0,
    artifactsFound: 0,
    artifactsTotal: 5
  });
  const secondPlayerScreen = buildScreenView(state, content);
  assert.equal(secondPlayerScreen.status.fuel, 6);
  assert.equal(secondPlayerScreen.status.fuelMax, 6);
  assert.equal(secondPlayerScreen.status.hull, 100);
  assert.equal(secondPlayerScreen.status.hullMax, 100);
  assert.equal(secondPlayerScreen.status.credits, 0);
  assert.equal(Object.hasOwn(secondPlayerScreen.status, 'stars'), false);
  assert.equal(Object.hasOwn(secondPlayerScreen.status, 'cargo'), false);
  assert.equal(secondPlayerScreen.status.timeUnits, 500);
  assert.equal(secondPlayerScreen.status.maxTimeUnits, content.config.timeUnits.max);
  assert.equal(secondPlayerScreen.activePlayer.image, content.characters.find(character => character.name === 'Leia').image);
  assert.equal(Object.hasOwn(secondPlayerScreen.time, 'timeUnits'), false);

  state = passTurn(state);
  state = passTurn(state);
  assert.equal(state.activePlayerId, 'player-1');
  assert.equal(state.selectedSystemId, firstPlayerSystemId);
  assert.equal(state.fuel, content.config.ship.fuel - 2);
  assert.deepEqual(state.ship, { hull: 70, hullMax: 120, fuelMax: 8, engineLevel: 2, hullLevel: 0, tankLevel: 0, shieldsLevel: 0, scannerLevel: 0, credits: 7 });
  assert.equal(state.stars, 8);
  assert.deepEqual(state.inventory, ['lampara_brillante']);
  assert.deepEqual(buildPadView(state, content).resources, {
    timeUnits: 737,
    maxTimeUnits: 1000,
    fuel: content.config.ship.fuel - 2,
    maxFuel: 8,
    hull: 70,
    hullMax: 120,
    credits: 7,
    engineLevel: 2,
    engineMaxLevel: 3,
    shipImage: content.config.ship.image,
    stars: 8,
    items: 1,
    health: 100,
    maxHealth: 100,
    artifactScore: 0,
    artifactsFound: 0,
    artifactsTotal: 5
  });
  assert.equal(state.absoluteDay, 3561);
  assert.equal(state.gameDay, 16);
  const firstPlayerScreen = buildScreenView(state, content);
  assert.equal(firstPlayerScreen.scene.params.selectedSystemId, firstPlayerSystemId);
  assert.equal(firstPlayerScreen.status.hull, 70);
  assert.equal(firstPlayerScreen.status.hullMax, 120);
  assert.equal(firstPlayerScreen.status.fuel, 4);
  assert.equal(firstPlayerScreen.status.fuelMax, 8);
  assert.equal(firstPlayerScreen.status.credits, 7);
});

test('turn changes restore a player location scene and refresh shared pad controls', () => {
  let state = startMap('location-turn-restore');
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  state = selectMapTarget(state);
  const playerPlanetId = state.currentPlanetId;
  const playerLocationId = state.currentLocationId;
  assert.equal(state.stage, 'ROOM_SCENE');

  state = passTurn(state);
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(buildScreenView(state, content).scene.params.navigationLevel, 'system');
  assert.equal(buildPadView(state, content).controls.some(control => control.id === 'mapNavigation'), true);

  state = passTurn(state);
  state = passTurn(state);
  assert.equal(state.activePlayerId, 'player-1');
  assert.equal(state.stage, 'ROOM_SCENE');
  assert.equal(state.currentPlanetId, playerPlanetId);
  assert.equal(state.currentLocationId, playerLocationId);
  assert.equal(buildScreenView(state, content).scene.name, 'none');
  assert.equal(buildScreenView(state, content).location.id, playerLocationId);
  assert.equal(buildPadView(state, content).controls.some(control => control.id === 'leave_location'), true);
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
