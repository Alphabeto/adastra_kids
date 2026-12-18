import { generateGalaxy, moveSelection } from './galaxy.js';
import { getPlanetLocations } from './locations.js';
import { applyEffects } from './effects.js';
import { assignKeyEvents, createVisitQueue, getClueDestination, rollDefense } from './encounters.js';
import { getVisitedLocations } from './exploration.js';
import { activatePlayer, createInitialState, initializePlayers, passPlayerTurn, saveActivePlayer, sendPlayerHomeForRecovery } from './state.js';
import { canAfford, getTravelCost, spendTimeUnits } from './timeUnits.js';

const seats = ['kid1', 'kid2', 'captain'];
const ageTiers = { kid1: 'senior', kid2: 'junior', captain: 'adult' };

function finishPlayerLocation(state, content) {
  const roomIndex = state.roomIndex + 1;
  const roomsPerPlanet = content.config.roomsPerPlanet;
  const currentPlanet = state.galaxy?.planets.find(entry => entry.id === state.currentPlanetId);
  const completedLocations = state.currentLocationId
    ? [...new Set([...(state.completedLocations || []), state.currentLocationId])]
    : state.completedLocations || [];
  if ((state.collectedArtifacts || []).length === content.artifacts.length) {
    return {
      ...state,
      stage: 'MISSION_COMPLETE',
      roomIndex,
      completedLocations,
      interaction: null,
      interactionQueue: []
    };
  }
  if (roomIndex < roomsPerPlanet && currentPlanet) {
    const locations = getPlanetLocations(currentPlanet);
    const nextLocation = locations.find(location => !completedLocations.includes(location.id))
      || locations[roomIndex % locations.length];
    if (nextLocation) {
      return {
        ...state,
        stage: 'LOCATION_MAP',
        roomIndex,
        selectedLocationId: nextLocation.id,
        completedLocations,
        travel: null,
        interaction: null,
        interactionQueue: []
      };
    }
  }
  return {
    ...state,
    stage: 'GALAXY_MAP',
    roomIndex,
    selectedSystemId: state.currentSystemId || state.selectedSystemId,
    currentSystemId: null,
    selectedPlanetId: null,
    selectedLocationId: null,
    currentPlanetId: null,
    currentLocationId: null,
    travel: null,
    mapNavigation: null,
    interaction: null,
    completedLocations,
    interactionQueue: []
  };
}

