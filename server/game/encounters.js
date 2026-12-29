import { randomInt } from 'node:crypto';
import { createRng, int, shuffle } from '../../shared/rng.js';
import { getOwnedUpgrade } from './upgrades.js';

export function getActivePuzzleLevel(state) {
  const player = state.characters.find(entry => entry.id === state.activePlayerId);
  return player?.puzzleLevel === 'kid' ? 'kid' : 'adult';
}

export function getPuzzleForLevel(content, state, preferredId = null) {
  const level = getActivePuzzleLevel(state);
  const preferred = content.puzzles.find(puzzle =>
    puzzle.id === preferredId
    && puzzle.type === 'riddle'
    && puzzle.difficulty?.[level]);
  if (preferred) return preferred;
  const compatible = content.puzzles.filter(puzzle =>
    puzzle.type === 'riddle' && puzzle.difficulty?.[level]);
  if (!compatible.length) return null;
  const seed = preferredId ? [...preferredId].reduce((sum, character) => sum + character.charCodeAt(0), 0) : 0;
  return compatible[seed % compatible.length];
}

export function travelEventChance(distance, config) {
  if (distance < config.minDistance) return 0;
  return Math.min(1, config.eventChance * distance / config.minDistance);
}

export function selectTravelEvent(state, content, destinationSystemId) {
  const originId = state.position?.systemId ?? state.galaxy.homeSystemId;
  const origin = state.galaxy.systems.find(system => system.id === originId);
  const destination = state.galaxy.systems.find(system => system.id === destinationSystemId);
  if (!origin || !destination) throw new Error('No se pudo calcular la distancia del viaje.');
  const distance = Math.hypot(
    destination.position.x - origin.position.x,
    destination.position.y - origin.position.y,
    destination.position.z - origin.position.z
  );
  const chance = travelEventChance(distance, content.config.travel);
  if (chance === 0) return null;
  const random = createRng(`${state.seed}:jump:${state.jumpCounter}:event`);
  if (random() >= chance) return null;
  let choice = int(random, 1, content.travelEvents.reduce((sum, event) => sum + event.weight, 0));
  const event = content.travelEvents.find(entry => {
    choice -= entry.weight;
    return choice <= 0;
  });
  if (!event) throw new RangeError('No se pudo elegir un encuentro de viaje.');
  return event;
}

export function getClueDestination(state, content, artifactId, level) {
  const placement = state.keyEventAssignments.find(entry => (
    entry.type === 'artifact' && entry.contentId === artifactId
  ));
  const planet = state.galaxy?.planets.find(entry => entry.id === placement?.planetId);
  const system = state.galaxy?.systems.find(entry => entry.id === planet?.systemId);
  const location = planet?.locations.find(entry => entry.id === placement?.locationId);
  const artifact = content.artifacts.find(entry => entry.id === artifactId);
  if (!system || !planet || !location || !artifact || !Number.isInteger(level) || level < 0 || level > 3) {
    throw new Error('No se pudo resolver la pista de la pieza.');
  }
  const group = system.name.trim().split(/\s+/).slice(1).join(' ') || system.name;
  const destinations = [
    `grupo ${group}`,
    `sistema ${system.name}`,
    `sistema ${system.name} · planeta ${planet.name}`,
    `sistema ${system.name} · planeta ${planet.name} · ${location.name}`
  ];
  return { artifact: artifact.name, destination: destinations[level] };
}

export function getInformantClue(state, content, preferredId) {
  const pending = content.clues.filter(clue => (
    !state.collectedArtifacts.includes(clue.artifactId)
    && !state.revealedClues.includes(clue.id)
  ));
  const clue = pending.find(entry => entry.id === preferredId)
    || pending.sort((a, b) => a.order - b.order)[0];
  return clue && (state.clueLevels?.[clue.artifactId] ?? -1) < 3 ? clue : null;
}

export function isBonusCluePending(state, clue) {
  return Boolean(clue)
    && !(state.collectedArtifacts || []).includes(clue.artifactId)
    && !(state.revealedClues || []).includes(clue.id)
    && (state.clueLevels?.[clue.artifactId] ?? -1) < 3;
}

function drawTreasure(random, clues) {
  const clue = clues.length && random() < 1 / 3 ? clues[int(random, 0, clues.length - 1)] : null;
  const [type, min, max] = [['score', 10, 25], ['fuel', 1, 2], ['credits', 20, 40]][int(random, 0, 2)];
  return {
    type: 'treasure',
    clueId: clue?.id ?? null,
    roll: int(random, 1, 100),
    reward: { type, amount: int(random, min, max) }
  };
}

function createEventDrawer(random, events, excludedIds = []) {
  let candidates = events.filter(event => !excludedIds.includes(event.id));
  return () => {
    if (!candidates.length) candidates = [...events];
    const weight = candidates.reduce((sum, event) => sum + event.weight, 0);
    let choice = int(random, 1, weight);
    const event = candidates.find(entry => {
      choice -= entry.weight;
      return choice <= 0;
    });
    if (!event) throw new RangeError('No se pudo elegir un encuentro aleatorio.');
    candidates = candidates.filter(entry => entry.id !== event.id);
    return { type: 'random', eventId: event.id };
  };
}

