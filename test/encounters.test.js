import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { assignKeyEvents, selectVisitEvents, getClueDestination } from '../server/game/encounters.js';
import { reduce } from '../server/game/reducer.js';
import { activatePlayer, createInitialState } from '../server/game/state.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { resolvePadAction } from '../server/game/actions.js';
import { createRng } from '../shared/rng.js';

const loadedContent = loadContent();
const content = {
  ...loadedContent,
  config: { ...loadedContent.config, travel: { ...loadedContent.config.travel, eventChance: 0 } }
};

function startGame(seed = 'encounter-seed', activeContent = content) {
  let state = createInitialState(activeContent, seed);
  for (const action of [
    { type: 'START_GAME' },
    { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, activeContent);
  return state;
}

function control(state, controlId, value = true, activeContent = content) {
  if (controlId === 'continue' && state.stage === 'ROOM_SCENE') {
    const entries = Object.entries(state.site.occupants);
    const chosen = entries.find(([, occupants]) => occupants.some(entry => entry.content?.type === 'key'))
      || entries.find(([, occupants]) => occupants.some(entry => entry.kind !== 'service'));
    assert.ok(chosen, 'Expected a selectable occupant.');
    if (state.site.places.find(place => place.id === chosen[0])?.hidden) {
      state = { ...state, revealedHiddenPlaces: [...(state.revealedHiddenPlaces || []), chosen[0]] };
    }
    return reduce(state, { type: 'SELECT_SITE_PLACE', placeId: chosen[0] }, activeContent);
  }
  const action = resolvePadAction(state, activeContent, {
    type: 'control',
    payload: { controlId, value }
  });
  assert.ok(action, `Expected valid control ${controlId}:${value}.`);
  return reduce(state, action, activeContent);
}

function withOccupants(state, entries) {
  const locationId = state.currentLocationId ?? state.selectedLocationId;
  const placeId = `test:${locationId}`;
  return {
    ...state,
    currentLocationId: locationId,
    site: {
      locationId,
      places: [{ id: placeId, types: ['encounter', 'informant', 'key', 'puzzle'] }],
      focusPlaceId: placeId,
      currentPlaceId: null,
      placeStatus: { [placeId]: 'unknown' },
      explorationPaid: false,
      activeOccupant: null,
      occupants: {
        [placeId]: entries.map(entry => ({
          kind: entry.type === 'bonusClue' ? 'informant' : entry.type === 'key' ? 'key' : 'encounter',
          content: entry
        }))
      }
    }
  };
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

test('screen view marks found artifacts and only the detail revealed by clues', () => {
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
  assert.deepEqual(markers(state).hinted.systemIds, [planetOf(second).systemId]);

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
  const collection = current => buildScreenView(current, content).artifacts;
  assert.deepEqual(collection(state), content.artifacts.map(entry => ({
    id: entry.id,
    name: entry.name,
    visual: { category: 'item', id: entry.id, image: entry.image },
    found: false
  })));
  state = reduce(locateEvent(state, keyEvent), { type: 'SELECT_MAP_TARGET' }, content);
  const scoreBeforeArtifact = state.artifactScore;
  const creditsBeforeArtifact = state.ship.credits;
  state = control(state, 'continue');

  assert.equal(state.stage, 'ROOM_RESULT');
  assert.deepEqual(state.collectedArtifacts, [artifact.id]);
  assert.equal(state.artifactScore, scoreBeforeArtifact + artifact.score);
  assert.equal(state.ship.credits, creditsBeforeArtifact + content.config.scoring.artifactCredits);
  assert.equal(state.characters.find(player => player.id === 'player-1').gameState.artifactScore, state.artifactScore);
  assert.equal(buildPadView(state, content).resources.artifactsFound, 1);
  assert.equal(buildPadView(state, content).resources.artifactScore, state.artifactScore);
  assert.equal(buildScreenView(state, content).missionProgress.artifactsFound, 1);
  assert.deepEqual(collection(state).filter(entry => entry.found).map(entry => entry.id), [artifact.id]);
  assert.equal(buildScreenView(state, content).encounter.visual.id, artifact.id);
  assert.equal(buildScreenView(state, content).encounter.visual.category, 'item');
  assert.equal(buildScreenView(state, content).encounter.visual.celebration, 'artifact');
  assert.equal(buildScreenView(state, content).encounter.title, '¡Pieza encontrada!');
  assert.equal(buildPadView(state, content).prompt, '');
  assert.equal(buildScreenView(state, content).encounter.text, state.lastResult);
  assert.equal(buildScreenView(state, content).narration, '');

  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.characters.find(player => player.id === 'player-2').gameState.artifactScore, 0);
  assert.deepEqual(collection(state).filter(entry => entry.found).map(entry => entry.id), [artifact.id]);
  state = reduce(locateEvent(state, keyEvent), { type: 'SELECT_MAP_TARGET' }, content);
  assert.ok(Object.values(state.site.occupants).flat().every(entry => entry.content?.keyEventId !== keyEvent.id));
  assert.deepEqual(state.collectedArtifacts, [artifact.id]);
  assert.ok(collection(createInitialState(content)).every(entry => !entry.found));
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
  assert.equal(buildScreenView(state, content).encounter.visual.category, 'riddle');
  assert.equal(buildScreenView(state, content).encounter.visual.id, clue.riddleId);
  assert.equal(buildScreenView(state, content).encounter.visual.image, '/img/item/time_cube.png');
  assert.equal(buildScreenView(state, content).encounter.secondaryVisual.id, clue.npcId);
  assert.equal(buildScreenView(state, content).encounter.secondaryVisual.image, content.npcs.find(npc => npc.id === clue.npcId).image);

  const puzzle = content.puzzles.find(entry => entry.id === clue.riddleId);
  const wrongAnswer = puzzle.data.choices.find(answer => answer !== puzzle.data.answer);
  const failed = control(state, 'riddle_answer', wrongAnswer);
  assert.equal(failed.stage, 'ROOM_RESULT');
  assert.deepEqual(failed.revealedClues, []);
  assert.equal(buildScreenView(failed, content).encounter.text, 'Lo siento. Esa no es la respuesta correcta');
  assert.deepEqual(buildPadView(failed, content).controls.map(entry => entry.id).sort(), ['continue', 'leave_location']);
  assert.equal(reduce(failed, { type: 'RESOLVE_RIDDLE', answer: puzzle.data.answer }, content), failed);

  state = control(state, 'riddle_answer', puzzle.data.answer);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.equal(buildScreenView(state, content).encounter.visual.id, clue.riddleId);
  assert.equal(buildScreenView(state, content).encounter.secondaryVisual.id, clue.npcId);
  assert.equal(state.characters[0].gameState.resultSecondaryVisual.id, clue.npcId);
  assert.deepEqual(state.revealedClues, [clue.id]);
  const location = state.galaxy.planets.find(entry => entry.id === artifactPlacement.planetId)
    .locations.find(entry => entry.id === artifactPlacement.locationId);
  assert.match(state.lastResult, new RegExp(location.name));
  assert.ok(state.resolvedKeyEvents.includes(keyEvent.id));
});

test('enemy defense is validated on the server and returns a display-only dial result', () => {
  let state = startGame('defense-seed');
  const locationId = state.galaxy.planets[0].locations[0].id;
  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE',
    currentPlanetId: state.galaxy.planets[0].id,
    currentLocationId: locationId,
    selectedPlanetId: state.galaxy.planets[0].id,
    selectedLocationId: locationId
  }, [{ type: 'random', eventId: 'zorak_aparece' }]);
  state = control(state, 'continue');
  assert.equal(state.stage, 'ROOM_DEFENSE');
  assert.equal(buildPadView(state, content).prompt, '');
  assert.equal(buildScreenView(state, content).encounter.text, state.interaction.text);
  assert.equal(buildScreenView(state, content).narration, '');
  assert.equal(buildScreenView(state, content).encounter.visual.id, 'zorak');
  assert.equal(buildScreenView(state, content).encounter.visual.image, '/img/character/char4.png');
  const defenseControl = buildPadView(state, content).controls[0];
  assert.equal(defenseControl.id, 'defense');

  const skill = 'agilidad';
  const defenseRules = content.config.encounters;
  const scoredContent = {
    ...content,
    config: {
      ...content.config,
      encounters: {
        ...defenseRules,
        successEffects: [...defenseRules.successEffects, { do: 'score', delta: 3 }],
        failureEffects: [...defenseRules.failureEffects, { do: 'score', delta: 3 }]
      }
    }
  };
  const action = resolvePadAction(state, scoredContent, {
    type: 'control',
    payload: { controlId: 'defense', value: skill }
  });
  assert.ok(action);
  state = reduce(state, action, scoredContent);
  assert.equal(state.stage, 'ROOM_RESULT');
  assert.match(state.lastResult, /\+3 puntos por la defensa/);
  assert.equal(state.lastRoll.modifier, 1);
  assert.equal(state.lastRoll.total, state.lastRoll.roll + state.lastRoll.modifier);
  assert.ok(state.lastRoll.roll >= 1 && state.lastRoll.roll <= content.config.encounters.diceSides);
  assert.deepEqual(buildScreenView(state, content).encounter.roll, state.lastRoll);
  assert.equal(buildScreenView(state, content).encounter.visual.id, 'zorak');
  if (state.lastRoll.success) assert.equal(state.health, 100);
  else assert.ok(state.health >= 70 && state.health <= 90);
});

