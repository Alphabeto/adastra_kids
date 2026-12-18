import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { capturePlayerState, SAVE_SCHEMA_VERSION, sendPlayerHomeForRecovery } from './state.js';
import { assignKeyEvents } from './encounters.js';

export { SAVE_SCHEMA_VERSION };
export const OLD_SAVE_MESSAGE = 'La partida guardada es de una versión anterior. Empezamos una nueva.';

function restoreStarVisits(save) {
  const currentSave = { ...save };
  delete currentSave.length;
  const planets = save.galaxy?.planets || [];
  function visits(playerState) {
    if (Array.isArray(playerState.visitedStars)) return playerState.visitedStars;
    const visitedPlanets = new Set(playerState.visitedPlanets || []);
    const visitedLocations = new Set(playerState.completedLocations || []);
    if (playerState.currentLocationId != null) visitedLocations.add(playerState.currentLocationId);
    const orderedPlanets = [
      ...(playerState.visitedPlanets || []).map(id => planets.find(planet => planet.id === id)).filter(Boolean),
      ...planets.filter(planet => !visitedPlanets.has(planet.id)
        && planet.locations?.some(location => visitedLocations.has(location.id)))
    ];
    return [...new Set(orderedPlanets.map(planet => planet.systemId))];
  }
  return {
    ...currentSave,
    visitedStars: visits(save),
    showStarPath: false,
    characters: (save.characters || []).map(player => player.gameState
      ? { ...player, gameState: { ...player.gameState, visitedStars: visits(player.gameState) } }
      : player)
  };
}

function migrateSave(save, content) {
  if (![3, 4, 5, 6, 7].includes(save?.schemaVersion)) return null;
  if ([5, 6, 7].includes(save.schemaVersion)) return { ...save, schemaVersion: SAVE_SCHEMA_VERSION };
  const keyEventAssignments = save.keyEventAssignments?.length
    ? save.keyEventAssignments
    : (save.galaxy ? assignKeyEvents(save.seed, save.galaxy, content) : []);
  if (save.schemaVersion === 4) {
    const characters = Array.isArray(save.characters) ? save.characters : [];
    return {
      ...save,
      schemaVersion: SAVE_SCHEMA_VERSION,
      collectedArtifacts: save.collectedArtifacts || [],
      keyEventAssignments,
      resolvedKeyEvents: save.resolvedKeyEvents || [],
      revealedClues: save.revealedClues || [],
      characters: characters.map(player => ({
        ...player,
        gameState: {
          ...player.gameState,
          maxFuel: player.gameState?.maxFuel ?? content.config.ship.maxFuel,
          health: player.gameState?.health ?? content.config.player.health,
          maxHealth: player.gameState?.maxHealth ?? content.config.player.maxHealth,
          artifactScore: player.gameState?.artifactScore ?? 0,
          interactionQueue: player.gameState?.interactionQueue || [],
          encounterCounter: player.gameState?.encounterCounter ?? 0,
          rollCounter: player.gameState?.rollCounter ?? 0,
          lastRoll: player.gameState?.lastRoll ?? null
        }
      }))
    };
  }
  const characters = Array.isArray(save.characters) ? save.characters : [];
  const roomStages = ['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT'];
  const activeIndex = roomStages.includes(save.stage) && characters.length
    ? ((save.roomIndex || 0) + (save.turnIndex || 0)) % characters.length
    : 0;
  const activePlayerSeat = characters[activeIndex]?.seat || null;
  const legacyPlayerState = capturePlayerState({
    ...save,
    maxFuel: save.maxFuel ?? content.config.ship.maxFuel,
    timeUnits: 500
  });
  return {
    ...save,
    schemaVersion: SAVE_SCHEMA_VERSION,
    collectedArtifacts: [],
    keyEventAssignments,
    resolvedKeyEvents: [],
    revealedClues: [],
    activePlayerSeat,
    absoluteDay: 3546,
    gameDay: 1,
    timeUnits: 500,
    characters: characters.map(player => ({
      ...player,
      gameState: {
        ...legacyPlayerState,
        maxFuel: content.config.ship.maxFuel,
        health: content.config.player.health,
        maxHealth: content.config.player.maxHealth,
        artifactScore: 0,
        interactionQueue: [],
        encounterCounter: 0,
        rollCounter: 0,
        lastRoll: null
      }
    }))
  };
}

function migrateHealth(save, content) {
  const maxHealth = content.config.player.maxHealth;
  const scale = playerState => {
    const oldMax = playerState.maxHealth > 0 ? playerState.maxHealth : 4;
    const oldHealth = playerState.health ?? oldMax;
    const migrated = {
      ...playerState,
      maxHealth,
      health: Math.max(0, Math.min(maxHealth, Math.round(oldHealth / oldMax * maxHealth))),
      recoveryTurns: 0,
      recoveryPendingStart: false
    };
    return migrated.health === 0 && save.galaxy
      ? sendPlayerHomeForRecovery({ ...migrated, galaxy: save.galaxy, lastResult: 'Te has quedado sin salud. Regresas al sistema de origen para recuperarte durante dos turnos.' })
      : migrated;
  };
  const updated = scale(save);
  return {
    ...updated,
    characters: (save.characters || []).map(player => {
      if (!player.gameState) return player;
      const { galaxy, ...gameState } = scale(player.gameState);
      return { ...player, gameState };
    })
  };
}

export function loadSave(filePath, createInitialState, content) {
  if (!existsSync(filePath)) return createInitialState(content);
  try {
    const save = JSON.parse(readFileSync(filePath, 'utf8'));
    if (save?.schemaVersion === SAVE_SCHEMA_VERSION) return restoreStarVisits(save);
    const migrated = migrateSave(save, content);
    if (migrated) return restoreStarVisits(migrateHealth(migrated, content));
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  } catch {
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  }
}

export function writeSave(filePath, state) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
}
