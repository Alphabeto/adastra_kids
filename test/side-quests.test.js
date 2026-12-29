import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadContent } from '../server/game/content.js';
import { generateGalaxy } from '../server/game/galaxy.js';
import { assignSideQuests, ensureSideQuests, getActiveSideQuestStep } from '../server/game/side-quests.js';
import { createInitialState, saveActivePlayer } from '../server/game/state.js';
import { loadSave, writeSave, SAVE_SCHEMA_VERSION } from '../server/game/save.js';
import { generateSiteMap, getOrbitalHospitalLocations, getSitePlaceVisit } from '../server/game/site-map.js';
import { reduce } from '../server/game/reducer.js';
import { resolvePadAction } from '../server/game/actions.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';

const content = loadContent();

test('side quest assignment is deterministic and independent of the galaxy RNG stream', () => {
  const galaxyA = generateGalaxy('side-quest-determinism', content);
  const galaxyB = generateGalaxy('side-quest-determinism', content);
  assert.deepEqual(galaxyA, galaxyB);

  const first = assignSideQuests('side-quest-determinism', galaxyA, content);
  const second = assignSideQuests('side-quest-determinism', galaxyB, content);
  assert.deepEqual(first, second);
  assert.ok(first.length > 0);
  assert.ok(first.length <= content.config.sideQuests.count);

  for (const assignment of first) {
    assert.ok(assignment.giver.placeId);
    const planet = galaxyA.planets.find(entry => entry.id === assignment.giver.planetId);
    const location = planet.locations.find(entry => entry.id === assignment.giver.locationId);
    const map = generateSiteMap('side-quest-determinism', location.id, location.type, content.places, {
      requiredRoles: ['encounter', 'informant', 'key', 'puzzle'],
      orbitalHospital: location.type === 'Orbit'
        && getOrbitalHospitalLocations('side-quest-determinism', galaxyA).has(location.id)
    });
    const place = map.places.find(entry => entry.id === assignment.giver.placeId);
    assert.ok(place && !place.hidden && place.selectable !== false);
    assert.ok(!place.types.includes('hospital') && !place.types.includes('service'));
    assert.equal(assignment.status, 'available');
    assert.deepEqual(assignment.participants, []);
    assert.deepEqual(assignment.completedSteps, []);
    assert.equal(assignment.activeOwnerId, null);

    const locations = new Set([assignment.giver.locationId]);
    for (const target of Object.values(assignment.targets)) {
      assert.ok(!locations.has(target.locationId));
      locations.add(target.locationId);
    }

    const quest = content.sideQuests.quests.find(entry => entry.id === assignment.questId);
    for (const [targetId, rule] of Object.entries(quest.targets)) {
      const target = assignment.targets[targetId];
      assert.ok(target);
      const giverSystem = assignment.giver.systemId;
      if (rule.system === 'same') assert.equal(target.systemId, giverSystem);
      if (rule.system === 'different') assert.notEqual(target.systemId, giverSystem);
    }
  }

  const giverPlaces = new Set(first.map(entry => `${entry.giver.locationId}:${entry.giver.placeId}`));
  assert.equal(giverPlaces.size, first.length);
});

