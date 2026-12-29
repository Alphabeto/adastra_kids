import { generateGalaxy, moveSelection, moveSystemSelection } from './galaxy.js';
import { getPlanetLocations } from './locations.js';
import { applyEffects } from './effects.js';
import { assignKeyEvents, createVisitOccupants, getClueDestination, getInformantClue, getPuzzleForLevel, isBonusCluePending, makeDefenseRoll, rollDefense, selectTravelEvent } from './encounters.js';
import { getVisitedLocations } from './exploration.js';
import { addHiddenPlace, generateSiteMap, getOrbitalHospitalLocations, getSitePlaceVisit, isSelectablePlace, isVisiblePlace, nextFocus } from './site-map.js';
import { activatePlayer, createInitialState, initializePlayers, passPlayerTurn, saveActivePlayer, sendPlayerHomeForRecovery } from './state.js';
import { canAfford, getFuelCost, getStarFuelCost, getStarTravelCost, getTravelCost, spendTimeUnits } from './timeUnits.js';
import { createRng, int } from '../../shared/rng.js';
import { getHealthServices, getShipServices, isServiceLocation } from './services.js';
import { getNextUpgrades, getOwnedUpgrade } from './upgrades.js';
import { assignSideQuests, getActiveSideQuestStep, presentSideQuestStep, resolveSideQuestInteraction } from './side-quests.js';

function completeLanding(state, content, planet, locationId) {
  const continuingPlanet = planet.id === state.currentPlanetId;
  const location = getPlanetLocations(planet).find(entry => entry.id === locationId);
  if (!location) throw new Error('No se pudo encontrar la ubicación del mapa.');
  const map = generateSiteMap(state.seed, locationId, location.type, content.places, {
    requiredRoles: ['encounter', 'informant', 'key', 'puzzle'],
    orbitalHospital: location.type === 'Orbit' && getOrbitalHospitalLocations(state.seed, state.galaxy).has(locationId)
  });
  const fixedClue = state.keyEventAssignments.find(entry => entry.locationId === locationId && entry.type === 'clue');
  const clue = fixedClue && content.clues.find(entry => entry.id === fixedClue.contentId);
  map.places.push(addHiddenPlace(map, state.seed, locationId, clue?.riddleId ? 'puzzle' : 'informant'));
  const visit = createVisitOccupants(state, content, locationId, map.places);
  const before = new Set(state.personalVisitedLocations);
  const after = new Set([...before, locationId]);
  const system = state.galaxy.systems.find(entry => entry.id === planet.systemId);
  const planets = system.planets.filter(entry => entry.locations.length);
  const complete = (entry, visited) => entry.locations.every(location => visited.has(location.id));
  const awards = [];
  const rules = content.config.scoring;
  if (!state.scoredPlanets.includes(planet.id)) awards.push([rules.firstPlanet, 'visitar un planeta nuevo']);
  if (!state.scoredSystems.includes(system.id)) awards.push([rules.firstSystem, 'visitar un sistema nuevo']);
  if (!complete(planet, before) && complete(planet, after)) awards.push([rules.completePlanet, 'explorar todo el planeta']);
  if (planets.length && !planets.every(entry => complete(entry, before))
    && planets.every(entry => complete(entry, after))) awards.push([rules.completeSystem, 'explorar todo el sistema']);
  const points = awards.reduce((total, [amount]) => total + amount, 0);
  const scored = applyEffects(state, [{ do: 'score', delta: points }]).state;
  return {
    ...scored,
    position: { systemId: planet.systemId, planetId: planet.id, locationId },
    stage: 'ROOM_SCENE',
    currentSystemId: planet.systemId,
    currentPlanetId: planet.id,
    currentLocationId: locationId,
    teamVisitedLocations: [...new Set([...getVisitedLocations(state), locationId])],
    visitedStars: [...new Set([...(state.visitedStars || []), planet.systemId])],
    personalVisitedLocations: [...after],
    scoredPlanets: [...new Set([...state.scoredPlanets, planet.id])],
    scoredSystems: [...new Set([...state.scoredSystems, system.id])],
    selectedSystemId: planet.systemId,
    selectedPlanetId: planet.id,
    selectedLocationId: locationId,
    visitedPlanets: continuingPlanet ? state.visitedPlanets : [...new Set([...state.visitedPlanets, planet.id])],
    travel: { type: 'landing', planetId: planet.id, locationId },
    roomIndex: continuingPlanet ? state.roomIndex : 0,
    turnIndex: 0,
    lastResult: awards.map(([amount, reason]) => pointsText(amount, reason)).filter(Boolean).join(' '),
    resultVisual: null,
    resultSecondaryVisual: null,
    interaction: null,
    serviceMenuOpen: false,
    healthMenuOpen: false,
    upgradeMenuOpen: false,
    site: {
      locationId,
      places: map.places,
      occupants: visit.occupants,
      focusPlaceId: map.places.find(place => !place.hidden && isSelectablePlace(place)).id,
      currentPlaceId: null,
      placeStatus: Object.fromEntries(map.places.map(place => [
        place.id,
        (state.visitedSitePlaces || []).includes(place.id)
          ? (visit.occupants[place.id]?.length ? 'seen' : 'done')
          : 'unknown'
      ])),
      explorationPaid: false,
      activeOccupant: null
    },
    encounterCounter: visit.encounterCounter
  };
}

function travelFailure(state, kind, reason) {
  const position = state.position;
  const planet = state.galaxy.planets.find(entry => entry.id === position?.planetId);
  const systemId = position?.systemId ?? state.galaxy.homeSystemId;
  const warningId = (state.travelWarningId ?? 0) + 1;
  return {
    ...state,
    stage: planet ? 'LOCATION_MAP' : 'GALAXY_MAP',
    selectedSystemId: systemId,
    currentSystemId: planet ? systemId : null,
    selectedPlanetId: planet?.id ?? null,
    selectedLocationId: planet ? (position.locationId ?? getPlanetLocations(planet)[0]?.id ?? null) : null,
    currentPlanetId: position?.locationId != null ? planet?.id ?? null : null,
    currentLocationId: position?.locationId ?? null,
    mapNavigation: null,
    travelWarningId: warningId,
    travelWarning: { id: warningId, text: `No tienes suficiente ${reason} para viajar a ${kind === 'star' ? 'otra estrella' : kind === 'planet' ? 'otro planeta' : 'otra ubicación'}.` }
  };
}

function enterSystem(state, system) {
  return {
    ...state,
    stage: 'PLANET_MAP',
    position: { systemId: system.id, planetId: null, locationId: null },
    currentSystemId: system.id,
    selectedSystemId: system.id,
    selectedPlanetId: system.planets[0].id,
    selectedLocationId: null,
    currentPlanetId: null,
    currentLocationId: null,
    travel: null,
    mapNavigation: null
  };
}

function selectSystem(state, content) {
  const system = state.galaxy.systems.find(entry => entry.id === state.selectedSystemId);
  if (!system?.planets.length) return state;
  if (system.id === (state.position?.systemId ?? state.galaxy.homeSystemId)) {
    return { ...state, stage: 'PLANET_MAP', currentSystemId: system.id,
      selectedPlanetId: state.position?.planetId ?? system.planets[0].id, selectedLocationId: null, mapNavigation: null };
  }
  const time = getStarTravelCost(state, content);
  const fuel = getStarFuelCost(state, content);
  if (!canAfford(state, time)) return travelFailure(state, 'star', 'tiempo');
  if (state.fuel < fuel) return travelFailure(state, 'star', 'combustible');
  const event = selectTravelEvent(state, content, system.id);
  const paid = { ...spendTimeUnits(state, time), fuel: state.fuel - fuel, jumpCounter: state.jumpCounter + 1 };
  if (!event) return enterSystem(paid, system);
  return {
    ...paid, stage: 'TRAVEL_CHOICE',
    travel: { type: 'jump', systemId: system.id, jumpIndex: state.jumpCounter },
    lastResult: '', resultVisual: null, resultSecondaryVisual: null, lastRoll: null, site: null,
    interaction: {
      kind: 'travel', eventId: event.id, title: event.name, text: event.text,
      visual: { category: 'encounter', id: event.id, ...(event.image ? { image: event.image } : {}) }
    }
  };
}

