import { getPlanetLocations } from './locations.js';

const seatNames = { kid1: 'Explorador 1', kid2: 'Explorador 2', captain: 'Capitán' };

// DEPRECATED: the room scene is kept only until stage 5 removes the old flow.

function controlButton(id, label, style = 'primary') {
  return { type: 'button', id, label, style };
}

export function buildPadView(state, content) {
  if (state.inventoryOpen) {
    const items = (state.inventory || []).map(itemId => content.items.find(item => item.id === itemId)).filter(Boolean);
    return {
      turn: '🎒 Mochila',
      prompt: 'Elige un objeto para tirar.',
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
      turn: '🎒 Mochila',
      prompt: state.interaction.prompt,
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
    GALAXY_MAP: '¿A qué planeta queréis ir?',
    PLANET_MAP: 'Elige una ubicación para explorar.',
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
        label: `${character.emoji} ${character.name}`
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
  } else if (state.stage === 'GALAXY_MAP') {
    controls = [{
      type: 'choice',
      id: 'planet',
      options: (state.galaxy?.planets || [])
        .filter(planet => !planet.decorative)
        .map(planet => {
          const biome = content.planets.find(entry => entry.id === planet.biomeId);
          return {
            id: planet.id,
            label: `${planet.emoji} ${planet.name} · ${biome?.name || 'Planeta'}`,
            selected: planet.id === state.selectedPlanetId
          };
        })
    }, {
      ...controlButton('launch', '🎯 Seleccionar', 'primary'),
      position: 'action',
      disabled: !state.selectedPlanetId || state.fuel < 1 || state.selectedPlanetId === state.currentPlanetId
    }];
  } else if (state.stage === 'PLANET_MAP') {
    const planet = state.galaxy?.planets.find(entry => entry.id === state.currentPlanetId);
    const locations = planet ? getPlanetLocations(state.seed, planet) : [];
    controls = [{
      type: 'choice',
      id: 'location',
      options: locations.map(location => ({
        id: location.id,
        label: location.name,
        color: location.color,
        selected: location.id === state.selectedLocationId
      }))
    }, {
      ...controlButton('land', '🛬 Aterrizar'),
      position: 'action',
      disabled: !state.selectedLocationId
    }];
  } else if (state.stage === 'ROOM_TURN') {
    const activeSeat = ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3];
    const activeCharacter = state.characters.find(player => player.seat === activeSeat);
    const character = content.characters.find(entry => entry.id === activeCharacter?.characterId);
    controls = [
      controlButton('skill_ingenio', '🔧 Ingenio', 'secondary'),
      controlButton('skill_labia', '💬 Labia', 'secondary'),
      controlButton('skill_agilidad', '⚡ Agilidad', 'secondary'),
      controlButton('pass', '📱 Pasa el móvil', 'secondary')
    ];
    return {
      turn: character ? `${character.emoji} ${character.name}` : seatNames[activeSeat],
      prompt,
      controls
    };
  } else if (state.stage === 'ENDING') {
    controls = [controlButton('continue', '🔄 Jugar otra vez')];
  }

  if (state.stage !== 'CHARACTER_SELECT' && state.stage !== 'MISSION_SELECT') {
    controls = [...controls, controlButton('inventory', '🎒 Mochila', 'secondary')];
  }

  const activeCharacter = state.characters.find(player => player.seat === (state.stage === 'ROOM_TURN'
    ? ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3]
    : 'kid1'));
  const character = content.characters.find(entry => entry.id === activeCharacter?.characterId);
  return {
    turn: character ? `${character.emoji} ${character.name}` : seatNames[state.characters[state.characters.length - 1]?.seat] || 'Equipo',
    prompt,
    controls
  };
}

export function buildScreenView(state, content, padConnected = false) {
  const mission = content.missions.find(entry => entry.id === state.selectedMissionId);
  const focusedPlanetId = state.stage === 'GALAXY_MAP' ? state.selectedPlanetId : state.currentPlanetId;
  const planet = state.galaxy?.planets.find(entry => entry.id === focusedPlanetId);
  const inRoom = ['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT'].includes(state.stage) && planet;
  const planetLocations = planet ? getPlanetLocations(state.seed, planet) : [];
  const selectedLocation = planetLocations.find(location => location.id === state.selectedLocationId) || null;
  const interiorType = ['room', 'hangar', 'building'][Math.floor(state.roomIndex / 2) % 3];
  const locationType = state.roomIndex % 2 === 0 ? 'exterior' : 'interior';
  const scene = state.stage === 'GALAXY_MAP' || state.stage === 'PLANET_MAP'
    ? {
        name: 'space_nav',
        params: {
          galaxy: state.galaxy,
          currentPlanetId: state.currentPlanetId,
          selectedPlanetId: focusedPlanetId,
          locations: state.stage === 'GALAXY_MAP' || state.stage === 'PLANET_MAP' ? planetLocations : [],
          selectedLocation,
          focusKey: state.stage === 'GALAXY_MAP' ? state.selectedPlanetId : null,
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
    GALAXY_MAP: state.selectedPlanetId
      ? 'Planeta seleccionado.'
      : 'Elegid el próximo planeta en el móvil.',
    PLANET_MAP: selectedLocation
      ? `Ubicación seleccionada: ${selectedLocation.name}.`
      : 'Seleccionad una ubicación en el móvil.',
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
    location: (inRoom || state.stage === 'PLANET_MAP') && planet
      ? { planet: planet.name, name: selectedLocation?.name || 'Elige ubicación' }
      : null,
    seed: state.galaxy ? state.seed : '',
    padConnected,
    scene
  };
}