export function assignKeyEvents(seed, galaxy, content) {
  const clues = [...content.clues].sort((first, second) => first.order - second.order);
  const random = createRng(`${seed}:key-events`);
  const systems = galaxy.systems.map(system => ({
    id: system.id,
    locations: system.planets.flatMap(planet => planet.locations.map(location => ({
      locationId: location.id,
      planetId: planet.id
    })))
  }));
  const nearSystems = systems.slice(0, 1 + content.config.keyEvents.firstClueMaxSystemDistance);
  const firstClueSpots = shuffle(random, nearSystems.flatMap(system => (
    system.locations.map(location => ({ ...location, systemId: system.id }))
  )));
  if (!firstClueSpots.length) {
    throw new RangeError('No hay ubicaciones cerca del sistema de origen para la primera pista.');
  }

  const usedSystems = new Set([firstClueSpots[0].systemId]);
  const clueSpots = [firstClueSpots[0]];
  const artifactSpots = [];
  for (const [index] of clues.entries()) {
    const needsNextClue = index < clues.length - 1;
    const candidates = shuffle(random, systems.filter(system => (
      !usedSystems.has(system.id) && system.locations.length >= (needsNextClue ? 2 : 1)
    )));
    if (!candidates.length) {
      throw new RangeError('La galaxia no tiene sistemas suficientes para encadenar las pistas y las piezas.');
    }
    const system = candidates[0];
    usedSystems.add(system.id);
    const [artifactSpot, nextClueSpot] = shuffle(random, system.locations);
    artifactSpots.push(artifactSpot);
    if (needsNextClue) clueSpots.push(nextClueSpot);
  }

  return [
    ...clues.map((clue, index) => ({
      id: `artifact:${clue.artifactId}`,
      type: 'artifact',
      contentId: clue.artifactId,
      locationId: artifactSpots[index].locationId,
      planetId: artifactSpots[index].planetId
    })),
    ...clues.map((clue, index) => ({
      id: `clue:${clue.id}`,
      type: 'clue',
      contentId: clue.id,
      locationId: clueSpots[index].locationId,
      planetId: clueSpots[index].planetId
    }))
  ];
}

export function selectVisitEvents(state, content, locationId, encounterCount = content.config.encounters.perLocationVisit) {
  const fixed = state.keyEventAssignments
    .filter(entry => entry.locationId === locationId && !state.resolvedKeyEvents.includes(entry.id))
    .map(entry => ({ type: 'key', keyEventId: entry.id }));
  const random = createRng(`${state.seed}:${state.activePlayerId}:${locationId}:visit:${state.encounterCounter || 0}`);
  const drawEvent = createEventDrawer(random, content.events);
  const encounters = Array.from({ length: encounterCount }, drawEvent);
  const clueRandom = createRng(`${state.seed}:${state.activePlayerId}:${locationId}:clue:${state.encounterCounter || 0}`);
  const clues = content.clues.filter(clue => isBonusCluePending(state, clue));
  const scanner = getOwnedUpgrade(state.ship, content, 'scanner');
  const bonusClue = clues.length && clueRandom() < 1 / 3 + (scanner?.effects.clueChanceBonus ?? 0)
    ? { type: 'bonusClue', clueId: clues[int(clueRandom, 0, clues.length - 1)].id,
      roll: int(clueRandom, 1, 100) }
    : null;

  return {
    fixed,
    encounters,
    bonusClue,
    encounterCounter: (state.encounterCounter || 0) + 1
  };
}