function startGame(source = content) {
  const rules = structuredClone(source);
  rules.config.travel.eventChance = 0;
  let state = createInitialState(rules, 'quest-offer-0');
  for (const action of [
    { type: 'START_GAME' }, { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'CONFIRM_CHARACTERS' },
    { type: 'SELECT_MISSION', missionId: rules.missions[0].id },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, rules);
  return { state, rules };
}

function fixtureContent() {
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-quest-catalog-'));
  try {
    cpSync(new URL('../data/', import.meta.url), directory, { recursive: true });
    const file = path.join(directory, 'side_quests.json');
    const catalog = JSON.parse(readFileSync(file, 'utf8'));
    catalog.quests = [JSON.parse(readFileSync(new URL('./fixtures/side-quest-runner.json', import.meta.url), 'utf8'))];
    writeFileSync(file, JSON.stringify(catalog));
    return loadContent(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function acceptFixture() {
  let { state, rules } = startGame(fixtureContent());
  const assignment = state.sideQuestAssignments[0];
  assert.ok(assignment);
  state = land(state, assignment, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  return { state, rules };
}

function visitStep(state, rules) {
  const active = getActiveSideQuestStep(state, rules);
  state = land(state, { giver: active.destination }, rules);
  return { state, active };
}

function selectStep(state, rules, active) {
  return reduce(state, { type: 'SELECT_SITE_PLACE', placeId: active.placeId }, rules);
}

function choose(state, rules, controlId, value) {
  const action = resolvePadAction(state, rules, { type: 'control', payload: { controlId, value } });
  assert.ok(action);
  return reduce(state, action, rules);
}

function saveAndLoad(state, rules) {
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-quest-boundary-'));
  const file = path.join(directory, 'save.json');
  try {
    writeSave(file, state);
    return loadSave(file, createInitialState, rules);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
}

function nextOwnerTurn(state, rules) {
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-2');
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-1');
  return state;
}

function land(state, assignment, rules) {
  const planet = state.galaxy.planets.find(entry => entry.id === assignment.giver.planetId);
  return reduce({
    ...state,
    stage: 'LOCATION_MAP',
    currentSystemId: planet.systemId,
    selectedSystemId: planet.systemId,
    selectedPlanetId: planet.id,
    selectedLocationId: assignment.giver.locationId,
    currentPlanetId: null,
    currentLocationId: null,
    position: { systemId: planet.systemId, planetId: planet.id, locationId: null },
    timeUnits: 1000
  }, { type: 'SELECT_MAP_TARGET' }, rules);
}

function pad(state, rules, id) {
  return resolvePadAction(state, rules, { type: 'control', payload: { controlId: id, value: true } });
}

test('offers precede encounters and rejection leaves the quest for another player', () => {
  let { state, rules } = startGame();
  const assignment = state.sideQuestAssignments.find(entry =>
    rules.sideQuests.quests.find(quest => quest.id === entry.questId).grants.length);
  assert.ok(assignment);
  const quest = rules.sideQuests.quests.find(entry => entry.id === assignment.questId);
  const placeId = assignment.giver.placeId;
  state = land(state, assignment, rules);
  assert.ok(state.site.places.some(place => place.id === placeId));
  const encounter = { kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } };
  state = saveActivePlayer({
    ...state,
    site: {
      ...state.site,
      focusPlaceId: placeId,
      placeStatus: { ...state.site.placeStatus, [placeId]: 'done' },
      occupants: { ...state.site.occupants, [placeId]: [encounter] }
    }
  });
  assert.equal(pad(state, rules, 'accept_side_quest'), null);
  const select = resolvePadAction(state, rules, {
    type: 'control', payload: { controlId: 'mapNavigation', value: 'select' }
  });
  assert.deepEqual(select, { type: 'SELECT_SITE_PLACE', placeId });
  state = reduce(state, select, rules);
  assert.equal(state.interaction.kind, 'sideQuestOffer');
  assert.match(state.interaction.text, new RegExp(`${quest.reward.score} puntos`));
  assert.match(state.interaction.text, new RegExp(`${quest.penalty.score} puntos`));
  assert.equal(buildScreenView(state, rules).encounter.text, state.interaction.text);
  assert.ok(buildPadView(state, rules).controls.some(control => control.id === 'accept_side_quest'));
  state = reduce(state, pad(state, rules, 'reject_side_quest'), rules);
  assert.equal(state.sideQuestAssignments.find(entry => entry.questId === quest.id).status, 'available');
  assert.deepEqual(state.site.occupants[placeId], [encounter]);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  const time = state.timeUnits;
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, rules);
  assert.equal(state.timeUnits, time);
  assert.notEqual(state.interaction?.kind, 'sideQuestOffer');
  assert.ok(state.site.activeOccupant);

  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-2');
  state = land(state, assignment, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, rules);
  assert.equal(state.interaction.kind, 'sideQuestOffer');
  const stale = state;
  state = reduce(state, pad(state, rules, 'accept_side_quest'), rules);
  const accepted = state.sideQuestAssignments.find(entry => entry.questId === quest.id);
  assert.equal(accepted.status, 'active');
  assert.equal(accepted.activeOwnerId, 'player-2');
  assert.deepEqual(accepted.participants, ['player-2']);
  assert.equal(accepted.turnsRemaining, quest.maxTurns);
  assert.deepEqual(state.sideQuestItems, quest.grants);
  assert.deepEqual(state.inventory, stale.inventory);
  assert.equal(reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules), state);
  const invalidated = reduce({ ...stale, sideQuestAssignments: state.sideQuestAssignments },
    { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.equal(invalidated.stage, 'ROOM_RESULT');
  assert.deepEqual(invalidated.sideQuestItems, []);

  const other = state.sideQuestAssignments.find(entry => entry.status === 'available');
  assert.ok(other);
  state = land(state, other, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: other.giver.placeId }, rules);
  state = reduce(state, pad(state, rules, 'accept_side_quest'), rules);
  assert.match(state.lastResult, /Ya tienes una misión secundaria activa/);
  assert.equal(state.sideQuestAssignments.find(entry => entry.questId === other.questId).status, 'available');
  assert.deepEqual(state.sideQuestItems, quest.grants);

  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-side-quests-offer-'));
  const file = path.join(directory, 'save.json');
  try {
    writeSave(file, state);
    const loaded = loadSave(file, createInitialState, rules);
    assert.deepEqual(loaded.sideQuestAssignments, state.sideQuestAssignments);
    assert.deepEqual(loaded.characters[1].gameState.sideQuestItems, quest.grants);
    assert.equal(loaded.characters[1].gameState.activeSideQuest.questId, quest.id);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('own turns expire a quest once and release it with a personal retry cooldown', () => {
  let { state, rules } = startGame();
  const assignment = state.sideQuestAssignments.find(entry =>
    rules.sideQuests.quests.find(quest => quest.id === entry.questId).grants.length);
  const quest = rules.sideQuests.quests.find(entry => entry.id === assignment.questId);
  state = land(state, assignment, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  state = reduce({ ...state, artifactScore: 0, ship: { ...state.ship, credits: 0 } }, { type: 'PASS_TURN' }, rules);
  assert.equal(state.sideQuestAssignments.find(entry => entry.questId === quest.id).turnsRemaining, quest.maxTurns);
  for (let turn = 0; turn < quest.maxTurns; turn += 1) {
    state = reduce(state, { type: 'PASS_TURN' }, rules);
    assert.equal(state.activePlayerId, 'player-1');
    state = reduce(state, { type: 'PASS_TURN' }, rules);
    const current = state.sideQuestAssignments.find(entry => entry.questId === quest.id);
    if (turn < quest.maxTurns - 1) assert.equal(current.turnsRemaining, quest.maxTurns - turn - 1);
    else assert.equal(current.status, 'available');
  }
  const owner = state.characters.find(entry => entry.id === 'player-1').gameState;
  assert.equal(owner.activeSideQuest, null);
  assert.deepEqual(owner.sideQuestItems, []);
  assert.equal(owner.retryCooldowns[quest.id], rules.config.sideQuests.retryCooldownTurns);
  assert.equal(owner.artifactScore, 0);
  assert.equal(owner.ship.credits, 0);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  let retry = reduce(state, { type: 'PASS_TURN' }, rules);
  retry = land(retry, assignment, rules);
  retry = reduce(retry, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  retry = reduce(retry, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.match(retry.lastResult, /tienes que esperar/);
  assert.equal(retry.sideQuestAssignments.find(entry => entry.questId === quest.id).status, 'available');
  state = land(state, assignment, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.equal(state.sideQuestAssignments.find(entry => entry.questId === quest.id).activeOwnerId, 'player-2');
});

test('completed quests stay unavailable and deadlines count recovery and drift but not the final artifact', () => {
  let { state, rules } = startGame();
  const assignment = state.sideQuestAssignments[0];
  state = land(state, assignment, rules);
  const complete = {
    ...state,
    sideQuestAssignments: state.sideQuestAssignments.map(entry => entry.questId === assignment.questId
      ? { ...entry, status: 'completed' } : entry)
  };
  const visited = reduce(complete, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  assert.notEqual(visited.interaction?.kind, 'sideQuestOffer');
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  const remaining = state.sideQuestAssignments.find(entry => entry.questId === assignment.questId).turnsRemaining;
  const gameEnded = reduce({ ...state, collectedArtifacts: rules.artifacts.map(artifact => artifact.id) },
    { type: 'PASS_TURN' }, rules);
  assert.equal(gameEnded.sideQuestAssignments.find(entry => entry.questId === assignment.questId).turnsRemaining, remaining);
  const recovering = reduce({ ...state, recoveryTurns: 2, recoveryPendingStart: false },
    { type: 'PASS_TURN' }, rules);
  assert.equal(recovering.sideQuestAssignments.find(entry => entry.questId === assignment.questId).turnsRemaining, remaining - 1);
  const adrift = reduce({ ...state, stage: 'TRAVEL_ADRIFT' }, { type: 'PASS_TURN' }, rules);
  assert.equal(adrift.sideQuestAssignments.find(entry => entry.questId === assignment.questId).turnsRemaining, remaining - 1);
});

test('side quest assignments are once per game and old saves receive them', () => {
  const galaxy = generateGalaxy('side-quest-old-save', content);
  const initial = createInitialState(content, 'side-quest-old-save');
  const state = ensureSideQuests({
    ...initial,
    galaxy,
    stage: 'GALAXY_MAP',
    sideQuestAssignments: undefined
  }, content);
  assert.ok(Array.isArray(state.sideQuestAssignments));
  assert.deepEqual(
    state.sideQuestAssignments,
    ensureSideQuests({ ...state, sideQuestAssignments: undefined }, content).sideQuestAssignments
  );

  const old = {
    ...state,
    schemaVersion: 15,
    sideQuestAssignments: undefined
  };
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-side-quests-save-'));
  const file = path.join(directory, 'save.json');
  try {
    writeSave(file, old);
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.ok(Array.isArray(loaded.sideQuestAssignments));
    assert.deepEqual(
      loaded.sideQuestAssignments,
      assignSideQuests(loaded.seed, loaded.galaxy, content)
    );
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('JSON-only quest runs dialogue, choice, puzzle and defense with visit-limited retries', () => {
  let { state, rules } = acceptFixture();
  let active;
  ({ state, active } = visitStep(state, rules));
  const quest = active.quest;
  const names = [active.assignment.giver, active.destination].map(destination =>
    state.galaxy.planets.find(planet => planet.id === destination.planetId)
      .locations.find(location => location.id === destination.locationId).name);
  const hint = buildScreenView(state, rules).sideQuest.hint;
  for (const name of names) assert.ok(hint.includes(name));
  assert.doesNotMatch(hint, /\{(?:giver|station)\}/);
  assert.match(buildPadView(state, rules).prompt, /Lugar:/);

  const occupant = { kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } };
  state = { ...state, sideQuestItems: [], ship: { ...state.ship, credits: 0 },
    site: { ...state.site, occupants: { ...state.site.occupants, [active.placeId]: [occupant] } } };
  const before = state;
  state = selectStep(state, rules, active);
  assert.match(state.lastResult, /Carta sellada/);
  assert.match(state.lastResult, /15 créditos/);
  assert.equal(state.timeUnits, before.timeUnits);
  assert.equal(state.artifactScore, before.artifactScore);
  assert.deepEqual(state.site, before.site);
  assert.deepEqual(state.sideQuestAssignments, before.sideQuestAssignments);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  state = { ...state, sideQuestItems: ['carta_estelar'], ship: { ...state.ship, credits: 40 } };
  state = selectStep(state, rules, active);
  assert.equal(state.interaction.kind, 'sideQuestStep');
  assert.equal(buildScreenView(state, rules).encounter.title, 'Enlace');
  assert.deepEqual(state.site.occupants[active.placeId], [occupant]);
  const score = state.artifactScore;
  state = reduce(state, pad(state, rules, 'continue'), rules);
  assert.equal(state.ship.credits, 25);
  assert.deepEqual(state.sideQuestItems, ['respuesta']);
  assert.equal(state.artifactScore, score);
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange']);
  assert.deepEqual(state.site.occupants[active.placeId], [occupant]);

  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  assert.equal(state.stage, 'ROOM_RIDDLE');
  assert.doesNotMatch(JSON.stringify(buildPadView(state, rules)), /"correct"|"answer"/);
  assert.doesNotMatch(JSON.stringify(buildScreenView(state, rules)), /"correct"|"answer"/);
  assert.equal(resolvePadAction(state, rules, {
    type: 'control', payload: { controlId: 'riddle_answer', value: 'invalid' }
  }), null);
  const choiceScore = state.artifactScore;
  state = choose(state, rules, 'riddle_answer', 'north');
  assert.match(state.lastResult, /Ruta equivocada/);
  assert.equal(state.ship.credits, 22);
  assert.equal(state.artifactScore, choiceScore);
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange']);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  state = selectStep(state, rules, active);
  assert.notEqual(state.interaction?.kind, 'sideQuestStep');
  assert.notEqual(getSitePlaceVisit({ ...state, stage: 'ROOM_SCENE' }, rules, active.placeId).occupant?.kind, 'sideQuestStep');
  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  state = choose(state, rules, 'riddle_answer', 'south');
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange', 'route']);

  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  assert.equal(state.interaction.text, 'Pregunta infantil');
  assert.match(buildPadView(state, rules).prompt, /Pista infantil/);
  const puzzleScore = state.artifactScore;
  const health = state.health;
  state = choose(state, rules, 'riddle_answer', 'uno');
  assert.equal(state.health, health - 2);
  assert.equal(state.artifactScore, puzzleScore);
  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  state = choose(state, rules, 'riddle_answer', 'dos');
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange', 'route', 'code']);
  assert.equal(state.artifactScore, puzzleScore);

  ({ state, active } = visitStep(state, rules));
  rules.config.encounters.defenseTarget = 1000;
  state = selectStep(state, rules, active);
  assert.deepEqual(buildPadView(state, rules).controls.find(control => control.id === 'defense')
    .options.map(option => option.id), ['agilidad', 'labia']);
  const defenseScore = state.artifactScore;
  const defenseHealth = state.health;
  state = choose(state, rules, 'defense', 'agilidad');
  assert.equal(state.lastRoll.success, false);
  assert.ok(state.lastRoll.roll >= 1 && state.lastRoll.roll <= rules.config.encounters.diceSides);
  assert.equal(state.lastRoll.total, state.lastRoll.roll + state.lastRoll.modifier);
  const player = state.characters.find(entry => entry.id === state.activePlayerId);
  const character = rules.characters.find(entry => entry.id === player.characterId);
  const playerClass = rules.classes.find(entry => entry.id === character.class);
  assert.equal(state.lastRoll.modifier,
    character.bonusSkill === 'agilidad' || playerClass?.bonusSkill === 'agilidad'
      ? rules.config.encounters.bonusModifier : 0);
  assert.equal(state.health, defenseHealth - 5);
  assert.equal(state.artifactScore, defenseScore);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  state = selectStep(state, rules, active);
  assert.notEqual(state.interaction?.kind, 'sideQuestStep');
  ({ state, active } = visitStep(state, rules));
  rules.config.encounters.defenseTarget = 1;
  state = selectStep(state, rules, active);
  const beforeReward = { score: state.artifactScore, credits: state.ship.credits };
  state = choose(state, rules, 'defense', 'labia');
  assert.equal(state.lastRoll.success, true);
  assert.equal(state.artifactScore, beforeReward.score + quest.reward.score);
  assert.equal(state.ship.credits, beforeReward.credits + quest.reward.credits);
  assert.equal(state.activeSideQuest, null);
  assert.deepEqual(state.sideQuestItems, []);
  assert.equal(state.sideQuestAssignments[0].status, 'completed');
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange', 'route', 'code', 'return']);
  assert.equal(reduce(state, { type: 'RESOLVE_DEFENSE', skill: 'labia' }, rules), state);
});

test('embedded puzzle selects the active player level without ordinary puzzle rewards', () => {
  let { state, rules } = acceptFixture();
  const quest = rules.sideQuests.quests[0];
  state = {
    ...state,
    characters: state.characters.map(player => player.id === state.activePlayerId
      ? { ...player, puzzleLevel: 'adult' } : player),
    sideQuestAssignments: state.sideQuestAssignments.map(entry => ({
      ...entry, completedSteps: quest.steps.slice(0, 2).map(step => step.id)
    }))
  };
  let active;
  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  assert.equal(state.interaction.text, 'Pregunta adulta');
  assert.match(buildPadView(state, rules).prompt, /Pista adulta/);
  const score = state.artifactScore;
  state = choose(state, rules, 'riddle_answer', 'tres');
  assert.equal(state.artifactScore, score);
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange', 'route', 'code']);
});

test('quest interactions cannot apply effects after the final artifact is found', () => {
  let { state, rules } = acceptFixture();
  let active;
  ({ state, active } = visitStep(state, rules));
  state = { ...state, ship: { ...state.ship, credits: 30 } };
  state = selectStep(state, rules, active);
  state = { ...state, collectedArtifacts: rules.artifacts.map(artifact => artifact.id) };
  const before = state;
  state = reduce(state, { type: 'CONTINUE' }, rules);
  assert.equal(state, before);
});

test('failed attempts and step progress survive saving and switching players', () => {
  let { state, rules } = acceptFixture();
  state = {
    ...state,
    sideQuestItems: ['respuesta'],
    sideQuestAssignments: state.sideQuestAssignments.map(entry => ({ ...entry, completedSteps: ['exchange'] }))
  };
  let active;
  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  state = choose(state, rules, 'riddle_answer', 'north');
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-quest-progress-'));
  const file = path.join(directory, 'save.json');
  try {
    writeSave(file, state);
    state = loadSave(file, createInitialState, rules);
    assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange']);
    assert.deepEqual(state.site.failedQuestSteps, [`${active.quest.id}:route`]);
    state = reduce(state, { type: 'PASS_TURN' }, rules);
    assert.equal(state.activePlayerId, 'player-2');
    assert.equal(getActiveSideQuestStep(state, rules), null);
    state = reduce(state, { type: 'PASS_TURN' }, rules);
    assert.equal(state.activePlayerId, 'player-1');
    assert.deepEqual(state.site.failedQuestSteps, [`${active.quest.id}:route`]);
    state = reduce(state, { type: 'CONTINUE' }, rules);
    assert.notEqual(getSitePlaceVisit(state, rules, active.placeId).occupant?.kind, 'sideQuestStep');
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('a saved quest can complete on its last owner turn and pays its reward once', () => {
  let { state, rules } = acceptFixture();
  const quest = rules.sideQuests.quests[0];
  const original = state.sideQuestAssignments[0];
  state = saveAndLoad(state, rules);
  assert.equal(state.activeSideQuest.acceptedThisTurn, true);
  assert.equal(state.sideQuestAssignments[0].turnsRemaining, quest.maxTurns);

  let active;
  ({ state, active } = visitStep(state, rules));
  state = { ...state, ship: { ...state.ship, credits: 40 } };
  state = selectStep(state, rules, active);
  state = reduce(state, pad(state, rules, 'continue'), rules);
  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  state = choose(state, rules, 'riddle_answer', 'south');
  ({ state, active } = visitStep(state, rules));
  state = selectStep(state, rules, active);
  state = choose(state, rules, 'riddle_answer', 'dos');
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange', 'route', 'code']);
  assert.deepEqual(state.sideQuestItems, ['respuesta']);

  state = nextOwnerTurn(state, rules);
  assert.equal(state.sideQuestAssignments[0].turnsRemaining, quest.maxTurns);
  for (let remaining = quest.maxTurns - 1; remaining >= 1; remaining -= 1) {
    state = reduce(state, { type: 'PASS_TURN' }, rules);
    assert.equal(state.sideQuestAssignments[0].turnsRemaining, remaining);
    state = reduce(state, { type: 'PASS_TURN' }, rules);
    assert.equal(state.sideQuestAssignments[0].turnsRemaining, remaining);
    if (remaining === 2) {
      state = saveAndLoad(state, rules);
      assert.deepEqual(state.sideQuestAssignments[0].giver, original.giver);
      assert.deepEqual(state.sideQuestAssignments[0].targets, original.targets);
      assert.deepEqual(state.sideQuestAssignments[0].completedSteps, ['exchange', 'route', 'code']);
      assert.deepEqual(state.sideQuestItems, ['respuesta']);
    }
  }
  ({ state, active } = visitStep(state, rules));
  rules.config.encounters.defenseTarget = 1;
  state = selectStep(state, rules, active);
  const score = state.artifactScore;
  const credits = state.ship.credits;
  state = choose(state, rules, 'defense', 'labia');
  assert.equal(state.sideQuestAssignments[0].status, 'completed');
  assert.equal(state.artifactScore, score + quest.reward.score);
  assert.equal(state.ship.credits, credits + quest.reward.credits);
  assert.equal(state.activeSideQuest, null);
  assert.deepEqual(state.sideQuestItems, []);
  state = saveAndLoad(state, rules);
  state = nextOwnerTurn(state, rules);
  assert.equal(state.artifactScore, score + quest.reward.score);
  assert.equal(state.ship.credits, credits + quest.reward.credits);
  assert.equal(state.sideQuestAssignments[0].status, 'completed');
});

test('expiry applies one floored penalty, resets progress, and enforces the full personal cooldown', () => {
  let { state, rules } = acceptFixture();
  const quest = rules.sideQuests.quests[0];
  quest.penalty = { score: 10, credits: 12, health: 0 };
  quest.penaltyEffects = [{ do: 'score', delta: -10 }, { do: 'credits', delta: -12 }, { do: 'health', delta: 0 }];
  const original = state.sideQuestAssignments[0];
  let active;
  ({ state, active } = visitStep(state, rules));
  state = { ...state, ship: { ...state.ship, credits: 40 } };
  state = selectStep(state, rules, active);
  state = reduce(state, pad(state, rules, 'continue'), rules);
  assert.deepEqual(state.sideQuestItems, ['respuesta']);
  state = nextOwnerTurn(state, rules);
  for (let i = 0; i < quest.maxTurns - 1; i += 1) state = nextOwnerTurn(state, rules);
  assert.equal(state.sideQuestAssignments[0].turnsRemaining, 1);
  state = saveAndLoad(state, rules);
  state = { ...state, artifactScore: 3, ship: { ...state.ship, credits: 4 } };
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  const expired = state.sideQuestAssignments[0];
  const owner = state.characters.find(player => player.id === 'player-1').gameState;
  assert.equal(expired.status, 'available');
  assert.deepEqual(expired.giver, original.giver);
  assert.deepEqual(expired.targets, original.targets);
  assert.deepEqual(expired.completedSteps, []);
  assert.deepEqual(expired.participants, []);
  assert.equal(expired.turnsRemaining, null);
  assert.equal(expired.activeOwnerId, null);
  assert.equal(owner.artifactScore, 0);
  assert.equal(owner.ship.credits, 0);
  assert.equal(owner.activeSideQuest, null);
  assert.deepEqual(owner.sideQuestItems, []);
  assert.equal(owner.retryCooldowns[quest.id], rules.config.sideQuests.retryCooldownTurns);

  state = reduce(state, { type: 'CONTINUE' }, rules);
  let other = land(state, original, rules);
  other = reduce(other, { type: 'SELECT_SITE_PLACE', placeId: original.giver.placeId }, rules);
  assert.equal(other.interaction.kind, 'sideQuestOffer');
  other = reduce(other, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.equal(other.sideQuestAssignments[0].activeOwnerId, 'player-2');
  assert.deepEqual(other.sideQuestAssignments[0].completedSteps, []);

  state = reduce(state, { type: 'PASS_TURN' }, rules);
  for (let remaining = rules.config.sideQuests.retryCooldownTurns; remaining > 0; remaining -= 1) {
    assert.equal(state.retryCooldowns[quest.id], remaining);
    state = land(state, original, rules);
    state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: original.giver.placeId }, rules);
    state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
    assert.match(state.lastResult, /tienes que esperar/);
    state = nextOwnerTurn(state, rules);
    assert.equal(state.artifactScore, 0);
    assert.equal(state.ship.credits, 0);
  }
  assert.equal(state.retryCooldowns[quest.id], undefined);
  state = land(state, original, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: original.giver.placeId }, rules);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.equal(state.sideQuestAssignments[0].activeOwnerId, 'player-1');
  assert.deepEqual(state.sideQuestAssignments[0].completedSteps, []);
});

test('a lethal expiry starts exactly two recovery turns in a single-player game', () => {
  let { state, rules } = acceptFixture();
  const quest = rules.sideQuests.quests[0];
  quest.penaltyEffects = [{ do: 'score', delta: -2 }, { do: 'credits', delta: -3 }, { do: 'health', delta: -10 }];
  state = saveActivePlayer({
    ...state,
    characters: state.characters.filter(player => player.id === 'player-1'),
    health: 5,
    artifactScore: 20,
    ship: { ...state.ship, credits: 20 },
    activeSideQuest: { ...state.activeSideQuest, acceptedThisTurn: false },
    sideQuestAssignments: state.sideQuestAssignments.map(entry => ({ ...entry, turnsRemaining: 1 }))
  });
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.health, 0);
  assert.equal(state.position.systemId, state.galaxy.homeSystemId);
  assert.equal(state.recoveryTurns, 2);
  assert.equal(state.recoveryPendingStart, false);
  assert.equal(state.artifactScore, 18);
  assert.equal(state.ship.credits, 17);
  assert.equal(state.sideQuestAssignments[0].status, 'available');
  state = reduce(state, { type: 'CONTINUE' }, rules);
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.recoveryTurns, 1);
  assert.equal(state.artifactScore, 18);
  assert.equal(state.ship.credits, 17);
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.recoveryTurns, 0);
  assert.equal(state.health, state.maxHealth);
});

test('a lethal expiry saves recovery for the holder when another player takes the turn', () => {
  let { state, rules } = acceptFixture();
  rules.sideQuests.quests[0].penaltyEffects = [{ do: 'health', delta: -10 }];
  state = {
    ...state,
    health: 5,
    activeSideQuest: { ...state.activeSideQuest, acceptedThisTurn: false },
    sideQuestAssignments: state.sideQuestAssignments.map(entry => ({ ...entry, turnsRemaining: 1 }))
  };
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-2');
  const owner = state.characters.find(player => player.id === 'player-1').gameState;
  assert.equal(owner.health, 0);
  assert.equal(owner.recoveryTurns, 2);
  assert.equal(owner.recoveryPendingStart, false);
  assert.equal(owner.position.systemId, state.galaxy.homeSystemId);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-1');
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.characters.find(player => player.id === 'player-1').gameState.recoveryTurns, 1);
});

test('the accepting turn is free and both subsequent recovery turns count toward the deadline', () => {
  let { state, rules } = acceptFixture();
  const maxTurns = rules.sideQuests.quests[0].maxTurns;
  state = reduce({ ...state, health: 1 }, { type: 'EFFECTS', effects: [{ do: 'health', delta: -1 }] }, rules);
  assert.equal(state.recoveryTurns, 2);
  assert.equal(state.recoveryPendingStart, true);
  state = nextOwnerTurn(state, rules);
  assert.equal(state.recoveryTurns, 2);
  assert.equal(state.recoveryPendingStart, false);
  assert.equal(state.sideQuestAssignments[0].turnsRemaining, maxTurns);
  state = nextOwnerTurn(state, rules);
  assert.equal(state.recoveryTurns, 1);
  assert.equal(state.sideQuestAssignments[0].turnsRemaining, maxTurns - 1);
  state = saveAndLoad(state, rules);
  state = nextOwnerTurn(state, rules);
  assert.equal(state.recoveryTurns, 0);
  assert.equal(state.health, state.maxHealth);
  assert.equal(state.sideQuestAssignments[0].turnsRemaining, maxTurns - 2);
});

test('the fifth artifact suppresses expiry and rewards without changing active quest progress', () => {
  let { state, rules } = acceptFixture();
  const quest = rules.sideQuests.quests[0];
  quest.penaltyEffects = [{ do: 'score', delta: -10 }, { do: 'credits', delta: -10 }, { do: 'health', delta: -10 }];
  state = {
    ...state,
    stage: 'ROOM_RESULT',
    artifactScore: 20,
    ship: { ...state.ship, credits: 20 },
    activeSideQuest: { ...state.activeSideQuest, acceptedThisTurn: false },
    sideQuestAssignments: state.sideQuestAssignments.map(entry => ({
      ...entry, completedSteps: ['exchange'], turnsRemaining: 1
    })),
    collectedArtifacts: rules.artifacts.map(artifact => artifact.id)
  };
  const assignment = structuredClone(state.sideQuestAssignments[0]);
  const items = [...state.sideQuestItems];
  state = reduce(state, { type: 'CONTINUE' }, rules);
  assert.equal(state.stage, 'MISSION_COMPLETE');
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  const owner = state.characters.find(player => player.id === 'player-1').gameState;
  assert.equal(owner.artifactScore, 20);
  assert.equal(owner.ship.credits, 20);
  assert.deepEqual(owner.sideQuestItems, items);
  assert.deepEqual(state.sideQuestAssignments[0], assignment);
  assert.equal(owner.activeSideQuest.questId, quest.id);
});

test('quest views expose public offers and only the active holder sees progress and target markers', () => {
  let { state, rules } = startGame(fixtureContent());
  const quest = rules.sideQuests.quests[0];
  const assignment = state.sideQuestAssignments[0];
  let screen = buildScreenView(state, rules);
  assert.deepEqual(screen.scene.params.questMarkers.map(marker => marker.type), ['available']);
  assert.equal(screen.scene.params.questMarkers[0].placeId, assignment.giver.placeId);
  assert.equal(buildPadView(state, rules).sideQuest, null);
  state = land(state, assignment, rules);
  screen = buildScreenView(state, rules);
  assert.deepEqual(screen.site.places.find(place => place.id === assignment.giver.placeId).questMarkers,
    [{ type: 'available', title: quest.title }]);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  assert.equal(buildScreenView(state, rules).encounter.title, quest.title);
  state = reduce(state, { type: 'REJECT_SIDE_QUEST' }, rules);
  assert.equal(buildScreenView(state, rules).site.places.find(place => place.id === assignment.giver.placeId)
    .questMarkers[0].type, 'available');
  state = land(state, assignment, rules);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: assignment.giver.placeId }, rules);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.match(buildScreenView(state, rules).encounter.text, /Has aceptado la misión/);

  let active;
  ({ state, active } = visitStep(state, rules));
  const padView = buildPadView(state, rules);
  assert.equal(padView.sideQuest.title, quest.title);
  assert.equal(padView.sideQuest.completed, 0);
  assert.equal(padView.sideQuest.total, quest.steps.length);
  assert.deepEqual(padView.sideQuest.items, ['Carta sellada']);
  assert.deepEqual(padView.sideQuest.reward, quest.reward);
  assert.deepEqual(padView.sideQuest.penalty, quest.penalty);
  assert.deepEqual(padView.sideQuest.clues, []);
  screen = buildScreenView(state, rules);
  assert.deepEqual(screen.site.places.find(place => place.id === active.placeId).questMarkers,
    [{ type: 'target', title: quest.title }]);
  let mapView = buildScreenView({ ...state, stage: 'GALAXY_MAP' }, rules);
  assert.deepEqual(mapView.scene.params.questMarkers.map(({ type, systemId, planetId, locationId, placeId }) =>
    ({ type, systemId, planetId, locationId, placeId })), [{
    type: 'target', ...active.destination, placeId: active.placeId
  }]);

  state = { ...state, ship: { ...state.ship, credits: 40 } };
  state = selectStep(state, rules, active);
  state = reduce(state, pad(state, rules, 'continue'), rules);
  const progress = buildPadView(state, rules).sideQuest;
  assert.equal(progress.completed, 1);
  assert.equal(progress.clues.length, 1);
  assert.match(progress.clues[0].text, /Traes la carta/);
  assert.match(progress.clues[0].text, /Recibes una respuesta/);
  assert.doesNotMatch(progress.clues[0].hint, /\{(?:giver|station)\}/);
  assert.deepEqual(progress.items, ['Carta de respuesta']);
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(buildPadView(state, rules).sideQuest, null);
  mapView = buildScreenView({ ...state, stage: 'GALAXY_MAP' }, rules);
  assert.equal(mapView.sideQuest, null);
  assert.ok(mapView.scene.params.questMarkers.every(marker => marker.type !== 'target'));
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(buildPadView(state, rules).sideQuest.completed, 1);
});

test('expiry is announced publicly after turn change and restores the available marker', () => {
  let { state, rules } = acceptFixture();
  const quest = rules.sideQuests.quests[0];
  const assignment = state.sideQuestAssignments[0];
  state = {
    ...state,
    activeSideQuest: { ...state.activeSideQuest, acceptedThisTurn: false },
    sideQuestAssignments: state.sideQuestAssignments.map(entry => ({ ...entry, turnsRemaining: 1 }))
  };
  state = reduce(state, { type: 'PASS_TURN' }, rules);
  assert.equal(state.activePlayerId, 'player-2');
  const view = buildScreenView(state, rules);
  assert.equal(view.encounter.title, quest.title);
  assert.equal(view.encounter.text, quest.narration.failure);
  assert.equal(view.sideQuest, null);
  assert.equal(view.scene.params.questMarkers[0].type, 'available');
  assert.equal(view.scene.params.questMarkers[0].placeId, assignment.giver.placeId);
  assert.deepEqual(buildPadView(state, rules).controls.map(control => control.id), ['continue']);
  assert.equal(reduce(state, { type: 'PASS_TURN' }, rules), state);
  state = reduce(state, { type: 'CONTINUE' }, rules);
  assert.equal(state.sideQuestNotice, null);
});

test('debug can force an available offer without awarding exploration score or spending resources', () => {
  let { state, rules } = startGame(fixtureContent());
  const assignment = state.sideQuestAssignments[0];
  const before = state;
  assert.equal(reduce(state, { type: 'DEBUG_FORCE_SIDE_QUEST_OFFER', questId: 'missing' }, rules), state);
  state = reduce(state, { type: 'DEBUG_FORCE_SIDE_QUEST_OFFER', questId: assignment.questId }, rules);
  assert.equal(state.interaction.kind, 'sideQuestOffer');
  assert.equal(state.currentLocationId, assignment.giver.locationId);
  assert.equal(state.site.currentPlaceId, assignment.giver.placeId);
  assert.equal(state.artifactScore, before.artifactScore);
  assert.equal(state.timeUnits, before.timeUnits);
  assert.equal(state.fuel, before.fuel);
  assert.deepEqual(state.personalVisitedLocations, before.personalVisitedLocations);
  state = reduce(state, { type: 'ACCEPT_SIDE_QUEST' }, rules);
  assert.equal(state.sideQuestAssignments[0].status, 'active');
  assert.equal(reduce(state, { type: 'DEBUG_FORCE_SIDE_QUEST_OFFER', questId: assignment.questId }, rules), state);
});
