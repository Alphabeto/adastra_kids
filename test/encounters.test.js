import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { assignKeyEvents } from '../server/game/encounters.js';
import { reduce } from '../server/game/reducer.js';
import { createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';

const content = loadContent();

function startGame(seed = 'encounter-seed') {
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

function control(state, controlId, value = true) {
  const action = resolvePadAction(state, content, {
    type: 'control',
    payload: { controlId, value }
  });
  assert.ok(action, `Expected valid control ${controlId}:${value}.`);
  return reduce(state, action, content);
}

function locateEvent(state, keyEvent) {
  const planet = state.galaxy.planets.find(entry => entry.id === keyEvent.planetId);
  return {
    ...state,
    stage: 'LOCATION_MAP',
    selectedSystemId: planet.systemId,
    currentSystemId: planet.systemId,
    selectedPlanetId: planet.id,
    selectedLocationId: keyEvent.locationId,
    currentPlanetId: null,
    currentLocationId: null,
    timeUnits: 1000
  };
}

test('clues are chained: first near home, each next clue shares the previous artifact system', () => {
  for (let index = 0; index < 25; index += 1) {
    const seed = `chain-${index}`;
    const state = startGame(seed);
    const { galaxy, keyEventAssignments: placements } = state;
    const systemOf = placement => galaxy.planets.find(entry => entry.id === placement.planetId).systemId;
    const clues = [...content.clues].sort((first, second) => first.order - second.order);
    const clueAt = clue => placements.find(entry => entry.id === `clue:${clue.id}`);
    const artifactAt = clue => placements.find(entry => entry.id === `artifact:${clue.artifactId}`);

    const near = galaxy.systems
      .slice(0, 1 + content.config.keyEvents.firstClueMaxSystemDistance)
      .map(system => system.id);
    assert.ok(near.includes(systemOf(clueAt(clues[0]))), seed);
    clues.slice(1).forEach((clue, position) => {
      assert.equal(systemOf(clueAt(clue)), systemOf(artifactAt(clues[position])), seed);
    });
    assert.equal(new Set(clues.map(clue => systemOf(artifactAt(clue)))).size, clues.length, seed);
    assert.equal(new Set(placements.map(entry => entry.locationId)).size, placements.length, seed);
  }
});

test('screen view marks found artifacts at every level and clue hints only for planets and locations', () => {
  let state = startGame('markers');
  const [first, second] = state.keyEventAssignments.filter(entry => entry.type === 'artifact');
  const planetOf = placement => state.galaxy.planets.find(entry => entry.id === placement.planetId);
  const markers = current => buildScreenView(current, content).scene.params.artifactMarkers;
  state = { ...state, stage: 'GALAXY_MAP' };
  assert.deepEqual(markers(state).found.locationIds, []);

  const clue = content.clues.find(entry => entry.artifactId === second.contentId);
  state = { ...state, revealedClues: [clue.id] };
  assert.deepEqual(markers(state).hinted.locationIds, [second.locationId]);
  assert.deepEqual(markers(state).hinted.planetIds, [second.planetId]);
  assert.equal('systemIds' in markers(state).hinted, false);

  state = {
    ...state,
    collectedArtifacts: [second.contentId],
    resolvedKeyEvents: [second.id]
  };
  assert.deepEqual(markers(state).hinted.locationIds, []);
  assert.deepEqual(markers(state).found, {
    systemIds: [planetOf(second).systemId],
    planetIds: [second.planetId],
    locationIds: [second.locationId]
  });
  assert.notEqual(first.locationId, second.locationId);
});

test('finding an artifact announces that the next clue is in the same system', () => {
  let state = startGame('chain-hint');
  const firstClue = [...content.clues].sort((a, b) => a.order - b.order)[0];
  const placement = state.keyEventAssignments.find(entry => entry.id === `artifact:${firstClue.artifactId}`);
  state = reduce(locateEvent(state, placement), { type: 'SELECT_MAP_TARGET' }, content);
  state = control(state, 'continue');
  assert.match(state.lastResult, new RegExp(content.config.keyEvents.chainHint));
});

test('key artifact and clue placements are seeded, unique, and fixed per game', () => {
  const first = startGame('fixed-events');
  const second = startGame('fixed-events');
  assert.deepEqual(first.keyEventAssignments, second.keyEventAssignments);
  assert.equal(first.keyEventAssignments.length, content.artifacts.length + content.clues.length);
  assert.equal(new Set(first.keyEventAssignments.map(entry => entry.locationId)).size, first.keyEventAssignments.length);
  assert.deepEqual(first.keyEventAssignments, assignKeyEvents('fixed-events', first.galaxy, content));
  assert.equal(first.keyEventAssignments.filter(entry => entry.type === 'artifact').length, 5);
});

test('artifacts are shared, scored once for their finder, and visible in both views', () => {
  let state = startGame('shared-artifact');
  const keyEvent = state.keyEventAssignments.find(entry => entry.type === 'artifact');
  const artifact = content.artifacts.find(entry => entry.id === keyEvent.contentId);
  state = reduce(locateEvent(state, keyEvent), { type: 'SELECT_MAP_TARGET' }, content);
  state = control(state, 'continue');

  assert.equal(state.stage, 'ROOM_RESULT');
  assert.deepEqual(state.collectedArtifacts, [artifact.id]);
  assert.equal(state.artifactScore, artifact.score);
  assert.equal(state.characters.find(player => player.seat === 'kid1').gameState.artifactScore, artifact.score);
  assert.equal(buildPadView(state, content).resources.artifactsFound, 1);
  assert.equal(buildPadView(state, content).resources.artifactScore, artifact.score);
  assert.equal(buildScreenView(state, content).missionProgress.artifactsFound, 1);

  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerSeat, 'kid2');
  assert.equal(state.characters.find(player => player.seat === 'kid2').gameState.artifactScore, 0);
  state = reduce(locateEvent(state, keyEvent), { type: 'SELECT_MAP_TARGET' }, content);
  assert.ok(state.interactionQueue.every(entry => entry.keyEventId !== keyEvent.id));
  assert.deepEqual(state.collectedArtifacts, [artifact.id]);
});

test('fixed riddle clues reveal their assigned artifact location only when solved', () => {
  let state = startGame('fixed-clue');
  const keyEvent = state.keyEventAssignments.find(entry => (
    entry.type === 'clue'
    && content.clues.find(clue => clue.id === entry.contentId)?.riddleId
  ));
  const clue = content.clues.find(entry => entry.id === keyEvent.contentId);
  const artifactPlacement = state.keyEventAssignments.find(entry => (
    entry.type === 'artifact' && entry.contentId === clue.artifactId
  ));
  state = reduce(locateEvent(state, keyEvent), { type: 'SELECT_MAP_TARGET' }, content);
  state = control(state, 'continue');
  assert.equal(state.stage, 'ROOM_RIDDLE');
  assert.equal(buildPadView(state, content).controls[0].id, 'riddle_answer');

  const puzzle = content.puzzles.find(entry => entry.id === clue.riddleId);
  const wrongAnswer = puzzle.data.choices.find(answer => answer !== puzzle.data.answer);
  state = control(state, 'riddle_answer', wrongAnswer);
  assert.equal(state.stage, 'ROOM_RIDDLE');
  assert.deepEqual(state.revealedClues, []);

  state = control(state, 'riddle_answer', puzzle.data.answer);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.deepEqual(state.revealedClues, [clue.id]);
  const location = state.galaxy.planets.find(entry => entry.id === artifactPlacement.planetId)
    .locations.find(entry => entry.id === artifactPlacement.locationId);
  assert.match(state.lastResult, new RegExp(location.name));
  assert.ok(state.resolvedKeyEvents.includes(keyEvent.id));
});

test('enemy defense is validated on the server and returns a display-only dial result', () => {
  let state = startGame('defense-seed');
  const locationId = state.galaxy.planets[0].locations[0].id;
  state = {
    ...state,
    stage: 'ROOM_SCENE',
    currentPlanetId: state.galaxy.planets[0].id,
    currentLocationId: locationId,
    selectedPlanetId: state.galaxy.planets[0].id,
    selectedLocationId: locationId,
    interactionQueue: [{ type: 'random', eventId: 'zorak_aparece' }]
  };
  state = control(state, 'continue');
  assert.equal(state.stage, 'ROOM_DEFENSE');
  const defenseControl = buildPadView(state, content).controls[0];
  assert.equal(defenseControl.id, 'defense');

  const skill = 'agilidad';
  state = control(state, 'defense', skill);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.equal(state.lastRoll.modifier, 1);
  assert.equal(state.lastRoll.total, state.lastRoll.roll + state.lastRoll.modifier);
  assert.ok(state.lastRoll.roll >= 1 && state.lastRoll.roll <= content.config.encounters.diceSides);
  assert.deepEqual(buildScreenView(state, content).encounter.roll, state.lastRoll);
  assert.equal(state.health, state.lastRoll.success ? 4 : 3);
});

test('assembling all five pieces ends the mission after the location queue is resolved', () => {
  let state = startGame('mission-finale');
  const artifactEvents = state.keyEventAssignments.filter(entry => entry.type === 'artifact');
  const finalEvent = artifactEvents.at(-1);
  const alreadyFound = artifactEvents.slice(0, -1);
  state = {
    ...state,
    collectedArtifacts: alreadyFound.map(entry => entry.contentId),
    resolvedKeyEvents: alreadyFound.map(entry => entry.id)
  };
  state = reduce(locateEvent(state, finalEvent), { type: 'SELECT_MAP_TARGET' }, content);
  state = control(state, 'continue');
  assert.equal(state.collectedArtifacts.length, 5);

  let safety = 0;
  while (state.stage !== 'MISSION_COMPLETE' && safety < 10) {
    safety += 1;
    if (state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_DIALOGUE' || state.stage === 'ROOM_RESULT') {
      state = control(state, 'continue');
    } else if (state.stage === 'ROOM_RIDDLE') {
      const puzzle = content.puzzles.find(entry => entry.id === state.interaction.puzzleId);
      state = control(state, 'riddle_answer', puzzle.data.answer);
    } else if (state.stage === 'ROOM_DEFENSE') {
      state = control(state, 'defense', 'agilidad');
    } else {
      break;
    }
  }
  assert.equal(state.stage, 'MISSION_COMPLETE');
  assert.match(buildScreenView(state, content).encounter.text, /cinco piezas/i);
  assert.equal(control(state, 'continue').stage, 'TITLE');
});

test('each new location visit draws one weighted random encounter after fixed events', () => {
  let state = startGame('visit-randomization');
  const locationId = state.galaxy.planets[0].locations[0].id;
  state = {
    ...state,
    stage: 'LOCATION_MAP',
    selectedPlanetId: state.galaxy.planets[0].id,
    selectedLocationId: locationId
  };
  state = reduce(state, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(state.encounterCounter, 1);
  const firstEvent = state.interactionQueue.at(-1);
  assert.ok(content.events.some(event => event.id === firstEvent.eventId));

  state = control(state, 'leave_location');
  state = reduce(state, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(state.encounterCounter, 2);
  assert.ok(content.events.some(event => event.id === state.interactionQueue.at(-1).eventId));
});
