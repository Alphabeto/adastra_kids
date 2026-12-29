import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, validateContent } from '../server/game/content.js';
import { createVisitOccupants, selectVisitEvents } from '../server/game/encounters.js';
import { generateSiteMap } from '../server/game/site-map.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { createRng } from '../shared/rng.js';
import { resolvePadAction } from '../server/game/actions.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadSave, writeSave } from '../server/game/save.js';
import { applyEffects } from '../server/game/effects.js';

const original = loadContent();
const content = {
  ...original,
  config: { ...original.config, travel: { ...original.config.travel, eventChance: 0 } }
};

function startGame(seed = 'site-test') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'CONFIRM_CHARACTERS' },
    { type: 'SELECT_MISSION', missionId: content.missions[0].id },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

function land(state, planet, locationId, rules = content) {
  return reduce({
    ...state,
    stage: 'LOCATION_MAP',
    currentSystemId: planet.systemId,
    selectedSystemId: planet.systemId,
    selectedPlanetId: planet.id,
    selectedLocationId: locationId,
    currentPlanetId: null,
    currentLocationId: null,
    position: { systemId: planet.systemId, planetId: planet.id, locationId: null },
    timeUnits: 1000
  }, { type: 'SELECT_MAP_TARGET' }, rules);
}

function rightAnswer(state) {
  return content.puzzles.find(puzzle => puzzle.id === state.interaction.puzzleId).data.answer;
}

function wrongAnswer(state) {
  const { choices, answer } = content.puzzles.find(puzzle => puzzle.id === state.interaction.puzzleId).data;
  return choices.find(choice => choice !== answer);
}

function findOccupant(site, predicate) {
  return Object.entries(site.occupants).find(([, entries]) => entries.some(predicate))?.[0];
}

test('scanner badges expose only occupant categories on the screen for unvisited places', () => {
  let state = startGame('scanner-badges');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const clue = state.keyEventAssignments.find(entry => entry.type === 'clue'
    && content.clues.find(item => item.id === entry.contentId).riddleId);
  const artifact = state.keyEventAssignments.find(entry => entry.type === 'artifact');
  const places = ['friend', 'foe', 'puzzle', 'artifact', 'empty'].map((id, index) => ({
    ...state.site.places[0], id, x: (index + 1) / 6, y: 0.5
  }));
  state = {
    ...state,
    site: {
      ...state.site,
      places,
      focusPlaceId: 'friend',
      placeStatus: Object.fromEntries(places.map(place => [place.id, 'unknown'])),
      occupants: {
        friend: [{ kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } }],
        foe: [{ kind: 'encounter', content: { type: 'random', eventId: 'zorak_aparece' } }],
        puzzle: [{ kind: 'puzzle', content: { type: 'key', keyEventId: clue.id } }],
        artifact: [{ kind: 'key', content: { type: 'key', keyEventId: artifact.id } }]
      }
    }
  };
  const screen = level => buildScreenView({ ...state, ship: { ...state.ship, scannerLevel: level } }, content);
  assert.ok(screen(0).site.places.every(place => !Object.hasOwn(place, 'badge')));
  for (const level of [1, 2]) {
    const view = screen(level);
    assert.deepEqual(view.site.places.map(place => place.badge), ['👤', '⚠', '❓', '✦', undefined]);
    const serialized = JSON.stringify(view);
    assert.ok(!serialized.includes('luma_aparece'));
    assert.ok(!serialized.includes(clue.id));
    const answer = content.puzzles.find(puzzle => puzzle.id === content.clues.find(entry => entry.id === clue.contentId).riddleId).data.answer;
    assert.ok(!serialized.includes(answer));
    const pad = JSON.stringify(buildPadView({ ...state, ship: { ...state.ship, scannerLevel: level } }, content));
    for (const badge of ['👤', '⚠', '❓', '✦']) assert.ok(!pad.includes(badge));
    assert.ok(!pad.includes(answer));
  }
  const visited = {
    ...state, ship: { ...state.ship, scannerLevel: 1 }, visitedSitePlaces: ['friend'],
    site: { ...state.site, placeStatus: { ...state.site.placeStatus, foe: 'seen', artifact: 'done' } }
  };
  const badges = buildScreenView(visited, content).site.places.map(place => place.badge);
  assert.deepEqual(badges, [undefined, '⚠', '❓', undefined, undefined]);
  const resolved = { ...visited, resolvedKeyEvents: [...visited.resolvedKeyEvents, clue.id] };
  assert.equal(buildScreenView(resolved, content).site.places.find(place => place.id === 'puzzle').badge, undefined);
  const rules = structuredClone(content);
  rules.config.scanner.occupantBadgeMinLevel = 2;
  validateContent(rules);
  assert.ok(buildScreenView({ ...state, ship: { ...state.ship, scannerLevel: 1 } }, rules).site.places.every(place => !place.badge));
});

test('hidden places cannot be selected until a referral or configured scanner level reveals them', () => {
  let state = startGame('scanner-hidden');
  const key = state.keyEventAssignments.find(entry => entry.id === 'clue:blue_orb_clue');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const hidden = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  assert.ok(!buildScreenView(state, content).site.places.some(place => place.id === hidden));
  assert.equal(reduce(state, { type: 'FOCUS_SITE_PLACE', placeId: hidden }, content), state);
  assert.equal(reduce(state, { type: 'SELECT_SITE_PLACE', placeId: hidden }, content), state);
  const levelOne = { ...state, ship: { ...state.ship, scannerLevel: 1 } };
  assert.ok(!buildScreenView(levelOne, content).site.places.some(place => place.id === hidden));
  const referred = reduce(levelOne, { type: 'EFFECTS', effects: [{ do: 'referral' }] }, content);
  assert.ok(buildScreenView(referred, content).site.places.some(place => place.id === hidden));
  assert.equal(reduce(referred, { type: 'FOCUS_SITE_PLACE', placeId: hidden }, content).site.focusPlaceId, hidden);
  assert.equal(reduce(referred, { type: 'SELECT_SITE_PLACE', placeId: hidden }, content).stage, 'ROOM_RIDDLE');
  const scanned = land({ ...state, ship: { ...state.ship, scannerLevel: 2 } }, planet, key.locationId);
  assert.ok(scanned.revealedHiddenPlaces.includes(hidden));
  assert.equal(reduce(scanned, { type: 'FOCUS_SITE_PLACE', placeId: hidden }, content).site.focusPlaceId, hidden);
  assert.equal(reduce(scanned, { type: 'SELECT_SITE_PLACE', placeId: hidden }, content).stage, 'ROOM_RIDDLE');
  const resumed = { ...state, ship: { ...state.ship, scannerLevel: 2 } };
  assert.ok(buildScreenView(resumed, content).site.places.some(place => place.id === hidden));
  assert.ok(reduce(resumed, { type: 'PASS_TURN' }, content).revealedHiddenPlaces.includes(hidden));
  const rules = structuredClone(content);
  rules.config.scanner.hiddenRevealMinLevel = 1;
  validateContent(rules);
  const configured = reduce(levelOne, { type: 'FOCUS_SITE_PLACE', placeId: hidden }, rules);
  assert.equal(configured.site.focusPlaceId, hidden);
  assert.ok(configured.revealedHiddenPlaces.includes(hidden));
});