test('event and NPC visuals follow the active encounter and survive player state capture', () => {
  let state = startGame('visuals');
  const planet = state.galaxy.planets[0];
  const location = planet.locations[0];
  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE',
    currentPlanetId: planet.id,
    currentLocationId: location.id,
    selectedPlanetId: planet.id,
    selectedLocationId: location.id
  }, [{ type: 'random', eventId: 'meteoritos' }]);
  assert.deepEqual(buildScreenView(state, content).location.visual, {
    category: 'location',
    id: location.id,
    image: undefined,
    locationType: location.type
  });
  state = control(state, 'continue');
  assert.equal(buildScreenView(state, content).encounter.visual.id, 'meteoritos');
  assert.equal(buildScreenView(state, content).encounter.visual.category, 'encounter');
  assert.equal(state.characters[0].gameState.resultVisual.id, 'meteoritos');
  const otherPlayer = activatePlayer(state, 'player-2');
  assert.equal(otherPlayer.resultVisual, null);
  assert.equal(activatePlayer(otherPlayer, 'player-1').resultVisual.id, 'meteoritos');
  const legacyPlayers = {
    ...state,
    characters: state.characters.map(player => {
      if (player.id !== 'player-2') return player;
      const { resultVisual, ...gameState } = player.gameState;
      return { ...player, gameState };
    })
  };
  assert.equal(activatePlayer(legacyPlayers, 'player-2').resultVisual, null);

  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE'
  }, [{ type: 'random', eventId: 'luma_aparece' }]);
  state = control(state, 'continue');
  assert.equal(buildScreenView(state, content).encounter.visual.category, 'npc');
  assert.equal(buildPadView(state, content).prompt, '');
  assert.equal(buildScreenView(state, content).encounter.text, state.interaction.text);
  assert.equal(buildScreenView(state, content).narration, '');
  assert.equal(buildScreenView(state, content).encounter.visual.id, 'luma');
  assert.equal(buildScreenView(state, content).encounter.visual.image, '/img/character/char2.png');
  state = control(state, 'help_friend');
  assert.equal(buildScreenView(state, content).encounter.visual.id, 'luma');
});