function selectPlanet(state, content) {
  const system = state.galaxy.systems.find(entry => entry.id === state.currentSystemId);
  const planet = system?.planets.find(entry => entry.id === state.selectedPlanetId);
  if (!planet) return state;
  const locations = getPlanetLocations(planet);
  if (!locations.length) return state;
  const time = getTravelCost(state, content, planet, state.position?.locationId);
  const fuel = getFuelCost(state, content, planet);
  if (!canAfford(state, time)) return travelFailure(state, 'planet', 'tiempo');
  if (state.fuel < fuel) return travelFailure(state, 'planet', 'combustible');
  const samePlanet = state.position?.planetId === planet.id;
  return {
    ...spendTimeUnits(state, time), fuel: state.fuel - fuel,
    stage: 'LOCATION_MAP',
    position: { systemId: planet.systemId, planetId: planet.id, locationId: samePlanet ? state.position.locationId : null },
    currentPlanetId: samePlanet ? state.currentPlanetId : null,
    currentLocationId: samePlanet ? state.currentLocationId : null,
    selectedLocationId: (samePlanet ? state.position.locationId : null) ?? locations[0].id,
    mapNavigation: null
  };
}

function pointsText(amount, reason) {
  return amount > 0 ? `+${amount} puntos por ${reason}.` : '';
}

function scoreEffectText(fx, reason) {
  return fx.filter(entry => entry.type === 'score_changed')
    .map(entry => pointsText(entry.delta, reason)).filter(Boolean).join(' ');
}

function awardScore(state, amount) {
  return applyEffects(state, [{ do: 'score', delta: amount }]).state;
}

function sendShipAdrift(state, content) {
  const homeSystemId = state.galaxy.homeSystemId;
  const penalty = content.config.travel.adrift;
  const timeLoss = Math.min(state.timeUnits, penalty.timeUnits);
  const fuelLoss = Math.min(state.fuel, penalty.fuel);
  return {
    ...state,
    stage: 'TRAVEL_RESULT',
    position: { systemId: homeSystemId, planetId: null, locationId: null },
    selectedSystemId: homeSystemId,
    currentSystemId: null,
    selectedPlanetId: null,
    selectedLocationId: null,
    currentPlanetId: null,
    currentLocationId: null,
    mapNavigation: null,
    showStarPath: false,
    inventoryOpen: false,
    serviceMenuOpen: false,
    healthMenuOpen: false,
    upgradeMenuOpen: false,
    interaction: null,
    site: null,
    travel: { type: 'adrift' },
    ship: { ...state.ship, hull: Math.min(state.ship.hullMax, penalty.hull) },
    timeUnits: state.timeUnits - timeLoss,
    fuel: state.fuel - fuelLoss,
    lastResult: [state.lastResult, `La nave queda a la deriva. Volvéis al sistema de origen y perdéis ${timeLoss} TU y ${fuelLoss} de combustible.`].filter(Boolean).join(' ')
  };
}

function withEffectResult(state, effects, content) {
  const result = applyEffects(state, effects, {
    content,
    cargoSlots: state.cargoSlots,
    maxHealth: state.maxHealth,
    maxTimeUnits: content.config.timeUnits.max,
    narrate: text => text.replaceAll(
      '{player}',
      content.characters.find(character => character.id === state.characters.find(player => player.id === state.activePlayerId)?.characterId)?.name || ''
    )
  });
  return {
    ...result.state,
    fx: result.fx.map((fx, index) => ({ id: (state.fx?.length || 0) + index + 1, ...fx }))
  };
}

function healthChangeText(fx) {
  return fx.filter(effect => effect.type === 'health_changed').map(effect => (
    effect.healingAtFullHealth
      ? 'Ya tienes la salud al máximo.'
      : effect.delta < 0
        ? `Pierdes ${-effect.delta} de salud.`
        : `Recuperas ${effect.delta} de salud.`
  )).join(' ');
}

function clueResult(state, keyEvent, content) {
  const clue = content.clues.find(entry => `clue:${entry.id}` === keyEvent.id);
  const placement = state.keyEventAssignments.find(entry => (
    entry.type === 'artifact' && entry.contentId === clue?.artifactId
  ));
  const planet = state.galaxy?.planets.find(entry => entry.id === placement?.planetId);
  const location = planet?.locations.find(entry => entry.id === placement?.locationId);
  const destination = location && planet
    ? ` La pieza está en ${location.name}, en ${planet.name}.`
    : '';
  return {
    ...state,
    resolvedKeyEvents: [...state.resolvedKeyEvents, keyEvent.id],
    revealedClues: state.revealedClues.includes(clue.id)
      ? state.revealedClues
      : [...state.revealedClues, clue.id],
    lastResult: `${clue.text}${destination}`
  };
}

function bonusClueResult(state, interaction, content) {
  const clue = content.clues.find(entry => entry.id === interaction.clueId);
  if (!clue) throw new Error('No se pudo resolver la pista de la pieza.');
  const previous = state.clueLevels?.[clue.artifactId] ?? -1;
  const rolled = interaction.roll <= 45 ? 0 : interaction.roll <= 75 ? 1 : interaction.roll <= 95 ? 2 : 3;
  const level = Math.min(3, Math.max(previous + 1, rolled, content.config.informants.minClueLevel));
  const { artifact, destination } = getClueDestination(state, content, clue.artifactId, level);
  return {
    ...state,
    clueLevels: { ...state.clueLevels, [clue.artifactId]: level },
    lastResult: `Una pista sobre ${artifact}: buscad en ${destination}.`
  };
}

function getTreasureClue(state, content, treasure) {
  const clue = content.clues.find(entry => entry.id === treasure.clueId);
  return isBonusCluePending(state, clue) ? clue : null;
}

function treasureResult(state, treasure, content) {
  const clue = getTreasureClue(state, content, treasure);
  if (clue) {
    const result = bonusClueResult(state, { clueId: clue.id, roll: treasure.roll }, content);
    return { ...result, stage: 'ROOM_RESULT', lastResult: `¡Habéis hallado un registro secreto! ${result.lastResult}` };
  }
  let { type, amount } = treasure.reward;
  if (type === 'fuel' && state.fuel >= state.ship.fuelMax) [type, amount] = ['credits', 25];
  const result = withEffectResult(state, [{ do: type, delta: amount }], content);
  const rewardText = type === 'score' ? pointsText(amount, 'descubrir un tesoro oculto')
    : type === 'fuel' ? `Ganáis ${result.fuel - state.fuel} de combustible.`
      : `Ganáis ${amount} créditos.`;
  return { ...result, stage: 'ROOM_RESULT', lastResult: `¡Habéis hallado un tesoro oculto! ${rewardText}` };
}