export function createVisitOccupants(state, content, locationId, places) {
  const encounterPlaces = places.filter(place => !place.hidden && place.types.includes('encounter'));
  const { perLocationVisit, maxPerPlace } = content.config.encounters;
  const encounterCount = Math.min(perLocationVisit, encounterPlaces.length * maxPerPlace);
  const visit = selectVisitEvents(state, content, locationId, encounterCount);
  const occupants = {};
  const random = createRng(`${state.seed}:${state.activePlayerId}:${locationId}:places:${state.encounterCounter || 0}`);
  const add = (place, occupant) => {
    if (!occupants[place.id]) occupants[place.id] = [];
    occupants[place.id].push(occupant);
  };
  const placeFor = (role, rng) => {
    const candidates = places.filter(place => !place.hidden && place.types.includes(role));
    if (!candidates.length) throw new RangeError(`No hay un lugar compatible con ${role} en ${locationId}.`);
    return candidates[int(rng, 0, candidates.length - 1)];
  };

  for (const entry of visit.fixed) {
    const fixedRandom = createRng(`${state.seed}:${locationId}:fixed-place:${entry.keyEventId}`);
    const keyEvent = state.keyEventAssignments.find(item => item.id === entry.keyEventId);
    const clue = keyEvent.type === 'clue' && content.clues.find(item => item.id === keyEvent.contentId);
    if (keyEvent.type === 'clue' && !clue) throw new Error(`No se pudo encontrar la pista ${keyEvent.contentId}.`);
    const kind = clue ? (clue.riddleId ? 'puzzle' : 'informant') : 'key';
    const hidden = keyEvent.type === 'clue' && places.find(place => place.hidden && place.types.includes(kind));
    add(hidden || placeFor(kind, fixedRandom), { kind, content: entry });
  }
  const encounterCounts = new Map();
  for (const entry of visit.encounters) {
    const available = encounterPlaces.filter(place => (encounterCounts.get(place.id) || 0) < maxPerPlace);
    const empty = available.filter(place => !occupants[place.id]);
    const candidates = empty.length ? empty : available;
    const place = candidates[int(random, 0, candidates.length - 1)];
    add(place, { kind: 'encounter', content: entry });
    encounterCounts.set(place.id, (encounterCounts.get(place.id) || 0) + 1);
  }
  const puzzlePlaces = shuffle(createRng(`${state.seed}:${state.activePlayerId}:${locationId}:puzzle-places:${state.encounterCounter || 0}`),
    places.filter(place => !place.hidden && place.types.includes('puzzle')));
  const puzzleRandom = createRng(`${state.seed}:${state.activePlayerId}:${locationId}:puzzles:${state.encounterCounter || 0}`);
  const level = getActivePuzzleLevel(state);
  const riddles = content.puzzles.filter(puzzle =>
    puzzle.type === 'riddle' && puzzle.difficulty?.[level]);
  let availableRiddles = [];
  for (let index = 0; index < content.config.puzzles.perLocationVisit && puzzlePlaces.length; index += 1) {
    if (!availableRiddles.length) {
      if (!riddles.length) throw new RangeError('No hay acertijos disponibles para la visita.');
      availableRiddles = shuffle(puzzleRandom, riddles);
    }
    const puzzle = availableRiddles.pop();
    const points = int(puzzleRandom, 25, 50);
    const reward = puzzleRandom() < 0.5
      ? { type: 'credits', amount: int(puzzleRandom, 25, 50) }
      : { type: 'health', amount: int(puzzleRandom, 5, 10) };
    add(puzzlePlaces[index % puzzlePlaces.length], {
      kind: 'puzzle', content: { type: 'randomPuzzle', puzzleId: puzzle.id, points, reward }
    });
  }
  if (visit.bonusClue) add(placeFor('informant', random), { kind: 'informant', content: visit.bonusClue });
  for (const place of places.filter(entry => !entry.hidden && entry.types.includes('service'))) {
    add(place, { kind: 'service', content: null });
  }
  for (const place of places.filter(entry => !entry.hidden && entry.types.includes('hospital'))) {
    add(place, { kind: 'hospital', content: null });
  }
  const drawExtra = createEventDrawer(
    createRng(`${state.seed}:${state.activePlayerId}:${locationId}:extra:${state.encounterCounter || 0}`),
    content.events,
    visit.encounters.map(entry => entry.eventId)
  );
  const treasureRandom = createRng(`${state.seed}:${state.activePlayerId}:${locationId}:treasure:${state.encounterCounter || 0}`);
  const pendingClues = content.clues.filter(clue => isBonusCluePending(state, clue));
  for (const place of places) {
    // Las revisitas pueden quedar vacías para que los premios no se recolecten sin fin.
    if (state.visitedSitePlaces?.includes(place.id)) continue;
    // Una pista extra puede caducar antes de la visita, así que no basta para llenar el lugar.
    if (occupants[place.id]?.some(entry => entry.content?.type !== 'bonusClue')) continue;
    add(place, place.hidden
      ? { kind: 'treasure', content: drawTreasure(treasureRandom, pendingClues) }
      : { kind: 'extra', content: drawExtra() });
  }
  return { occupants, encounterCounter: visit.encounterCounter };
}

export function rollDefense(sides) {
  if (!Number.isInteger(sides) || sides < 1) throw new RangeError('El dado debe tener al menos una cara.');
  return randomInt(1, sides + 1);
}

export function makeDefenseRoll(state, content, skill) {
  const rules = content.config.encounters;
  const player = state.characters.find(entry => entry.id === state.activePlayerId);
  const character = content.characters.find(entry => entry.id === player?.characterId);
  const classInfo = content.classes.find(entry => entry.id === character?.class);
  const modifier = character?.bonusSkill === skill || classInfo?.bonusSkill === skill
    ? rules.bonusModifier : 0;
  const roll = rollDefense(rules.diceSides);
  const total = roll + modifier;
  return { id: (state.rollCounter || 0) + 1, roll, modifier, total,
    target: rules.defenseTarget, success: total >= rules.defenseTarget, sides: rules.diceSides, skill };
}