test('friendly NPC encounters require a valid payoff', () => {
  for (const change of [
    copy => { delete copy.events.find(event => event.id === 'luma_aparece').payoff; },
    copy => { delete copy.npcs.find(npc => npc.id === 'luma').payoff; },
    copy => { copy.events.find(event => event.id === 'luma_aparece').payoff = { type: 'credits', amount: -1 }; },
    copy => { copy.events.find(event => event.id === 'luma_aparece').payoff = { type: 'item', itemId: 'missing' }; }
  ]) {
    const invalid = structuredClone(content);
    change(invalid);
    assert.throws(() => validateContent(invalid), /payoff/);
  }
});

test('informant choices reveal places, charge configured prices, and never reduce clue precision', () => {
  const rules = structuredClone(content);
  rules.config.informants = { cluePrice: 17, paidClueChance: 1, minClueLevel: 1 };
  let state = startGame('paid-informant');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const placeId = state.site.places.find(place => place.types.includes('encounter')).id;
  const clue = [...rules.clues].sort((a, b) => a.order - b.order)[0];
  state = {
    ...state,
    clueLevels: { [clue.artifactId]: 2 },
    site: { ...state.site, occupants: {
      [placeId]: [{ kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } }]
    } }
  };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, rules);
  const pad = buildPadView(state, rules);
  assert.deepEqual(pad.controls.map(control => control.id), ['ask_pieces', 'ask_place', 'help_friend', 'leave_location']);
  assert.match(pad.controls[0].label, /17 créditos/);
  const poor = { ...state, ship: { ...state.ship, credits: 16 } };
  assert.equal(resolvePadAction(poor, rules, { type: 'control', payload: { controlId: 'ask_pieces', value: true } }), null);
  assert.equal(reduce(poor, { type: 'ASK_INFORMANT', topic: 'pieces' }, rules), poor);
  const hidden = state.site.places.find(place => place.hidden);
  const revealed = reduce(state, { type: 'ASK_INFORMANT', topic: 'place' }, rules);
  assert.ok(revealed.revealedHiddenPlaces.includes(hidden.id));
  assert.ok(buildScreenView(revealed, rules).site.places.some(place => place.id === hidden.id));
  const credits = state.ship.credits;
  state = reduce(state, { type: 'ASK_INFORMANT', topic: 'pieces' }, rules);
  assert.equal(state.ship.credits, credits - 17);
  assert.equal(state.clueLevels[clue.artifactId], 3);
  assert.match(state.lastResult, /17 créditos/);
});

test('referrals identify the actual clue holder locally and remotely and stop at two hops', () => {
  let state = startGame('referral');
  const clue = [...content.clues].sort((a, b) => a.order - b.order)[0];
  const key = state.keyEventAssignments.find(entry => entry.id === `clue:${clue.id}`);
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  const location = planet.locations.find(entry => entry.id === key.locationId);
  const npc = content.npcs.find(entry => entry.id === clue.npcId);
  const remote = applyEffects(state, [{ do: 'referral' }], { content });
  assert.match(remote.fx[0].text, new RegExp(npc.name));
  assert.match(remote.fx[0].text, new RegExp(location.name));
  assert.deepEqual(state.referredClues, []);
  state = { ...remote.state, stage: 'GALAXY_MAP' };
  const markers = buildScreenView(state, content).scene.params.artifactMarkers.hinted;
  assert.ok(markers.systemIds.includes(planet.systemId));
  assert.ok(markers.planetIds.includes(planet.id));
  assert.ok(markers.locationIds.includes(location.id));
  state = land(state, planet, location.id);
  const holder = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  assert.ok(state.site.places.find(place => place.id === holder).hidden);
  assert.ok(!buildScreenView(state, content).site.places.some(place => place.id === holder));
  const local = applyEffects(state, [{ do: 'referral' }], { content });
  const holderName = state.site.places.find(place => place.id === holder).name
    .replaceAll('{planet}', planet.name).replaceAll('{location}', location.name);
  assert.equal(local.fx[0].text, `Pregunta por ${npc.name} en ${holderName}.`);
  assert.ok(local.state.revealedHiddenPlaces.includes(holder));
  assert.equal(local.state.referralHops[clue.id], 2);
  const repeated = applyEffects(local.state, [{ do: 'referral' }], { content });
  assert.equal(repeated.state.referralHops[clue.id], 2);
  assert.equal(repeated.fx[0].text, local.fx[0].text);
  const directory = mkdtempSync(path.join(tmpdir(), 'site-referral-'));
  const file = path.join(directory, 'save.json');
  try {
    writeSave(file, local.state);
    state = loadSave(file, createInitialState, content);
    state = reduce(state, { type: 'PASS_TURN' }, content);
    state = land(state, planet, location.id);
    assert.ok(buildScreenView(state, content).site.places.some(place => place.id === holder));
    assert.equal(state.referralHops[clue.id], 2);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('a fully precise clue produces a free referral to its holder', () => {
  const rules = structuredClone(content);
  rules.config.informants = { cluePrice: 17, paidClueChance: 1, minClueLevel: 1 };
  let state = startGame('referral-choice');
  const clue = [...rules.clues].sort((a, b) => a.order - b.order)[0];
  const key = state.keyEventAssignments.find(entry => entry.id === `clue:${clue.id}`);
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const holder = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  const placeId = state.site.places.find(place => !place.hidden && place.types.includes('encounter')).id;
  state = {
    ...state,
    clueLevels: { [clue.artifactId]: 3 },
    ship: { ...state.ship, credits: 0 },
    site: { ...state.site, occupants: {
      ...state.site.occupants,
      [placeId]: [{ kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } }]
    } }
  };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, rules);
  const action = resolvePadAction(state, rules, { type: 'control', payload: { controlId: 'ask_pieces', value: true } });
  assert.ok(action);
  state = reduce(state, action, rules);
  assert.equal(state.clueLevels[clue.artifactId], 3);
  assert.equal(state.ship.credits, 0);
  assert.ok(state.revealedHiddenPlaces.includes(holder));
  assert.match(state.lastResult, new RegExp(rules.npcs.find(npc => npc.id === clue.npcId).name));
});

test('friendly event rewards are applied once when helping', () => {
  for (const payoff of [
    { type: 'credits', amount: 13 },
    { type: 'score', amount: 13 },
    { type: 'item', itemId: content.items[0].id },
    { type: 'referral' }
  ]) {
    const rules = structuredClone(content);
    rules.events.find(event => event.id === 'luma_aparece').payoff = payoff;
    validateContent(rules);
    let state = startGame(`payoff-${payoff.type}`);
    const planet = state.galaxy.planets[0];
    state = land(state, planet, planet.locations[0].id);
    const placeId = state.site.places.find(place => place.types.includes('encounter')).id;
    state = { ...state, site: { ...state.site, occupants: {
      [placeId]: [{ kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } }]
    } } };
    state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, rules);
    const before = state;
    state = reduce(state, { type: 'HELP_FRIEND' }, rules);
    assert.equal(state.artifactScore, before.artifactScore + rules.config.scoring.friendlyNpc
      + (payoff.type === 'score' ? payoff.amount : 0));
    if (payoff.type === 'credits') assert.equal(state.ship.credits, before.ship.credits + payoff.amount);
    if (payoff.type === 'item') assert.ok(state.inventory.includes(payoff.itemId));
    if (payoff.type === 'referral') assert.equal(state.referredClues.length, 1);
    assert.equal(reduce(state, { type: 'HELP_FRIEND' }, rules), state);
  }
});