function beginSiteInteraction(state, content, next) {
  const base = { ...state, interaction: null, lastRoll: null, resultVisual: null, resultSecondaryVisual: null };
  if (next.type === 'treasure') return treasureResult(base, next, content);
  if (next.type === 'randomPuzzle') {
    const puzzle = content.puzzles.find(entry => entry.id === next.puzzleId && entry.type === 'riddle');
    if (!puzzle) throw new Error(`No se pudo encontrar el acertijo ${next.puzzleId}.`);
    const disposition = rollDefense(2) === 1 ? 'friendly' : 'hostile';
    return {
      ...base,
      stage: 'ROOM_RIDDLE',
      lastResult: '',
      interaction: {
        kind: 'randomPuzzle',
        puzzleId: puzzle.id,
        disposition,
        points: next.points,
        reward: next.reward,
        visual: { category: 'riddle', id: puzzle.id, image: content.config.puzzles[`${disposition}Image`] },
        title: disposition === 'friendly' ? 'Acertijo amistoso' : 'Acertijo hostil',
        text: puzzle.data.question
      }
    };
  }
  const informantRandom = createRng(`${state.seed}:${state.activePlayerId}:${state.currentLocationId}:${state.site?.currentPlaceId}:${state.encounterCounter}:informant`);
  const cluePrice = informantRandom() < content.config.informants.paidClueChance ? content.config.informants.cluePrice : 0;
  if (next.type === 'bonusClue') {
    const clue = content.clues.find(entry => entry.id === next.clueId);
    if (!clue || state.collectedArtifacts.includes(clue.artifactId)
      || state.revealedClues.includes(clue.id)
      || (state.clueLevels?.[clue.artifactId] ?? -1) >= 3) {
      return { ...base, stage: 'ROOM_RESULT', lastResult: 'Nada interesante aquí.' };
    }
    const npc = content.npcs.find(entry => entry.id === clue.npcId);
    return {
      ...base,
      stage: 'ROOM_DIALOGUE',
      interaction: {
        kind: 'bonusClue',
        clueId: clue.id,
        roll: next.roll,
        cluePrice,
        visual: { category: 'npc', id: npc.id, image: npc.image },
        title: npc.name,
        text: '¡Tripulación! He oído algo que puede ayudaros a encontrar una pieza.'
      }
    };
  }
  if (next.type === 'key') {
    const keyEvent = state.keyEventAssignments.find(entry => entry.id === next.keyEventId);
    if (!keyEvent || state.resolvedKeyEvents.includes(keyEvent.id)) {
      return { ...base, stage: 'ROOM_RESULT', lastResult: 'Nada interesante aquí.' };
    }
    if (keyEvent.type === 'artifact') {
      const artifact = content.artifacts.find(entry => entry.id === keyEvent.contentId);
      if (!artifact || state.collectedArtifacts.includes(artifact.id)) {
        return {
          ...base,
          stage: 'ROOM_RESULT',
          lastResult: 'Nada interesante aquí.',
          resolvedKeyEvents: [...state.resolvedKeyEvents, keyEvent.id]
        };
      }
      const chain = [...content.clues].sort((first, second) => first.order - second.order);
      const position = chain.findIndex(entry => entry.artifactId === artifact.id);
      const nextClue = chain[position + 1];
      const chainHint = nextClue && !state.revealedClues.includes(nextClue.id)
        ? ` ${content.config.keyEvents.chainHint}`
        : '';
      return {
        ...awardScore(base, artifact.score),
        ship: { ...base.ship, credits: base.ship.credits + content.config.scoring.artifactCredits },
        stage: 'ROOM_RESULT',
        resolvedKeyEvents: [...state.resolvedKeyEvents, keyEvent.id],
        collectedArtifacts: [...state.collectedArtifacts, artifact.id],
        resultVisual: { category: 'item', id: artifact.id, image: artifact.image, celebration: 'artifact' },
        lastResult: `¡Habéis encontrado ${artifact.name}! ${artifact.description} ${pointsText(artifact.score, 'encontrar una pieza')} Ganáis ${content.config.scoring.artifactCredits} créditos.${chainHint}`
      };
    }
    const clue = content.clues.find(entry => entry.id === keyEvent.contentId);
    if (!clue) throw new Error(`No se pudo encontrar la pista ${keyEvent.contentId}.`);
    const npc = content.npcs.find(entry => entry.id === clue.npcId);
    const puzzle = getPuzzleForLevel(content, state, clue.riddleId);
    return {
      ...base,
      stage: puzzle ? 'ROOM_RIDDLE' : 'ROOM_DIALOGUE',
      lastResult: '',
      interaction: {
        kind: 'clue',
        keyEventId: keyEvent.id,
        clueId: clue.id,
        visual: puzzle
          ? { category: 'riddle', id: puzzle.id, image: puzzle.image }
          : { category: 'npc', id: npc?.id, image: npc?.image },
        secondaryVisual: puzzle ? { category: 'npc', id: npc?.id, image: npc?.image } : null,
        title: npc?.name || 'Pista',
        text: `${clue.dialogue}${puzzle ? ` ${puzzle.data.question}` : ` ${clue.text}`}`,
        puzzleId: puzzle?.id || null
      }
    };
  }

  const event = content.events.find(entry => entry.id === next.eventId);
  if (!event) throw new Error(`No se pudo encontrar el encuentro ${next.eventId}.`);
  if (event.type === 'event') {
    const withEffects = withEffectResult(base, event.effects, content);
    return {
      ...withEffects,
      stage: 'ROOM_RESULT',
      resultVisual: (() => {
        const gained = withEffects.fx.find(effect => effect.type === 'item_gained');
        const item = content.items.find(entry => entry.id === gained?.itemId);
        return item
          ? { category: 'item', id: item.id, image: item.image }
          : {
              category: 'encounter',
              id: event.id,
              image: event.image,
              ...(event.image !== undefined ? { fallbackVisual: { category: 'encounter', id: event.id } } : {})
            };
      })(),
      lastResult: [event.description, healthChangeText(withEffects.fx), scoreEffectText(withEffects.fx, event.name.toLowerCase())].filter(Boolean).join(' ')
    };
  }
  const npc = content.npcs.find(entry => entry.id === event.npcId);
  if (!npc) throw new Error(`No se pudo encontrar el personaje ${event.npcId}.`);
  const isFoe = npc.kind === 'foe';
  return {
    ...base,
    stage: isFoe ? 'ROOM_DEFENSE' : 'ROOM_DIALOGUE',
    lastResult: '',
    interaction: {
      kind: isFoe ? 'foe' : 'friend',
      ...(!isFoe ? { cluePrice, roll: int(informantRandom, 1, 100), payoff: event.payoff } : {}),
      visual: event.image === undefined
        ? { category: 'npc', id: npc.id, image: npc.image }
        : {
            category: 'npc',
            id: npc.id,
            image: event.image,
            fallbackVisual: { category: 'npc', id: npc.id, image: npc.image }
          },
      title: npc.name,
      text: isFoe ? npc.defenseText : (npc.dialogue[0] || npc.description)
    }
  };
}

function finishSiteInteraction(state) {
  const active = state.site?.activeOccupant;
  if (!active) return state;
  const remaining = state.site.occupants[active.placeId].filter((_, index) => index !== active.index);
  const occupants = { ...state.site.occupants };
  if (remaining.length) occupants[active.placeId] = remaining;
  else delete occupants[active.placeId];
  return {
    ...state,
    site: {
      ...state.site,
      occupants,
      activeOccupant: null,
      placeStatus: {
        ...state.site.placeStatus,
        [active.placeId]: remaining.some(occupant => !['service', 'hospital'].includes(occupant.kind)) ? 'seen' : 'done'
      }
    }
  };
}

function showSideQuestOffer(state, quest) {
  return {
    ...state,
    stage: 'ROOM_DIALOGUE',
    interaction: {
      kind: 'sideQuestOffer',
      questId: quest.id,
      title: quest.title,
      text: `${quest.narration.offer} Plazo: ${quest.maxTurns} turnos. Recompensa: ${quest.reward.score} puntos y ${quest.reward.credits} créditos. Penalización: ${quest.penalty.score} puntos, ${quest.penalty.credits} créditos y ${quest.penalty.health} de salud.`
    }
  };
}

function selectSitePlace(state, content, placeId) {
  if (state.stage !== 'ROOM_SCENE' || state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen || state.inventoryOpen
    || state.site?.locationId !== state.currentLocationId
    || !state.site?.places.some(place => place.id === placeId && isSelectablePlace(place) && isVisiblePlace(state, place, content))) return state;
  const { entries, index, occupant, cost } = getSitePlaceVisit(state, content, placeId);
  if (occupant?.kind === 'sideQuestStep') {
    const active = getActiveSideQuestStep(state, content);
    const missingItems = active.step.requires.items.filter(item => !(state.sideQuestItems || []).includes(item));
    const missingCredits = state.ship.credits < active.step.requires.credits;
    if (missingItems.length || missingCredits) {
      const names = missingItems.map(id => content.sideQuests.items.find(item => item.id === id)?.name || id);
      return {
        ...state, stage: 'ROOM_RESULT',
        lastResult: `Necesitas ${[...names, ...(missingCredits ? [`${active.step.requires.credits} créditos`] : [])].join(' y ')} para continuar.`
      };
    }
  }
  const occupants = { ...state.site.occupants };
  if (entries.length) occupants[placeId] = entries;
  else delete occupants[placeId];
  const site = {
    ...state.site,
    occupants,
    focusPlaceId: placeId,
    placeStatus: { ...state.site.placeStatus, [placeId]: occupant ? 'seen' : 'done' }
  };
  if (!canAfford(state, cost)) {
    return { ...state, stage: 'ROOM_RESULT', site: { ...state.site, focusPlaceId: placeId }, lastResult: 'No tienes suficiente tiempo para visitar este lugar.' };
  }
  const visitedSitePlaces = [...new Set([...(state.visitedSitePlaces || []), placeId])];
  const scoredSiteLocations = state.scoredSiteLocations || [];
  const complete = !scoredSiteLocations.includes(state.currentLocationId)
    && site.places.filter(isSelectablePlace).every(place => visitedSitePlaces.includes(place.id));
  const discovery = occupant?.content?.type === 'key'
    ? state.keyEventAssignments.find(entry => entry.id === occupant.content.keyEventId)?.type
    : occupant?.content?.type === 'bonusClue'
      || (occupant?.content?.type === 'treasure' && getTreasureClue(state, content, occupant.content)) ? 'clue' : null;
  const ready = {
    ...awardScore(spendTimeUnits(state, cost), complete ? content.config.scoring.completePlaces : 0),
    visitedSitePlaces,
    scoredSiteLocations: complete ? [...scoredSiteLocations, state.currentLocationId] : scoredSiteLocations,
    completedLocations: complete
      ? [...new Set([...(state.completedLocations || []), state.currentLocationId])]
      : state.completedLocations,
    site: {
      ...site,
      discoveries: discovery ? { ...site.discoveries, [placeId]: discovery } : site.discoveries,
      currentPlaceId: placeId,
      pendingQuestEncounterPlaceId: null,
      explorationPaid: site.explorationPaid || !['service', 'hospital'].includes(occupant?.kind),
      servicePlaceId: ['service', 'hospital'].includes(occupant?.kind) && entries.some(entry => entry.kind === 'service') ? placeId : null,
      healthPlaceId: ['service', 'hospital'].includes(occupant?.kind) && entries.some(entry => entry.kind === 'hospital') ? placeId : null
    },
    lastResult: '',
    resultVisual: null,
    resultSecondaryVisual: null,
    lastRoll: null
  };
  if (occupant?.kind === 'sideQuestOffer') {
    const quest = content.sideQuests.quests.find(entry => entry.id === occupant.content.questId);
    if (!quest) throw new Error('No se pudo encontrar la misión secundaria.');
    return showSideQuestOffer(ready, quest);
  }
  if (occupant?.kind === 'sideQuestStep') {
    return { ...ready, ...presentSideQuestStep(ready, getActiveSideQuestStep(ready, content)) };
  }
  if (occupant?.kind === 'service') {
    if (!isServiceLocation(ready, content)) {
      return { ...ready, stage: 'ROOM_RESULT', lastResult: 'Los servicios no están disponibles en esta ubicación.' };
    }
    return ready;
  }
  if (occupant?.kind === 'hospital') {
    if (!getHealthServices(ready, content).length) {
      return { ...ready, stage: 'ROOM_RESULT', lastResult: 'Los servicios de salud no están disponibles en esta ubicación.' };
    }
    return { ...ready, healthMenuOpen: true };
  }
  if (!occupant) return { ...ready, stage: 'ROOM_RESULT', lastResult: 'Nada interesante aquí.' };
  return beginSiteInteraction({
    ...ready,
    site: { ...ready.site, activeOccupant: { placeId, index } }
  }, content, occupant.content);
}

