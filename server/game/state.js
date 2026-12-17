import { randomUUID } from 'node:crypto';

export const SAVE_SCHEMA_VERSION = 5;

const playerStateFields = [
  'stage',
  'selectedSystemId',
  'currentSystemId',
  'selectedPlanetId',
  'selectedLocationId',
  'mapNavigation',
  'travel',
  'fuel',
  'maxFuel',
  'visitedPlanets',
  'currentPlanetId',
  'inventory',
  'cargoSlots',
  'hull',
  'maxHull',
  'stars',
  'flags',
  'statuses',
  'unlockedHotspots',
  'revealedHotspots',
  'completedLocations',
  'clearedPlanets',
  'focusId',
  'inventoryOpen',
  'currentLocationId',
  'lockedPlanetId',
  'fx',
  'storyNarration',
  'roomIndex',
  'turnIndex',
  'lastResult',
  'timeUnits',
  'health',
  'maxHealth',
  'artifactScore',
  'interactionQueue',
  'interaction',
  'encounterCounter',
  'rollCounter',
  'lastRoll'
];

export function capturePlayerState(state) {
  return Object.fromEntries(playerStateFields.map(key => [key, state[key]]));
}

export function initializePlayers(state) {
  if (!state.characters.length) return state;
  const gameState = capturePlayerState(state);
  const characters = state.characters.map(player => ({
    ...player,
    gameState: { ...gameState }
  }));
  return {
    ...state,
    characters,
    activePlayerSeat: characters[0].seat
  };
}

export function saveActivePlayer(state) {
  const seat = state.activePlayerSeat;
  if (!seat || !state.characters?.some(player => player.seat === seat)) return state;
  const gameState = capturePlayerState(state);
  return {
    ...state,
    characters: state.characters.map(player => player.seat === seat
      ? { ...player, gameState }
      : player)
  };
}

export function activatePlayer(state, seat) {
  const player = state.characters.find(entry => entry.seat === seat);
  if (!player?.gameState) return state;
  return {
    ...state,
    ...player.gameState,
    activePlayerSeat: seat
  };
}

export function passPlayerTurn(state) {
  if (!state.characters?.length) return state;
  const savedState = saveActivePlayer(state);
  const currentIndex = savedState.characters.findIndex(player => player.seat === savedState.activePlayerSeat);
  const characters = savedState.characters.map(player => player.seat === savedState.activePlayerSeat
    && player.gameState?.stage === 'ROOM_RESULT'
    ? { ...player, gameState: { ...player.gameState, stage: 'ROOM_TURN' } }
    : player);
  const nextState = {
    ...savedState,
    characters,
    absoluteDay: (savedState.absoluteDay ?? 3546) + 5,
    gameDay: (savedState.gameDay ?? 1) + 5,
    timeUnits: 500
  };
  for (let offset = 1; offset <= characters.length; offset += 1) {
    const nextIndex = ((currentIndex < 0 ? -1 : currentIndex) + offset) % characters.length;
    const nextPlayer = characters[nextIndex];
    if (nextPlayer.gameState?.stage !== 'ENDING') {
      const refreshedState = {
        ...nextState,
        characters: characters.map(player => player.seat === nextPlayer.seat
          ? { ...player, gameState: { ...player.gameState, timeUnits: 500 } }
          : player)
      };
      return activatePlayer(refreshedState, nextPlayer.seat);
    }
  }
  return { ...nextState, stage: 'ENDING' };
}

export function createInitialState(content, seed = randomUUID()) {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    stage: 'TITLE',
    length: null,
    characters: [],
    activePlayerSeat: null,
    selectedMissionId: null,
    seed,
    galaxy: null,
    selectedSystemId: null,
    currentSystemId: null,
    selectedPlanetId: null,
    selectedLocationId: null,
    mapNavigation: null,
    travel: null,
    fuel: content?.config.ship.fuel ?? 6,
    maxFuel: content?.config.ship.maxFuel ?? content?.config.ship.fuel ?? 6,
    timeUnits: 500,
    absoluteDay: 3546,
    gameDay: 1,
    visitedPlanets: [],
    currentPlanetId: null,
    inventory: [],
    cargoSlots: content?.config?.ship?.cargoSlots ?? 6,
    hull: content?.config?.ship?.hull ?? 6,
    maxHull: content?.config?.ship?.hull ?? 6,
    health: content?.config?.player?.health ?? 4,
    maxHealth: content?.config?.player?.maxHealth ?? 4,
    stars: 0,
    artifactScore: 0,
    flags: {},
    missionProgress: {},
    collectedArtifacts: [],
    keyEventAssignments: [],
    resolvedKeyEvents: [],
    revealedClues: [],
    statuses: {},
    unlockedHotspots: [],
    revealedHotspots: [],
    completedLocations: [],
    clearedPlanets: [],
    focusId: null,
    interaction: null,
    interactionQueue: [],
    encounterCounter: 0,
    rollCounter: 0,
    lastRoll: null,
    inventoryOpen: false,
    currentLocationId: null,
    lockedPlanetId: null,
    fx: [],
    storyNarration: '',
    saveMessage: '',
    roomIndex: 0,
    turnIndex: 0,
    lastResult: ''
  };
}