test('visits assign all selected content to compatible places, including shared places', () => {
  for (const type of Object.keys(content.places)) {
    for (let counter = 0; counter < 50; counter += 1) {
      const state = {
        ...createInitialState(content, 'occupants'),
        activePlayerId: 'player-1',
        encounterCounter: counter,
        keyEventAssignments: [{ id: 'clue:blue_orb_clue', type: 'clue', contentId: 'blue_orb_clue', locationId: 42 }]
      };
      const map = generateSiteMap(state.seed, 42, type, content.places, {
        requiredRoles: ['encounter', 'informant', 'key', 'puzzle']
      });
      const visit = createVisitOccupants(state, content, 42, map.places);
      assert.deepEqual(visit, createVisitOccupants(state, content, 42, map.places));
      const entries = Object.entries(visit.occupants).flatMap(([placeId, occupants]) => (
        occupants.map(occupant => ({ placeId, ...occupant }))
      ));
      for (const entry of entries) {
        const place = map.places.find(candidate => candidate.id === entry.placeId);
        if (entry.kind === 'treasure') assert.ok(place.hidden);
        else if (entry.kind !== 'extra') assert.ok(place.types.includes(entry.kind), `${type}: ${entry.kind}`);
      }
      assert.ok(map.places.every(place => visit.occupants[place.id]?.length), `${type}: lugar vacío`);
      const encounterPlaces = map.places.filter(place => !place.hidden && place.types.includes('encounter'));
      const { perLocationVisit, maxPerPlace } = content.config.encounters;
      const selected = selectVisitEvents(state, content, 42,
        Math.min(perLocationVisit, encounterPlaces.length * maxPerPlace));
      assert.deepEqual(entries.filter(entry => entry.kind === 'encounter').map(entry => entry.content.eventId).sort(),
        selected.encounters.map(entry => entry.eventId).sort());
      assert.equal(new Set(selected.encounters.map(entry => entry.eventId)).size,
        Math.min(selected.encounters.length, content.events.length));
      assert.equal(entries.filter(entry => entry.content?.keyEventId).length, 1);
      assert.equal(entries.find(entry => entry.content?.keyEventId).kind, 'puzzle');
      assert.equal(entries.filter(entry => entry.content?.type === 'bonusClue').length, selected.bonusClue ? 1 : 0);
      if (['Orbit', 'city'].includes(type)) {
        assert.ok(entries.some(entry => entry.kind === 'service'));
      }
      assert.ok(visit.encounterCounter === counter + 1);
    }
  }
});

test('configurable random encounters respect place capacity without limiting other occupants', () => {
  const state = {
    ...createInitialState(content, 'encounter-capacity'),
    activePlayerId: 'player-1',
    keyEventAssignments: [{ id: 'artifact:test', type: 'artifact', contentId: 'test', locationId: 42 }]
  };
  const places = [
    { id: 'first', types: ['encounter', 'informant', 'key', 'service'] },
    { id: 'second', types: ['encounter'] },
    { id: 'hidden', types: ['encounter'], hidden: true }
  ];
  for (const [perLocationVisit, maxPerPlace, expected] of [
    [0, 2, 0], [5, 0, 0], [1, 2, 1], [4, 2, 4], [9, 2, 4], [5, 3, 5]
  ]) {
    const rules = {
      ...content,
      config: { ...content.config, encounters: { ...content.config.encounters, perLocationVisit, maxPerPlace } }
    };
    const visit = createVisitOccupants(state, rules, 42, places);
    const entries = Object.values(visit.occupants).flat();
    assert.equal(entries.filter(entry => entry.kind === 'encounter').length, expected);
    assert.ok(Object.values(visit.occupants).every(occupants => (
      occupants.filter(entry => entry.kind === 'encounter').length <= maxPerPlace
    )));
    assert.deepEqual(visit.occupants.hidden.map(entry => entry.kind), ['treasure']);
    assert.ok(places.every(place => visit.occupants[place.id]?.length));
    assert.ok(entries.some(entry => entry.content?.keyEventId === 'artifact:test'));
    assert.ok(entries.some(entry => entry.kind === 'service'));
    assert.deepEqual(visit, createVisitOccupants(state, rules, 42, places));
  }
});

test('random riddles are distributed among compatible visible places independently of fixed clues', () => {
  const state = {
    ...createInitialState(content, 'random-riddle-placement'),
    activePlayerId: 'player-1',
    keyEventAssignments: [{ id: 'clue:blue_orb_clue', type: 'clue', contentId: 'blue_orb_clue', locationId: 42 }]
  };
  const places = [
    { id: 'first', types: ['puzzle', 'informant'] },
    { id: 'second', types: ['puzzle'] },
    { id: 'other', types: ['encounter'] },
    { id: 'hidden', types: ['puzzle'], hidden: true }
  ];
  for (const count of [0, 1, 2, 8]) {
    const rules = { ...content, config: { ...content.config, puzzles: { perLocationVisit: count } } };
    const visit = createVisitOccupants(state, rules, 42, places);
    assert.deepEqual(visit, createVisitOccupants(state, rules, 42, places));
    const puzzles = Object.entries(visit.occupants).flatMap(([placeId, entries]) => entries
      .filter(entry => entry.content?.type === 'randomPuzzle').map(entry => ({ placeId, ...entry.content })));
    assert.equal(puzzles.length, count);
    assert.ok(puzzles.every(entry => ['first', 'second'].includes(entry.placeId)));
    assert.equal(visit.occupants.hidden[0].content.keyEventId, 'clue:blue_orb_clue');
    if (count <= content.puzzles.length) assert.equal(new Set(puzzles.map(entry => entry.puzzleId)).size, count);
    if (count >= 2) assert.equal(new Set(puzzles.map(entry => entry.placeId)).size, 2);
    for (const puzzle of puzzles) {
      assert.ok(puzzle.points >= 25 && puzzle.points <= 50);
      assert.ok(puzzle.reward.type === 'credits'
        ? puzzle.reward.amount >= 25 && puzzle.reward.amount <= 50
        : puzzle.reward.type === 'health' && puzzle.reward.amount >= 5 && puzzle.reward.amount <= 10);
    }
  }
  const noCompatiblePlace = createVisitOccupants({ ...state, keyEventAssignments: [] }, content, 42, [places[0], places[2]]
    .map(place => ({ ...place, types: place.types.filter(type => type !== 'puzzle') })));
  assert.ok(Object.values(noCompatiblePlace.occupants).flat().every(entry => entry.content?.type !== 'randomPuzzle'));
  const compatible = content.puzzles.filter(puzzle => puzzle.difficulty.adult).length;
  const many = { ...content, config: { ...content.config, puzzles: { perLocationVisit: compatible + 2 } } };
  const singlePlace = createVisitOccupants(state, many, 42, [places[0], places[2], places[3]]);
  const drawn = singlePlace.occupants.first.filter(entry => entry.content?.type === 'randomPuzzle');
  assert.equal(new Set(drawn.slice(0, compatible).map(entry => entry.content.puzzleId)).size, compatible);
});

