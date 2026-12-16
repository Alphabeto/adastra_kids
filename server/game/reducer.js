import { generateGalaxy, moveSelection } from './galaxy.js';
import { getPlanetLocations } from './locations.js';
import { applyEffects } from './effects.js';
import { activatePlayer, createInitialState, initializePlayers, passPlayerTurn, saveActivePlayer } from './state.js';

const seats = ['kid1', 'kid2', 'captain'];
const ageTiers = { kid1: 'senior', kid2: 'junior', captain: 'adult' };

function finishPlayerLocation(state, content) {
  const roomIndex = state.roomIndex + 1;
  const roomsPerPlanet = content.config.lengths[state.length]?.rooms ?? 1;
  const currentPlanet = state.galaxy?.planets.find(entry => entry.id === state.currentPlanetId);
  if (roomIndex < roomsPerPlanet && currentPlanet) {
    const nextLocation = getPlanetLocations(currentPlanet)[0];
    return {
      ...state,
      stage: 'LOCATION_MAP',
      roomIndex,
      selectedLocationId: nextLocation?.id || null,
      travel: null
    };
  }
  if (state.fuel < 1) return { ...state, stage: 'ENDING', roomIndex };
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
    mapNavigation: null
  };
}

export function reduce(state, action, content) {
  const nextState = reduceAction(state, action, content);
  if (nextState === state) return state;
  return nextState.activePlayerSeat === state.activePlayerSeat
    ? saveActivePlayer(nextState)
    : nextState;
}

function reduceAction(state, action, content) {
  switch (action.type) {
    case 'START_GAME':
      if (state.stage !== 'TITLE') return state;
      return { ...state, stage: 'LOBBY' };

    case 'SET_LENGTH':
      if (state.stage !== 'LOBBY' || !content.config.lengths[action.length]) return state;
      return { ...state, length: action.length, stage: 'CHARACTER_SELECT', characters: [] };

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
          mapNavigation: null
        };
        return activatePlayer(initializePlayers(initialized), initialized.characters[0]?.seat);
      }
      if (state.stage === 'ROOM_SCENE') return { ...state, stage: 'ROOM_TURN', turnIndex: 0, travel: null };
      if (state.stage === 'ROOM_RESULT') return passPlayerTurn(finishPlayerLocation(state, content));
      if (state.stage === 'ENDING') return createInitialState(content);
      return state;

    case 'PASS_TURN':
      return passPlayerTurn(state);

    case 'LEAVE_LOCATION':
      if (!['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT'].includes(state.stage)
        || !state.currentPlanetId
        || !state.currentLocationId) return state;
      return {
        ...state,
        stage: 'LOCATION_MAP',
        selectedSystemId: state.currentSystemId || state.selectedSystemId,
        selectedPlanetId: state.currentPlanetId,
        selectedLocationId: state.currentLocationId,
        travel: null,
        mapNavigation: null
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
        return {
          ...state,
          stage: 'ROOM_SCENE',
          currentSystemId: planet.systemId,
          currentPlanetId: planet.id,
          currentLocationId: location.id,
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
          turnIndex: 0
        };
      }
      return state;
    }

    case 'ROOM_ACTION':
      if (state.stage !== 'ROOM_TURN' || !['ingenio', 'labia', 'agilidad', 'pass'].includes(action.skill)) return state;
      return {
        ...state,
        stage: 'ROOM_RESULT',
        lastResult: action.skill === 'pass' ? '¡Turno pasado!' : '¡Acción de prueba completada!'
      };

    case 'RESET':
      return createInitialState(content);

    case 'EFFECTS': {
      if (!Array.isArray(action.effects)) return state;
      const result = applyEffects(state, action.effects, {
        cargoSlots: state.cargoSlots,
        maxHull: state.maxHull,
        narrate: text => text.replaceAll(
          '{player}',
          state.characters.find(player => player.seat === state.activePlayerSeat)?.characterId || ''
        )
      });
      return { ...result.state, fx: result.fx.map((fx, index) => ({ id: (state.fx?.length || 0) + index + 1, ...fx })) };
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
