import { getPlanetLocations } from './locations.js';

const seatNames = { kid1: 'Explorador 1', kid2: 'Explorador 2', captain: 'Capitán' };

// DEPRECATED: the room scene is kept only until stage 5 removes the old flow.

function controlButton(id, label, style = 'primary') {
  return { type: 'button', id, label, style };
}

function getPadCharacter(state, content) {
  const seat = state.stage === 'ROOM_TURN'
    ? ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3]
    : state.characters.some(player => player.seat === 'kid1')
      ? 'kid1'
      : state.characters[state.characters.length - 1]?.seat;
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
            label: `${item.emoji} ${item.name}`
          }))
        },
        controlButton('close_inventory', '⬅️ Atrás')
      ]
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
            return item ? { id: item.id, label: `${item.emoji} ${item.name}` } : null;
          }).filter(Boolean)
        }
      ]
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
    ROOM_SCENE: 'Preparados para explorar.',
    ROOM_TURN: 'Elige qué hacer en esta sala.',
    ROOM_RESULT: '¡Buen trabajo, equipo!',
    ENDING: '¡Aventura completada!'
  }[state.stage];

  let controls = [];
  if (state.stage === 'TITLE') {
    controls = [controlButton('start', '🚀 ¡Despegar!')];
  } else if (state.stage === 'LOBBY') {
    controls = [{
      type: 'choice',
      id: 'length',
      options: Object.keys(content.config.lengths).map(id => ({
        id,
        label: { corta: '⏱️ Corta', normal: '🕒 Normal', larga: '🌟 Larga' }[id]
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
        ...content.missions.map(mission => ({ id: mission.id, label: `${mission.emoji} ${mission.name}` })),
        { id: 'surprise', label: '🎲 Sorpréndeme' }
      ]
    }];
  } else if (state.stage === 'BRIEFING' || state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_RESULT') {
    controls = [controlButton('continue', '➡️ Continuar')];
    if (state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_RESULT') {
      controls.unshift(controlButton('leave_location', '🚪 Salir al mapa', 'secondary'));
    }
  } else if (['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'].includes(state.stage)) {
    const system = state.galaxy?.systems.find(entry => entry.id === state.selectedSystemId);
    const planet = state.galaxy?.planets.find(entry => entry.id === state.selectedPlanetId);
    const selectDisabled = state.stage === 'GALAXY_MAP'
      ? !system || system.planets.every(entry => state.visitedPlanets.includes(entry.id))
      : state.stage === 'PLANET_MAP'
        ? !planet || (state.visitedPlanets.includes(planet.id) && planet.id !== state.currentPlanetId)
        : !planet || !state.selectedLocationId || (!state.currentPlanetId && state.fuel < 1);
    const zoomInDisabled = state.stage === 'LOCATION_MAP' || selectDisabled;
    controls = [{
      type: 'dpad',
      id: 'mapNavigation',
      disabled: {
        select: selectDisabled,
        zoomIn: zoomInDisabled,
        zoomOut: state.stage === 'GALAXY_MAP'
      }
    }];
  } else if (state.stage === 'ROOM_TURN') {
    const activeSeat = ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3];
    const activeCharacter = state.characters.find(player => player.seat === activeSeat);
    const character = content.characters.find(entry => entry.id === activeCharacter?.characterId);
    controls = [
      controlButton('skill_ingenio', '🔧 Ingenio', 'secondary'),
      controlButton('skill_labia', '💬 Labia', 'secondary'),
      controlButton('skill_agilidad', '⚡ Agilidad', 'secondary'),
      controlButton('pass', '📱 Pasa el móvil', 'secondary'),
      controlButton('leave_location', '🚪 Salir al mapa', 'secondary')
    ];
    return {
      turn: character ? character.name : seatNames[activeSeat],
      prompt,
      character: padCharacter,
      controls
    };
  } else if (state.stage === 'ENDING') {
    controls = [controlButton('continue', '🔄 Jugar otra vez')];
  }

  if (!['CHARACTER_SELECT', 'MISSION_SELECT', 'GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'].includes(state.stage)) {
    controls = [...controls, controlButton('inventory', '🎒 Mochila', 'secondary')];
  }

  return {
    turn: padCharacter ? padCharacter.name : seatNames[state.characters[state.characters.length - 1]?.seat] || 'Equipo',
    prompt,
    character: padCharacter,
    controls
  };
}

export function buildScreenView(state, content, padConnected = false) {
  const mission = content.missions.find(entry => entry.id === state.selectedMissionId);
  const mapStages = ['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'];
  const inRoom = ['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT'].includes(state.stage);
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
          focusKey: `${state.stage}:${state.selectedSystemId || ''}:${state.currentSystemId || ''}:${focusedPlanetId || ''}:${state.selectedLocationId || ''}`,
          visitedIds: state.visitedPlanets,
          travel: state.travel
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
              : null
          }
        }
      : { name: 'none' };
  const activeCharacterEntry = state.characters.find(player => player.seat === ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3]);
  const activeCharacter = content.characters.find(entry => entry.id === activeCharacterEntry?.characterId);
  const roomLabel = state.stage === 'ROOM_TURN' || state.stage === 'ROOM_RESULT' || state.stage === 'ROOM_SCENE'
    ? `Sala ${state.roomIndex + 1}`
    : '';
  const stageText = state.saveMessage ? state.saveMessage : {
    TITLE: 'Preparad el móvil y poneos cómodos.',
    LOBBY: `Duración elegida: ${state.length ? { corta: 'corta', normal: 'normal', larga: 'larga' }[state.length] : 'por elegir'}.`,
    CHARACTER_SELECT: `Elegid vuestros personajes (${state.characters.length}/3).`,
    MISSION_SELECT: 'Escoged una misión para la tripulación.',
    BRIEFING: mission?.briefing || 'La aventura está a punto de comenzar. El texto de introducción se añadirá más adelante.',
    GALAXY_MAP: 'Elegid un sistema en el mando.',
    PLANET_MAP: 'Elegid un planeta en el mando.',
    LOCATION_MAP: selectedLocation
      ? `Ubicación seleccionada: ${selectedLocation.name}.`
      : 'Elegid una ubicación en el mando.',
    ROOM_SCENE: `${planet?.emoji || '🪐'} ${planet?.name || 'Planeta'} · ${roomLabel}`,
    ROOM_TURN: `${roomLabel} · turno de ${activeCharacter?.name || 'la tripulación'}.`,
    ROOM_RESULT: state.lastResult,
    ENDING: '¡Fin de la aventura de prueba!'
  }[state.stage];

  return {
    stage: state.stage,
    title: 'Exploradores Estelares',
    narration: stageText,
    emoji: planet?.emoji || '🪐',
    activePlayer: activeCharacter ? {
      name: activeCharacter.name,
      emoji: activeCharacter.emoji,
      color: activeCharacter.color
    } : null,
    status: {
      hull: state.hull ?? content.config.ship.hull,
      fuel: state.fuel,
      stars: state.stars ?? 0,
      cargo: (state.inventory || []).length
    },
    location: (inRoom || state.stage === 'LOCATION_MAP') && planet
      ? {
          planet: planet.name,
          name: selectedLocation?.name || 'Elige ubicación',
          id: selectedLocation?.id ?? null
        }
      : null,
    seed: state.galaxy ? state.seed : '',
    padConnected,
    scene
  };
}