test('all six portrait NPCs can be triggered and send their images to the screen', () => {
  for (const npcId of ['bruno', 'luma', 'tiko', 'zorak', 'vortex', 'centinela']) {
    let state = startGame(`portrait-${npcId}`);
    const planet = state.galaxy.planets[0];
    const location = planet.locations[0];
    state = withOccupants({
      ...state,
      stage: 'ROOM_SCENE',
      currentPlanetId: planet.id,
      currentLocationId: location.id,
      selectedLocationId: location.id
    }, [{ type: 'random', eventId: `${npcId}_aparece` }]);
    state = control(state, 'continue');
    const encounter = buildScreenView(state, content).encounter;
    assert.equal(encounter.visual.id, npcId);
    assert.equal(encounter.visual.image, content.npcs.find(npc => npc.id === npcId).image);
    assert.equal(state.stage, content.npcs.find(npc => npc.id === npcId).kind === 'foe' ? 'ROOM_DEFENSE' : 'ROOM_DIALOGUE');
  }
});

test('configured event images reach the screen with the original visual as fallback', () => {
  for (const eventId of ['meteoritos', 'luma_aparece']) {
    for (const image of ['/img/encounter/custom.jpg', '/invalid.png', null]) {
      let state = startGame(`event-image-${eventId}`);
      const planet = state.galaxy.planets[0];
      const event = { ...content.events.find(entry => entry.id === eventId), image };
      const customContent = { ...content, events: content.events.map(entry => entry.id === eventId ? event : entry) };
      state = withOccupants({
        ...state,
        stage: 'ROOM_SCENE',
        currentPlanetId: planet.id,
        currentLocationId: planet.locations[0].id,
        selectedLocationId: planet.locations[0].id
      }, [{ type: 'random', eventId }]);
      state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: state.site.focusPlaceId }, customContent);
      const visual = buildScreenView(state, customContent).encounter.visual;
      assert.equal(visual.image, image);
      assert.deepEqual(visual.fallbackVisual, event.type === 'npc'
        ? { category: 'npc', id: 'luma', image: '/img/character/char2.png' }
        : { category: 'encounter', id: eventId });
    }
  }
});