function withEffectResult(state, effects, content) {
  const result = applyEffects(state, effects, {
    cargoSlots: state.cargoSlots,
    maxHull: state.maxHull,
    maxHealth: state.maxHealth,
    maxFuel: state.maxFuel,
    maxTimeUnits: content.config.timeUnits.max,
    narrate: text => text.replaceAll(
      '{player}',
      content.characters.find(character => character.id === state.characters.find(player => player.seat === state.activePlayerSeat)?.characterId)?.name || ''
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
  const level = Math.min(3, Math.max(previous + 1, rolled));
  const { artifact, destination } = getClueDestination(state, content, clue.artifactId, level);
  return {
    ...state,
    clueLevels: { ...state.clueLevels, [clue.artifactId]: level },
    lastResult: `Una pista sobre ${artifact}: buscad en ${destination}.`
  };
}

function beginNextInteraction(state, content) {
  if (!state.interactionQueue.length) {
    return { ...state, stage: 'ROOM_RESULT', interaction: null };
  }
  const [next, ...interactionQueue] = state.interactionQueue;
  const base = { ...state, interactionQueue, interaction: null, lastRoll: null, resultVisual: null, resultSecondaryVisual: null };
  if (next.type === 'bonusClue') {
    const clue = content.clues.find(entry => entry.id === next.clueId);
    if (!clue || state.collectedArtifacts.includes(clue.artifactId)
      || state.revealedClues.includes(clue.id)
      || (state.clueLevels?.[clue.artifactId] ?? -1) >= 3) {
      return beginNextInteraction(base, content);
    }
    const npc = content.npcs.find(entry => entry.id === clue.npcId);
    return {
      ...base,
      stage: 'ROOM_DIALOGUE',
      interaction: {
        kind: 'bonusClue',
        clueId: clue.id,
        roll: next.roll,
        visual: { category: 'npc', id: npc.id, image: npc.image },
        title: npc.name,
        text: '¡Tripulación! He oído algo que puede ayudaros a encontrar una pieza.'
      }
    };
  }
  if (next.type === 'key') {
    const keyEvent = state.keyEventAssignments.find(entry => entry.id === next.keyEventId);
    if (!keyEvent || state.resolvedKeyEvents.includes(keyEvent.id)) {
      return beginNextInteraction(base, content);
    }
    if (keyEvent.type === 'artifact') {
      const artifact = content.artifacts.find(entry => entry.id === keyEvent.contentId);
      if (!artifact || state.collectedArtifacts.includes(artifact.id)) {
        return beginNextInteraction({
          ...base,
          resolvedKeyEvents: [...state.resolvedKeyEvents, keyEvent.id]
        }, content);
      }
      const chain = [...content.clues].sort((first, second) => first.order - second.order);
      const position = chain.findIndex(entry => entry.artifactId === artifact.id);
      const nextClue = chain[position + 1];
      const chainHint = nextClue && !state.revealedClues.includes(nextClue.id)
        ? ` ${content.config.keyEvents.chainHint}`
        : '';
      return {
        ...base,
        stage: 'ROOM_RESULT',
        resolvedKeyEvents: [...state.resolvedKeyEvents, keyEvent.id],
        collectedArtifacts: [...state.collectedArtifacts, artifact.id],
        artifactScore: (state.artifactScore || 0) + artifact.score,
        resultVisual: { category: 'item', id: artifact.id, image: artifact.image },
        lastResult: `¡Habéis encontrado ${artifact.name}! ${artifact.description} +${artifact.score} puntos para ${content.characters.find(character => character.id === state.characters.find(player => player.seat === state.activePlayerSeat)?.characterId)?.name || 'quien la encuentra'}.${chainHint}`
      };
    }
    const clue = content.clues.find(entry => entry.id === keyEvent.contentId);
    if (!clue) return beginNextInteraction(base, content);
    const npc = content.npcs.find(entry => entry.id === clue.npcId);
    const puzzle = content.puzzles.find(entry => entry.id === clue.riddleId && entry.type === 'riddle');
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
  if (!event) return beginNextInteraction(base, content);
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
          : { category: 'encounter', id: event.id, image: event.image };
      })(),
      lastResult: [event.description, healthChangeText(withEffects.fx)].filter(Boolean).join(' ')
    };
  }
  const npc = content.npcs.find(entry => entry.id === event.npcId);
  if (!npc) return beginNextInteraction(base, content);
  const isFoe = npc.kind === 'foe';
  return {
    ...base,
    stage: isFoe ? 'ROOM_DEFENSE' : 'ROOM_DIALOGUE',
    lastResult: '',
    interaction: {
      kind: isFoe ? 'foe' : 'friend',
      visual: { category: 'npc', id: npc.id, image: event.image || npc.image },
      title: npc.name,
      text: isFoe ? npc.defenseText : (npc.dialogue[0] || npc.description)
    }
  };
}

