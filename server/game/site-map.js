import { createRng, int, shuffle } from '../../shared/rng.js';
import { getActiveSideQuestStep } from './side-quests.js';

const EDGE_MARGIN = 0.06;
const JITTER = 0.15;

export function getOrbitalHospitalLocations(seed, galaxy) {
  const ids = [...new Set(galaxy.planets.flatMap(planet => planet.locations
    .filter(location => location.type === 'Orbit').map(location => location.id)))];
  ids.sort((a, b) => String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  return new Set(shuffle(createRng(JSON.stringify([seed, 'orbital-hospitals'])), ids).slice(0, Math.floor(ids.length / 2)));
}

export function isSelectablePlace(place) {
  return place.selectable !== false;
}

export function isVisiblePlace(state, place, content) {
  return !place.hidden || (state.revealedHiddenPlaces || []).includes(place.id)
    || (state.ship?.scannerLevel ?? 0) >= content.config.scanner.hiddenRevealMinLevel;
}

export function addHiddenPlace(map, seed, locationId, role) {
  const candidates = map.places.filter(place => !place.hidden && !place.types.includes('hospital') && place.types.includes(role));
  if (!candidates.length) throw new Error(`No hay un lugar compatible con ${role} en ${locationId}.`);
  const random = createRng(`${seed}:${locationId}:hidden-place:${role}`);
  const source = candidates[int(random, 0, candidates.length - 1)];
  const positions = Array.from({ length: 25 }, (_, index) => ({
    x: 0.1 + (index % 5) * 0.2,
    y: 0.1 + Math.floor(index / 5) * 0.2
  }));
  positions.sort((a, b) => {
    const distance = point => Math.min(...map.places.map(place => Math.hypot(place.x - point.x, place.y - point.y)));
    return distance(b) - distance(a);
  });
  return {
    ...source,
    id: `site:${locationId}:hidden:${source.placeId}`,
    name: `Rincón secreto de ${source.name}`,
    ...positions[0],
    hidden: true
  };
}

export function getSitePlaceVisit(state, content, placeId) {
  const active = getActiveSideQuestStep(state, content);
  const questStep = active && active.destination.locationId === state.site.locationId
    && active.placeId === placeId
    && state.site.pendingQuestEncounterPlaceId !== placeId
    && !(state.site.failedQuestSteps || []).includes(`${active.quest.id}:${active.step.id}`);
  const offer = (state.sideQuestAssignments || []).find(assignment =>
    assignment.status === 'available'
    && assignment.giver.locationId === state.site.locationId
    && assignment.giver.placeId === placeId
    && !(state.site.dismissedQuestOffers || []).includes(assignment.questId));
  const entries = (state.site.occupants[placeId] || []).filter(occupant => {
    if (occupant.content?.type === 'key') {
      return !state.resolvedKeyEvents.includes(occupant.content.keyEventId);
    }
    if (occupant.content?.type === 'bonusClue') {
      const clue = content.clues.find(entry => entry.id === occupant.content.clueId);
      return clue && !state.collectedArtifacts.includes(clue.artifactId)
        && !state.revealedClues.includes(clue.id) && (state.clueLevels?.[clue.artifactId] ?? -1) < 3;
    }
    return true;
  });
  const index = entries.findIndex(occupant => !['service', 'hospital'].includes(occupant.kind));
  const occupant = questStep ? { kind: 'sideQuestStep', content: { type: 'sideQuestStep', questId: active.quest.id } }
    : offer ? { kind: 'sideQuestOffer', content: { type: 'sideQuestOffer', questId: offer.questId } }
    : index < 0 ? entries.find(entry => ['service', 'hospital'].includes(entry.kind)) : entries[index];
  const samePlace = state.site.currentPlaceId === placeId;
  const freeRevisit = samePlace && (state.site.placeStatus[placeId] === 'done'
    || state.site.pendingQuestEncounterPlaceId === placeId
    || entries.some(entry => ['service', 'hospital'].includes(entry.kind)));
  const travel = freeRevisit ? 0 : content.config.timeUnits.costs.placeTravel;
  const exploration = !state.site.explorationPaid && !['service', 'hospital'].includes(occupant?.kind)
    ? content.config.timeUnits.costs.explore : 0;
  return { entries, index, occupant, cost: travel + exploration };
}

export function nextFocus(places, current, dir) {
  const directions = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const direction = directions[dir];
  const selectable = places.filter(isSelectablePlace);
  const origin = selectable.find(place => place.id === current);
  if (!direction || !origin) return current;
  let best = null;
  let bestScore = Infinity;
  let wrap = null;
  let wrapProjection = 0;
  for (const place of selectable) {
    if (place.id === current) continue;
    const dx = place.x - origin.x;
    const dy = place.y - origin.y;
    const projection = dx * direction[0] + dy * direction[1];
    if (projection > 0.02) {
      const score = Math.hypot(dx, dy) + 1.5 * Math.abs(dx * direction[1] - dy * direction[0]);
      if (score < bestScore) {
        best = place;
        bestScore = score;
      }
    } else if (projection < wrapProjection) {
      wrap = place;
      wrapProjection = projection;
    }
  }
  return (best || wrap)?.id ?? current;
}

function selectWithRoles(candidates, count, roles, nameKey, index = 0, selected = [], names = new Set()) {
  if (selected.length === count) {
    return roles.every(role => selected.some(place => !place.hidden && place.types.includes(role))) ? selected : null;
  }
  if (candidates.length - index < count - selected.length) return null;
  for (let cursor = index; cursor < candidates.length; cursor += 1) {
    const place = candidates[cursor];
    if (place.types.includes('hospital') && selected.some(entry => entry.types.includes('hospital'))) continue;
    const name = nameKey(place);
    if (names.has(name)) continue;
    const result = selectWithRoles(candidates, count, roles, nameKey, cursor + 1,
      [...selected, place], new Set([...names, name]));
    if (result) return result;
  }
  return null;
}

export function generateSiteMap(seed, locationId, locationType, placesCatalog, { requiredRoles = [], orbitalHospital } = {}) {
  const catalogue = placesCatalog && (Object.hasOwn(placesCatalog, locationType)
    ? placesCatalog[locationType]
    : placesCatalog.default);
  if (!catalogue) throw new Error(`No hay catálogo de lugares para ${locationType}.`);

  const hasHospital = locationType === 'city' || (locationType === 'Orbit'
    && (orbitalHospital ?? (createRng(JSON.stringify([seed, locationId, 'hospital']))() < 0.5)));
  const candidates = catalogue.places.filter(place => !place.types.includes('hospital') || (hasHospital && !place.hidden));
  const nameKey = place => place.name.trim().normalize('NFC').toLowerCase();
  const uniqueNames = new Set(candidates.map(nameKey));
  const [min, max] = catalogue.count;
  if (uniqueNames.size < min) {
    throw new RangeError(`No hay suficientes nombres distintos para ${locationType}.`);
  }

  const random = createRng(JSON.stringify([seed, locationId, locationType, 'site-map']));
  let count = int(random, min, Math.min(max, uniqueNames.size));
  const services = candidates.filter(place => !place.hidden && place.types.includes('service'));
  let selected;
  if (requiredRoles.length || hasHospital) {
    const shuffled = shuffle(random, candidates);
    const roles = [...new Set([...requiredRoles, ...(services.length ? ['service'] : []), ...(hasHospital ? ['hospital'] : [])])];
    const counts = [count, ...Array.from({ length: Math.min(max, uniqueNames.size) - min + 1 }, (_, index) => min + index)
      .filter(value => value !== count)];
    for (const candidateCount of counts) {
      selected = selectWithRoles(shuffled, candidateCount, roles, nameKey);
      if (selected) {
        count = candidateCount;
        break;
      }
    }
    if (!selected) throw new RangeError(`No hay lugares compatibles con los papeles requeridos en ${locationType}.`);
  } else {
    selected = services.length ? [services[int(random, 0, services.length - 1)]] : [];
    const usedNames = new Set(selected.map(nameKey));
    for (const place of shuffle(random, candidates)) {
      if (selected.length === count) break;
      const name = nameKey(place);
      if (usedNames.has(name)) continue;
      selected.push(place);
      usedNames.add(name);
    }
  }

  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const width = (1 - 2 * EDGE_MARGIN) / columns;
  const height = (1 - 2 * EDGE_MARGIN) / rows;
  const cells = shuffle(random, Array.from({ length: columns * rows }, (_, index) => index));

  return {
    places: shuffle(random, selected).map((place, index) => {
      const cell = cells[index];
      return {
        id: `site:${locationId}:${place.id}`,
        placeId: place.id,
        name: place.name,
        icon: place.icon,
        types: [...place.types],
        ...(place.hidden ? { hidden: true } : {}),
        x: EDGE_MARGIN + (cell % columns + 0.5 + (random() * 2 - 1) * JITTER) * width,
        y: EDGE_MARGIN + (Math.floor(cell / columns) + 0.5 + (random() * 2 - 1) * JITTER) * height
      };
    })
  };
}