test('random riddles award points and credits or capped health without resolving clues', () => {
  const found = new Set();
  for (let attempt = 0; attempt < 100 && found.size < 2; attempt += 1) {
    let state = startGame(`random-riddle-${attempt}`);
    const planet = state.galaxy.planets[0];
    state = land(state, planet, planet.locations[0].id);
    const placeId = findOccupant(state.site, entry => entry.content?.type === 'randomPuzzle');
    const occupant = state.site.occupants[placeId].find(entry => entry.content?.type === 'randomPuzzle');
    const { reward, points, puzzleId } = occupant.content;
    if (found.has(reward.type)) continue;
    state = {
      ...state,
      health: 98,
      ship: { ...state.ship, scannerLevel: 1 },
      site: { ...state.site, occupants: { [placeId]: [occupant] } }
    };
    assert.equal(buildScreenView(state, content).site.places.find(place => place.id === placeId).badge, '❓');
    state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
    assert.equal(state.stage, 'ROOM_RIDDLE');
    if (state.interaction.disposition !== 'friendly') continue;
    found.add(reward.type);
    const puzzle = content.puzzles.find(entry => entry.id === puzzleId);
    assert.equal(buildScreenView(state, content).encounter.text, puzzle.data.question);
    assert.equal(buildPadView(state, content).controls[0].id, 'riddle_answer');
    const before = state;
    const failed = reduce(state, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.choices.find(choice => choice !== puzzle.data.answer) }, content);
    assert.equal(failed.stage, 'ROOM_RESULT');
    assert.equal(failed.lastResult, 'Lo siento. Esa no es la respuesta correcta');
    assert.deepEqual(buildPadView(failed, content).controls.map(entry => entry.id).sort(), ['continue', 'leave_location']);
    assert.equal(failed.artifactScore, before.artifactScore);
    assert.equal(failed.ship.credits, before.ship.credits);
    assert.equal(failed.health, before.health);
    assert.equal(failed.site.occupants[placeId], undefined);
    assert.equal(reduce(failed, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content), failed);
    const continued = reduce(failed, { type: 'CONTINUE' }, content);
    assert.equal(reduce(continued, { type: 'SELECT_SITE_PLACE', placeId }, content).lastResult, 'Nada interesante aquí.');
    const legacyInteraction = { ...before.interaction };
    delete legacyInteraction.disposition;
    const legacy = reduce({ ...before, interaction: legacyInteraction }, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content);
    assert.equal(legacy.artifactScore, before.artifactScore + points);
    const directory = mkdtempSync(path.join(tmpdir(), 'site-riddle-'));
    const file = path.join(directory, 'save.json');
    try {
      writeSave(file, state);
      state = loadSave(file, createInitialState, content);
    } finally {
      rmSync(file, { force: true });
      rmdirSync(directory);
    }
    assert.deepEqual(state.interaction.reward, reward);
    state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content);
    assert.equal(state.stage, 'ROOM_RESULT');
    assert.equal(state.artifactScore, before.artifactScore + points);
    assert.deepEqual(state.revealedClues, before.revealedClues);
    assert.deepEqual(state.resolvedKeyEvents, before.resolvedKeyEvents);
    assert.equal(state.ship.credits, before.ship.credits + (reward.type === 'credits' ? reward.amount : 0));
    assert.equal(state.health, reward.type === 'health' ? 100 : before.health);
    assert.match(state.lastResult, reward.type === 'credits' ? /créditos/ : /salud/);
    assert.equal(state.site.occupants[placeId], undefined);
    const repeated = reduce(state, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content);
    assert.equal(repeated.artifactScore, state.artifactScore);
  }
  assert.deepEqual([...found].sort(), ['credits', 'health']);
});

test('random riddle disposition is chosen on reveal and hostile penalties apply only on failure', () => {
  const rules = structuredClone(content);
  rules.config.puzzles.friendlyImage = '/img/riddle/test-friendly.png';
  rules.config.puzzles.hostileImage = '/img/riddle/test-hostile.png';
  let state = startGame('riddle-disposition');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id, rules);
  const placeId = findOccupant(state.site, entry => entry.content?.type === 'randomPuzzle');
  const occupant = state.site.occupants[placeId].find(entry => entry.content?.type === 'randomPuzzle');
  const puzzle = rules.puzzles.find(entry => entry.id === occupant.content.puzzleId);
  state = { ...state, health: 100, timeUnits: 500, site: { ...state.site, occupants: { [placeId]: [occupant] } } };
  const variants = {};
  for (let attempt = 0; attempt < 100 && Object.keys(variants).length < 2; attempt += 1) {
    const revealed = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, rules);
    variants[revealed.interaction.disposition] = revealed;
  }
  assert.deepEqual(Object.keys(variants).sort(), ['friendly', 'hostile']);
  for (const [disposition, revealed] of Object.entries(variants)) {
    const screen = buildScreenView(revealed, rules);
    assert.equal(screen.encounter.visual.image, rules.config.puzzles[`${disposition}Image`]);
    assert.equal(screen.encounter.title, disposition === 'friendly' ? 'Acertijo amistoso' : 'Acertijo hostil');
    assert.notEqual(screen.encounter.visual.image, puzzle.image);
  }

  const directory = mkdtempSync(path.join(tmpdir(), 'hostile-riddle-'));
  const file = path.join(directory, 'save.json');
  let hostile;
  try {
    writeSave(file, variants.hostile);
    hostile = loadSave(file, createInitialState, rules);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
  assert.equal(hostile.interaction.disposition, 'hostile');
  const solved = reduce(hostile, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, rules);
  assert.equal(solved.stage, 'ROOM_RESULT');
  assert.equal(solved.artifactScore, hostile.artifactScore);
  assert.equal(solved.ship.credits, hostile.ship.credits);
  assert.equal(solved.health, hostile.health);
  assert.equal(solved.timeUnits, hostile.timeUnits);
  assert.match(solved.lastResult, /evitado el peligro/);
  const wrongAnswer = puzzle.data.choices.find(choice => choice !== puzzle.data.answer);
  const failed = reduce(hostile, { type: 'RESOLVE_RIDDLE', answer: wrongAnswer }, rules);
  assert.equal(failed.stage, 'ROOM_RESULT');
  assert.ok(hostile.health - failed.health >= 10 && hostile.health - failed.health <= 30);
  assert.equal(failed.timeUnits, hostile.timeUnits - 50);
  assert.equal(failed.artifactScore, hostile.artifactScore);
  assert.equal(failed.ship.credits, hostile.ship.credits);
  assert.match(failed.lastResult, /Lo siento\. Esa no es la respuesta correcta.*salud.*50 unidades de tiempo/);
  assert.equal(failed.site.occupants[placeId], undefined);
  assert.deepEqual(buildPadView(failed, rules).controls.map(entry => entry.id).sort(), ['continue', 'leave_location']);
  assert.equal(reduce(failed, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, rules), failed);
  const lowTime = reduce({ ...hostile, timeUnits: 17 }, { type: 'RESOLVE_RIDDLE', answer: wrongAnswer }, rules);
  assert.equal(lowTime.timeUnits, 0);
  assert.match(lowTime.lastResult, /17 unidades de tiempo/);
  const defeated = reduce({ ...hostile, health: 1 }, { type: 'RESOLVE_RIDDLE', answer: wrongAnswer }, rules);
  assert.equal(defeated.health, 0);
  assert.equal(defeated.recoveryTurns, 2);
});

