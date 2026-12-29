import { createRng, int, shuffle } from '../../shared/rng.js';
import { generateSiteMap, getOrbitalHospitalLocations } from './site-map.js';
import { getActivePuzzleLevel, makeDefenseRoll } from './encounters.js';

function locationRecord(galaxy, locationId) {
  for (const planet of galaxy.planets || []) {
    const location = (planet.locations || []).find(entry => entry.id === locationId);
    if (location) return { systemId: planet.systemId, planetId: planet.id, location };
  }
  return null;
}

function availableMapPlace(seed, galaxy, locationId, content, orbitalHospitals, placeId = null) {
  const record = locationRecord(galaxy, locationId);
  if (!record) return null;
  const locationType = record.location.type;
  const map = generateSiteMap(seed, locationId, locationType, content.places, {
    requiredRoles: ['encounter', 'informant', 'key', 'puzzle'],
    orbitalHospital: locationType === 'Orbit' && orbitalHospitals.has(locationId)
  });
  return map.places.find(place =>
    !place.hidden
    && isSelectablePlace(place)
    && !place.types.includes('hospital')
    && !place.types.includes('service')
    && (!placeId || place.id === placeId)
  ) || null;
}

function isSelectablePlace(place) {
  return place.selectable !== false;
}

function resolveTargetLocations(giver, target, galaxy, usedLocationIds, random) {
  const candidates = [];
  for (const planet of galaxy.planets || []) {
    for (const location of planet.locations || []) {
      if (usedLocationIds.has(location.id) || location.id === giver.locationId) continue;
      if (!target.locationTypes.includes(location.type)) continue;
      if (target.system === 'same' && planet.systemId !== giver.systemId) continue;
      if (target.system === 'different' && planet.systemId === giver.systemId) continue;
      candidates.push({ systemId: planet.systemId, planetId: planet.id, locationId: location.id });
    }
  }
  if (!candidates.length) return null;
  return candidates[int(random, 0, candidates.length - 1)];
}

function routeCost(giver, targets, quest, content) {
  let timeUnits = 0;
  let fuel = 0;
  let previous = giver;
  const visitedLocations = new Set();
  const allStops = [giver, ...targets];
  if (quest.steps.some(step => step.at === 'giver')) allStops.push(giver);

  for (const stop of allStops) {
    if (previous.locationId === stop.locationId) continue;
    if (previous.systemId !== stop.systemId) {
      timeUnits += content.config.timeUnits.costs.starTravel;
      fuel += content.config.travel.fuelCosts.starTravel;
    } else if (previous.planetId !== stop.planetId) {
      timeUnits += content.config.timeUnits.costs.planetTravel;
      fuel += content.config.travel.fuelCosts.planetTravel;
    } else {
      timeUnits += content.config.timeUnits.costs.locationTravel;
    }
    previous = stop;
  }

  for (const stop of allStops) {
    if (visitedLocations.has(stop.locationId)) continue;
    visitedLocations.add(stop.locationId);
    timeUnits += content.config.timeUnits.costs.explore + content.config.timeUnits.costs.placeTravel;
  }

  return { timeUnits, fuel };
}

function questFitsTurnLimit(giver, targets, quest, content) {
  const route = routeCost(giver, targets, quest, content);
  const availableTime = content.config.timeUnits.start
    + quest.maxTurns * content.config.timeUnits.perTurn;
  return route.timeUnits <= availableTime
    && route.fuel <= content.config.ship.fuelMax;
}

export function assignSideQuests(seed, galaxy, content) {
  const enabled = content.config.sideQuests?.enabled !== false;
  if (!enabled || !galaxy) return [];

  const random = createRng(`${seed}:side-quests:assignment`);
  const quests = shuffle(random, content.sideQuests.quests);
  const count = Math.min(content.config.sideQuests.count, quests.length);
  const assignments = [];
  const usedPlaces = new Set();
  const orbitalHospitals = getOrbitalHospitalLocations(seed, galaxy);

  for (const quest of quests) {
    if (assignments.length >= count) break;

    const giverCandidates = [];
    for (const planet of galaxy.planets || []) {
      for (const location of planet.locations || []) {
        if (!quest.giver.locationTypes.includes(location.type)) continue;
        const place = availableMapPlace(seed, galaxy, location.id, content, orbitalHospitals);
        if (!place) continue;
        const placeKey = `${location.id}:${place.id}`;
        if (usedPlaces.has(placeKey)) continue;
        giverCandidates.push({
          systemId: planet.systemId,
          planetId: planet.id,
          locationId: location.id,
          placeId: place.id,
          placeKey
        });
      }
    }

    if (!giverCandidates.length) continue;
    const giver = giverCandidates[int(random, 0, giverCandidates.length - 1)];
    const targets = {};
    const usedLocationIds = new Set([giver.locationId]);

    let resolved = true;
    for (const [targetId, targetRule] of Object.entries(quest.targets)) {
      const target = resolveTargetLocations(giver, targetRule, galaxy, usedLocationIds, random);
      if (!target) {
        resolved = false;
        break;
      }
      usedLocationIds.add(target.locationId);
      targets[targetId] = target;
    }
    if (!resolved) continue;

    if (!questFitsTurnLimit(giver, Object.values(targets), quest, content)) continue;

    usedPlaces.add(giver.placeKey);
    assignments.push({
      questId: quest.id,
      status: 'available',
      giver,
      targets,
      participants: [],
      completedSteps: [],
      activeOwnerId: null,
      turnsRemaining: null
    });
  }

  return assignments;
}

