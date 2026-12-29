import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { capturePlayerState, SAVE_SCHEMA_VERSION, sendPlayerHomeForRecovery } from './state.js';
import { assignKeyEvents } from './encounters.js';
import { assignSideQuests, ensureSideQuests } from './side-quests.js';

export { SAVE_SCHEMA_VERSION };
export const OLD_SAVE_MESSAGE = 'La partida guardada es de una versión anterior. Empezamos una nueva.';

function migrateArtifactIds(save, content) {
  const replacements = {
    nucleo_azul: 'blue_orb',
    engranaje_lunar: 'time_cube',
    lente_estelar: 'green_pod',
    pluma_cometa: 'purple_prism',
    brujula_cosmica: 'star_scanner'
  };
  const artifacts = new Map(content.artifacts.map(artifact => [artifact.id, artifact]));
  const migrateId = id => !artifacts.has(id) && artifacts.has(replacements[id]) ? replacements[id] : id;
  const migrateEventId = id => typeof id === 'string' && id.startsWith('artifact:')
    ? `artifact:${migrateId(id.slice('artifact:'.length))}`
    : id;
  const migratePlayer = playerState => {
    const updated = { ...playerState };
    if (playerState.interactionQueue) {
      updated.interactionQueue = playerState.interactionQueue.map(entry => (
        entry.keyEventId ? { ...entry, keyEventId: migrateEventId(entry.keyEventId) } : entry
      ));
    }
    const visual = playerState.resultVisual;
    const id = visual?.category === 'item' ? migrateId(visual.id) : visual?.id;
    if (visual && id !== visual.id) {
      updated.resultVisual = { ...visual, id, image: artifacts.get(id).image, celebration: 'artifact' };
    }
    return updated;
  };
  const updated = migratePlayer(save);
  if (save.keyEventAssignments) {
    updated.keyEventAssignments = save.keyEventAssignments.map(entry => entry.type === 'artifact'
      ? { ...entry, id: migrateEventId(entry.id), contentId: migrateId(entry.contentId) }
      : entry);
  }
  if (save.collectedArtifacts) updated.collectedArtifacts = save.collectedArtifacts.map(migrateId);
  if (save.resolvedKeyEvents) updated.resolvedKeyEvents = save.resolvedKeyEvents.map(migrateEventId);
  if (save.clueLevels) {
    updated.clueLevels = Object.fromEntries(Object.entries(save.clueLevels).map(([id, level]) => [migrateId(id), level]));
  }
  if (save.characters) {
    updated.characters = save.characters.map(player => player.gameState
      ? { ...player, gameState: migratePlayer(player.gameState) }
      : player);
  }
  return updated;
}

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

function migrateScoringHistory(save) {
  const planets = save.galaxy?.planets || [];
  function migratePlayer(playerState) {
    const locations = [...new Set([...(playerState.completedLocations || []),
      ...(playerState.currentLocationId != null ? [playerState.currentLocationId] : [])])];
    const knownLocations = new Set(locations);
    const planetIds = new Set([...(playerState.visitedPlanets || []),
      ...(playerState.position?.planetId != null ? [playerState.position.planetId] : []),
      ...(playerState.currentPlanetId != null ? [playerState.currentPlanetId] : [])]);
    for (const planet of planets) {
      if ((planet.locations || []).some(location => knownLocations.has(location.id))) planetIds.add(planet.id);
    }
    const systemIds = new Set(playerState.visitedStars || []);
    for (const planet of planets) {
      if (planetIds.has(planet.id)) systemIds.add(planet.systemId);
    }
    return { ...playerState, personalVisitedLocations: locations, scoredPlanets: [...planetIds], scoredSystems: [...systemIds] };
  }
  return {
    ...migratePlayer(save),
    characters: (save.characters || []).map(player => player.gameState
      ? { ...player, gameState: migratePlayer(player.gameState) }
      : player)
  };
}