function resolveSideQuestStep(state, content, value, types) {
  const active = getActiveSideQuestStep(state, content);
  if (!active || !types.includes(active.step.interaction.type)) return state;
  const resolution = resolveSideQuestInteraction(state, content, active, value);
  if (!resolution) return state;
  const outcome = resolution.success ? active.step.onSuccess : active.step.onFailure;
  const completedSteps = resolution.success
    ? [...active.assignment.completedSteps, active.step.id] : active.assignment.completedSteps;
  const completed = resolution.success && completedSteps.length === active.quest.steps.length;
  const effects = [...outcome.effects, ...(completed ? active.quest.rewardEffects : [])];
  const result = withEffectResult(state, effects, content);
  return {
    ...result,
    stage: 'ROOM_RESULT',
    interaction: null,
    lastResult: [outcome.text, completed ? active.quest.narration.success : ''].filter(Boolean).join(' '),
    ...(resolution.lastRoll ? { lastRoll: resolution.lastRoll, rollCounter: resolution.lastRoll.id } : {}),
    activeSideQuest: completed ? null : state.activeSideQuest,
    sideQuestItems: completed ? [] : result.sideQuestItems,
    sideQuestAssignments: state.sideQuestAssignments.map(entry => entry === active.assignment
      ? { ...entry, completedSteps, ...(completed ? { status: 'completed', activeOwnerId: null, turnsRemaining: null } : {}) }
      : entry),
    site: {
      ...state.site,
      pendingQuestEncounterPlaceId: active.placeId,
      failedQuestSteps: resolution.success ? state.site.failedQuestSteps
        : [...(state.site.failedQuestSteps || []), `${active.quest.id}:${active.step.id}`]
    }
  };
}

function resolveRiddle(state, answer, content) {
  if (state.stage !== 'ROOM_RIDDLE' || !['clue', 'randomPuzzle'].includes(state.interaction?.kind)) return state;
  const puzzle = content.puzzles.find(entry => entry.id === state.interaction.puzzleId);
  if (!puzzle?.data.choices.includes(answer)) return state;
  if (state.interaction.kind === 'clue' && state.resolvedKeyEvents.includes(state.interaction.keyEventId)) {
    return { ...state, stage: 'ROOM_RESULT', interaction: null, lastResult: 'Esta pista ya se ha descubierto.' };
  }
  if (answer !== puzzle.data.answer) {
    const hostile = state.interaction.kind === 'randomPuzzle' && state.interaction.disposition === 'hostile';
    const result = hostile ? withEffectResult(state, [
      { do: 'health', minDelta: -30, maxDelta: -10 },
      { do: 'timeUnits', delta: -50 }
    ], content) : state;
    return {
      ...result,
      stage: 'ROOM_RESULT',
      lastResult: [
        'Lo siento. Esa no es la respuesta correcta',
        ...(hostile ? [healthChangeText(result.fx), `Pierdes ${state.timeUnits - result.timeUnits} unidades de tiempo.`] : [])
      ].filter(Boolean).join(' '),
      resultVisual: state.interaction.visual,
      resultSecondaryVisual: state.interaction.secondaryVisual ?? null,
      interaction: null
    };
  }
  if (state.interaction.kind === 'randomPuzzle') {
    const { points, reward, visual } = state.interaction;
    if (state.interaction.disposition === 'hostile') {
      return {
        ...state,
        stage: 'ROOM_RESULT',
        lastResult: '¡Respuesta correcta! Habéis evitado el peligro.',
        resultVisual: visual,
        interaction: null
      };
    }
    const result = withEffectResult(state, [
      { do: 'score', delta: points },
      { do: reward.type, delta: reward.amount }
    ], content);
    const rewardText = reward.type === 'health'
      ? healthChangeText(result.fx)
      : `Ganáis ${reward.amount} créditos.`;
    return {
      ...result,
      stage: 'ROOM_RESULT',
      lastResult: [pointsText(points, 'resolver el acertijo'), rewardText].filter(Boolean).join(' '),
      resultVisual: visual,
      interaction: null
    };
  }
  const keyEvent = state.keyEventAssignments.find(entry => entry.id === state.interaction.keyEventId);
  const resolved = clueResult(state, keyEvent, content);
  const points = content.config.scoring.riddlePerDifficulty * Math.max(...Object.values(puzzle.difficulty));
  return {
    ...awardScore(resolved, points),
    lastResult: [resolved.lastResult, pointsText(points, 'resolver el acertijo')].filter(Boolean).join(' '),
    stage: 'ROOM_RESULT',
    resultVisual: state.interaction.visual,
    resultSecondaryVisual: state.interaction.secondaryVisual,
    interaction: null
  };
}

function resolveDefense(state, skill, content) {
  if (state.stage !== 'ROOM_DEFENSE' || state.interaction?.kind !== 'foe') return state;
  const rules = content.config.encounters;
  if (!rules.defenseSkills.includes(skill)) return state;
  const lastRoll = makeDefenseRoll(state, content, skill);
  const { success } = lastRoll;
  const result = withEffectResult(state, success ? rules.successEffects : rules.failureEffects, content);
  return {
    ...awardScore(result, success ? content.config.scoring.defense : 0),
    stage: 'ROOM_RESULT',
    resultVisual: state.interaction.visual,
    interaction: null,
    rollCounter: lastRoll.id,
    lastRoll,
    lastResult: [
      success ? '¡Buena defensa! Habéis esquivado el ataque.' : '¡El ataque os ha alcanzado!',
      healthChangeText(result.fx),
      scoreEffectText(result.fx, 'la defensa'),
      success ? pointsText(content.config.scoring.defense, 'ganar la defensa') : ''
    ].filter(Boolean).join(' ')
  };
}