test('configured artifact and item artwork reaches the screen', () => {
  let state;
  for (const artifact of content.artifacts) {
    state = startGame('artifact-artwork');
    const placement = state.keyEventAssignments.find(entry => entry.contentId === artifact.id);
    state = reduce(locateEvent(state, placement), { type: 'SELECT_MAP_TARGET' }, content);
    state = control(state, 'continue');
    const encounter = buildScreenView(state, content).encounter;
    assert.equal(encounter.visual.image, artifact.image);
    assert.equal(encounter.visual.celebration, 'artifact');
  }

  const planet = state.galaxy.planets[0];
  const event = {
    ...content.events.find(entry => entry.id === 'meteoritos'),
    effects: [{ do: 'giveItem', itemId: 'celda_combustible' }]
  };
  const customContent = { ...content, events: [event, ...content.events.filter(entry => entry.id !== event.id)] };
  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE',
    currentPlanetId: planet.id,
    selectedLocationId: planet.locations[0].id
  }, [{ type: 'random', eventId: event.id }]);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: state.site.focusPlaceId }, customContent);
  assert.equal(buildScreenView(state, customContent).encounter.visual.image, '/img/item/green_pod.png');
  assert.equal(buildScreenView(state, customContent).encounter.visual.celebration, undefined);
});

test('an event that gives an item displays the item instead of the event', () => {
  let state = startGame('item-visual');
  const planet = state.galaxy.planets[0];
  const location = planet.locations[0];
  const item = content.items[0];
  const event = {
    ...content.events.find(entry => entry.id === 'meteoritos'),
    effects: [{ do: 'giveItem', itemId: item.id }]
  };
  const customContent = { ...content, events: [event, ...content.events.filter(entry => entry.id !== event.id)] };
  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE',
    currentPlanetId: planet.id,
    selectedLocationId: location.id
  }, [{ type: 'random', eventId: event.id }]);
  state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: state.site.focusPlaceId }, customContent);
  assert.equal(state.resultVisual.category, 'item');
  assert.equal(state.resultVisual.id, item.id);
});

test('assembling all five pieces ends the mission after the result', () => {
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
  assert.equal(buildPadView(state, content).prompt, '');
  assert.equal(buildScreenView(state, content).narration, '');
  assert.equal(control(state, 'continue').stage, 'TITLE');
});