function resolveRiddle(state, answer, content) {
  if (state.stage !== 'ROOM_RIDDLE' || state.interaction?.kind !== 'clue') return state;
  const puzzle = content.puzzles.find(entry => entry.id === state.interaction.puzzleId);
  if (!puzzle?.data.choices.includes(answer)) return state;
  if (answer !== puzzle.data.answer) {
    return { ...state, lastResult: `¡Casi! ${puzzle.data.hint}` };
  }
  const keyEvent = state.keyEventAssignments.find(entry => entry.id === state.interaction.keyEventId);
  const resolved = clueResult(state, keyEvent, content);
  return {
    ...resolved,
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
  const activePlayer = state.characters.find(player => player.seat === state.activePlayerSeat);
  const character = content.characters.find(entry => entry.id === activePlayer?.characterId);
  const classInfo = content.classes.find(entry => entry.id === character?.class);
  const modifier = character?.bonusSkill === skill || classInfo?.bonusSkill === skill
    ? rules.bonusModifier
    : 0;
  const roll = rollDefense(rules.diceSides);
  const total = roll + modifier;
  const success = total >= rules.defenseTarget;
  const result = withEffectResult(state, success ? rules.successEffects : rules.failureEffects, content);
  const nextCounter = (state.rollCounter || 0) + 1;
  return {
    ...result,
    stage: 'ROOM_RESULT',
    resultVisual: state.interaction.visual,
    interaction: null,
    rollCounter: nextCounter,
    lastRoll: {
      id: nextCounter,
      roll,
      modifier,
      total,
      target: rules.defenseTarget,
      success,
      sides: rules.diceSides,
      skill
    },
    lastResult: [
      success ? '¡Buena defensa! Habéis esquivado el ataque.' : '¡El ataque os ha alcanzado!',
      healthChangeText(result.fx)
    ].filter(Boolean).join(' ')
  };
}

export function reduce(state, action, content) {
  if (state.recoveryTurns > 0 && !['PASS_TURN', 'RESET'].includes(action.type)) return state;
  const baseState = state.showStarPath && action.type !== 'TOGGLE_STAR_PATH'
    ? { ...state, showStarPath: false }
    : state;
  let nextState = reduceAction(baseState, action, content);
  if (nextState === state) return state;
  if (state.activePlayerSeat && state.galaxy && (state.health ?? 0) > 0
    && nextState.activePlayerSeat === state.activePlayerSeat && nextState.health === 0) {
    nextState = sendPlayerHomeForRecovery({
      ...nextState,
      lastResult: `${nextState.lastResult || 'Te has quedado sin salud.'} Regresas al sistema de origen para recuperarte durante dos turnos.`
    });
  }
  return nextState.activePlayerSeat === state.activePlayerSeat
    ? saveActivePlayer(nextState)
    : nextState;
}

function reduceAction(state, action, content) {
  switch (action.type) {
    case 'START_GAME':
      if (state.stage !== 'TITLE') return state;
      return { ...state, stage: 'CHARACTER_SELECT' };

    case 'SELECT_CHARACTER': {
      if (state.stage !== 'CHARACTER_SELECT') return state;
      const seat = seats[state.characters.length];
      if (!seat || state.characters.some(player => player.characterId === action.characterId)) return state;
      const character = content.characters.find(entry => entry.id === action.characterId);
      if (!character) return state;
      const classInfo = content.classes.find(entry => entry.id === character.class);
      if (!classInfo || classInfo.isAdultClass !== (seat === 'captain')) return state;
      const characters = [...state.characters, { seat, characterId: character.id, ageTier: ageTiers[seat] }];
      return {
        ...state,
        characters,
        stage: characters.length === seats.length ? 'MISSION_SELECT' : state.stage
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
          showStarPath: false,
          teamVisitedLocations: [],
          mapNavigation: null,
          collectedArtifacts: [],
          keyEventAssignments: assignKeyEvents(state.seed, galaxy, content),
          resolvedKeyEvents: [],
          revealedClues: [],
          clueLevels: {}
        };
        return activatePlayer(
          initializePlayers({
            ...initialized,
            position: { systemId: galaxy.homeSystemId, planetId: null, locationId: null }
          }, content.config.timeUnits),
          initialized.characters[0]?.seat
        );
      }
      if (state.stage === 'ROOM_SCENE') {
        const cost = content.config.timeUnits.costs.explore;
        if (!canAfford(state, cost)) return state;
        return beginNextInteraction(spendTimeUnits(state, cost), content);
      }
      if (state.stage === 'ROOM_DIALOGUE') {
        if (state.interaction?.kind === 'clue') {
          const keyEvent = state.keyEventAssignments.find(entry => entry.id === state.interaction.keyEventId);
          return {
            ...clueResult(state, keyEvent, content),
            stage: 'ROOM_RESULT',
            resultVisual: state.interaction.visual,
            interaction: null
          };
        }
        if (state.interaction?.kind === 'bonusClue') {
          return {
            ...bonusClueResult(state, state.interaction, content),
            stage: 'ROOM_RESULT',
            resultVisual: state.interaction.visual,
            interaction: null
          };
        }
        return { ...state, stage: 'ROOM_RESULT', resultVisual: state.interaction?.visual, interaction: null };
      }
      if (state.stage === 'ROOM_RESULT') {
        if (state.interactionQueue.length) return beginNextInteraction(state, content);
        return finishPlayerLocation(state, content);
      }
      if (state.stage === 'MISSION_COMPLETE') return createInitialState(content);
      if (state.stage === 'ENDING') return createInitialState(content);
      return state;

    case 'PASS_TURN':
      return passPlayerTurn(state, content.config.timeUnits);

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
        interactionQueue: []
      };

    case 'NAVIGATE_MAP': {
      if (!state.galaxy || !['left', 'right', 'up', 'down'].includes(action.direction)) return state;
      if (state.stage === 'GALAXY_MAP') {
        const scopeId = 'galaxy';
        const cycle = state.mapNavigation?.stage === state.stage
          && state.mapNavigation.scopeId === scopeId
          && state.mapNavigation.direction === action.direction;
        const selectedSystemId = moveSelection(
          state.galaxy.systems,
          state.selectedSystemId,
          action.direction,
          'system',
          cycle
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
        const cycle = state.mapNavigation?.stage === state.stage
          && state.mapNavigation.scopeId === scopeId
          && state.mapNavigation.direction === action.direction;
        const selectedPlanetId = moveSelection(
          system.planets,
          state.selectedPlanetId,
          action.direction,
          'planet',
          cycle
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
        const selectedLocationId = moveSelection(locations, state.selectedLocationId, action.direction, 'location');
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
        const system = state.galaxy.systems.find(entry => entry.id === state.selectedSystemId);
        if (!system?.planets.length) return state;
        return {
          ...state,
          stage: 'PLANET_MAP',
          currentSystemId: system.id,
          selectedPlanetId: system.planets[0].id,
          selectedLocationId: null,
          mapNavigation: null
        };
      }
      if (state.stage === 'PLANET_MAP') {
        const system = state.galaxy.systems.find(entry => entry.id === state.currentSystemId);
        const planet = system?.planets.find(entry => entry.id === state.selectedPlanetId);
        if (!planet) return state;
        const locations = getPlanetLocations(planet);
        return {
          ...state,
          stage: 'LOCATION_MAP',
          selectedLocationId: locations[0]?.id || null,
          mapNavigation: null
        };
      }
      return state;
    }

    case 'SELECT_MAP_TARGET': {
      if (!state.galaxy) return state;
      if (state.stage === 'GALAXY_MAP') {
        const system = state.galaxy.systems.find(entry => entry.id === state.selectedSystemId);
        if (!system?.planets.length) return state;
        return {
          ...state,
          stage: 'PLANET_MAP',
          currentSystemId: system.id,
          selectedPlanetId: system.planets[0].id,
          selectedLocationId: null,
          mapNavigation: null
        };
      }
      if (state.stage === 'PLANET_MAP') {
        const system = state.galaxy.systems.find(entry => entry.id === state.currentSystemId);
        const planet = system?.planets.find(entry => entry.id === state.selectedPlanetId);
        if (!planet) return state;
        const locations = getPlanetLocations(planet);
        return {
          ...state,
          stage: 'LOCATION_MAP',
          selectedLocationId: locations[0].id,
          mapNavigation: null
        };
      }
      if (state.stage === 'LOCATION_MAP') {
        const planet = state.galaxy.planets.find(entry => entry.id === state.selectedPlanetId);
        if (!planet) return state;
        const location = getPlanetLocations(planet).find(entry => entry.id === state.selectedLocationId);
        if (!location) return state;
        const continuingPlanet = planet.id === state.currentPlanetId;
        const previouslyVisited = state.visitedPlanets.includes(planet.id);
        if (!continuingPlanet && !previouslyVisited && state.fuel < 1) return state;
        const travelCost = getTravelCost(state, content, planet, location.id);
        if (!canAfford(state, travelCost)) return state;
        const visit = createVisitQueue(state, content, location.id);
        return {
          ...spendTimeUnits(state, travelCost),
          position: { systemId: planet.systemId, planetId: planet.id, locationId: location.id },
          stage: 'ROOM_SCENE',
          currentSystemId: planet.systemId,
          currentPlanetId: planet.id,
          currentLocationId: location.id,
          teamVisitedLocations: [...new Set([...getVisitedLocations(state), location.id])],
          visitedStars: [...new Set([...(state.visitedStars || []), planet.systemId])],
          selectedSystemId: planet.systemId,
          selectedLocationId: location.id,
          fuel: continuingPlanet || previouslyVisited ? state.fuel : state.fuel - 1,
          visitedPlanets: continuingPlanet
            ? state.visitedPlanets
            : state.visitedPlanets.includes(planet.id)
              ? state.visitedPlanets
              : [...state.visitedPlanets, planet.id],
          travel: { type: 'landing', planetId: planet.id, locationId: location.id },
          roomIndex: continuingPlanet ? state.roomIndex : 0,
          turnIndex: 0,
          lastResult: '',
          resultVisual: null,
          resultSecondaryVisual: null,
          interaction: null,
          interactionQueue: visit.queue,
          encounterCounter: visit.encounterCounter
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
      return typeof action.answer === 'string' ? resolveRiddle(state, action.answer, content) : state;

    case 'RESOLVE_DEFENSE':
      return typeof action.skill === 'string' ? resolveDefense(state, action.skill, content) : state;

    case 'RESET':
      return createInitialState(content);

    case 'EFFECTS': {
      if (!Array.isArray(action.effects)) return state;
      return withEffectResult(state, action.effects, content);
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