test('returning to a location generates new random riddle occupants', () => {
  let state = startGame('return-riddles');
  const planet = state.galaxy.planets[0];
  const locationId = planet.locations[0].id;
  state = land(state, planet, locationId);
  const places = state.site.places;
  const first = Object.values(state.site.occupants).flat()
    .filter(entry => entry.content?.type === 'randomPuzzle');
  assert.equal(first.length, content.config.puzzles.perLocationVisit);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  const expected = createVisitOccupants(state, content, locationId, places);
  state = land(state, planet, locationId);
  assert.deepEqual(state.site.occupants, expected.occupants);
  const second = Object.values(state.site.occupants).flat()
    .filter(entry => entry.content?.type === 'randomPuzzle');
  assert.equal(second.length, first.length);
  assert.notDeepEqual(second, first);
});

test('a failed random riddle does not consume a separate fixed clue using the same riddle', () => {
  let state = startGame('same-riddle-different-occupants');
  const key = state.keyEventAssignments.find(entry => entry.id === 'clue:blue_orb_clue');
  const clue = content.clues.find(entry => entry.id === key.contentId);
  const puzzle = content.puzzles.find(entry => entry.id === clue.riddleId);
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const fixedPlace = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  const randomPlace = state.site.places.find(place => !place.hidden && place.types.includes('puzzle'));
  state = {
    ...state,
    revealedHiddenPlaces: [...state.revealedHiddenPlaces, fixedPlace],
    site: {
      ...state.site,
      occupants: {
        ...state.site.occupants,
        [randomPlace.id]: [{
          kind: 'puzzle', content: { type: 'randomPuzzle', puzzleId: puzzle.id, points: 25, reward: { type: 'credits', amount: 25 } }
        }]
      }
    }
  };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: randomPlace.id }, content);
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.choices.find(choice => choice !== puzzle.data.answer) }, content);
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), fixedPlace);
  assert.ok(!state.resolvedKeyEvents.includes(key.id));
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: fixedPlace }, content);
  assert.equal(state.stage, 'ROOM_RIDDLE');
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content);
  assert.ok(state.resolvedKeyEvents.includes(key.id));
});

test('encounter draws repeat only after the event catalogue is exhausted', () => {
  const rules = {
    ...content,
    events: content.events.slice(0, 2),
    config: { ...content.config, encounters: { ...content.config.encounters, perLocationVisit: 5 } }
  };
  const state = { ...createInitialState(rules, 'repeat-encounters'), activePlayerId: 'player-1' };
  const encounters = selectVisitEvents(state, rules, 42).encounters;
  assert.equal(encounters.length, 5);
  assert.equal(new Set(encounters.slice(0, 2).map(entry => entry.eventId)).size, 2);
  assert.equal(new Set(encounters.slice(2, 4).map(entry => entry.eventId)).size, 2);
});

test('returning to a location replaces its previous random occupants', () => {
  const rules = {
    ...content,
    config: { ...content.config, encounters: { ...content.config.encounters, perLocationVisit: 4, maxPerPlace: 1 } }
  };
  let state = startGame('regenerate-occupants');
  const planet = state.galaxy.planets[0];
  const locationId = planet.locations[0].id;
  state = land(state, planet, locationId, rules);
  const places = state.site.places;
  const expectedCount = Math.min(4, places.filter(place => !place.hidden && place.types.includes('encounter')).length);
  assert.equal(Object.values(state.site.occupants).flat().filter(entry => entry.kind === 'encounter').length, expectedCount);
  const placeId = places.find(place => place.types.includes('encounter')).id;
  state = {
    ...state,
    site: {
      ...state.site,
      occupants: { ...state.site.occupants, [placeId]: [{ kind: 'encounter', content: { type: 'random', eventId: 'old-visit' } }] }
    }
  };
  state = reduce(state, { type: 'LEAVE_LOCATION' }, rules);
  const expected = createVisitOccupants(state, rules, locationId, places);
  state = land(state, planet, locationId, rules);
  assert.deepEqual(state.site.occupants, expected.occupants);
  assert.equal(state.encounterCounter, expected.encounterCounter);
  assert.equal(Object.values(state.site.occupants).flat().filter(entry => entry.kind === 'encounter').length, expectedCount);
});

test('extra clues retain the seeded one-third chance and scanner bonus', () => {
  const state = { ...createInitialState(content, 'scanner'), activePlayerId: 'player-1' };
  for (let counter = 0; counter < 300; counter += 1) {
    let encounters;
    for (const level of [0, 1, 2]) {
      const visitState = { ...state, encounterCounter: counter, ship: { ...state.ship, scannerLevel: level } };
      const visit = selectVisitEvents(visitState, content, 42);
      const rng = createRng(`${state.seed}:${state.activePlayerId}:42:clue:${counter}`);
      const bonus = level ? content.upgrades.scanner[level - 1].effects.clueChanceBonus : 0;
      assert.equal(Boolean(visit.bonusClue), rng() < 1 / 3 + bonus);
      if (encounters) assert.deepEqual(visit.encounters, encounters);
      encounters = visit.encounters;
    }
  }
});

