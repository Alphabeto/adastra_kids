import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadContent, validateContent } from '../server/game/content.js';
import { applyEffects } from '../server/game/effects.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { loadSave, writeSave } from '../server/game/save.js';

const original = loadContent();
const content = { ...original, config: { ...original.config, travel: { ...original.config.travel, eventChance: 0 } } };

function start(rules = content) {
  let state = createInitialState(rules, 'scoring-test');
  for (const action of [
    { type: 'START_GAME' }, { type: 'CONTINUE' }, { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 }, { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' }, { type: 'CONTINUE' }
  ]) state = reduce(state, action, rules);
  return state;
}

function land(state, planet, locationId, rules = content) {
  return reduce({
    ...state, stage: 'LOCATION_MAP', selectedPlanetId: planet.id, selectedLocationId: locationId,
    currentSystemId: planet.systemId, selectedSystemId: planet.systemId, timeUnits: 1000
  }, { type: 'SELECT_MAP_TARGET' }, rules);
}

test('score effects require integers, clamp at zero and report the actual change', () => {
  const state = { ...createInitialState(content), artifactScore: 4 };
  const result = applyEffects(state, [{ do: 'score', delta: -10 }]);
  assert.equal(result.state.artifactScore, 0);
  assert.deepEqual(result.fx, [{ type: 'score_changed', delta: -4 }]);
  assert.equal(state.artifactScore, 4);
  for (const delta of [1.5, '2', NaN, Infinity]) {
    assert.throws(() => applyEffects(state, [{ do: 'score', delta }]), /entero/);
  }
});

test('first planet and system visits score once per player and appear on the central screen', () => {
  const initial = start();
  const system = initial.galaxy.systems.find(entry => entry.id === initial.position.systemId);
  const planet = system.planets[0];
  const first = land(initial, planet, planet.locations[0].id);
  const score = content.config.scoring.firstPlanet + content.config.scoring.firstSystem;
  const scores = buildScreenView(first, content).playerScores;
  assert.equal(scores.length, 3);
  assert.ok(scores.every((player, index) => index === 0 || scores[index - 1].score >= player.score));
  assert.ok(scores.every(player => player.image && player.color));
  assert.equal(scores[0].score, score);
  assert.equal(first.artifactScore, score);
  assert.match(buildScreenView(first, content).encounter.text, /\+\d+ puntos por visitar un planeta nuevo/);
  assert.match(buildScreenView(first, content).encounter.text, /\+\d+ puntos por visitar un sistema nuevo/);
  assert.equal(buildScreenView(first, content).playerScores[0].score, score);
  const repeat = land(first, planet, planet.locations[0].id);
  assert.equal(repeat.artifactScore, score);
  assert.equal(repeat.lastResult, '');
  const secondPlanet = system.planets[1];
  const anotherPlanet = land(first, secondPlanet, secondPlanet.locations[0].id);
  assert.equal(anotherPlanet.artifactScore, score + content.config.scoring.firstPlanet);
  assert.doesNotMatch(anotherPlanet.lastResult, /visitar un sistema nuevo/);
  const otherSystem = first.galaxy.systems.find(entry => entry.id !== system.id);
  const anotherSystem = land(first, otherSystem.planets[0], otherSystem.planets[0].locations[0].id);
  assert.equal(anotherSystem.artifactScore, score * 2);
  const secondPlayer = reduce(first, { type: 'PASS_TURN' }, content);
  assert.equal(secondPlayer.artifactScore, 0);
  const secondVisit = land(secondPlayer, planet, planet.locations[0].id);
  assert.equal(secondVisit.artifactScore, score);
  assert.equal(buildScreenView(secondVisit, content).playerScores[0].score, score);
  assert.equal(buildScreenView(secondVisit, content).playerScores[1].score, score);
});

test('planet and system completion are based on individual locations and never repeat', () => {
  const initial = start();
  const system = initial.galaxy.systems.find(entry => entry.id === initial.position.systemId);
  const planet = system.planets[0];
  const finalId = planet.locations[0].id;
  const allOtherLocations = system.planets.flatMap(entry => entry.locations.map(location => location.id)).filter(id => id !== finalId);
  const almostDone = {
    ...initial, personalVisitedLocations: allOtherLocations, scoredPlanets: system.planets.map(entry => entry.id),
    scoredSystems: [system.id], visitedPlanets: system.planets.map(entry => entry.id)
  };
  const completed = land(almostDone, planet, finalId);
  assert.equal(completed.artifactScore, content.config.scoring.completePlanet + content.config.scoring.completeSystem);
  assert.match(completed.lastResult, /explorar todo el planeta/);
  assert.match(completed.lastResult, /explorar todo el sistema/);
  const repeat = land(completed, planet, finalId);
  assert.equal(repeat.artifactScore, completed.artifactScore);
  assert.equal(repeat.lastResult, '');
  const almostPlanet = {
    ...initial, personalVisitedLocations: planet.locations.filter(entry => entry.id !== finalId).map(entry => entry.id),
    scoredPlanets: [planet.id], scoredSystems: [system.id], visitedPlanets: [planet.id]
  };
  const justPlanet = land(almostPlanet, planet, finalId);
  assert.equal(justPlanet.artifactScore, content.config.scoring.completePlanet);
  assert.doesNotMatch(justPlanet.lastResult, /explorar todo el sistema/);
  const teammate = { ...initial, teamVisitedLocations: [...allOtherLocations, finalId] };
  const notPersonal = land(teammate, planet, finalId);
  assert.doesNotMatch(notPersonal.lastResult, /explorar todo el sistema/);
});

test('riddle difficulty, successful defense and helping a friend award points once per resolution', () => {
  const rules = structuredClone(content);
  const state = start(rules);
  const keyEvent = state.keyEventAssignments.find(entry => entry.type === 'clue'
    && rules.clues.find(clue => clue.id === entry.contentId)?.riddleId);
  const clue = rules.clues.find(entry => entry.id === keyEvent.contentId);
  const puzzle = rules.puzzles.find(entry => entry.id === clue.riddleId);
  puzzle.difficulty = { adult: 3 };
  validateContent(rules);
  const riddle = { ...state, stage: 'ROOM_RIDDLE', interaction: { kind: 'clue', keyEventId: keyEvent.id, puzzleId: puzzle.id } };
  const wrong = reduce(riddle, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.choices.find(choice => choice !== puzzle.data.answer) }, rules);
  assert.equal(wrong.artifactScore, 0);
  assert.equal(reduce(wrong, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, rules), wrong);
  const solved = reduce(riddle, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, rules);
  assert.equal(solved.artifactScore, rules.config.scoring.riddlePerDifficulty * 3);
  assert.match(solved.lastResult, /\+30 puntos por resolver el acertijo/);
  assert.equal(reduce(solved, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, rules), solved);
  rules.config.encounters.diceSides = 1;
  rules.config.encounters.bonusModifier = 0;
  rules.config.encounters.defenseTarget = 1;
  const defense = { ...state, stage: 'ROOM_DEFENSE', interaction: { kind: 'foe', visual: null } };
  const won = reduce(defense, { type: 'RESOLVE_DEFENSE', skill: 'agilidad' }, rules);
  assert.equal(won.artifactScore, rules.config.scoring.defense);
  assert.match(won.lastResult, /puntos por ganar la defensa/);
  assert.equal(reduce(won, { type: 'RESOLVE_DEFENSE', skill: 'agilidad' }, rules), won);
  rules.config.encounters.defenseTarget = 2;
  const lost = reduce(defense, { type: 'RESOLVE_DEFENSE', skill: 'agilidad' }, rules);
  assert.equal(lost.artifactScore, 0);
  const friend = { ...state, stage: 'ROOM_DIALOGUE', interaction: { kind: 'friend', text: '¡Gracias!', visual: null } };
  assert.ok(buildPadView(friend, rules).controls.some(control => control.id === 'help_friend'));
  assert.equal(reduce(friend, { type: 'CONTINUE' }, rules).artifactScore, 0);
  const action = resolvePadAction(friend, rules, { type: 'control', payload: { controlId: 'help_friend', value: true } });
  const helped = reduce(friend, action, rules);
  assert.equal(helped.artifactScore, rules.config.scoring.friendlyNpc);
  assert.match(helped.lastResult, /puntos por ayudar a un amigo/);
  assert.equal(reduce(helped, { type: 'HELP_FRIEND' }, rules), helped);
});