function resolveTravelChoice(state, choiceId, content) {
  if (state.stage !== 'TRAVEL_CHOICE' || state.interaction?.kind !== 'travel' || state.travel?.type !== 'jump') return state;
  const event = content.travelEvents.find(entry => entry.id === state.interaction.eventId);
  const choice = event?.choices.find(entry => entry.id === choiceId);
  if (!choice) return state;
  const rules = content.config.encounters;
  const player = state.characters.find(entry => entry.id === state.activePlayerId);
  const character = content.characters.find(entry => entry.id === player?.characterId);
  const classInfo = content.classes.find(entry => entry.id === character?.class);
  const modifier = character?.bonusSkill === choice.skill || classInfo?.bonusSkill === choice.skill
    ? rules.bonusModifier : 0;
  const random = createRng(`${state.seed}:jump:${state.travel.jumpIndex}:outcome`);
  const roll = int(random, 1, rules.diceSides);
  const total = roll + modifier;
  const success = total >= rules.defenseTarget;
  const outcome = success ? choice.success : choice.failure;
  const rawDamage = outcome.hullDamage
    ? int(random, content.config.travel.hullDamage.min, content.config.travel.hullDamage.max) : 0;
  const shield = getOwnedUpgrade(state.ship, content, 'shields');
  const damage = Math.ceil(rawDamage * (1 - (shield?.effects.damageReduction ?? 0)));
  const result = withEffectResult(state, [
    ...(damage ? [{ do: 'hull', delta: -damage }] : []),
    ...outcome.effects
  ], content);
  const hullLost = Math.max(0, state.ship.hull - result.ship.hull);
  const safePoints = hullLost === 0 ? content.config.scoring.safeTravel : 0;
  const nextCounter = (state.rollCounter || 0) + 1;
  return {
    ...awardScore(result, safePoints),
    stage: 'TRAVEL_RESULT',
    resultVisual: state.interaction.visual,
    interaction: null,
    rollCounter: nextCounter,
    lastRoll: { id: nextCounter, roll, modifier, total, target: rules.defenseTarget, success, sides: rules.diceSides, skill: choice.skill },
    lastResult: [outcome.text, hullLost ? `La nave pierde ${hullLost} de casco.` : '', healthChangeText(result.fx),
      scoreEffectText(result.fx, 'el encuentro de viaje'), pointsText(safePoints, 'viajar sin daños')].filter(Boolean).join(' ')
  };
}

function revealScannerPlaces(state, content) {
  if (!state.site || state.site.locationId !== state.currentLocationId
    || (state.ship?.scannerLevel ?? 0) < content.config.scanner.hiddenRevealMinLevel) return state;
  const revealed = new Set(state.revealedHiddenPlaces || []);
  const size = revealed.size;
  for (const place of state.site.places) if (place.hidden) revealed.add(place.id);
  return revealed.size === size ? state : { ...state, revealedHiddenPlaces: [...revealed] };
}

function advanceSideQuestTurn(state, content) {
  const retryCooldowns = Object.fromEntries(Object.entries(state.retryCooldowns || {})
    .map(([id, turns]) => [id, Math.max(0, turns - 1)])
    .filter(([, turns]) => turns > 0));
  let next = { ...state, retryCooldowns };
  const active = state.activeSideQuest;
  if (!active || state.collectedArtifacts.length === content.artifacts.length) return next;
  const assignment = state.sideQuestAssignments.find(entry => entry.questId === active.questId);
  if (!assignment || assignment.status !== 'active' || assignment.activeOwnerId !== state.activePlayerId) return next;
  if (active.acceptedThisTurn) {
    return { ...next, activeSideQuest: { ...active, acceptedThisTurn: false } };
  }
  const turnsRemaining = assignment.turnsRemaining - 1;
  if (turnsRemaining > 0) {
    return {
      ...next,
      sideQuestAssignments: state.sideQuestAssignments.map(entry => entry === assignment ? { ...entry, turnsRemaining } : entry)
    };
  }
  const quest = content.sideQuests.quests.find(entry => entry.id === assignment.questId);
  if (!quest) throw new Error('No se pudo encontrar la misión secundaria.');
  next = withEffectResult(next, quest.penaltyEffects, content);
  next = {
    ...next,
    lastResult: quest.narration.failure,
    sideQuestNotice: { title: quest.title, text: quest.narration.failure, roll: null },
    activeSideQuest: null,
    sideQuestItems: [],
    retryCooldowns: { ...retryCooldowns, [quest.id]: content.config.sideQuests.retryCooldownTurns },
    sideQuestAssignments: state.sideQuestAssignments.map(entry => entry === assignment
      ? { ...entry, status: 'available', activeOwnerId: null, participants: [], completedSteps: [], turnsRemaining: null }
      : entry)
  };
  if (state.health > 0 && next.health === 0) {
    next = sendPlayerHomeForRecovery({
      ...next,
      lastResult: `${next.lastResult} Regresas al sistema de origen para recuperarte durante dos turnos.`
    });
  }
  return next;
}

export function reduce(state, action, content) {
  if (state.sideQuestNotice) {
    if (action.type === 'CONTINUE') return { ...state, sideQuestNotice: null };
    if (action.type !== 'RESET') return state;
  }
  if (state.recoveryTurns > 0 && !['PASS_TURN', 'RESET'].includes(action.type)
    && !(state.stage === 'TRAVEL_RESULT' && action.type === 'CONTINUE')) return state;
  if (['TRAVEL_CHOICE', 'TRAVEL_RESULT'].includes(state.stage)
    && !['RESOLVE_TRAVEL', 'CONTINUE', 'RESET'].includes(action.type)) return state;
  if (state.stage === 'TRAVEL_ADRIFT' && !['PASS_TURN', 'RESET'].includes(action.type)) return state;
  const scanned = revealScannerPlaces(state, content);
  const baseState = scanned.showStarPath && action.type !== 'TOGGLE_STAR_PATH'
    ? { ...scanned, showStarPath: false, travelWarning: null }
    : scanned.travelWarning ? { ...scanned, travelWarning: null } : scanned;
  let nextState = reduceAction(baseState, action, content);
  if (nextState === state) return state;
  if (nextState.stage === 'ROOM_RESULT') nextState = finishSiteInteraction(nextState);
  const shipAdrift = state.activePlayerId && nextState.activePlayerId === state.activePlayerId
    && state.galaxy && state.ship.hull > 0 && nextState.ship.hull === 0;
  if (shipAdrift) {
    nextState = sendShipAdrift(nextState, content);
  }
  if (state.activePlayerId && state.galaxy && (state.health ?? 0) > 0
    && nextState.activePlayerId === state.activePlayerId && nextState.health === 0
    && !(nextState.recoveryTurns > 0)) {
    nextState = sendPlayerHomeForRecovery({
      ...nextState,
      lastResult: `${nextState.lastResult || 'Te has quedado sin salud.'} Regresas al sistema de origen para recuperarte durante dos turnos.`
    });
    if (shipAdrift) nextState = { ...nextState, stage: 'TRAVEL_RESULT', travel: { type: 'adrift' } };
  }
  nextState = revealScannerPlaces(nextState, content);
  return nextState.activePlayerId === state.activePlayerId
    ? saveActivePlayer(nextState)
    : nextState;
}