test('fixed clue stays on the same place after leaving and until its riddle is solved', () => {
  let state = startGame();
  const key = state.keyEventAssignments.find(entry => entry.id === 'clue:blue_orb_clue');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const placeId = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  assert.ok(placeId);
  assert.equal(state.site.placeStatus[placeId], 'unknown');
  assert.equal(buildScreenView(state, content).site.places.find(place => place.id === placeId), undefined);
  state = reduce(state, { type: 'EFFECTS', effects: [{ do: 'referral' }] }, content);
  assert.equal(buildScreenView(state, content).site.places.find(place => place.id === placeId).discovery, null);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_RIDDLE');
  assert.equal(state.site.discoveries[placeId], 'clue');
  assert.equal(buildScreenView(state, content).site.focus, placeId);
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: wrongAnswer(state) }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.ok(!state.resolvedKeyEvents.includes(key.id));
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), undefined);
  assert.equal(reduce(state, { type: 'RESOLVE_RIDDLE', answer: 'Una mesa' }, content), state);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = land(state, planet, key.locationId);
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), placeId);
  assert.equal(state.site.placeStatus[placeId], 'seen');
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: rightAnswer(state) }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.ok(state.resolvedKeyEvents.includes(key.id));
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), undefined);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.stage, 'ROOM_SCENE');
  assert.equal(buildScreenView(state, content).site.places.find(place => place.id === placeId).discovery, 'clue');
});

test('landing, selecting an encounter on the pad, returning to the map and leaving', () => {
  let state;
  let placeId;
  for (let index = 0; index < 30 && !placeId; index += 1) {
    state = startGame(`site-flow-${index}`);
    const planet = state.galaxy.planets[0];
    state = land(state, planet, planet.locations[0].id);
    placeId = Object.entries(state.site.occupants).find(([, entries]) => {
      const occupant = entries.find(entry => entry.kind !== 'service');
      return occupant?.content?.type === 'random'
        && content.events.find(event => event.id === occupant.content.eventId)?.type === 'event';
    })?.[0];
  }
  assert.ok(placeId);
  assert.equal(reduce(state, { type: 'FINISH_SITE' }, content), state);
  state = reduce(state, { type: 'FOCUS_SITE_PLACE', placeId }, content);
  const pad = (controlId, value) => resolvePadAction(state, content, {
    type: 'control', payload: { controlId, value }
  });
  state = reduce(state, pad('mapNavigation', 'select'), content);
  assert.equal(state.stage, 'ROOM_RESULT');
  const screen = buildScreenView(state, content);
  assert.ok(screen.encounter.text);
  assert.equal(screen.site.focus, placeId);
  assert.notEqual(state.site.placeStatus[placeId], 'unknown');
  state = reduce(state, pad('continue', true), content);
  assert.equal(state.stage, 'ROOM_SCENE');
  assert.equal(state.site.focusPlaceId, placeId);
  state = reduce(state, pad('mapNavigation', 'zoomOut'), content);
  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(state.site, null);
});

test('helping a place occupant scores once and returns to the same place', () => {
  let state = startGame('help-at-place');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const placeId = state.site.places.find(place => place.types.includes('encounter')).id;
  state = {
    ...state,
    site: {
      ...state.site,
      occupants: { [placeId]: [{ kind: 'encounter', content: { type: 'random', eventId: 'luma_aparece' } }] }
    }
  };
  const score = state.artifactScore;
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_DIALOGUE');
  assert.equal(buildScreenView(state, content).encounter.visual.id, 'luma');
  assert.equal(buildScreenView(state, content).site.focus, placeId);
  state = reduce(state, { type: 'HELP_FRIEND' }, content);
  assert.equal(state.artifactScore, score + content.config.scoring.friendlyNpc);
  assert.equal(state.site.placeStatus[placeId], 'done');
  state = reduce(state, { type: 'HELP_FRIEND' }, content);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.site.focusPlaceId, placeId);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.artifactScore, score + content.config.scoring.friendlyNpc);
});

test('all selectable places score once per player and location across saves and revisits', () => {
  let state = startGame('complete-places');
  const planet = state.galaxy.planets[0];
  const locationId = planet.locations[0].id;
  state = land(state, planet, locationId);
  state = { ...state, revealedHiddenPlaces: state.site.places.filter(place => place.hidden).map(place => place.id) };
  const visitAll = initial => {
    let current = { ...initial, timeUnits: 1000, site: { ...initial.site, occupants: {} } };
    for (const place of current.site.places.filter(entry => entry.selectable !== false)) {
      current = reduce(current, { type: 'SELECT_SITE_PLACE', placeId: place.id }, content);
      current = reduce(current, { type: 'CONTINUE' }, content);
    }
    return current;
  };
  const before = state.artifactScore;
  const focusedOnly = state.site.places[0].id;
  state = reduce(state, { type: 'FOCUS_SITE_PLACE', placeId: focusedOnly }, content);
  assert.ok(!state.visitedSitePlaces.includes(focusedOnly));
  const noTime = reduce({ ...state, timeUnits: 0 }, { type: 'SELECT_SITE_PLACE', placeId: focusedOnly }, content);
  assert.equal(noTime.stage, 'ROOM_RESULT');
  assert.ok(!noTime.visitedSitePlaces.includes(focusedOnly));
  assert.equal(noTime.artifactScore, before);
  state = visitAll(state);
  assert.equal(state.artifactScore, before + content.config.scoring.completePlaces);
  assert.ok(state.completedLocations.includes(locationId));
  const dir = mkdtempSync(path.join(tmpdir(), 'site-score-'));
  const file = path.join(dir, 'save.json');
  try {
    writeSave(file, state);
    state = loadSave(file, createInitialState, content);
    state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
    state = visitAll(land(state, planet, locationId));
    assert.equal(state.artifactScore, before + content.config.scoring.completePlaces);
    state = reduce(state, { type: 'PASS_TURN' }, content);
    state = land(state, planet, locationId);
    const teammateBefore = state.artifactScore;
    state = visitAll(state);
    assert.equal(state.artifactScore, teammateBefore + content.config.scoring.completePlaces);
    state = reduce(state, { type: 'PASS_TURN' }, content);
    assert.equal(state.artifactScore, before + content.config.scoring.completePlaces);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(dir);
  }
});

test('fixed artifacts award their finder once and are shared', () => {
  let state = startGame('artifact-site');
  const key = state.keyEventAssignments.find(entry => entry.type === 'artifact');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const placeId = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  const score = state.artifactScore;
  const credits = state.ship.credits;
  assert.equal(buildScreenView(state, content).site.places.find(place => place.id === placeId).discovery, null);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.equal(state.site.discoveries[placeId], 'artifact');
  assert.ok(state.collectedArtifacts.includes(key.contentId));
  assert.ok(state.resolvedKeyEvents.includes(key.id));
  assert.equal(state.artifactScore, score + content.artifacts.find(entry => entry.id === key.contentId).score);
  assert.equal(state.ship.credits, credits + content.config.scoring.artifactCredits);
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = land(state, planet, key.locationId);
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), undefined);
});