test('an empty exploration result still has a message in the overlay only', () => {
  let state = startGame('empty-result');
  const planet = state.galaxy.planets[0];
  state = {
    ...state,
    stage: 'ROOM_RESULT',
    currentPlanetId: planet.id,
    selectedLocationId: planet.locations[0].id,
    lastResult: ''
  };
  assert.equal(buildPadView(state, content).prompt, '');
  assert.equal(buildScreenView(state, content).narration, '');
  assert.equal(buildScreenView(state, content).encounter.text, 'No has encontrado nada interesante en esta ubicación.');
});

test('defeat sends only the active player home and requires two subsequent recovery turns', () => {
  let state = startGame('recovery');
  const planet = state.galaxy.planets[0];
  const location = planet.locations[0];
  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE',
    currentPlanetId: planet.id,
    currentSystemId: planet.systemId,
    currentLocationId: location.id,
    selectedPlanetId: planet.id,
    selectedLocationId: location.id,
    health: 10
  }, [{ type: 'random', eventId: 'meteoritos' }, { type: 'random', eventId: 'luma_aparece' }]);
  state = control(state, 'continue');
  assert.equal(state.health, 0);
  assert.equal(state.stage, 'GALAXY_MAP');
  assert.equal(state.selectedSystemId, state.galaxy.homeSystemId);
  assert.deepEqual(state.position, { systemId: state.galaxy.homeSystemId, planetId: null, locationId: null });
  assert.equal(state.currentPlanetId, null);
  assert.equal(state.site, null);
  assert.match(buildScreenView(state, content).encounter.text, /Pierdes 10 de salud/);
  assert.equal(state.recoveryTurns, 2);
  assert.equal(state.recoveryPendingStart, true);
  assert.deepEqual(buildPadView(state, content).controls.map(entry => entry.id), ['pass_turn']);
  assert.equal(reduce(state, { type: 'EFFECTS', effects: [{ do: 'health', delta: 100 }] }, content), state);
  assert.equal(resolvePadAction(state, content, { type: 'control', payload: { controlId: 'mapNavigation', value: 'select' } }), null);

  state = control(state, 'pass_turn');
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.health, 100);
  state = control(state, 'pass_turn');
  state = control(state, 'pass_turn');
  assert.equal(state.activePlayerId, 'player-1');
  assert.equal(state.health, 0);
  assert.equal(state.recoveryTurns, 2);
  assert.match(buildPadView(state, content).prompt, /2 turnos/);
  state = control(state, 'pass_turn');
  state = control(state, 'pass_turn');
  state = control(state, 'pass_turn');
  assert.equal(state.activePlayerId, 'player-1');
  assert.equal(state.recoveryTurns, 1);
  assert.match(buildPadView(state, content).prompt, /1 turno/);
  state = control(state, 'pass_turn');
  state = control(state, 'pass_turn');
  state = control(state, 'pass_turn');
  assert.equal(state.activePlayerId, 'player-1');
  assert.equal(state.recoveryTurns, 0);
  assert.equal(state.health, 100);
  assert.equal(state.selectedSystemId, state.galaxy.homeSystemId);
  assert.ok(buildPadView(state, content).controls.some(entry => entry.id === 'mapNavigation'));
});

test('health events display the actual random change and respect the maximum', () => {
  for (const [eventId, initialHealth, minHealth, maxHealth, message] of [
    ['meteoritos', 100, 70, 90, /Pierdes (?:1\d|2\d|30) de salud/],
    ['refugio_calido', 50, 60, 80, /Recuperas (?:1\d|2\d|30) de salud/],
    ['refugio_calido', 99, 100, 100, /Recuperas 1 de salud/],
    ['refugio_calido', 100, 100, 100, /^Encontráis un refugio donde descansar y 10 créditos\. Ya tienes la salud al máximo\.$/]
  ]) {
    let state = startGame(`health-${eventId}-${initialHealth}`);
    const planet = state.galaxy.planets[0];
    state = withOccupants({
      ...state,
      stage: 'ROOM_SCENE',
      currentPlanetId: planet.id,
      selectedLocationId: planet.locations[0].id,
      health: initialHealth
    }, [{ type: 'random', eventId }]);
    state = control(state, 'continue');
    assert.ok(state.health >= minHealth && state.health <= maxHealth);
    assert.match(buildScreenView(state, content).encounter.text, message);
  }
});

