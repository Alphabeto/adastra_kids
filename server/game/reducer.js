import { generateGalaxy } from './galaxy.js';
import { getPlanetLocations } from './locations.js';
import { applyEffects } from './effects.js';

const seats = ['kid1', 'kid2', 'captain'];
const ageTiers = { kid1: 'senior', kid2: 'junior', captain: 'adult' };

export function reduce(state, action, content) {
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

    // DEPRECATED: remove at end of stage 5
    case 'CONTINUE':
      if (state.stage === 'BRIEFING') {
        const planetCount = content.config.lengths[state.length].planets;
        const galaxy = generateGalaxy(state.seed, content.galaxyNames, {
          planetCount,
          biomes: content.planets
        });
        return { ...state, stage: 'GALAXY_MAP', galaxy };
      }
      if (state.stage === 'ROOM_SCENE') return { ...state, stage: 'ROOM_TURN', turnIndex: 0, travel: null };
      if (state.stage === 'ROOM_RESULT') {
        if (state.turnIndex < seats.length - 1) return { ...state, stage: 'ROOM_TURN', turnIndex: state.turnIndex + 1 };
        const roomIndex = state.roomIndex + 1;
        const roomsPerPlanet = content.config.lengths[state.length].rooms;
        if (roomIndex < roomsPerPlanet) {
          return { ...state, stage: 'PLANET_MAP', roomIndex, selectedLocationId: null, travel: null };
        }
        if (state.visitedPlanets.length >= content.config.lengths[state.length].planets) {
          return { ...state, stage: 'ENDING', roomIndex };
        }
        return {
          ...state,
          stage: 'GALAXY_MAP',
          roomIndex,
          selectedPlanetId: null,
          selectedLocationId: null,
          travel: null
        };
      }
      if (state.stage === 'ENDING') return createInitialState(content);
      return state;

    case 'SELECT_PLANET': {
      if (state.stage !== 'GALAXY_MAP' || !state.galaxy) return state;
      const planet = state.galaxy.planets.find(entry => entry.id === action.planetId && !entry.decorative);
      if (!planet) return state;
      return { ...state, selectedPlanetId: planet.id, selectedLocationId: null };
    }

    case 'TRAVEL': {
      if (state.stage !== 'GALAXY_MAP' || !state.galaxy || !state.selectedPlanetId) return state;
      if (state.fuel < 1) return state;
      const destination = state.galaxy.planets.find(planet => planet.id === state.selectedPlanetId && !planet.decorative);
      if (!destination) return state;
      if (destination.id === state.currentPlanetId) return state;
      const fromId = state.currentPlanetId;
      const visitedPlanets = state.visitedPlanets.includes(destination.id)
        ? state.visitedPlanets
        : [...state.visitedPlanets, destination.id];
      const galaxy = {
        ...state.galaxy,
        planets: state.galaxy.planets.map(planet => (
          planet.id === destination.id ? { ...planet, visited: true } : planet
        ))
      };
      return {
        ...state,
        stage: 'PLANET_MAP',
        galaxy,
        currentPlanetId: destination.id,
        selectedPlanetId: destination.id,
        selectedLocationId: null,
        travel: { fromId, toId: destination.id },
        fuel: state.fuel - 1,
        visitedPlanets,
        roomIndex: 0,
        turnIndex: 0
      };
    }

    case 'SELECT_LOCATION': {
      if (state.stage !== 'PLANET_MAP' || !state.galaxy || !state.currentPlanetId) return state;
      const planet = state.galaxy.planets.find(entry => entry.id === state.currentPlanetId);
      if (!planet) return state;
      if (!getPlanetLocations(state.seed, planet).some(location => location.id === action.locationId)) return state;
      return { ...state, selectedLocationId: action.locationId, travel: null };
    }

    case 'LAND': {
      if (state.stage !== 'PLANET_MAP' || !state.galaxy || !state.currentPlanetId || !state.selectedLocationId) return state;
      const currentPlanet = state.galaxy.planets.find(planet => planet.id === state.currentPlanetId);
      if (!currentPlanet || !getPlanetLocations(state.seed, currentPlanet)
        .some(location => location.id === state.selectedLocationId)) return state;
      return {
        ...state,
        stage: 'ROOM_SCENE',
        travel: { type: 'landing', planetId: state.currentPlanetId, locationId: state.selectedLocationId }
      };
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
        narrate: text => text.replaceAll('{player}', state.characters.find(player => player.seat === (['kid1', 'kid2', 'captain'][state.turnIndex] || 'kid1'))?.characterId || '')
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