test('a clue resolved by another player cannot be scored again from an interrupted riddle', () => {
  let state = startGame('shared-clue-site');
  const key = state.keyEventAssignments.find(entry => entry.id === 'clue:blue_orb_clue');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const placeId = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  state = reduce(state, { type: 'EFFECTS', effects: [{ do: 'referral' }] }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = land(state, planet, key.locationId);
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), placeId);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  const answer = rightAnswer(state);
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer }, content);
  assert.ok(state.resolvedKeyEvents.includes(key.id));
  state = reduce(state, { type: 'PASS_TURN' }, content);
  const score = state.artifactScore;
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: rightAnswer(state) }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.equal(state.artifactScore, score);
  assert.match(state.lastResult, /ya se ha descubierto/);
});

test('multiple occupants resolve separately and an empty place produces a result', () => {
  let state = startGame('multiple');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const placeId = state.site.places.find(place => place.types.includes('encounter')).id;
  state = {
    ...state,
    site: {
      ...state.site,
      occupants: {
        [placeId]: [
          { kind: 'encounter', content: { type: 'random', eventId: 'senal_misteriosa' } },
          { kind: 'encounter', content: { type: 'random', eventId: 'descubrimiento_cientifico' } },
          { kind: 'service', content: null }
        ]
      }
    }
  };
  const credits = state.ship.credits;
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.ship.credits, credits + 20);
  assert.equal(state.site.placeStatus[placeId], 'seen');
  assert.equal(state.site.occupants[placeId].length, 2);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.ship.credits, credits + 30);
  assert.equal(state.site.placeStatus[placeId], 'done');
  assert.deepEqual(state.site.occupants[placeId], [{ kind: 'service', content: null }]);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = { ...state, site: { ...state.site, occupants: {} } };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.equal(state.lastResult, 'Nada interesante aquí.');
});

test('moving between empty places costs travel time, but revisiting the current completed place is free', () => {
  let state = startGame('place-travel');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const [first, second] = state.site.places;
  state = { ...state, site: { ...state.site, occupants: {} } };
  const start = state.timeUnits;
  const { placeTravel, explore } = content.config.timeUnits.costs;
  state = reduce(state, { type: 'FOCUS_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.timeUnits, start);
  assert.equal(buildScreenView(state, content).site.cost, placeTravel + explore);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.timeUnits, start - placeTravel - explore);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(buildScreenView(state, content).site.cost, 0);
  assert.match(buildPadView(state, content).prompt, /0 unidades de tiempo/);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.timeUnits, start - placeTravel - explore);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'FOCUS_SITE_PLACE', placeId: second.id }, content);
  assert.equal(state.timeUnits, start - placeTravel - explore);
  assert.equal(buildScreenView(state, content).site.cost, placeTravel);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: second.id }, content);
  assert.equal(state.timeUnits, start - 2 * placeTravel - explore);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = { ...state, timeUnits: placeTravel - 1 };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.match(state.lastResult, /No tienes suficiente tiempo/);
  assert.equal(state.site.currentPlaceId, second.id);
});

test('site controls validate current view, charge occupied selections, and preserve focus on failure', () => {
  let state = startGame('pad-site');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const [first, second, scenery] = state.site.places;
  state = {
    ...state,
    fuel: 0,
    site: {
      ...state.site,
      places: [
        { ...first, x: 0.2, y: 0.5 },
        { ...second, x: 0.8, y: 0.5 },
        { ...scenery, x: 0.3, y: 0.5, selectable: false }
      ],
      focusPlaceId: first.id,
      occupants: { [second.id]: [{ kind: 'encounter', content: { type: 'random', eventId: 'descubrimiento_cientifico' } }] },
      explorationPaid: true
    }
  };
  const action = (controlId, value) => resolvePadAction(state, content, { type: 'control', payload: { controlId, value } });
  const pad = buildPadView(state, content);
  assert.equal(pad.controls[0].siteControls, true);
  assert.ok(!JSON.stringify(pad).includes(first.name));
  assert.equal(action('mapNavigation', 'zoomIn'), null);
  assert.equal(action('mapNavigation', 'home'), null);
  assert.equal(action('continue', true), null);
  assert.equal(action('leave_location', true), null);
  assert.equal(action('leave_location', false), null);
  const menuState = { ...state, serviceMenuOpen: true };
  assert.equal(resolvePadAction(menuState, content, { type: 'control', payload: { controlId: 'mapNavigation', value: 'select' } }), null);
  assert.equal(resolvePadAction(menuState, content, { type: 'control', payload: { controlId: 'mapNavigation', value: 'right' } }), null);
  const initialTime = state.timeUnits;
  state = reduce(state, action('mapNavigation', 'right'), content);
  assert.equal(state.site.focusPlaceId, second.id);
  assert.equal(state.timeUnits, initialTime);
  const screen = buildScreenView(state, content);
  assert.equal(screen.site.focus, second.id);
  assert.ok(screen.site.places.find(place => place.id === second.id).name);
  assert.equal(Object.hasOwn(screen.site.places.find(place => place.id === first.id), 'name'), false);
  assert.equal(screen.site.player.placeId, second.id);
  const cost = content.config.timeUnits.costs.placeTravel;
  state = { ...state, timeUnits: cost - 1 };
  state = reduce(state, action('mapNavigation', 'select'), content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.match(state.lastResult, /No tienes suficiente tiempo/);
  assert.equal(state.site.focusPlaceId, second.id);
  assert.equal(state.site.currentPlaceId, null);
  assert.equal(state.fuel, 0);
  state = reduce(state, action('continue', true), content);
  state = { ...state, timeUnits: cost };
  state = reduce(state, action('mapNavigation', 'select'), content);
  assert.equal(state.timeUnits, 0);
  assert.equal(state.fuel, 0);
  assert.equal(state.site.currentPlaceId, second.id);
  assert.equal(buildScreenView({ ...state, stage: 'ROOM_SCENE' }, content).site.player.placeId, second.id);
  state = reduce(state, action('continue', true), content);
  const beforeLeave = state.timeUnits;
  state = reduce(state, action('mapNavigation', 'zoomOut'), content);
  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(state.timeUnits, beforeLeave);
  assert.equal(state.fuel, 0);
  assert.equal(action('leave_location', true), null);
});

test('screen map includes only players with a saved focus in the same location', () => {
  let state = startGame('nearby-players');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const [first, second] = state.site.places;
  const other = state.characters[1];
  const saved = {
    ...other.gameState,
    position: { systemId: planet.systemId, planetId: planet.id, locationId: state.currentLocationId },
    site: { ...state.site, focusPlaceId: second.id }
  };
  state = {
    ...state,
    site: { ...state.site, focusPlaceId: first.id },
    characters: state.characters.map(player => player.id === other.id ? { ...player, gameState: saved } : player)
  };
  const screen = buildScreenView(state, content);
  assert.equal(screen.site.player.placeId, first.id);
  assert.deepEqual(screen.site.nearbyPlayers.map(player => [player.id, player.placeId]), [[other.id, second.id]]);
  const elsewhere = {
    ...state,
    characters: state.characters.map(player => player.id === other.id
      ? { ...player, gameState: { ...saved, position: { ...saved.position, locationId: 'other' } } } : player)
  };
  assert.deepEqual(buildScreenView(elsewhere, content).site.nearbyPlayers, []);
});

test('occupied place travel is added to the first exploration cost, including on revisits', () => {
  let state = startGame('occupied-cost');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const placeId = state.site.focusPlaceId;
  const occupant = { kind: 'encounter', content: { type: 'random', eventId: 'descubrimiento_cientifico' } };
  state = { ...state, site: { ...state.site, occupants: { [placeId]: [occupant, occupant] } } };
  const cost = content.config.timeUnits.costs.placeTravel;
  const explore = content.config.timeUnits.costs.explore;
  const initialTime = state.timeUnits;
  const fuel = state.fuel;
  assert.match(buildPadView(state, content).prompt, new RegExp(`${cost + explore} unidades de tiempo`));
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.timeUnits, initialTime - cost - explore);
  assert.equal(state.fuel, fuel);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.timeUnits, initialTime - 2 * cost - explore);
  assert.equal(state.fuel, fuel);
});

