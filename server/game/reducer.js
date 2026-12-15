import { generateGalaxy } from './galaxy.js';

const seats = ['kid1', 'kid2', 'captain'];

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
      const characters = [...state.characters, { seat, characterId: character.id }];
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
        if (roomIndex < roomsPerPlanet) return { ...state, stage: 'ROOM_SCENE', roomIndex };
        if (state.visitedPlanets.length >= content.config.lengths[state.length].planets) {
          return { ...state, stage: 'ENDING', roomIndex };
        }
        return { ...state, stage: 'GALAXY_MAP', roomIndex };
      }
      if (state.stage === 'ENDING') return createInitialState(content);
      return state;

    case 'SELECT_PLANET':
      if (state.stage !== 'GALAXY_MAP' || !state.galaxy) return state;
      if (state.visitedPlanets.includes(action.planetId)) return state;
      if (!state.galaxy.planets.some(planet => planet.id === action.planetId && !planet.decorative)) return state;
      return { ...state, selectedPlanetId: action.planetId };

    case 'TRAVEL': {
      if (state.stage !== 'GALAXY_MAP' || !state.galaxy || !state.selectedPlanetId || state.fuel < 1) return state;
      const destination = state.galaxy.planets.find(planet => planet.id === state.selectedPlanetId && !planet.decorative);
      if (!destination || state.visitedPlanets.includes(destination.id)) return state;
      const fromId = state.currentPlanetId;
      const visitedPlanets = [...state.visitedPlanets, destination.id];
      const galaxy = {
        ...state.galaxy,
        planets: state.galaxy.planets.map(planet => planet.id === destination.id ? { ...planet, visited: true } : planet)
      };
      return {
        ...state,
        stage: 'ROOM_SCENE',
        galaxy,
        currentPlanetId: destination.id,
        selectedPlanetId: null,
        travel: { fromId, toId: destination.id },
        fuel: state.fuel - 1,
        visitedPlanets,
        roomIndex: 0,
        turnIndex: 0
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

    default:
      return state;
  }
}
