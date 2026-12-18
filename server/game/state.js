import { randomUUID } from 'node:crypto';

export const SAVE_SCHEMA_VERSION = 13;

const playerStateFields = [
  'stage',
  'selectedSystemId',
  'currentSystemId',
  'selectedPlanetId',
  'selectedLocationId',
  'mapNavigation',
  'travel',
  'fuel',
  'ship',
  'visitedPlanets',
  'visitedStars',
  'personalVisitedLocations',
  'scoredPlanets',
  'scoredSystems',
  'currentPlanetId',
  'inventory',
  'cargoSlots',
  'stars',
  'flags',
  'statuses',
  'unlockedHotspots',
  'revealedHotspots',
  'completedLocations',
  'clearedPlanets',
  'focusId',
  'inventoryOpen',
  'serviceMenuOpen',
  'upgradeMenuOpen',
  'currentLocationId',
  'lockedPlanetId',
  'fx',
  'storyNarration',
  'roomIndex',
  'turnIndex',
  'lastResult',
  'resultVisual',
  'resultSecondaryVisual',
  'timeUnits',
  'health',
  'maxHealth',
  'recoveryTurns',
  'recoveryPendingStart',
  'artifactScore',
  'interactionQueue',
  'interaction',
  'encounterCounter',
  'rollCounter',
  'lastRoll',
  'position'
];

export function capturePlayerState(state) {
  return Object.fromEntries(playerStateFields.map(key => [key, key === 'ship' && state.ship ? { ...state.ship } : state[key]]));
}

export function initializePlayers(state, timeConfig = { start: 500, perTurn: 500 }) {
  if (!state.characters.length) return state;
  const gameState = capturePlayerState(state);
  // Later players receive perTurn on their first turn, so they start lower to begin with `start`.
  const characters = state.characters.map((player, index) => ({
    ...player,
    gameState: {
      ...gameState,
      ship: { ...gameState.ship },
      timeUnits: index === 0 ? timeConfig.start : Math.max(0, timeConfig.start - timeConfig.perTurn)
    }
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
    resultVisual: player.gameState.resultVisual ?? null,
    resultSecondaryVisual: player.gameState.resultSecondaryVisual ?? null,
    recoveryTurns: player.gameState.recoveryTurns ?? 0,
    recoveryPendingStart: player.gameState.recoveryPendingStart ?? false,
    activePlayerSeat: seat
  };
}

export function sendPlayerHomeForRecovery(state) {
  const homeSystemId = state.galaxy.homeSystemId;
  return {
    ...state,
    stage: 'GALAXY_MAP',
    selectedSystemId: homeSystemId,
    currentSystemId: null,
    selectedPlanetId: null,
    selectedLocationId: null,
    currentPlanetId: null,
    currentLocationId: null,
    position: { systemId: homeSystemId, planetId: null, locationId: null },
    travel: null,
    mapNavigation: null,
    showStarPath: false,
    inventoryOpen: false,
    serviceMenuOpen: false,
    upgradeMenuOpen: false,
    interaction: null,
    interactionQueue: [],
    recoveryTurns: 2,
    recoveryPendingStart: true
  };
}

export function passPlayerTurn(state, timeConfig = { perTurn: 500, max: 1000 }) {
  if (!state.characters?.length) return state;
  let leavingState = state;
  if (state.recoveryTurns > 0) {
    const remaining = state.recoveryPendingStart ? state.recoveryTurns : state.recoveryTurns - 1;
    leavingState = {
      ...state,
      recoveryTurns: remaining,
      recoveryPendingStart: false,
      ...(remaining === 0 ? { health: Math.min(100, state.maxHealth), stage: 'GALAXY_MAP', lastResult: '', lastRoll: null } : {})
    };
  }
  const savedState = saveActivePlayer(leavingState);
  const currentIndex = savedState.characters.findIndex(player => player.seat === savedState.activePlayerSeat);
  const characters = savedState.characters.map(player => player.seat === savedState.activePlayerSeat
    && player.gameState?.stage === 'ROOM_RESULT'
    ? { ...player, gameState: { ...player.gameState, stage: 'ROOM_TURN' } }
    : player);
  const nextState = {
    ...savedState,
    characters,
    absoluteDay: (savedState.absoluteDay ?? 3546) + 5,
    gameDay: (savedState.gameDay ?? 1) + 5
  };
  for (let offset = 1; offset <= characters.length; offset += 1) {
    const nextIndex = ((currentIndex < 0 ? -1 : currentIndex) + offset) % characters.length;
    const nextPlayer = characters[nextIndex];
    if (nextPlayer.gameState?.stage !== 'ENDING') {
      const refreshedState = {
        ...nextState,
        characters: characters.map(player => player.seat === nextPlayer.seat
          ? {
            ...player,
            gameState: {
              ...player.gameState,
              timeUnits: Math.min(timeConfig.max, (player.gameState.timeUnits ?? 0) + timeConfig.perTurn)
            }
          }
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
    characters: [],
    activePlayerSeat: null,
    selectedMissionId: null,
    seed,
    jumpCounter: 0,
    galaxy: null,
    selectedSystemId: null,
    currentSystemId: null,
    selectedPlanetId: null,
    selectedLocationId: null,
    mapNavigation: null,
    travel: null,
    fuel: content?.config.ship.fuel ?? 6,
    ship: {
      hull: content?.config.ship.hull ?? 100,
      hullMax: content?.config.ship.hullMax ?? 100,
      fuelMax: content?.config.ship.fuelMax ?? 6,
      engineLevel: content?.config.ship.engineLevel ?? 0,
      hullLevel: 0,
      tankLevel: 0,
      shieldsLevel: 0,
      scannerLevel: 0,
      credits: content?.config.ship.credits ?? 0
    },
    timeUnits: content?.config.timeUnits?.start ?? 500,
    position: null,
    absoluteDay: 3546,
    gameDay: 1,
    visitedPlanets: [],
    visitedStars: [],
    personalVisitedLocations: [],
    scoredPlanets: [],
    scoredSystems: [],
    showStarPath: false,
    teamVisitedLocations: [],
    currentPlanetId: null,
    inventory: [],
    cargoSlots: content?.config?.ship?.cargoSlots ?? 6,
    health: content?.config?.player?.health ?? 100,
    maxHealth: content?.config?.player?.maxHealth ?? 100,
    recoveryTurns: 0,
    recoveryPendingStart: false,
    stars: 0,
    artifactScore: 0,
    flags: {},
    missionProgress: {},
    collectedArtifacts: [],
    keyEventAssignments: [],
    resolvedKeyEvents: [],
    revealedClues: [],
    clueLevels: {},
    statuses: {},
    unlockedHotspots: [],
    revealedHotspots: [],
    completedLocations: [],
    clearedPlanets: [],
    focusId: null,
    interaction: null,
    serviceMenuOpen: false,
    upgradeMenuOpen: false,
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
    lastResult: '',
    resultVisual: null,
    resultSecondaryVisual: null
  };
}
