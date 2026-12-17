import { randomInt } from 'node:crypto';
import { createRng, int, shuffle } from '../../shared/rng.js';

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

export function createVisitQueue(state, content, locationId) {
  const keyEvents = state.keyEventAssignments
    .filter(entry => entry.locationId === locationId && !state.resolvedKeyEvents.includes(entry.id))
    .map(entry => ({ type: 'key', keyEventId: entry.id }));
  const random = createRng(`${state.seed}:${state.activePlayerSeat}:${locationId}:visit:${state.encounterCounter || 0}`);
  const totalWeight = content.events.reduce((sum, event) => sum + event.weight, 0);
  let choice = int(random, 1, totalWeight);
  const event = content.events.find(entry => {
    choice -= entry.weight;
    return choice <= 0;
  });
  if (!event) throw new RangeError('No se pudo elegir un encuentro aleatorio.');

  return {
    queue: [...keyEvents, { type: 'random', eventId: event.id }],
    encounterCounter: (state.encounterCounter || 0) + 1
  };
}

export function rollDefense(sides) {
  if (!Number.isInteger(sides) || sides < 1) throw new RangeError('El dado debe tener al menos una cara.');
  return randomInt(1, sides + 1);
}