test('hostile location encounters are weighted 20% above the average other encounter', () => {
  const foes = new Set(content.npcs.filter(npc => npc.kind === 'foe').map(npc => npc.id));
  const enemies = content.events.filter(event => event.type === 'npc' && foes.has(event.npcId));
  const others = content.events.filter(event => !enemies.includes(event));
  const otherWeight = others.reduce((sum, event) => sum + event.weight, 0);
  assert.ok(enemies.length > 0 && others.length > 0);
  for (const enemy of enemies) {
    assert.equal(enemy.weight * others.length * 5, otherWeight * 6);
  }

  const state = startGame('enemy-location-frequency');
  const locationId = state.galaxy.planets[0].locations[0].id;
  const enemyIds = new Set(enemies.map(event => event.id));
  const enemyWeight = enemies.reduce((sum, event) => sum + event.weight, 0);
  const trials = 5000;
  let enemyDraws = 0;
  for (let encounterCounter = 0; encounterCounter < trials; encounterCounter += 1) {
    const visit = selectVisitEvents({ ...state, encounterCounter }, content, locationId, 1);
    if (enemyIds.has(visit.encounters[0].eventId)) enemyDraws += 1;
  }
  assert.ok(Math.abs(enemyDraws / trials - enemyWeight / (otherWeight + enemyWeight)) < 0.02);
});

