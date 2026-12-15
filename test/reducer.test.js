import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';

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
  assert.equal(buildScreenView(state, content).scene.name, 'space_nav');
  const firstPlanet = state.galaxy.planets.find(planet => !planet.decorative);
  state = reduce(state, { type: 'SELECT_PLANET', planetId: firstPlanet.id }, content);
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.selectedPlanetId, firstPlanet.id);
  assert.equal(buildScreenView(state, content).scene.params.selectedPlanetId, firstPlanet.id);
  state = reduce(state, { type: 'TRAVEL' }, content);
  assert.equal(state.fuel, 5);
  assert.equal(state.travel.toId, firstPlanet.id);
  const roomView = buildScreenView(state, content);
  assert.equal(roomView.scene.params.travel.toId, firstPlanet.id);
  assert.match(roomView.narration, new RegExp(firstPlanet.name));
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'ROOM_ACTION', skill: 'ingenio' }, content);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.stage, 'ROOM_TURN');
  assert.equal(state.turnIndex, 1);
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
      if (state.stage === 'ROOM_SCENE') state = reduce(state, { type: 'CONTINUE' }, content);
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
