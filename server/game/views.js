import { getPlanetLocations } from './locations.js';
import { getExplorationProgress } from './exploration.js';
import { canAfford, getTravelCost, mustPassTurn } from './timeUnits.js';

const seatNames = { kid1: 'Explorador 1', kid2: 'Explorador 2', captain: 'Capitán' };

// DEPRECATED: the location scene is kept only until stage 5 replaces the legacy flow.

function controlButton(id, label, style = 'primary') {
  return { type: 'button', id, label, style };
}

function getPlayerResources(state, content) {
  return {
    timeUnits: state.timeUnits ?? 0,
    maxTimeUnits: content.config.timeUnits.max,
    fuel: state.fuel ?? 0,
    stars: state.stars ?? 0,
    items: (state.inventory || []).length,
    health: state.health ?? 0,
    maxHealth: state.maxHealth ?? 0,
    artifactScore: state.artifactScore ?? 0,
    artifactsFound: (state.collectedArtifacts || []).length,
    artifactsTotal: state.keyEventAssignments?.filter(entry => entry.type === 'artifact').length || 0
  };
}

function getPadCharacter(state, content) {
  const seat = state.activePlayerSeat
    || (state.stage === 'ROOM_TURN'
      ? ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3]
    : state.characters.some(player => player.seat === 'kid1')
      ? 'kid1'
      : state.characters[state.characters.length - 1]?.seat);
  const selectedCharacter = state.characters.find(player => player.seat === seat);
  const character = content.characters.find(entry => entry.id === selectedCharacter?.characterId);
  if (!character) return null;

  const classInfo = content.classes.find(entry => entry.id === character.class);
  return {
    name: character.name,
    image: character.image,
    color: character.color,
    className: classInfo?.name || character.class,
    ability: character.ability.name,
    abilityDescription: character.ability.description,
    bio: character.bio,
    trait: character.trait,
    catchphrase: character.catchphrase,
    bipLine: character.bipLine
  };
}