test('each new location visit draws two different weighted random encounters', () => {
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
  const randomEvents = Object.values(state.site.occupants).flat()
    .filter(entry => entry.kind === 'encounter').map(entry => entry.content);
  assert.equal(randomEvents.length, 4);
  assert.notEqual(randomEvents[0].eventId, randomEvents[1].eventId);
  const firstEvent = randomEvents[0];
  assert.ok(content.events.some(event => event.id === firstEvent.eventId));

  state = control(state, 'mapNavigation', 'zoomOut');
  state = reduce(state, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(state.encounterCounter, 2);
  assert.ok(Object.values(state.site.occupants).flat()
    .some(entry => entry.kind === 'encounter' && content.events.some(event => event.id === entry.content.eventId)));
});

test('roughly one third of visits offer a bonus clue for an undiscovered artifact', () => {
  const state = startGame('clue-probability');
  const locationId = state.galaxy.planets[0].locations[0].id;
  const trials = 10000;
  let clues = 0;
  let exact = 0;
  for (let encounterCounter = 0; encounterCounter < trials; encounterCounter += 1) {
    const visit = selectVisitEvents({ ...state, encounterCounter }, content, locationId);
    const clue = visit.bonusClue;
    if (clue) {
      clues += 1;
      if (clue.roll > 95) exact += 1;
    }
  }
  assert.ok(clues / trials > 0.31 && clues / trials < 0.35, `${clues}/${trials}`);
  assert.ok(exact / clues > 0.03 && exact / clues < 0.07, `${exact}/${clues}`);
  const noTargets = { ...state, collectedArtifacts: content.artifacts.map(artifact => artifact.id) };
  assert.equal(selectVisitEvents(noTargets, content, locationId).bonusClue, null);
});

test('scanner levels increase seeded extra clue chances without changing event draws', () => {
  const state = startGame('scanner-chance');
  const locationId = state.galaxy.planets[0].locations[0].id;
  const counts = [0, 0, 0];
  for (let encounterCounter = 0; encounterCounter < 300; encounterCounter += 1) {
    let events;
    for (let level = 0; level <= 2; level += 1) {
      const visitState = { ...state, encounterCounter, ship: { ...state.ship, scannerLevel: level } };
      const visit = selectVisitEvents(visitState, content, locationId);
      const actual = Boolean(visit.bonusClue);
      const random = createRng(`${state.seed}:${state.activePlayerId}:${locationId}:clue:${encounterCounter}`);
      const bonus = level ? content.upgrades.scanner[level - 1].effects.clueChanceBonus : 0;
      assert.equal(actual, random() < 1 / 3 + bonus);
      if (actual) counts[level] += 1;
      const drawn = visit.encounters;
      if (events) assert.deepEqual(drawn, events);
      events = drawn;
    }
  }
  assert.ok(counts[0] < counts[1] && counts[1] < counts[2]);
  const noTargets = { ...state, ship: { ...state.ship, scannerLevel: 2 }, collectedArtifacts: content.artifacts.map(entry => entry.id) };
  assert.equal(selectVisitEvents(noTargets, content, locationId).bonusClue, null);
});

test('bonus clues progressively reveal only their level and persist across players', () => {
  let state = startGame('bonus-clue');
  const clue = content.clues[0];
  const placement = state.keyEventAssignments.find(entry => entry.id === `artifact:${clue.artifactId}`);
  const planet = state.galaxy.planets.find(entry => entry.id === placement.planetId);
  for (let level = content.config.informants.minClueLevel; level < 4; level += 1) {
    state = withOccupants({
      ...state,
      stage: 'ROOM_SCENE',
      ship: { ...state.ship, credits: 100 },
      timeUnits: 1000
    }, [{ type: 'bonusClue', clueId: clue.id, roll: 1 }]);
    state = control(state, 'continue');
    assert.equal(state.interaction.kind, 'bonusClue');
    state = control(state, 'ask_pieces');
    assert.equal(state.clueLevels[clue.artifactId], level);
    state = { ...state, stage: 'GALAXY_MAP' };
    const view = buildScreenView(state, content);
    assert.deepEqual(view.clueJournal, [getClueDestination(state, content, clue.artifactId, level)]);
    assert.deepEqual(view.scene.params.artifactMarkers.hinted, {
      systemIds: level >= 1 ? [planet.systemId] : [],
      planetIds: level >= 2 ? [planet.id] : [],
      locationIds: level >= 3 ? [placement.locationId] : []
    });
  }
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.equal(state.activePlayerId, 'player-2');
  assert.equal(state.clueLevels[clue.artifactId], 3);
  assert.equal(buildScreenView(state, content).clueJournal.length, 1);
});

test('bonus clues respect the configured minimum clue level', () => {
  const customContent = {
    ...content,
    config: {
      ...content.config,
      informants: { ...content.config.informants, minClueLevel: 2 }
    }
  };
  let state = startGame('bonus-clue-minimum', customContent);
  const clue = customContent.clues[0];
  state = withOccupants({
    ...state,
    stage: 'ROOM_SCENE',
    timeUnits: 1000
  }, [{ type: 'bonusClue', clueId: clue.id, roll: 1 }]);
  state = control(state, 'continue', true, customContent);
  state = control(state, 'ask_pieces', true, customContent);
  assert.equal(state.clueLevels[clue.artifactId], 2);
});

test('players can leave an unresolved riddle or defense and retry a fixed clue', () => {
  let state = startGame('leave-riddle');
  const keyEvent = state.keyEventAssignments.find(entry => (
    entry.type === 'clue' && content.clues.find(clue => clue.id === entry.contentId)?.riddleId
  ));
  state = reduce(locateEvent(state, keyEvent), { type: 'SELECT_MAP_TARGET' }, content);
  state = control(state, 'continue');
  assert.equal(state.stage, 'ROOM_RIDDLE');
  state = control(state, 'leave_location');
  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(state.resolvedKeyEvents.includes(keyEvent.id), false);
  state = reduce({ ...state, timeUnits: 1000 }, { type: 'SELECT_MAP_TARGET' }, content);
  state = control(state, 'continue');
  assert.equal(state.stage, 'ROOM_RIDDLE');

  state = { ...state, stage: 'ROOM_DEFENSE', interaction: { kind: 'foe' }, timeUnits: 0 };
  state = control(state, 'leave_location');
  assert.equal(state.stage, 'LOCATION_MAP');
  assert.equal(state.timeUnits, 0);
});
