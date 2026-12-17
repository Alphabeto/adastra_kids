import { randomInt } from 'node:crypto';
import { createRng, int, shuffle } from '../../shared/rng.js';

export function assignKeyEvents(seed, galaxy, content) {
  const locations = galaxy.planets.flatMap(planet => planet.locations.map(location => ({
    id: location.id,
    planetId: planet.id
  })));
  const keyEvents = [
    ...content.artifacts.map(artifact => ({
      id: `artifact:${artifact.id}`,
      type: 'artifact',
      contentId: artifact.id
    })),
    ...content.clues.map(clue => ({
      id: `clue:${clue.id}`,
      type: 'clue',
      contentId: clue.id
    }))
  ];
  if (locations.length < keyEvents.length) {
    throw new RangeError(`La galaxia necesita ${keyEvents.length} ubicaciones para repartir los hallazgos y las pistas.`);
  }

  const available = shuffle(createRng(`${seed}:key-events`), locations);
  return keyEvents.map((event, index) => ({
    ...event,
    locationId: available[index].id,
    planetId: available[index].planetId
  }));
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
