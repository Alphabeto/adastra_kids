const seatNames = { kid1: 'Explorador 1', kid2: 'Explorador 2', captain: 'Capitán' };

function controlButton(id, label, style = 'primary') {
  return { type: 'button', id, label, style };
}

export function buildPadView(state, content) {
  const prompt = {
    TITLE: '¡La aventura está a punto de empezar!',
    LOBBY: '¿Cuánto queréis que dure la aventura?',
    CHARACTER_SELECT: 'Elige personaje',
    MISSION_SELECT: '¿Qué misión vais a realizar?',
    BRIEFING: 'BIP tiene algo que contaros.',
    GALAXY_MAP: '¿A qué planeta queréis ir?',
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
    const visited = new Set(state.visitedPlanets);
    controls = [{
      type: 'choice',
      id: 'planet',
      options: (state.galaxy?.planets || [])
        .filter(planet => !planet.decorative && !visited.has(planet.id))
        .map(planet => {
          const biome = content.planets.find(entry => entry.id === planet.biomeId);
          return {
            id: planet.id,
            label: `${planet.emoji} ${planet.name} · ${biome?.name || 'Planeta'}`,
            selected: planet.id === state.selectedPlanetId
          };
        })
    }, {
      ...controlButton('jump', '🚀 ¡Saltar!'),
      disabled: !state.selectedPlanetId || state.fuel < 1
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
  const planet = state.galaxy?.planets.find(entry => entry.id === state.currentPlanetId);
  const activeCharacterEntry = state.characters.find(player => player.seat === ['kid1', 'kid2', 'captain'][(state.roomIndex + state.turnIndex) % 3]);
  const activeCharacter = content.characters.find(entry => entry.id === activeCharacterEntry?.characterId);
  const roomLabel = state.stage === 'ROOM_TURN' || state.stage === 'ROOM_RESULT' || state.stage === 'ROOM_SCENE'
    ? `Sala ${state.roomIndex + 1}`
    : '';
  const stageText = {
    TITLE: 'Preparad el móvil y poneos cómodos.',
    LOBBY: `Duración elegida: ${state.length ? { corta: 'corta', normal: 'normal', larga: 'larga' }[state.length] : 'por elegir'}.`,
    CHARACTER_SELECT: `Elegid vuestros personajes (${state.characters.length}/3).`,
    MISSION_SELECT: 'Escoged una misión para la tripulación.',
    BRIEFING: mission?.briefing || `Misión: ${mission?.name || 'por elegir'}. El texto de introducción se añadirá más adelante.`,
    GALAXY_MAP: state.selectedPlanetId
      ? 'Planeta seleccionado. ¡Preparados para saltar!'
      : 'Elegid el próximo planeta en el móvil.',
    ROOM_SCENE: `${planet?.emoji || '🪐'} ${planet?.name || 'Planeta'} · ${roomLabel}`,
    ROOM_TURN: `${roomLabel} · turno de ${activeCharacter?.name || 'la tripulación'}.`,
    ROOM_RESULT: state.lastResult,
    ENDING: '¡Fin de la aventura de prueba!'
  }[state.stage];

  return {
    stage: state.stage,
    title: mission ? `${mission.emoji} ${mission.name}` : 'Exploradores Estelares',
    narration: stageText,
    emoji: planet?.emoji || '🪐',
    activePlayer: activeCharacter ? {
      name: activeCharacter.name,
      emoji: activeCharacter.emoji,
      color: activeCharacter.color
    } : null,
    status: {
      hull: content.config.ship.hull,
      fuel: state.fuel,
      stars: 0,
      cargo: 0
    },
    progress: {
      visitedPlanets: state.visitedPlanets.length,
      planetTarget: state.length ? content.config.lengths[state.length].planets : 0,
      room: state.roomIndex + 1,
      roomTarget: state.length ? content.config.lengths[state.length].rooms : 0
    },
    seed: state.galaxy ? state.seed : '',
    padConnected,
    scene: state.stage === 'GALAXY_MAP' || (state.stage === 'ROOM_SCENE' && state.travel)
      ? {
          name: 'space_nav',
          params: {
            galaxy: state.galaxy,
            currentPlanetId: state.currentPlanetId,
            selectedPlanetId: state.selectedPlanetId,
            visitedIds: state.visitedPlanets,
            travel: state.travel
          }
        }
      : { name: 'none' },
    fallbackPlanets: state.stage === 'GALAXY_MAP' || (state.stage === 'ROOM_SCENE' && state.travel)
      ? (state.galaxy?.planets || [])
        .filter(entry => !entry.decorative)
        .map(entry => ({ id: entry.id, name: entry.name, emoji: entry.emoji, visited: entry.visited }))
      : []
  };
}