test('reselecting the current hospital or repair place is free, even with another occupant', () => {
  for (const kind of ['service', 'hospital']) {
    let state = startGame(`same-place-${kind}`);
    const planet = state.galaxy.planets.find(entry => entry.locations.some(location => location.type === 'city'));
    const location = planet.locations.find(entry => entry.type === 'city');
    state = land(state, planet, location.id);
    const placeId = findOccupant(state.site, entry => entry.kind === kind);
    assert.ok(placeId);
    state = {
      ...state,
      site: {
        ...state.site,
        focusPlaceId: placeId,
        currentPlaceId: placeId,
        explorationPaid: true,
        placeStatus: { ...state.site.placeStatus, [placeId]: 'seen' },
        occupants: {
          ...state.site.occupants,
          [placeId]: [
            { kind: 'encounter', content: { type: 'random', eventId: 'descubrimiento_cientifico' } },
            { kind, content: null }
          ]
        }
      }
    };
    const start = state.timeUnits;
    assert.equal(buildScreenView(state, content).site.cost, 0);
    assert.match(buildPadView(state, content).prompt, /0 unidades de tiempo/);
    state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
    assert.equal(state.timeUnits, start);
    state = reduce(state, { type: 'CONTINUE' }, content);
    state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
    assert.equal(state.timeUnits, start);
    if (kind === 'service') {
      assert.equal(state.serviceMenuOpen, false);
      assert.ok(buildPadView(state, content).controls.some(control => control.id === 'open_upgrades'));
    } else {
      assert.equal(state.healthMenuOpen, true);
    }
    const otherPlace = state.site.places.find(place => place.id !== placeId && place.selectable !== false);
    const moved = { ...state, stage: 'ROOM_SCENE', serviceMenuOpen: false, healthMenuOpen: false,
      site: { ...state.site, currentPlaceId: otherPlace.id } };
    assert.equal(buildScreenView(moved, content).site.cost, content.config.timeUnits.costs.placeTravel);
    assert.equal(reduce(moved, { type: 'SELECT_SITE_PLACE', placeId }, content).timeUnits,
      start - content.config.timeUnits.costs.placeTravel);
  }
});

test('hidden places always give a treasure: a pending clue or a resource reward', () => {
  let state = startGame('hidden-treasure');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const placeId = state.site.places.find(place => place.hidden).id;
  state = { ...state, fuel: 1, revealedHiddenPlaces: [placeId] };
  const visit = (treasure, overrides = {}) => reduce({
    ...state,
    ...overrides,
    site: { ...state.site, occupants: { [placeId]: [{ kind: 'treasure', content: { type: 'treasure', roll: 1, ...treasure } }] } }
  }, { type: 'SELECT_SITE_PLACE', placeId }, content);

  const fuel = { clueId: null, reward: { type: 'fuel', amount: 2 } };
  assert.equal(visit(fuel).fuel, 3);
  assert.equal(visit(fuel, { fuel: state.ship.fuelMax }).ship.credits, state.ship.credits + 25);
  assert.equal(visit({ clueId: null, reward: { type: 'score', amount: 15 } }, { scoredSiteLocations: [state.currentLocationId] })
    .artifactScore, state.artifactScore + 15);

  const clue = content.clues[0];
  const hint = { clueId: clue.id, reward: { type: 'credits', amount: 30 } };
  assert.ok(visit(hint).clueLevels[clue.artifactId] >= 0);
  assert.equal(visit(hint, { collectedArtifacts: [clue.artifactId] }).ship.credits, state.ship.credits + 30);

  const revisit = createVisitOccupants({ ...state, visitedSitePlaces: [placeId] }, content, state.currentLocationId, state.site.places);
  assert.ok(!revisit.occupants[placeId]?.some(entry => entry.kind === 'treasure'));
});

test('service is activated at its place and per-player sites survive turn changes', () => {
  let state = startGame('service-site');
  const planet = state.galaxy.planets.find(entry => entry.locations.some(location => location.type === 'Orbit'));
  const location = planet.locations.find(entry => entry.type === 'Orbit');
  state = land(state, planet, location.id);
  const placeId = findOccupant(state.site, entry => entry.kind === 'service');
  state = { ...state, ship: { ...state.ship, hull: 80, credits: 100 } };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.serviceMenuOpen, false);
  assert.ok(buildPadView(state, content).controls.some(control => control.id === 'open_services'));
  state = reduce(state, { type: 'OPEN_SERVICES' }, content);
  const otherPlace = state.site.places.find(place => place.id !== placeId);
  const wrongFocus = { ...state, site: { ...state.site, focusPlaceId: otherPlace.id } };
  assert.equal(reduce(wrongFocus, { type: 'SHIP_SERVICE', serviceId: 'repair' }, content).ship.hull, 80);
  const wrongLocation = { ...state, site: { ...state.site, locationId: 'other-location' } };
  assert.equal(reduce(wrongLocation, { type: 'SHIP_SERVICE', serviceId: 'repair' }, content).ship.hull, 80);
  state = reduce(state, { type: 'SHIP_SERVICE', serviceId: 'repair' }, content);
  assert.equal(state.ship.hull, 90);
  state = reduce(state, { type: 'CLOSE_SERVICES' }, content);
  const site = state.site;
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.site, null);
  assert.deepEqual(state.revealedHiddenPlaces, []);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.deepEqual(state.site, site);
  assert.equal(state.site.placeStatus[placeId], 'seen');
});