test('travel rewards require no hull damage; event effects show their score reason', () => {
  const rules = structuredClone(content);
  rules.config.encounters.diceSides = 1;
  rules.config.encounters.defenseTarget = 1;
  rules.config.encounters.bonusModifier = 0;
  rules.config.travel.hullDamage = { min: 10, max: 10 };
  const outcome = { text: 'Seguís adelante.', effects: [] };
  rules.travelEvents = [{ id: 'test', name: 'Viaje', choices: [{ id: 'go', skill: 'agilidad', success: outcome, failure: outcome }] }];
  const state = { ...start(rules), stage: 'TRAVEL_CHOICE', interaction: { kind: 'travel', eventId: 'test' }, travel: { type: 'jump', jumpIndex: 0 } };
  const safe = reduce(state, { type: 'RESOLVE_TRAVEL', choiceId: 'go' }, rules);
  assert.equal(safe.artifactScore, rules.config.scoring.safeTravel);
  assert.match(buildScreenView(safe, rules).encounter.text, /puntos por viajar sin daños/);
  outcome.hullDamage = true;
  const damaged = reduce(state, { type: 'RESOLVE_TRAVEL', choiceId: 'go' }, rules);
  assert.equal(damaged.artifactScore, 0);
  for (const eventId of ['descubrimiento_cientifico', 'rescate_espacial', 'comercio_amistoso', 'animales_espaciales']) {
    const event = rules.events.find(entry => entry.id === eventId);
    const queued = {
      ...start(rules), stage: 'ROOM_SCENE', currentLocationId: 1,
      site: {
        locationId: 1, places: [{ id: 'test-place' }, { id: 'other-place' }], focusPlaceId: 'test-place',
        placeStatus: { 'test-place': 'unknown' }, occupants: {
          'test-place': [{ kind: 'encounter', content: { type: 'random', eventId } }]
        }
      }
    };
    const result = reduce(queued, { type: 'SELECT_SITE_PLACE', placeId: 'test-place' }, rules);
    assert.equal(result.artifactScore, event.effects.find(effect => effect.do === 'score').delta);
    assert.match(result.lastResult, new RegExp(`\\+${result.artifactScore} puntos por`));
  }
});