export function ensureSideQuests(state, content) {
  let next = { ...state };
  if (!next.galaxy) {
    next.sideQuestAssignments = [];
  } else if (!Array.isArray(next.sideQuestAssignments)) {
    next.sideQuestAssignments = assignSideQuests(next.seed, next.galaxy, content);
  }
  next.sideQuestItems = next.sideQuestItems || [];
  next.activeSideQuest = next.activeSideQuest || null;
  next.retryCooldowns = next.retryCooldowns || {};
  if (Array.isArray(next.characters)) {
    next.characters = next.characters.map(player => player.gameState ? {
      ...player,
      gameState: {
        ...player.gameState,
        sideQuestItems: player.gameState.sideQuestItems || [],
        activeSideQuest: player.gameState.activeSideQuest || null,
        retryCooldowns: player.gameState.retryCooldowns || {}
      }
    } : player);
  }
  return next;
}

export function getActiveSideQuestStep(state, content) {
  if (!state.activeSideQuest || state.collectedArtifacts.length === content.artifacts.length) return null;
  const assignment = (state.sideQuestAssignments || []).find(entry =>
    entry.questId === state.activeSideQuest.questId
    && entry.status === 'active' && entry.activeOwnerId === state.activePlayerId);
  if (!assignment) return null;
  const quest = content.sideQuests.quests.find(entry => entry.id === assignment.questId);
  if (!quest) throw new Error('No se pudo encontrar la misión secundaria.');
  const step = quest.steps.find(entry => !assignment.completedSteps.includes(entry.id));
  if (!step) return null;
  const destination = step.at === 'giver' ? assignment.giver : assignment.targets[step.at];
  if (!destination) throw new Error('No se pudo encontrar el destino de la misión secundaria.');
  const place = availableMapPlace(state.seed, state.galaxy, destination.locationId, content,
    getOrbitalHospitalLocations(state.seed, state.galaxy), step.at === 'giver' ? destination.placeId : null);
  if (!place) throw new Error('No se pudo encontrar el lugar de la misión secundaria.');
  return { quest, assignment, step, destination, placeId: place.id, place };
}

export function formatSideQuestHint(state, assignment, step) {
  return step.hint.replace(/\{([^{}]+)\}/g, (placeholder, key) => {
    const destination = key === 'giver' ? assignment.giver : assignment.targets[key];
    if (!destination) return placeholder;
    const record = locationRecord(state.galaxy, destination.locationId);
    if (!record) throw new Error('No se pudo encontrar la ubicación de la misión secundaria.');
    return record.location.name;
  });
}

export function sideQuestHint(state, content, active = getActiveSideQuestStep(state, content)) {
  if (!active) return null;
  const { assignment, step } = active;
  const hint = formatSideQuestHint(state, assignment, step);
  const record = locationRecord(state.galaxy, active.destination.locationId);
  const planet = state.galaxy.planets.find(entry => entry.id === active.destination.planetId);
  const placeName = active.place.name.replaceAll('{planet}', planet?.name || '')
    .replaceAll('{location}', record.location.name);
  return `${hint} Lugar: ${placeName}.`;
}

const interactionHandlers = {
  dialogue: {
    stage: 'ROOM_DIALOGUE',
    present: interaction => ({ text: interaction.text }),
    resolve: () => ({ success: true })
  },
  choice: {
    stage: 'ROOM_RIDDLE',
    present: interaction => ({
      text: interaction.text,
      options: interaction.options.map(option => ({ id: option.id, label: option.label }))
    }),
    resolve: (interaction, value) => {
      const option = interaction.options.find(entry => entry.id === value);
      return option ? { success: option.correct } : null;
    }
  },
  puzzle: {
    stage: 'ROOM_RIDDLE',
    present: (interaction, state) => {
      const puzzle = interaction.difficulty[getActivePuzzleLevel(state)];
      return { text: puzzle.question, hint: puzzle.hint,
        options: puzzle.choices.map(answer => ({ id: answer, label: answer })) };
    },
    resolve: (interaction, value, state) => {
      const puzzle = interaction.difficulty[getActivePuzzleLevel(state)];
      return puzzle.choices.includes(value) ? { success: value === puzzle.answer } : null;
    }
  },
  defense: {
    stage: 'ROOM_DEFENSE',
    present: interaction => ({
      text: interaction.text,
      options: interaction.options.map(option => ({ id: option.skill, label: option.label }))
    }),
    resolve: (interaction, value, state, content) => {
      if (!interaction.options.some(option => option.skill === value)) return null;
      const lastRoll = makeDefenseRoll(state, content, value);
      return { success: lastRoll.success, lastRoll };
    }
  }
};

export function presentSideQuestStep(state, active) {
  const { step, quest } = active;
  const handler = interactionHandlers[step.interaction.type];
  if (!handler) throw new Error('Tipo de interacción secundaria desconocido.');
  const presentation = handler.present(step.interaction, state);
  return {
    stage: handler.stage,
    interaction: {
      kind: 'sideQuestStep', questId: quest.id, stepId: step.id,
      title: step.interaction.speaker, ...presentation
    }
  };
}

export function resolveSideQuestInteraction(state, content, active, value) {
  const handler = interactionHandlers[active.step.interaction.type];
  if (!handler) throw new Error('Tipo de interacción secundaria desconocido.');
  if (state.stage !== handler.stage || state.interaction?.kind !== 'sideQuestStep'
    || state.interaction.questId !== active.quest.id || state.interaction.stepId !== active.step.id
    || state.currentLocationId !== active.destination.locationId
    || state.site?.currentPlaceId !== active.placeId) return null;
  return handler.resolve(active.step.interaction, value, state, content);
}