function migrateShip(save, content) {
  const defaults = content.config.ship;
  const migratePlayer = playerState => {
    const { hull, maxHull, maxFuel, ...rest } = playerState;
    const legacyHull = Number.isFinite(hull) && Number.isFinite(maxHull) && maxHull > 0
      ? Math.max(0, Math.min(defaults.hullMax, Math.round(hull / maxHull * defaults.hullMax)))
      : defaults.hull;
    return {
      ...rest,
      serviceMenuOpen: playerState.serviceMenuOpen ?? false,
      upgradeMenuOpen: playerState.upgradeMenuOpen ?? false,
      ship: {
        hullLevel: 0, tankLevel: 0, shieldsLevel: 0, scannerLevel: 0,
        ...(playerState.ship ?? {
        hull: legacyHull,
        hullMax: defaults.hullMax,
        fuelMax: Math.max(defaults.fuelMax, maxFuel ?? 0, playerState.fuel ?? 0),
        engineLevel: defaults.engineLevel,
        credits: defaults.credits
        })
      }
    };
  };
  return {
    ...migratePlayer(save),
    characters: (save.characters || []).map(player => player.gameState
      ? { ...player, gameState: migratePlayer(player.gameState) }
      : player)
  };
}

function migrateSave(save, content) {
  if (![3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(save?.schemaVersion)) return null;
  if ([5, 6, 7, 8, 9, 10, 11, 12].includes(save.schemaVersion)) return { ...save, schemaVersion: SAVE_SCHEMA_VERSION };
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
          ship: player.gameState?.ship ?? { ...save.ship },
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

function migratePlayers(save) {
  const { activePlayerSeat, ...rest } = save;
  const oldPlayers = save.characters || [];
  const characters = oldPlayers.map((player, index) => {
    const { seat, ageTier, ...details } = player;
    return { ...details, id: `player-${index + 1}` };
  });
  const activeIndex = activePlayerSeat == null ? -1 : oldPlayers.findIndex(player => player.seat === activePlayerSeat);
  return {
    ...rest,
    characters,
    activePlayerId: activeIndex < 0 ? null : characters[activeIndex].id
  };
}

function migrateSetup(save) {
  const { playerCount, ...rest } = save;
  return {
    ...rest,
    stage: save.stage === 'PLAYER_COUNT_SELECT' ? 'CHARACTER_SELECT' : save.stage,
    schemaVersion: SAVE_SCHEMA_VERSION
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
    if (save?.schemaVersion === SAVE_SCHEMA_VERSION) {
      return ensureSideQuests(migrateArtifactIds(restoreStarVisits(save), content), content);
    }
    if (save?.schemaVersion === 15) {
      const upgraded = {
        ...save,
        schemaVersion: SAVE_SCHEMA_VERSION,
        sideQuestAssignments: save.galaxy
          ? assignSideQuests(save.seed, save.galaxy, content)
          : []
      };
      return ensureSideQuests(migrateArtifactIds(restoreStarVisits(upgraded), content), content);
    }
    if (save?.schemaVersion === 14) {
      const upgraded = migrateArtifactIds(restoreStarVisits(migrateSetup(save)), content);
      const withAssignments = {
        ...upgraded,
        sideQuestAssignments: upgraded.galaxy
          ? assignSideQuests(upgraded.seed, upgraded.galaxy, content)
          : []
      };
      const ensured = ensureSideQuests({ ...withAssignments, schemaVersion: SAVE_SCHEMA_VERSION }, content);
      return ensured;
    }
    if (save?.schemaVersion === 13) {
      const upgraded = migrateArtifactIds(restoreStarVisits(migrateSetup(migratePlayers(save))), content);
      const withAssignments = {
        ...upgraded,
        sideQuestAssignments: upgraded.galaxy
          ? assignSideQuests(upgraded.seed, upgraded.galaxy, content)
          : []
      };
      return ensureSideQuests({ ...withAssignments, schemaVersion: SAVE_SCHEMA_VERSION }, content);
    }
    const migrated = migrateSave(migrateShip(save, content), content);
    if (migrated) {
      const withHealth = save.schemaVersion >= 8 ? migrated : migrateHealth(migrated, content);
      const upgraded = migrateArtifactIds(migrateScoringHistory(restoreStarVisits(migrateSetup(migratePlayers({ ...withHealth, jumpCounter: withHealth.jumpCounter ?? 0 })))), content);
      const withAssignments = {
        ...upgraded,
        sideQuestAssignments: upgraded.galaxy
          ? assignSideQuests(upgraded.seed, upgraded.galaxy, content)
          : []
      };
      return ensureSideQuests({ ...withAssignments, schemaVersion: SAVE_SCHEMA_VERSION }, content);
    }
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  } catch {
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  }
}

export function writeSave(filePath, state) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
}
