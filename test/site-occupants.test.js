import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { createVisitOccupants, selectVisitEvents } from '../server/game/encounters.js';
import { generateSiteMap } from '../server/game/site-map.js';
import { createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { createRng } from '../shared/rng.js';

const original = loadContent();
const content = {
  ...original,
  config: { ...original.config, travel: { ...original.config.travel, eventChance: 0 } }
};

function startGame(seed = 'site-test') {
  let state = createInitialState(content, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'CONFIRM_CHARACTERS' },
    { type: 'SELECT_MISSION', missionId: content.missions[0].id },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  return state;
}

function land(state, planet, locationId) {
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
  }, { type: 'SELECT_MAP_TARGET' }, content);
}

function findOccupant(site, predicate) {
  return Object.entries(site.occupants).find(([, entries]) => entries.some(predicate))?.[0];
}

test('visits assign all selected content to compatible places, including shared places', () => {
  for (const type of Object.keys(content.places)) {
    for (let counter = 0; counter < 50; counter += 1) {
      const state = {
        ...createInitialState(content, 'occupants'),
        activePlayerId: 'player-1',
        encounterCounter: counter,
        keyEventAssignments: [{ id: 'clue:pista_nucleo', type: 'clue', contentId: 'pista_nucleo', locationId: 42 }]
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
        assert.ok(place.types.includes(entry.kind), `${type}: ${entry.kind}`);
      }
      const selected = selectVisitEvents(state, content, 42);
      assert.deepEqual(entries.filter(entry => entry.kind === 'encounter').map(entry => entry.content.eventId).sort(),
        selected.encounters.map(entry => entry.eventId).sort());
      assert.equal(new Set(selected.encounters.map(entry => entry.eventId)).size, 2);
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
  const key = state.keyEventAssignments.find(entry => entry.id === 'clue:pista_nucleo');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const placeId = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  assert.ok(placeId);
  assert.equal(state.site.placeStatus[placeId], 'unknown');
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_RIDDLE');
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: 'Un pez' }, content);
  assert.equal(state.stage, 'ROOM_RIDDLE');
  assert.ok(!state.resolvedKeyEvents.includes(key.id));
  state = reduce(state, { type: 'LEAVE_LOCATION' }, content);
  state = land(state, planet, key.locationId);
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), placeId);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: 'Una mesa' }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.ok(state.resolvedKeyEvents.includes(key.id));
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), undefined);
  state = reduce(state, { type: 'CONTINUE' }, content);
  assert.equal(state.stage, 'ROOM_SCENE');
});

test('fixed artifacts award their finder once and are shared', () => {
  let state = startGame('artifact-site');
  const key = state.keyEventAssignments.find(entry => entry.type === 'artifact');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const placeId = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  const score = state.artifactScore;
  const credits = state.ship.credits;
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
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
  const key = state.keyEventAssignments.find(entry => entry.id === 'clue:pista_nucleo');
  const planet = state.galaxy.planets.find(entry => entry.id === key.planetId);
  state = land(state, planet, key.locationId);
  const placeId = findOccupant(state.site, entry => entry.content?.keyEventId === key.id);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = land(state, planet, key.locationId);
  assert.equal(findOccupant(state.site, entry => entry.content?.keyEventId === key.id), placeId);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: 'Una mesa' }, content);
  assert.ok(state.resolvedKeyEvents.includes(key.id));
  state = reduce(state, { type: 'PASS_TURN' }, content);
  const score = state.artifactScore;
  state = reduce(state, { type: 'RESOLVE_RIDDLE', answer: 'Una mesa' }, content);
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
          { kind: 'encounter', content: { type: 'random', eventId: 'descubrimiento_cientifico' } }
        ]
      }
    }
  };
  const credits = state.ship.credits;
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.ship.credits, credits + 20);
  assert.equal(state.site.placeStatus[placeId], 'seen');
  assert.equal(state.site.occupants[placeId].length, 1);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.ship.credits, credits + 30);
  assert.equal(state.site.placeStatus[placeId], 'done');
  assert.equal(state.site.occupants[placeId], undefined);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.equal(state.lastResult, 'Nada interesante aquí.');
});

test('moving between selected places costs time, but focusing and revisiting the same place do not', () => {
  let state = startGame('place-travel');
  const planet = state.galaxy.planets[0];
  state = land(state, planet, planet.locations[0].id);
  const [first, second] = state.site.places;
  state = { ...state, site: { ...state.site, occupants: {} } };
  const start = state.timeUnits;
  state = reduce(state, { type: 'FOCUS_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.timeUnits, start);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.timeUnits, start - content.config.timeUnits.costs.explore);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.timeUnits, start - content.config.timeUnits.costs.explore);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = reduce(state, { type: 'FOCUS_SITE_PLACE', placeId: second.id }, content);
  assert.equal(state.timeUnits, start - content.config.timeUnits.costs.explore);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: second.id }, content);
  assert.equal(state.timeUnits, start - content.config.timeUnits.costs.explore - content.config.timeUnits.costs.placeTravel);
  state = reduce(state, { type: 'CONTINUE' }, content);
  state = { ...state, timeUnits: content.config.timeUnits.costs.placeTravel - 1 };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: first.id }, content);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.match(state.lastResult, /No tienes suficiente tiempo/);
  assert.equal(state.site.currentPlaceId, second.id);
});

test('service is activated at its place and per-player sites survive turn changes', () => {
  let state = startGame('service-site');
  const planet = state.galaxy.planets.find(entry => entry.locations.some(location => location.type === 'Orbit'));
  const location = planet.locations.find(entry => entry.type === 'Orbit');
  state = land(state, planet, location.id);
  const placeId = findOccupant(state.site, entry => entry.kind === 'service');
  state = { ...state, ship: { ...state.ship, hull: 80, credits: 100 } };
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId }, content);
  assert.equal(state.serviceMenuOpen, true);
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