test('old saves reconstruct known histories without awarding retroactive or repeated points', () => {
  const initial = start();
  const planet = initial.galaxy.systems.find(entry => entry.id === initial.position.systemId).planets[0];
  const visited = land(initial, planet, planet.locations[0].id);
  const old = structuredClone(visited);
  old.schemaVersion = 12;
  old.activePlayerSeat = 'kid1';
  delete old.activePlayerId;
  for (const [index, player] of old.characters.entries()) {
    player.seat = ['kid1', 'kid2', 'captain'][index];
    delete player.id;
  }
  const secondPlayer = old.characters[1].gameState;
  secondPlayer.visitedPlanets = [planet.id];
  secondPlayer.visitedStars = [planet.systemId];
  secondPlayer.completedLocations = planet.locations.map(location => location.id);
  for (const state of [old, ...old.characters.map(player => player.gameState)]) {
    delete state.personalVisitedLocations;
    delete state.scoredPlanets;
    delete state.scoredSystems;
  }
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-score-save-'));
  const file = path.join(directory, 'save.json');
  try {
    writeSave(file, old);
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.artifactScore, visited.artifactScore);
    assert.ok(loaded.scoredPlanets.includes(planet.id));
    assert.ok(loaded.scoredSystems.includes(planet.systemId));
    assert.ok(loaded.personalVisitedLocations.includes(planet.locations[0].id));
    const second = loaded.characters[1].gameState;
    assert.ok(second.scoredPlanets.includes(planet.id));
    assert.ok(second.scoredSystems.includes(planet.systemId));
    assert.deepEqual(second.personalVisitedLocations, secondPlayer.completedLocations);
    const repeat = land(loaded, planet, planet.locations[0].id);
    assert.equal(repeat.artifactScore, visited.artifactScore);
    const switched = reduce(loaded, { type: 'PASS_TURN' }, content);
    assert.equal(land(switched, planet, planet.locations[0].id).artifactScore, 0);
    writeSave(file, repeat);
    assert.deepEqual(loadSave(file, createInitialState, content).personalVisitedLocations, repeat.personalVisitedLocations);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('scoring configuration and event score effects reject invalid values', () => {
  for (const change of [
    copy => { delete copy.config.scoring.firstPlanet; },
    copy => { delete copy.config.scoring.completePlaces; },
    copy => { copy.config.scoring.safeTravel = -1; },
    copy => { copy.config.scoring.defense = 1.5; },
    copy => { copy.events[0].effects.push({ do: 'score', delta: 1.5 }); },
    copy => { copy.puzzles[0].difficulty = {}; }
  ]) {
    const invalid = structuredClone(content);
    change(invalid);
    assert.throws(() => validateContent(invalid));
  }
});