export function buildPadView(state, content) {
  const padCharacter = getPadCharacter(state, content);
  if (state.recoveryTurns > 0) {
    return {
      turn: padCharacter?.name || 'Equipo',
      prompt: state.recoveryPendingStart
        ? 'Has regresado al sistema de origen. Pasarás tus próximos 2 turnos recuperándote.'
        : `Recuperándote en el sistema de origen. Te ${state.recoveryTurns === 1 ? 'queda 1 turno' : `quedan ${state.recoveryTurns} turnos`}.`,
      character: padCharacter,
      controls: [controlButton('pass_turn', 'Pasar turno', 'secondary')],
      resources: getPlayerResources(state, content)
    };
  }
  if (state.inventoryOpen) {
    const items = (state.inventory || []).map(itemId => content.items.find(item => item.id === itemId)).filter(Boolean);
    return {
      turn: 'Mochila',
      prompt: 'Elige un objeto para tirar.',
      character: padCharacter,
      controls: [
        {
          type: 'choice',
          id: 'drop_item',
          options: items.map(item => ({
            id: item.id,
            label: item.name
          }))
        },
        controlButton('close_inventory', 'Atrás'),
        controlButton('pass_turn', 'Pasar turno', 'secondary')
      ],
      resources: getPlayerResources(state, content)
    };
  }

  if (state.interaction?.type === 'drop_item') {
    return {
      turn: 'Mochila',
      prompt: state.interaction.prompt,
      character: padCharacter,
      controls: [
        {
          type: 'choice',
          id: 'drop_item',
          options: (state.inventory || []).map(itemId => {
            const item = content.items.find(entry => entry.id === itemId);
            return item ? { id: item.id, label: item.name } : null;
          }).filter(Boolean)
        },
        controlButton('pass_turn', 'Pasar turno', 'secondary')
      ],
      resources: getPlayerResources(state, content)
    };
  }

  const prompt = {
    TITLE: '¡La aventura está a punto de empezar!',
    LOBBY: '¿Cuánto queréis que dure la aventura?',
    CHARACTER_SELECT: 'Elige personaje',
    MISSION_SELECT: '¿Qué misión vais a realizar?',
    BRIEFING: 'BIP tiene algo que contaros.',
    GALAXY_MAP: '',
    PLANET_MAP: '',
    LOCATION_MAP: '',
    ROOM_SCENE: 'Preparados para explorar esta ubicación.',
    ROOM_DIALOGUE: '',
    ROOM_RIDDLE: '',
    ROOM_DEFENSE: '',
    ROOM_TURN: 'Elige qué hacer en esta ubicación.',
    ROOM_RESULT: '',
    MISSION_COMPLETE: '',
    ENDING: '¡Aventura completada!'
  }[state.stage];

  let controls = [];
  if (state.stage === 'TITLE') {
    controls = [controlButton('start', 'Empezar')];
  } else if (state.stage === 'LOBBY') {
    controls = [{
      type: 'choice',
      id: 'length',
      options: Object.keys(content.config.lengths).map(id => ({
        id,
        label: { corta: 'Corta', normal: 'Normal', larga: 'Larga' }[id]
      }))
    }];
  } else if (state.stage === 'CHARACTER_SELECT') {
    const seat = ['kid1', 'kid2', 'captain'][state.characters.length];
    const usedIds = new Set(state.characters.map(player => player.characterId));
    const allowed = content.characters.filter(character => {
      const classInfo = content.classes.find(entry => entry.id === character.class);
      return !usedIds.has(character.id) && classInfo.isAdultClass === (seat === 'captain');
    });
    controls = [{
      type: 'choice',
      id: 'character',
      options: allowed.map(character => ({
        id: character.id,
        label: character.name,
        image: character.image
      }))
    }];
  } else if (state.stage === 'MISSION_SELECT') {
    controls = [{
      type: 'choice',
      id: 'mission',
      options: [
        ...content.missions.map(mission => ({ id: mission.id, label: mission.name })),
        { id: 'surprise', label: 'Sorpréndeme' }
      ]
    }];
  } else if (state.stage === 'BRIEFING' || state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_RESULT') {
    controls = [controlButton(
      'continue',
      state.stage === 'ROOM_RESULT'
        ? state.interactionQueue?.length ? 'Continuar exploración' : 'Continuar'
        : state.stage === 'ROOM_SCENE' ? 'Explorar ubicación' : 'Continuar'
    )];
    if (state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_RESULT') {
      controls.unshift(controlButton('leave_location', 'Salir al mapa', 'secondary'));
    }
    if (state.stage === 'ROOM_SCENE') {
      if (!canAfford(state, content.config.timeUnits.costs.explore)) {
        controls = controls.filter(control => control.id !== 'continue');
      }
      controls.push(controlButton('pass_turn', 'Pasar turno', 'secondary'));
    }
  } else if (['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'].includes(state.stage)) {
    const system = state.galaxy?.systems.find(entry => entry.id === state.selectedSystemId);
    const planet = state.galaxy?.planets.find(entry => entry.id === state.selectedPlanetId);
    const targetLocation = state.stage === 'LOCATION_MAP' && planet
      ? getPlanetLocations(planet).find(entry => entry.id === state.selectedLocationId)
      : null;
    const cannotAffordTravel = Boolean(targetLocation)
      && !canAfford(state, getTravelCost(state, content, planet, targetLocation.id));
    const selectDisabled = state.stage === 'GALAXY_MAP'
      ? !system || !system.planets.length
      : state.stage === 'PLANET_MAP'
        ? !planet
        : !planet || !state.selectedLocationId || cannotAffordTravel
          || (!state.currentPlanetId && !state.visitedPlanets.includes(planet.id) && state.fuel < 1);
    const zoomInDisabled = state.stage === 'LOCATION_MAP' || selectDisabled;
    controls = [{
      type: 'dpad',
      id: 'mapNavigation',
      galaxyControls: state.stage === 'GALAXY_MAP',
      showStarPath: state.stage === 'GALAXY_MAP' && Boolean(state.showStarPath),
      disabled: {
        select: selectDisabled,
        zoomIn: zoomInDisabled,
        zoomOut: state.stage === 'GALAXY_MAP'
      }
    }, controlButton('pass_turn', 'Pasar turno', 'secondary')];
  } else if (state.stage === 'ROOM_TURN') {
    const activeSeat = state.activePlayerSeat
      || ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3];
    const activeCharacter = state.characters.find(player => player.seat === activeSeat);
    const character = content.characters.find(entry => entry.id === activeCharacter?.characterId);
    controls = [
      controlButton('skill_ingenio', 'Ingenio', 'secondary'),
      controlButton('skill_labia', 'Labia', 'secondary'),
      controlButton('skill_agilidad', 'Agilidad', 'secondary'),
      controlButton('pass', 'Pasar turno', 'secondary'),
      controlButton('leave_location', 'Salir al mapa', 'secondary')
    ];
    return {
      turn: character ? character.name : seatNames[activeSeat],
      prompt,
      character: padCharacter,
      controls,
      resources: getPlayerResources(state, content)
    };
  } else if (state.stage === 'ROOM_RIDDLE') {
    const puzzle = content.puzzles.find(entry => entry.id === state.interaction?.puzzleId);
    controls = [{
      type: 'choice',
      id: 'riddle_answer',
      options: (puzzle?.data.choices || []).map(answer => ({ id: answer, label: answer }))
    }];
  } else if (state.stage === 'ROOM_DEFENSE') {
    const skillLabels = { agilidad: 'Esquivar', ingenio: 'Usar un invento', labia: 'Despistar' };
    controls = [{
      type: 'choice',
      id: 'defense',
      options: content.config.encounters.defenseSkills.map(skill => ({
        id: skill,
        label: skillLabels[skill] || skill
      }))
    }];
  } else if (state.stage === 'ROOM_DIALOGUE') {
    controls = [controlButton('continue', 'Continuar')];
  } else if (state.stage === 'MISSION_COMPLETE') {
    controls = [controlButton('continue', 'Jugar otra vez')];
  } else if (state.stage === 'ENDING') {
    controls = [controlButton('continue', 'Jugar otra vez')];
  }

  // if (!['CHARACTER_SELECT', 'MISSION_SELECT', 'GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP', 'ROOM_RIDDLE', 'ROOM_DEFENSE', 'MISSION_COMPLETE'].includes(state.stage)) {
  //   controls = [...controls, controlButton('inventory', 'Mochila', 'secondary')];
  // }
  if (['ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE'].includes(state.stage)) {
    controls = controls.filter(control => control.id !== 'inventory');
  }
  if (state.stage === 'ROOM_RESULT' && state.interactionQueue?.length) {
    controls = controls.filter(control => control.id !== 'inventory');
  }
  if (['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP', 'ROOM_SCENE'].includes(state.stage) && mustPassTurn(state, content)) {
    controls = [controlButton('pass_turn', 'Pasar turno', 'secondary')];
  }

  return {
    turn: padCharacter ? padCharacter.name : seatNames[state.characters[state.characters.length - 1]?.seat] || 'Equipo',
    prompt,
    character: padCharacter,
    controls,
    resources: getPlayerResources(state, content)
  };
}

