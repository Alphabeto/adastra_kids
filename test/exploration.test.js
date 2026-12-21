import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadContent } from '../server/game/content.js';
import { getExplorationProgress, getVisitedLocations } from '../server/game/exploration.js';
import { reduce } from '../server/game/reducer.js';
import { loadSave, writeSave } from '../server/game/save.js';
import { createInitialState } from '../server/game/state.js';
import { buildScreenView } from '../server/game/views.js';

const content = loadContent();

function startGame() {
  let state = createInitialState(content, 'team-exploration');
  for (const action of [
    { type: 'START_GAME' },
    { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

test('location visits are shared between players, survive saves and do not duplicate on revisits', () => {
  let state = startGame();
  for (let i = 0; i < 3; i += 1) state = reduce(state, { type: 'SELECT_MAP_TARGET' }, content);
  const first = state.currentLocationId;
  assert.deepEqual(state.teamVisitedLocations, [first]);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  assert.deepEqual(buildScreenView(state, content).scene.params.exploration.locationIds, [first]);
  state = reduce(state, { type: 'SELECT_MAP_TARGET' }, content);
  assert.deepEqual(state.teamVisitedLocations, [first]);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerId, 'player-2');
  assert.deepEqual(buildScreenView(state, content).scene.params.exploration.locationIds, [first]);

  const planet = state.galaxy.planets.find(entry => entry.locations.some(location => location.id !== first));
  const second = planet.locations.find(location => location.id !== first).id;
  state = {
    ...state,
    stage: 'LOCATION_MAP',
    selectedPlanetId: planet.id,
    selectedLocationId: second
  };
  state = reduce(state, { type: 'SELECT_MAP_TARGET' }, content);
  assert.deepEqual(state.teamVisitedLocations, [first, second]);

  const directory = mkdtempSync(path.join(os.tmpdir(), 'exploration-save-'));
  try {
    const file = path.join(directory, 'game.json');
    const clue = content.clues[0];
    state = { ...state, clueLevels: { [clue.artifactId]: 1 } };
    writeSave(file, state);
    const loaded = loadSave(file, createInitialState, content);
    assert.deepEqual(loaded.teamVisitedLocations, [first, second]);
    assert.deepEqual(loaded.clueLevels, state.clueLevels);
    assert.deepEqual(buildScreenView(loaded, content).clueJournal, buildScreenView(state, content).clueJournal);
    assert.deepEqual(reduce(loaded, { type: 'RESET' }, content).teamVisitedLocations, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('planet and system completion derives from every explorable location, including across players', () => {
  const galaxy = {
    systems: [
      { id: 1, planets: [
        { id: 10, locations: [{ id: 101 }, { id: 102 }] },
        { id: 11, locations: [{ id: 103 }] },
        { id: 12, locations: [] }
      ] },
      { id: 2, planets: [{ id: 20, locations: [] }] }
    ]
  };
  const progress = locationIds => getExplorationProgress({ galaxy, teamVisitedLocations: locationIds });
  assert.deepEqual(progress([101]), { locationIds: [101], planetIds: [], systemIds: [] });
  assert.deepEqual(progress([101, 102]), { locationIds: [101, 102], planetIds: [10], systemIds: [] });
  assert.deepEqual(progress([101, 102, 103]), {
    locationIds: [101, 102, 103], planetIds: [10, 11], systemIds: [1]
  });
});

test('older saves recover known completed and last entered locations', () => {
  const old = {
    stage: 'LOCATION_MAP',
    currentLocationId: 5,
    completedLocations: [1],
    characters: [
      { gameState: { stage: 'ROOM_DEFENSE', currentLocationId: 2, completedLocations: [1, 3] } },
      { gameState: { stage: 'GALAXY_MAP', currentLocationId: null, completedLocations: [4] } }
    ]
  };
  assert.deepEqual(getVisitedLocations(old), [1, 5, 3, 2, 4]);
  assert.deepEqual(getVisitedLocations({ ...old, teamVisitedLocations: [] }), []);
});