function reduceAction(state, action, content) {
  switch (action.type) {
    case 'START_GAME':
      if (state.stage !== 'TITLE') return state;
      return { ...state, stage: 'INTRO' };

    case 'CONFIRM_CHARACTERS': {
      if (state.stage !== 'CHARACTER_SELECT' || state.characters.length < 1 || state.characters.length > 6) return state;
      const confirmedCharacters = state.pendingCategoryPlayerId
        ? state.characters.map(player => player.id === state.pendingCategoryPlayerId
          ? { ...player, puzzleLevel: player.puzzleLevel || 'kid' }
          : player)
        : state.characters;
      return { ...state, characters: confirmedCharacters, pendingCategoryPlayerId: null, stage: 'MISSION_SELECT' };
    }

    case 'SELECT_CHARACTER': {
      if (state.stage !== 'CHARACTER_SELECT') return state;
      if (state.characters.length >= 6
        || state.characters.some(player => player.characterId === action.characterId)) return state;
      const character = content.characters.find(entry => entry.id === action.characterId);
      if (!character) return state;
      const characters = state.pendingCategoryPlayerId
        ? state.characters.map(player => player.id === state.pendingCategoryPlayerId
          ? { ...player, puzzleLevel: player.puzzleLevel || 'kid' }
          : player)
        : state.characters;
      const player = { id: `player-${characters.length + 1}`, characterId: character.id, puzzleLevel: 'kid' };
      return { ...state, characters: [...characters, player], pendingCategoryPlayerId: player.id };
    }

    case 'SELECT_PLAYER_CATEGORY': {
      if (state.stage !== 'CHARACTER_SELECT') return state;
      if (!['kid', 'adult'].includes(action.puzzleLevel)) return state;
      if (!state.pendingCategoryPlayerId) return state;
      return {
        ...state,
        characters: state.characters.map(player => player.id === state.pendingCategoryPlayerId
          ? { ...player, puzzleLevel: action.puzzleLevel }
          : player),
        pendingCategoryPlayerId: null
      };
    }

    case 'SELECT_MISSION':
      if (state.stage !== 'MISSION_SELECT') return state;
      if (action.missionId !== 'surprise' && !content.missions.some(mission => mission.id === action.missionId)) return state;
      return {
        ...state,
        selectedMissionId: action.missionId === 'surprise' ? content.missions[0].id : action.missionId,
        stage: 'BRIEFING'
      };

    case 'CONTINUE':
      if (state.stage === 'INTRO') return { ...state, stage: 'CHARACTER_SELECT' };
      if (state.stage === 'TRAVEL_RESULT') {
        if (state.travel?.type === 'adrift') {
          return {
            ...state,
            stage: 'TRAVEL_ADRIFT',
            lastRoll: null,
            lastResult: 'Tu turno ha terminado porque la nave ha quedado a la deriva. Habéis vuelto al sistema de origen.'
          };
        }
        if (state.travel?.type !== 'jump') return state;
        if (state.travel.systemId != null) {
          const system = state.galaxy.systems.find(entry => entry.id === state.travel.systemId);
          if (!system?.planets.length) throw new Error('No se pudo completar el viaje pendiente.');
          return enterSystem(state, system);
        }
        const planet = state.galaxy.planets.find(entry => entry.id === state.travel.planetId);
        const location = planet && getPlanetLocations(planet).find(entry => entry.id === state.travel.locationId);
        if (!planet || !location) throw new Error('No se pudo completar el viaje pendiente.');
        return completeLanding(state, content, planet, location.id);
      }
      if (state.stage === 'BRIEFING') {
        const galaxy = generateGalaxy(state.seed, content);
        const initialized = {
          ...state,
          stage: 'GALAXY_MAP',
          galaxy,
          selectedSystemId: galaxy.homeSystemId,
          currentSystemId: null,
          selectedPlanetId: null,
          selectedLocationId: null,
          currentPlanetId: null,
          currentLocationId: null,
          visitedPlanets: [],
          visitedStars: [],
          personalVisitedLocations: [],
          scoredPlanets: [],
          scoredSystems: [],
          showStarPath: false,
          teamVisitedLocations: [],
          mapNavigation: null,
          collectedArtifacts: [],
          keyEventAssignments: assignKeyEvents(state.seed, galaxy, content),
          resolvedKeyEvents: [],
          revealedClues: [],
          clueLevels: {},
          sideQuestAssignments: assignSideQuests(state.seed, galaxy, content),
          sideQuestItems: [],
          activeSideQuest: null,
          retryCooldowns: {}
        };
        return activatePlayer(
          initializePlayers({
            ...initialized,
            position: { systemId: galaxy.homeSystemId, planetId: null, locationId: null }
          }, content.config.timeUnits),
          initialized.characters[0]?.id
        );
      }
      if (state.stage === 'ROOM_SCENE') {
        return state;
      }
      if (state.stage === 'ROOM_DIALOGUE') {
        if (state.interaction?.kind === 'sideQuestStep') return resolveSideQuestStep(state, content, undefined, ['dialogue']);
        if (state.interaction?.kind === 'clue') {
          const keyEvent = state.keyEventAssignments.find(entry => entry.id === state.interaction.keyEventId);
          if (state.resolvedKeyEvents.includes(keyEvent.id)) {
            return { ...state, stage: 'ROOM_RESULT', interaction: null, lastResult: 'Esta pista ya se ha descubierto.' };
          }
          return {
            ...clueResult(state, keyEvent, content),
            stage: 'ROOM_RESULT',
            resultVisual: state.interaction.visual,
            interaction: null
          };
        }
        return state;
      }
      if (state.stage === 'ROOM_RESULT') {
        if (state.collectedArtifacts.length === content.artifacts.length) {
          return { ...state, stage: 'MISSION_COMPLETE', interaction: null };
        }
        return { ...state, stage: 'ROOM_SCENE', lastResult: '', lastRoll: null, resultVisual: null, resultSecondaryVisual: null };
      }
      if (state.stage === 'MISSION_COMPLETE') return createInitialState(content);
      if (state.stage === 'ENDING') return createInitialState(content);
      return state;

    case 'PASS_TURN': {
      const leaving = advanceSideQuestTurn(state, content);
      return passPlayerTurn(leaving.stage === 'TRAVEL_ADRIFT'
        ? { ...leaving, stage: 'GALAXY_MAP', travel: null, lastResult: '', lastRoll: null, resultVisual: null }
        : leaving, content.config.timeUnits);
    }

    case 'ACCEPT_SIDE_QUEST':
    case 'REJECT_SIDE_QUEST': {
      if (state.stage !== 'ROOM_DIALOGUE' || state.interaction?.kind !== 'sideQuestOffer') return state;
      const questId = state.interaction.questId;
      const assignment = (state.sideQuestAssignments || []).find(entry => entry.questId === questId);
      if (!state.activePlayerId || !state.characters.some(player => player.id === state.activePlayerId)
        || !assignment
        || assignment.giver.locationId !== state.currentLocationId
        || assignment.giver.placeId !== state.site?.currentPlaceId) return state;
      if (assignment.status !== 'available') {
        return { ...state, stage: 'ROOM_RESULT', interaction: null, lastResult: 'Esta misión ya no está disponible.' };
      }
      const quest = content.sideQuests.quests.find(entry => entry.id === questId);
      if (!quest) throw new Error('No se pudo encontrar la misión secundaria.');
      const dismissedQuestOffers = [...new Set([...(state.site.dismissedQuestOffers || []), questId])];
      const site = { ...state.site, dismissedQuestOffers, pendingQuestEncounterPlaceId: state.site.currentPlaceId };
      if (action.type === 'REJECT_SIDE_QUEST') {
        return { ...state, site, stage: 'ROOM_RESULT', interaction: null, lastResult: 'Has rechazado la misión.' };
      }
      if (state.activeSideQuest || (state.retryCooldowns?.[questId] ?? 0) > 0) {
        return {
          ...state, site, stage: 'ROOM_RESULT', interaction: null,
          lastResult: state.activeSideQuest
            ? 'Ya tienes una misión secundaria activa.'
            : 'Todavía tienes que esperar para volver a aceptar esta misión.'
        };
      }
      const granted = applyEffects(state, quest.grants.map(itemId => ({ do: 'giveQuestItem', itemId }))).state;
      return {
        ...granted,
        site,
        stage: 'ROOM_RESULT',
        interaction: null,
        lastResult: `Has aceptado la misión: ${quest.title}.`,
        activeSideQuest: { questId, acceptedThisTurn: true },
        sideQuestAssignments: state.sideQuestAssignments.map(entry => entry.questId === questId
          ? { ...entry, status: 'active', activeOwnerId: state.activePlayerId,
            participants: [state.activePlayerId], completedSteps: [], turnsRemaining: quest.maxTurns }
          : entry)
      };
    }

    case 'FOCUS_SITE_PLACE':
      if (state.stage !== 'ROOM_SCENE' || state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen || state.inventoryOpen
        || state.site?.locationId !== state.currentLocationId
        || !state.site?.places.some(place => place.id === action.placeId && isSelectablePlace(place) && isVisiblePlace(state, place, content))) return state;
      return {
        ...state,
        site: {
          ...state.site,
          focusPlaceId: action.placeId,
          servicePlaceId: null,
          healthPlaceId: null,
          placeStatus: {
            ...state.site.placeStatus,
            [action.placeId]: state.site.placeStatus[action.placeId] === 'unknown'
              ? 'seen' : state.site.placeStatus[action.placeId]
          }
        }
      };

    case 'NAVIGATE_SITE': {
      if (state.stage !== 'ROOM_SCENE' || state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen || state.inventoryOpen
        || state.site?.locationId !== state.currentLocationId || !state.site) return state;
      const placeId = nextFocus(state.site.places.filter(place => isVisiblePlace(state, place, content)), state.site.focusPlaceId, action.direction);
      if (placeId === state.site.focusPlaceId) return state;
      return reduceAction(state, { type: 'FOCUS_SITE_PLACE', placeId }, content);
    }

    case 'SELECT_SITE_PLACE':
      return selectSitePlace(state, content, action.placeId);

    case 'ASK_INFORMANT': {
      if (state.stage !== 'ROOM_DIALOGUE' || !['friend', 'bonusClue'].includes(state.interaction?.kind)) return state;
      if (action.topic === 'place') {
        const hidden = state.site?.places.find(place => place.hidden && !isVisiblePlace(state, place, content));
        if (!hidden) return state;
        const planet = state.galaxy.planets.find(entry => entry.id === state.currentPlanetId);
        const location = planet?.locations.find(entry => entry.id === state.currentLocationId);
        const name = hidden.name.replaceAll('{planet}', planet?.name || '').replaceAll('{location}', location?.name || '');
        return {
          ...state,
          stage: 'ROOM_RESULT',
          revealedHiddenPlaces: [...(state.revealedHiddenPlaces || []), hidden.id],
          lastResult: `Hay un lugar oculto: ${name}.`,
          resultVisual: state.interaction.visual,
          interaction: null
        };
      }
      if (action.topic !== 'pieces') return state;
      const clue = getInformantClue(state, content, state.interaction.clueId);
      if (!clue) {
        const result = withEffectResult(state, [{ do: 'referral' }], content);
        const referral = result.fx.find(entry => entry.type === 'referral');
        const fallback = referral.clueId ? result : awardScore(result, content.config.scoring.friendlyNpc);
        return { ...fallback, stage: 'ROOM_RESULT', resultVisual: state.interaction.visual, interaction: null,
          lastResult: [referral.text, referral.clueId ? '' : pointsText(content.config.scoring.friendlyNpc, 'compartir información')].filter(Boolean).join(' ') };
      }
      const price = state.interaction.cluePrice || 0;
      if (state.ship.credits < price) return state;
      const paid = { ...state, ship: { ...state.ship, credits: state.ship.credits - price } };
      const result = bonusClueResult(paid, { clueId: clue.id, roll: state.interaction.roll }, content);
      return { ...result, stage: 'ROOM_RESULT', resultVisual: state.interaction.visual, interaction: null,
        lastResult: [result.lastResult, price ? `Entregas ${price} créditos.` : ''].filter(Boolean).join(' ') };
    }

    case 'HELP_FRIEND': {
      if (state.stage !== 'ROOM_DIALOGUE' || !['friend', 'bonusClue'].includes(state.interaction?.kind)) return state;
      const points = content.config.scoring.friendlyNpc;
      const payoff = state.interaction.payoff;
      const effects = [{ do: 'score', delta: points }];
      if (payoff?.type === 'credits') effects.push({ do: 'credits', delta: payoff.amount });
      if (payoff?.type === 'score') effects.push({ do: 'score', delta: payoff.amount });
      if (payoff?.type === 'item') effects.push({ do: 'giveItem', itemId: payoff.itemId });
      if (payoff?.type === 'referral') effects.push({ do: 'referral' });
      const result = withEffectResult(state, effects, content);
      const extra = payoff?.type === 'credits' ? `Ganáis ${payoff.amount} créditos.`
        : payoff?.type === 'score' ? pointsText(payoff.amount, 'el encuentro')
          : payoff?.type === 'item' ? result.fx.some(entry => entry.type === 'inventory_full')
            ? 'La bodega está llena. Elige un objeto para dejar.'
            : result.fx.some(entry => entry.type === 'item_gained')
              ? `Recibís ${content.items.find(item => item.id === payoff.itemId).name}.`
              : 'Ya tienes este objeto.'
            : result.fx.find(entry => entry.type === 'referral')?.text;
      return {
        ...result,
        stage: 'ROOM_RESULT',
        lastResult: ['¡Gracias por ayudar!', pointsText(points, 'ayudar a un amigo'), extra].filter(Boolean).join(' '),
        resultVisual: state.interaction.visual,
        interaction: result.interaction?.type === 'drop_item' ? result.interaction : null
      };
    }

    case 'SHIP_SERVICE': {
      if (!state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen) return state;
      const service = getShipServices(state, content).find(entry => entry.id === action.serviceId);
      if (!service || service.disabled) return state;
      const refuel = service.id === 'refuel';
      return {
        ...spendTimeUnits(state, service.timeUnits),
        shipMenuSelection: { type: 'service', ...service },
        ship: {
          ...state.ship,
          hull: state.ship.hull + (refuel ? 0 : service.amount),
          credits: state.ship.credits - service.credits
        },
        fuel: state.fuel + (refuel ? service.amount : 0),
        lastResult: `${service.label}: recuperas ${service.amount} de ${refuel ? 'combustible' : 'casco'}. Gastas ${service.credits} créditos y ${service.timeUnits} TU.`
      };
    }

    case 'OPEN_SERVICES':
      if (state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen || !isServiceLocation(state, content)) return state;
      return { ...state, serviceMenuOpen: true, shipMenuSelection: null, lastResult: '' };

    case 'CLOSE_SERVICES':
      if (!state.serviceMenuOpen || state.stage !== 'ROOM_SCENE') return state;
      return { ...state, serviceMenuOpen: false, shipMenuSelection: null, lastResult: '' };

    case 'LEAVE_SHIP_SERVICES':
      if (state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen || !isServiceLocation(state, content)) return state;
      return { ...state, site: { ...state.site, servicePlaceId: null }, lastResult: '' };

    case 'OPEN_HEALTH':
      if (state.serviceMenuOpen || state.healthMenuOpen || state.upgradeMenuOpen || !getHealthServices(state, content).length) return state;
      return { ...state, healthMenuOpen: true, lastResult: '' };

    case 'CLOSE_HEALTH':
      if (!state.healthMenuOpen || state.stage !== 'ROOM_SCENE') return state;
      return { ...state, healthMenuOpen: false, lastResult: '' };

    case 'HEALTH_SERVICE': {
      if (!state.healthMenuOpen || state.serviceMenuOpen || state.upgradeMenuOpen) return state;
      const service = getHealthServices(state, content).find(entry => entry.id === action.serviceId);
      if (!service || service.disabled) return state;
      return {
        ...spendTimeUnits(state, service.timeUnits),
        health: state.health + service.recovered,
        ship: { ...state.ship, credits: state.ship.credits - service.credits },
        lastResult: `${service.name}: recuperas ${service.recovered} ${service.recovered === 1 ? 'punto' : 'puntos'} de salud. Gastas ${service.credits} ${service.credits === 1 ? 'crédito' : 'créditos'} y ${service.timeUnits} TU.`
      };
    }

    case 'OPEN_UPGRADES':
      if (state.upgradeMenuOpen || state.serviceMenuOpen || state.healthMenuOpen || !isServiceLocation(state, content)) return state;
      return { ...state, upgradeMenuOpen: true, upgradePurchasedInMenu: false, shipMenuSelection: null, lastResult: '' };

    case 'CLOSE_UPGRADES':
      if (!state.upgradeMenuOpen || state.stage !== 'ROOM_SCENE') return state;
      return { ...state, upgradeMenuOpen: false, shipMenuSelection: null, lastResult: '' };

    case 'BUY_UPGRADE': {
      if (!state.upgradeMenuOpen || state.serviceMenuOpen || state.healthMenuOpen) return state;
      const upgrade = getNextUpgrades(state, content).find(entry => entry.id === action.upgradeId);
      if (!upgrade || upgrade.disabled) return state;
      return {
        ...state,
        upgradePurchasedInMenu: true,
        shipMenuSelection: { type: 'upgrade', id: upgrade.id },
        ship: {
          ...state.ship,
          [`${upgrade.track}Level`]: upgrade.level,
          hullMax: state.ship.hullMax + (upgrade.effects.hullMaxIncrease ?? 0),
          fuelMax: state.ship.fuelMax + (upgrade.effects.fuelMaxIncrease ?? 0),
          credits: state.ship.credits - upgrade.cost
        },
        lastResult: `¡Mejora instalada: ${upgrade.name}! ${upgrade.description} Gastas ${upgrade.cost} créditos.`
      };
    }

    case 'SELECT_HOME_STAR':
      if (state.stage !== 'GALAXY_MAP' || !state.galaxy) return state;
      return { ...state, selectedSystemId: state.galaxy.homeSystemId, mapNavigation: null };

    case 'TOGGLE_STAR_PATH':
      if (state.stage !== 'GALAXY_MAP' || !state.galaxy) return state;
      return { ...state, showStarPath: !state.showStarPath, mapNavigation: null };

    case 'DISMISS_STAR_PATH':
      return state;

    case 'LEAVE_LOCATION':
      if (!['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT', 'ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE'].includes(state.stage)
        || !state.currentPlanetId
        || !state.currentLocationId) return state;
      return {
        ...state,
        stage: 'LOCATION_MAP',
        selectedSystemId: state.currentSystemId || state.selectedSystemId,
        selectedPlanetId: state.currentPlanetId,
        selectedLocationId: state.currentLocationId,
        travel: null,
        mapNavigation: null,
        interaction: null,
        serviceMenuOpen: false,
        healthMenuOpen: false,
        upgradeMenuOpen: false,
        site: null
      };

    case 'NAVIGATE_MAP': {
      if (!state.galaxy || !['left', 'right', 'up', 'down'].includes(action.direction)) return state;
      if (state.stage === 'GALAXY_MAP') {
        const scopeId = 'galaxy';
        const selectedSystemId = moveSystemSelection(
          state.galaxy.systems,
          state.selectedSystemId,
          action.direction
        );
        return {
          ...state,
          selectedSystemId,
          mapNavigation: { stage: state.stage, scopeId, direction: action.direction }
        };
      }
      if (state.stage === 'PLANET_MAP') {
        const system = state.galaxy.systems.find(entry => entry.id === state.currentSystemId);
        if (!system) return state;
        const scopeId = system.id;
        const selectedPlanetId = moveSelection(
          system.planets,
          state.selectedPlanetId,
          action.direction
        );
        return {
          ...state,
          selectedPlanetId,
          selectedLocationId: null,
          mapNavigation: { stage: state.stage, scopeId, direction: action.direction }
        };
      }
      if (state.stage === 'LOCATION_MAP') {
        const planet = state.galaxy.planets.find(entry => entry.id === state.selectedPlanetId);
        if (!planet) return state;
        const locations = getPlanetLocations(planet);
        const selectedLocationId = moveSelection(locations, state.selectedLocationId, action.direction);
        return { ...state, selectedLocationId, mapNavigation: null };
      }
      return state;
    }

    case 'NAVIGATE_MAP_LEVEL': {
      if (!state.galaxy || !['in', 'out'].includes(action.direction)) return state;
      if (action.direction === 'out') {
        if (state.stage === 'LOCATION_MAP') {
          return { ...state, stage: 'PLANET_MAP', selectedLocationId: null, mapNavigation: null };
        }
        if (state.stage === 'PLANET_MAP') {
          return {
            ...state,
            stage: 'GALAXY_MAP',
            selectedSystemId: state.currentSystemId || state.selectedSystemId,
            currentSystemId: null,
            selectedPlanetId: null,
            selectedLocationId: null,
            mapNavigation: null
          };
        }
        return state;
      }
      if (state.stage === 'GALAXY_MAP') {
        return selectSystem(state, content);
      }
      if (state.stage === 'PLANET_MAP') {
        return selectPlanet(state, content);
      }
      return state;
    }

    case 'SELECT_MAP_TARGET': {
      if (!state.galaxy) return state;
      if (state.stage === 'GALAXY_MAP') {
        return selectSystem(state, content);
      }
      if (state.stage === 'PLANET_MAP') {
        return selectPlanet(state, content);
      }
      if (state.stage === 'LOCATION_MAP') {
        const planet = state.galaxy.planets.find(entry => entry.id === state.selectedPlanetId);
        if (!planet) return state;
        const location = getPlanetLocations(planet).find(entry => entry.id === state.selectedLocationId);
        if (!location) return state;
        const fuelCost = getFuelCost(state, content, planet);
        const travelCost = getTravelCost(state, content, planet, location.id);
        if (!canAfford(state, travelCost)) return travelFailure(state, 'location', 'tiempo');
        if (state.fuel < fuelCost) return travelFailure(state, 'location', 'combustible');
        const isJump = (state.position?.systemId ?? state.galaxy.homeSystemId) !== planet.systemId;
        const event = isJump ? selectTravelEvent(state, content, planet.systemId) : null;
        const paid = {
          ...spendTimeUnits(state, travelCost),
          fuel: state.fuel - fuelCost,
          jumpCounter: state.jumpCounter + (isJump ? 1 : 0)
        };
        if (!event) return completeLanding(paid, content, planet, location.id);
        return {
          ...paid,
          stage: 'TRAVEL_CHOICE',
          travel: { type: 'jump', planetId: planet.id, locationId: location.id, jumpIndex: state.jumpCounter },
          lastResult: '',
          resultVisual: null,
          resultSecondaryVisual: null,
          lastRoll: null,
          site: null,
          interaction: {
            kind: 'travel',
            eventId: event.id,
            title: event.name,
            text: event.text,
            visual: { category: 'encounter', id: event.id, ...(event.image ? { image: event.image } : {}) }
          }
        };
      }
      return state;
    }

    case 'ROOM_ACTION':
      if (state.stage !== 'ROOM_TURN' || !['ingenio', 'labia', 'agilidad', 'pass'].includes(action.skill)) return state;
      return {
        ...state,
        stage: 'ROOM_RESULT',
        resultVisual: null,
        resultSecondaryVisual: null,
        lastResult: action.skill === 'pass' ? '¡Turno pasado!' : '¡Acción de prueba completada!'
      };

    case 'RESOLVE_RIDDLE':
      return typeof action.answer === 'string'
        ? state.interaction?.kind === 'sideQuestStep'
          ? resolveSideQuestStep(state, content, action.answer, ['puzzle', 'choice'])
          : resolveRiddle(state, action.answer, content)
        : state;

    case 'RESOLVE_DEFENSE':
      return typeof action.skill === 'string'
        ? state.interaction?.kind === 'sideQuestStep'
          ? resolveSideQuestStep(state, content, action.skill, ['defense'])
          : resolveDefense(state, action.skill, content)
        : state;

    case 'RESOLVE_TRAVEL':
      return typeof action.choiceId === 'string' ? resolveTravelChoice(state, action.choiceId, content) : state;

    case 'RESET':
      return createInitialState(content);

    case 'EFFECTS': {
      if (!Array.isArray(action.effects)) return state;
      return withEffectResult(state, action.effects, content);
    }

    case 'DEBUG_FORCE_SIDE_QUEST_OFFER': {
      if (!state.galaxy || !state.activePlayerId
        || state.collectedArtifacts.length === content.artifacts.length
        || !['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP', 'ROOM_SCENE', 'ROOM_RESULT',
          'ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE'].includes(state.stage)) return state;
      const assignment = state.sideQuestAssignments.find(entry =>
        entry.questId === action.questId && entry.status === 'available');
      const quest = content.sideQuests.quests.find(entry => entry.id === assignment?.questId);
      const planet = state.galaxy.planets.find(entry => entry.id === assignment?.giver.planetId);
      if (!assignment || !quest || !planet) return state;
      const landed = completeLanding(state, content, planet, assignment.giver.locationId);
      const site = { ...landed.site, focusPlaceId: assignment.giver.placeId, currentPlaceId: assignment.giver.placeId };
      return showSideQuestOffer({
        ...landed, site,
        artifactScore: state.artifactScore,
        teamVisitedLocations: state.teamVisitedLocations,
        personalVisitedLocations: state.personalVisitedLocations,
        visitedStars: state.visitedStars,
        visitedPlanets: state.visitedPlanets,
        scoredPlanets: state.scoredPlanets,
        scoredSystems: state.scoredSystems
      }, quest);
    }

    case 'DEBUG_ADD_ITEM': {
      if (typeof action.itemId !== 'string') return state;
      if (!content.items.some(item => item.id === action.itemId)) return state;
      const result = applyEffects(state, [{ do: 'giveItem', itemId: action.itemId }], { cargoSlots: state.cargoSlots });
      return { ...result.state, fx: result.fx.map((fx, index) => ({ id: (state.fx?.length || 0) + index + 1, ...fx })) };
    }

    case 'DEBUG_REMOVE_ITEM': {
      if (typeof action.itemId !== 'string') return state;
      const result = applyEffects(state, [{ do: 'removeItem', itemId: action.itemId }], { cargoSlots: state.cargoSlots });
      return { ...result.state, fx: result.fx.map((fx, index) => ({ id: (state.fx?.length || 0) + index + 1, ...fx })) };
    }

    case 'DROP_ITEM': {
      if (typeof action.itemId !== 'string' || !(state.inventory || []).includes(action.itemId)) return state;
      const requested = state.interaction?.itemId;
      const result = applyEffects(state, [
        { do: 'removeItem', itemId: action.itemId },
        ...(requested ? [{ do: 'giveItem', itemId: requested }] : [])
      ], { cargoSlots: state.cargoSlots });
      return { ...result.state, interaction: null, fx: result.fx.map((fx, index) => ({ id: (state.fx?.length || 0) + index + 1, ...fx })) };
    }

    case 'OPEN_INVENTORY':
      return { ...state, inventoryOpen: true };

    case 'CLOSE_INVENTORY':
      return { ...state, inventoryOpen: false };

    default:
      return state;
  }
}