function buildArtifactMarkers(state, content) {
  const markers = {
    found: { systemIds: [], planetIds: [], locationIds: [] },
    hinted: { planetIds: [], locationIds: [] }
  };
  const addUnique = (list, id) => { if (!list.includes(id)) list.push(id); };
  const collected = state.collectedArtifacts || [];
  const hintedArtifacts = (state.revealedClues || [])
    .map(clueId => content.clues.find(clue => clue.id === clueId)?.artifactId)
    .filter(artifactId => artifactId && !collected.includes(artifactId));
  for (const placement of state.keyEventAssignments || []) {
    if (placement.type !== 'artifact') continue;
    if (collected.includes(placement.contentId)) {
      const planet = state.galaxy?.planets.find(entry => entry.id === placement.planetId);
      if (planet) addUnique(markers.found.systemIds, planet.systemId);
      addUnique(markers.found.planetIds, placement.planetId);
      addUnique(markers.found.locationIds, placement.locationId);
    } else if (hintedArtifacts.includes(placement.contentId)) {
      addUnique(markers.hinted.planetIds, placement.planetId);
      addUnique(markers.hinted.locationIds, placement.locationId);
    }
  }
  return markers;
}

export function buildScreenView(state, content, padConnected = false) {
  const mission = content.missions.find(entry => entry.id === state.selectedMissionId);
  const mapStages = ['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'];
  const inRoom = ['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT', 'ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE', 'MISSION_COMPLETE'].includes(state.stage);
  const focusedPlanetId = inRoom ? state.currentPlanetId : state.selectedPlanetId;
  const planet = state.galaxy?.planets.find(entry => entry.id === focusedPlanetId);
  const planetLocations = planet ? getPlanetLocations(planet) : [];
  const selectedLocation = planetLocations.find(location => location.id === state.selectedLocationId) || null;
  const interiorType = ['room', 'hangar', 'building'][Math.floor(state.roomIndex / 2) % 3];
  const locationType = state.roomIndex % 2 === 0 ? 'exterior' : 'interior';
  const scene = mapStages.includes(state.stage)
    ? {
        name: 'space_nav',
        params: {
          galaxy: state.galaxy,
          navigationLevel: state.stage === 'GALAXY_MAP'
            ? 'system'
            : state.stage === 'PLANET_MAP'
              ? 'planet'
              : 'location',
          selectedSystemId: state.stage === 'GALAXY_MAP'
            ? state.selectedSystemId
            : state.currentSystemId,
          currentPlanetId: state.currentPlanetId,
          selectedPlanetId: focusedPlanetId,
          selectedLocationId: state.selectedLocationId,
          locations: state.stage === 'LOCATION_MAP' ? planetLocations : [],
          selectedLocation,
          focusKey: `${state.activePlayerSeat || ''}:${state.stage}:${state.selectedSystemId || ''}:${state.currentSystemId || ''}:${focusedPlanetId || ''}:${state.selectedLocationId || ''}`,
          visitedIds: state.visitedPlanets,
          visitedStars: state.visitedStars || [],
          showStarPath: state.stage === 'GALAXY_MAP' && Boolean(state.showStarPath),
          exploration: getExplorationProgress(state),
          artifactMarkers: buildArtifactMarkers(state, content),
          travel: state.travel,
          mission: {
            artifactsFound: (state.collectedArtifacts || []).length,
            artifactsTotal: state.keyEventAssignments?.filter(entry => entry.type === 'artifact').length || 0
          }
        }
      }
    : inRoom
      ? {
          name: 'planet_location',
          params: {
            seed: `${state.seed}:${planet.id}:${selectedLocation?.id || 'location'}:room-${state.roomIndex}`,
            planetId: planet.id,
            planetName: planet.name,
            biomeId: planet.biomeId,
            palette: planet.palette,
            locationName: selectedLocation?.name || 'Ubicación',
            locationId: selectedLocation?.id || '',
            roomIndex: state.roomIndex,
            type: locationType,
            interiorType,
            landingKey: state.travel?.type === 'landing'
              ? `${state.travel.planetId}:${state.travel.locationId}:${state.roomIndex}`
              : null,
            interaction: state.interaction,
            lastRoll: state.lastRoll,
            artifactsFound: (state.collectedArtifacts || []).length,
            artifactsTotal: state.keyEventAssignments?.filter(entry => entry.type === 'artifact').length || 0
          }
        }
      : { name: 'none' };
  const activeCharacterEntry = state.characters.find(player => player.seat === state.activePlayerSeat)
    || state.characters.find(player => player.seat === ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3]);
  const activeCharacter = content.characters.find(entry => entry.id === activeCharacterEntry?.characterId);
  const roomLabel = inRoom
    ? `Ubicación ${state.roomIndex + 1}`
    : '';
  const stageText = state.saveMessage ? state.saveMessage : {
    TITLE: 'Preparad el móvil y poneos cómodos.',
    LOBBY: `Duración elegida: ${state.length ? { corta: 'corta', normal: 'normal', larga: 'larga' }[state.length] : 'por elegir'}.`,
    CHARACTER_SELECT: `Elegid vuestros personajes (${state.characters.length}/3).`,
    MISSION_SELECT: 'Escoged una misión para la tripulación.',
    BRIEFING: mission?.briefing || 'La aventura está a punto de comenzar. El texto de introducción se añadirá más adelante.',
    GALAXY_MAP: state.recoveryTurns > 0
      ? 'El jugador está recuperándose en el sistema de origen.'
      : 'Elegid un sistema en el mando.',
    PLANET_MAP: 'Elegid un planeta en el mando.',
    LOCATION_MAP: selectedLocation
      ? `Ubicación seleccionada: ${selectedLocation.name}.`
      : 'Elegid una ubicación en el mando.',
    ROOM_SCENE: `${planet?.name || 'Planeta'} · ${roomLabel}`,
    ROOM_DIALOGUE: '',
    ROOM_RIDDLE: '',
    ROOM_DEFENSE: '',
    ROOM_TURN: `${roomLabel} · turno de ${activeCharacter?.name || 'la tripulación'}.`,
    ROOM_RESULT: '',
    MISSION_COMPLETE: '',
    ENDING: '¡Fin de la aventura de prueba!'
  }[state.stage];

  return {
    stage: state.stage,
    title: 'Ad Astra K',
    narration: stageText,
    activePlayer: activeCharacter ? {
      name: activeCharacter.name,
      color: activeCharacter.color
    } : null,
    status: {
      hull: state.hull ?? content.config.ship.hull,
      health: state.health ?? content.config.player.health,
      maxHealth: state.maxHealth ?? content.config.player.maxHealth,
      artifactScore: state.artifactScore ?? 0
    },
    missionProgress: {
      artifactsFound: (state.collectedArtifacts || []).length,
      artifactsTotal: state.keyEventAssignments?.filter(entry => entry.type === 'artifact').length || 0,
      artifactScore: state.artifactScore ?? 0
    },
    playerScores: state.characters.map(player => {
      const character = content.characters.find(entry => entry.id === player.characterId);
      return {
        seat: player.seat,
        name: character?.name || 'Jugador',
        score: player.seat === state.activePlayerSeat
          ? state.artifactScore ?? 0
          : player.gameState?.artifactScore ?? 0
      };
    }),
    encounter: state.recoveryPendingStart
      ? {
          title: 'Recuperación',
          text: state.lastResult,
          roll: state.lastRoll,
          visual: state.resultVisual || null,
          secondaryVisual: state.resultSecondaryVisual || null
        }
      : inRoom
      ? state.stage === 'MISSION_COMPLETE'
        ? { title: mission?.name || 'Misión completada', text: mission?.finale || '¡Habéis completado la misión!', roll: null }
        : state.stage === 'ROOM_RESULT'
          ? {
              title: state.lastRoll ? 'Defensa' : 'Exploración',
              text: state.lastResult || 'No has encontrado nada interesante en esta ubicación.',
              roll: state.lastRoll,
              visual: state.resultVisual || null,
              secondaryVisual: state.resultSecondaryVisual || null
            }
        : state.interaction
          ? {
              title: state.interaction.title,
              visual: state.interaction.visual || null,
              secondaryVisual: state.interaction.secondaryVisual || null,
              text: state.stage === 'ROOM_RIDDLE' && state.lastResult?.startsWith('¡Casi!')
                ? `${state.interaction.text} ${state.lastResult}`
                : state.interaction.text,
              roll: null
            }
          : null
      : null,
    time: {
      absoluteDay: state.absoluteDay ?? 3546,
      gameDay: state.gameDay ?? 1
    },
    location: (inRoom || state.stage === 'LOCATION_MAP') && planet
      ? {
          planet: planet.name,
          name: selectedLocation?.name || 'Elige ubicación',
          id: selectedLocation?.id ?? null,
          visual: {
            category: 'location',
            id: selectedLocation?.id,
            image: content.adastra_locations.find(entry => entry.id === selectedLocation?.id)?.image
          }
        }
      : null,
    seed: state.galaxy ? state.seed : '',
    padConnected,
    scene
  };
}
