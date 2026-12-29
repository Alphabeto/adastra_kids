import { getPlanetLocations } from './locations.js';
import { getSitePlaceVisit, isSelectablePlace, isVisiblePlace } from './site-map.js';
import { getInformantClue } from './encounters.js';
import { getExplorationProgress } from './exploration.js';
import { canAfford, getFuelCost, getStarFuelCost, getStarTravelCost, getTravelCost } from './timeUnits.js';
import { getClueDestination } from './encounters.js';
import { getHealthServices, getShipServices } from './services.js';
import { getNextUpgrades, getOwnedUpgrade, UPGRADE_TRACKS } from './upgrades.js';
import { formatSideQuestHint, getActiveSideQuestStep, sideQuestHint } from './side-quests.js';

function controlButton(id, label, style = 'primary') {
  return { type: 'button', id, label, style };
}

function serviceControl(service) {
  return {
    ...controlButton(service.id, service.label, 'secondary'),
    icon: service.id === 'refuel' ? 'fuel' : 'tools',
    description: `Recupera ${service.amount} de ${service.id === 'refuel' ? 'combustible' : 'casco'}.`,
    detail: `${service.credits} créditos · ${service.timeUnits} TU`,
    disabled: service.disabled
  };
}

function upgradeOption(upgrade) {
  return {
    id: upgrade.id,
    label: upgrade.name,
    icon: 'gear',
    description: upgrade.description,
    detail: `${upgrade.cost} créditos`,
    disabled: upgrade.disabled
  };
}

function getPlayerResources(state, content) {
  return {
    timeUnits: state.timeUnits ?? 0,
    maxTimeUnits: content.config.timeUnits.max,
    fuel: state.fuel ?? 0,
    maxFuel: state.ship.fuelMax,
    hull: state.ship.hull,
    hullMax: state.ship.hullMax,
    credits: state.ship.credits,
    engineLevel: state.ship.engineLevel,
    engineMaxLevel: content.upgrades.engine.length,
    shipImage: content.config.ship.image,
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
  if (state.stage === 'CHARACTER_SELECT') return null;
  const selectedCharacter = state.characters.find(player => player.id === state.activePlayerId)
    || state.characters[0];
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

function buildSideQuestView(state, content) {
  const active = getActiveSideQuestStep(state, content);
  if (!active) return null;
  const { quest, assignment } = active;
  return {
    title: quest.title,
    hint: sideQuestHint(state, content, active),
    completed: assignment.completedSteps.length,
    total: quest.steps.length,
    clues: quest.steps.filter(step => assignment.completedSteps.includes(step.id)).map(step => ({
      hint: formatSideQuestHint(state, assignment, step),
      text: [step.interaction.text, step.onSuccess.text].filter(Boolean).join(' ')
    })),
    turnsRemaining: assignment.turnsRemaining,
    items: (state.sideQuestItems || []).map(id => {
      const item = content.sideQuests.items.find(entry => entry.id === id);
      if (!item) throw new Error(`No se pudo encontrar el objeto secundario ${id}.`);
      return item.name;
    }),
    reward: quest.reward,
    penalty: quest.penalty
  };
}

export function buildPadView(state, content) {
  return { ...buildPadControlsView(state, content), sideQuest: buildSideQuestView(state, content) };
}

function buildPadControlsView(state, content) {
  const padCharacter = getPadCharacter(state, content);
  if (state.sideQuestNotice) {
    return {
      turn: padCharacter?.name || 'Equipo',
      prompt: state.sideQuestNotice.text,
      character: padCharacter,
      controls: [controlButton('continue', 'Continuar')],
      resources: getPlayerResources(state, content)
    };
  }
  if (state.recoveryTurns > 0 && !['TRAVEL_RESULT', 'TRAVEL_ADRIFT'].includes(state.stage)) {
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

  if (state.healthMenuOpen && state.stage === 'ROOM_SCENE') {
    const services = getHealthServices(state, content);
    return {
      turn: padCharacter?.name || 'Equipo',
      prompt: 'Elige un tratamiento para recuperar salud.',
      character: padCharacter,
      controls: [
        {
          type: 'choice',
          id: 'health_service',
          options: services.map(service => ({
            id: service.id,
            label: service.name,
            description: `Recupera hasta ${service.amount} puntos de salud.`,
            detail: `${service.credits} ${service.credits === 1 ? 'crédito' : 'créditos'} · ${service.timeUnits} unidades de tiempo`,
            disabled: service.disabled
          }))
        },
        controlButton('close_health', 'Atrás', 'secondary')
      ],
      resources: getPlayerResources(state, content)
    };
  }

  if (state.serviceMenuOpen && state.stage === 'ROOM_SCENE') {
    const services = getShipServices(state, content);
    return {
      turn: padCharacter?.name || 'Equipo',
      prompt: 'Elige un servicio para la nave.',
      character: padCharacter,
      controls: [
        ...services.map(serviceControl),
        controlButton('close_services', 'Atrás', 'secondary')
      ],
      resources: getPlayerResources(state, content)
    };
  }

  if (state.upgradeMenuOpen && state.stage === 'ROOM_SCENE') {
    const upgrades = getNextUpgrades(state, content);
    return {
      turn: padCharacter?.name || 'Equipo',
      prompt: upgrades.length ? 'Elige una mejora para la nave.' : 'Ya tienes todas las mejoras.',
      character: padCharacter,
      controls: [
        ...(upgrades.length ? [{
          type: 'choice',
          id: 'upgrade',
          options: upgrades.map(upgradeOption)
        }] : []),
        controlButton('close_upgrades', 'Atrás', 'secondary')
      ],
      resources: getPlayerResources(state, content)
    };
  }

  let prompt = {
    TITLE: '¡La aventura está a punto de empezar!',
    INTRO: 'Escuchad la introducción o continuad para elegir personajes.',
    CHARACTER_SELECT: state.characters.length < 6
      ? `Jugador ${state.characters.length + 1}: elige personaje o empieza la partida.`
      : 'Ya habéis elegido 6 personajes. Empezad la partida.',
    MISSION_SELECT: '¿Qué misión vais a realizar?',
    BRIEFING: 'El Oráculo os da la bienvenida y os explica la misión.',
    GALAXY_MAP: '',
    PLANET_MAP: '',
    LOCATION_MAP: '',
    ROOM_SCENE: 'Preparados para explorar esta ubicación.',
    ROOM_DIALOGUE: '',
    ROOM_RIDDLE: '',
    ROOM_DEFENSE: '',
    ROOM_TURN: 'Elige qué hacer en esta ubicación.',
    ROOM_RESULT: '',
    TRAVEL_CHOICE: '',
    TRAVEL_RESULT: '',
    TRAVEL_ADRIFT: 'Tu turno ha terminado porque la nave ha quedado a la deriva.',
    MISSION_COMPLETE: '',
    ENDING: '¡Aventura completada!'
  }[state.stage];

  let controls = [];
  if (state.stage === 'TITLE') {
    controls = [controlButton('start', 'Empezar')];
  } else if (state.stage === 'INTRO') {
    controls = [controlButton('intro', 'Intro', 'secondary'), controlButton('continue', 'Continuar')];
  } else if (state.stage === 'CHARACTER_SELECT') {
    const usedIds = new Set(state.characters.map(player => player.characterId));
    const allowed = content.characters.filter(character => !usedIds.has(character.id));
    controls = [{ ...controlButton('confirm_characters', 'Empezar partida'), disabled: !state.characters.length || Boolean(state.pendingCategoryPlayerId) }];
    if (state.pendingCategoryPlayerId) {
      const pendingPlayer = state.characters.find(player => player.id === state.pendingCategoryPlayerId);
      const pendingCharacter = content.characters.find(character => character.id === pendingPlayer?.characterId);
      controls.push({
        type: 'choice',
        id: 'player_category',
        options: [
          { id: 'kid', label: 'Niño', selected: pendingPlayer?.puzzleLevel === 'kid', description: 'Acertijos adaptados para niños' },
          { id: 'adult', label: 'Adulto', selected: pendingPlayer?.puzzleLevel === 'adult', description: `Acertijos más difíciles para ${pendingCharacter?.name || 'este personaje'}` }
        ]
      });
    } else if (state.characters.length < 6 && allowed.length) controls.push({
      type: 'choice',
      id: 'character',
      options: allowed.map(character => ({
        id: character.id,
        label: character.name,
        image: character.image
      }))
    });
  } else if (state.stage === 'MISSION_SELECT') {
    controls = [{
      type: 'choice',
      id: 'mission',
      options: [
        ...content.missions.map(mission => ({ id: mission.id, label: mission.name })),
        { id: 'surprise', label: 'Sorpréndeme' }
      ]
    }];
  } else if (state.stage === 'ROOM_SCENE' && state.site?.locationId === state.currentLocationId) {
    const focused = state.site.places.find(place => place.id === state.site.focusPlaceId);
    const services = getShipServices(state, content);
    if (services.length) {
      controls.push({ ...controlButton('open_services', 'Reparar y repostar', 'secondary'), icon: 'tools' });
      controls.push({ ...controlButton('open_upgrades', 'Mejorar nave', 'secondary'), icon: 'gear' });
    } else {
      controls.push({
        type: 'dpad', id: 'mapNavigation', siteControls: true,
        disabled: { select: !focused || !isSelectablePlace(focused) }
      });
    }
    if (getHealthServices(state, content).length) {
      controls.push(controlButton('open_health', 'Recuperar salud', 'secondary'));
    }
    if (services.length) controls.push(controlButton('leave_ship_services', 'Atrás', 'secondary'));
    controls.push(controlButton('pass_turn', 'Pasar turno', 'secondary'));
    const cost = focused ? getSitePlaceVisit(state, content, focused.id).cost : 0;
    prompt = services.length ? 'Elige un servicio para la nave.' : `Visitar: ${cost} unidades de tiempo y 0 de combustible.`;
  } else if (state.stage === 'BRIEFING' || state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_RESULT') {
    controls = [controlButton(
      'continue',
      state.stage === 'ROOM_RESULT'
        ? 'Continuar'
        : state.stage === 'ROOM_SCENE' ? 'Explorar ubicación' : 'Continuar'
    )];
    if (state.stage === 'ROOM_SCENE' || state.stage === 'ROOM_RESULT') {
      controls.unshift(controlButton('leave_location', 'Salir al mapa', 'secondary'));
    }
    if (state.stage === 'ROOM_SCENE') {
      const services = getShipServices(state, content);
      if (services.length) {
        controls.push({ ...controlButton('open_services', 'Reparar y repostar', 'secondary'), icon: 'tools' });
        controls.push({ ...controlButton('open_upgrades', 'Mejorar nave', 'secondary'), icon: 'gear' });
      }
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
    const travelCost = targetLocation ? getTravelCost(state, content, planet, targetLocation.id) : 0;
    const fuelCost = targetLocation ? getFuelCost(state, content, planet) : 0;
    if (targetLocation) prompt = `Viaje: ${travelCost} unidades de tiempo y ${fuelCost} de combustible.`;
    if (state.stage === 'GALAXY_MAP' && system && system.id !== (state.position?.systemId ?? state.galaxy.homeSystemId)) {
      prompt = `Viaje: ${getStarTravelCost(state, content)} unidades de tiempo y ${getStarFuelCost(state, content)} de combustible.`;
    }
    if (state.stage === 'PLANET_MAP' && planet) {
      prompt = `Viaje: ${getTravelCost(state, content, planet, state.position?.locationId)} unidades de tiempo y ${getFuelCost(state, content, planet)} de combustible.`;
    }
    const selectDisabled = state.stage === 'GALAXY_MAP'
      ? !system || !system.planets.length
      : state.stage === 'PLANET_MAP'
        ? !planet
        : !planet || !targetLocation;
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
    const activeCharacter = state.characters.find(player => player.id === state.activePlayerId)
      || state.characters[0];
    const character = content.characters.find(entry => entry.id === activeCharacter?.characterId);
    controls = [
      controlButton('skill_ingenio', 'Ingenio', 'secondary'),
      controlButton('skill_labia', 'Labia', 'secondary'),
      controlButton('skill_agilidad', 'Agilidad', 'secondary'),
      controlButton('pass', 'Pasar turno', 'secondary'),
      controlButton('leave_location', 'Salir al mapa', 'secondary')
    ];
    return {
      turn: character ? character.name : 'Equipo',
      prompt,
      character: padCharacter,
      controls,
      resources: getPlayerResources(state, content)
    };
  } else if (state.stage === 'TRAVEL_CHOICE') {
    const event = content.travelEvents.find(entry => entry.id === state.interaction?.eventId);
    controls = [{
      type: 'choice',
      id: 'travel_choice',
      options: (event?.choices || []).map(choice => ({ id: choice.id, label: choice.label }))
    }];
  } else if (state.stage === 'TRAVEL_RESULT') {
    controls = [controlButton('continue', 'Continuar')];
  } else if (state.stage === 'TRAVEL_ADRIFT') {
    controls = [controlButton('pass_turn', 'Pasar turno', 'secondary')];
  } else if (state.stage === 'ROOM_RIDDLE') {
    const puzzle = content.puzzles.find(entry => entry.id === state.interaction?.puzzleId);
    controls = [{
      type: 'choice',
      id: 'riddle_answer',
      options: state.interaction?.kind === 'sideQuestStep'
        ? state.interaction.options
        : (puzzle?.data.choices || []).map(answer => ({ id: answer, label: answer }))
    }];
  } else if (state.stage === 'ROOM_DEFENSE') {
    const skillLabels = { agilidad: 'Esquivar', ingenio: 'Usar un invento', labia: 'Despistar' };
    controls = [{
      type: 'choice',
      id: 'defense',
      options: state.interaction?.kind === 'sideQuestStep' ? state.interaction.options : content.config.encounters.defenseSkills.map(skill => ({
        id: skill,
        label: skillLabels[skill] || skill
      }))
    }];
  } else if (state.stage === 'ROOM_DIALOGUE') {
    if (state.interaction?.kind === 'sideQuestOffer') {
      controls = [
        controlButton('accept_side_quest', 'Aceptar'),
        controlButton('reject_side_quest', 'Rechazar', 'secondary')
      ];
    } else if (['friend', 'bonusClue'].includes(state.interaction?.kind)) {
      const clue = getInformantClue(state, content, state.interaction.clueId);
      const price = clue ? state.interaction.cluePrice || 0 : 0;
      controls = [
        { ...controlButton('ask_pieces', price ? `Preguntar por las piezas (${price} créditos)` : 'Preguntar por las piezas'),
          disabled: price > state.ship.credits },
        ...(state.site?.places.some(place => place.hidden && !isVisiblePlace(state, place, content))
          ? [controlButton('ask_place', 'Preguntar por el lugar', 'secondary')] : []),
        controlButton('help_friend', 'Ayudar', 'secondary')
      ];
    } else controls = [controlButton('continue', 'Continuar')];
  } else if (state.stage === 'MISSION_COMPLETE') {
    controls = [controlButton('continue', 'Jugar otra vez')];
  } else if (state.stage === 'ENDING') {
    controls = [controlButton('continue', 'Jugar otra vez')];
  }

  if (['ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE'].includes(state.stage)) {
    controls.push(controlButton('leave_location', 'Salir al mapa', 'secondary'));
  }
  // if (!['CHARACTER_SELECT', 'MISSION_SELECT', 'GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP', 'ROOM_RIDDLE', 'ROOM_DEFENSE', 'MISSION_COMPLETE'].includes(state.stage)) {
  //   controls = [...controls, controlButton('inventory', 'Mochila', 'secondary')];
  // }
  if (['ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE'].includes(state.stage)) {
    controls = controls.filter(control => control.id !== 'inventory');
  }
  if (state.interaction?.kind === 'sideQuestStep') {
    prompt = [state.interaction.text, state.interaction.hint].filter(Boolean).join(' ');
  } else if (['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP', 'ROOM_SCENE'].includes(state.stage)) {
    prompt = [prompt, sideQuestHint(state, content)].filter(Boolean).join(' ');
  }
  return {
    turn: padCharacter ? padCharacter.name : 'Equipo',
    prompt,
    character: padCharacter,
    controls,
    resources: getPlayerResources(state, content)
  };
}

function buildArtifactMarkers(state, content) {
  const markers = {
    found: { systemIds: [], planetIds: [], locationIds: [] },
    hinted: { systemIds: [], planetIds: [], locationIds: [] }
  };
  const addUnique = (list, id) => { if (!list.includes(id)) list.push(id); };
  const collected = state.collectedArtifacts || [];
  for (const placement of state.keyEventAssignments || []) {
    if (placement.type !== 'artifact') continue;
    if (collected.includes(placement.contentId)) {
      const planet = state.galaxy?.planets.find(entry => entry.id === placement.planetId);
      if (planet) addUnique(markers.found.systemIds, planet.systemId);
      addUnique(markers.found.planetIds, placement.planetId);
      addUnique(markers.found.locationIds, placement.locationId);
    } else {
      const fixedClue = content.clues.find(clue => clue.artifactId === placement.contentId);
      const level = (state.revealedClues || []).includes(fixedClue?.id)
        ? 3 : (state.clueLevels?.[placement.contentId] ?? -1);
      const planet = state.galaxy?.planets.find(entry => entry.id === placement.planetId);
      if (level >= 1 && planet) addUnique(markers.hinted.systemIds, planet.systemId);
      if (level >= 2) addUnique(markers.hinted.planetIds, placement.planetId);
      if (level >= 3) addUnique(markers.hinted.locationIds, placement.locationId);
    }
    for (const clueId of state.referredClues || []) {
      const clue = content.clues.find(entry => entry.id === clueId);
      if (!clue || state.resolvedKeyEvents.includes(`clue:${clueId}`)
        || state.collectedArtifacts.includes(clue.artifactId)) continue;
      const placement = state.keyEventAssignments.find(entry => entry.id === `clue:${clueId}`);
      const planet = state.galaxy?.planets.find(entry => entry.id === placement?.planetId);
      if (!planet) continue;
      addUnique(markers.hinted.systemIds, planet.systemId);
      addUnique(markers.hinted.planetIds, planet.id);
      addUnique(markers.hinted.locationIds, placement.locationId);
    }
  }
  return markers;
}

function buildSideQuestMarkers(state, content) {
  if (!state.galaxy || state.collectedArtifacts.length === content.artifacts.length) return [];
  const available = (state.sideQuestAssignments || [])
    .filter(assignment => assignment.status === 'available')
    .map(assignment => ({
      type: 'available',
      title: content.sideQuests.quests.find(quest => quest.id === assignment.questId)?.title || assignment.questId,
      ...assignment.giver
    }));
  const active = getActiveSideQuestStep(state, content);
  return active ? [...available, {
    type: 'target', title: active.quest.title, ...active.destination, placeId: active.placeId
  }] : available;
}

function buildPlayerMarkers(state, content) {
  return (state.characters || []).flatMap(player => {
    const live = player.id === state.activePlayerId ? state : player.gameState;
    const position = live?.position;
    const character = content.characters.find(entry => entry.id === player.characterId);
    if (!position || !character) return [];
    return [{
      id: player.id,
      name: character.name,
      color: character.color,
      image: character.image,
      systemId: position.systemId ?? null,
      planetId: position.planetId ?? null,
      locationId: position.locationId ?? null
    }];
  });
}

function buildClueJournal(state, content) {
  return (state.keyEventAssignments || []).filter(entry => (
    entry.type === 'artifact' && !(state.collectedArtifacts || []).includes(entry.contentId)
  )).flatMap(placement => {
    const clue = content.clues.find(entry => entry.artifactId === placement.contentId);
    const level = (state.revealedClues || []).includes(clue?.id)
      ? 3 : (state.clueLevels?.[placement.contentId] ?? -1);
    if (level < 0) return [];
    return [getClueDestination(state, content, placement.contentId, level)];
  });
}

function getOccupantBadge(state, content, place) {
  if ((state.ship.scannerLevel ?? 0) < content.config.scanner.occupantBadgeMinLevel
    || !isSelectablePlace(place) || state.site.placeStatus[place.id] === 'done'
    || (state.visitedSitePlaces || []).includes(place.id)) return null;
  const { occupant } = getSitePlaceVisit(state, content, place.id);
  if (!occupant) return null;
  if (occupant.content?.type === 'randomPuzzle') return '❓';
  if (occupant.content?.type === 'treasure') return '🎁';
  if (occupant.content?.type === 'key') {
    const key = state.keyEventAssignments.find(entry => entry.id === occupant.content.keyEventId);
    if (key?.type === 'artifact') return '✦';
    return occupant.kind === 'puzzle' ? '❓' : '👤';
  }
  if (occupant.content?.type === 'random') {
    const event = content.events.find(entry => entry.id === occupant.content.eventId);
    if (event?.type !== 'npc') return '❓';
    return content.npcs.find(npc => npc.id === event.npcId)?.kind === 'foe' ? '⚠' : '👤';
  }
  return '👤';
}

function buildSiteView(state, content, planet, location, activeCharacter, questMarkers) {
  const site = state.site;
  const focused = site.places.find(place => place.id === site.focusPlaceId);
  const discovery = site.discoveries?.[focused?.id];
  const hint = discovery === 'artifact' ? 'Aquí encontraste una pieza.'
    : discovery === 'clue' ? 'Aquí encontraste una pista.'
      : site.placeStatus[focused?.id] === 'done' ? 'Ya has visitado este lugar.'
        : 'Selecciona para explorar este lugar.';
  return {
    focus: site.focusPlaceId,
    type: location?.type || 'default',
    hint,
    cost: focused ? getSitePlaceVisit(state, content, focused.id).cost : 0,
    player: {
      id: state.activePlayerId,
      placeId: site.focusPlaceId,
      image: activeCharacter?.image || null,
      color: activeCharacter?.color || null,
      name: activeCharacter?.name || 'Jugador'
    },
    nearbyPlayers: state.characters.flatMap(player => {
      if (player.id === state.activePlayerId) return [];
      const live = player.gameState;
      const placeId = live?.site?.focusPlaceId;
      const character = content.characters.find(entry => entry.id === player.characterId);
      if (!character || live?.position?.planetId !== planet?.id || live.position.locationId !== site.locationId
        || live.site?.locationId !== site.locationId || !site.places.some(place => place.id === placeId)) return [];
      return [{ id: player.id, placeId, image: character.image, color: character.color, name: character.name }];
    }),
    places: site.places.filter(place => isVisiblePlace(state, place, content)).map(place => {
      const badge = getOccupantBadge(state, content, place);
      return {
        id: place.id, x: place.x, y: place.y, icon: place.icon,
        status: site.placeStatus[place.id], selectable: isSelectablePlace(place),
        discovery: site.discoveries?.[place.id] || null,
        questMarkers: questMarkers.filter(marker => marker.locationId === site.locationId && marker.placeId === place.id)
          .map(({ type, title }) => ({ type, title })),
        ...(badge ? { badge } : {}),
        ...(place.id === site.focusPlaceId ? {
          name: place.name?.replaceAll('{planet}', planet?.name || '').replaceAll('{location}', location?.name || '')
        } : {})
      };
    })
  };
}

function buildShipMenuView(state, content) {
  if (state.stage !== 'ROOM_SCENE') return null;
  const pad = buildPadView(state, content);
  const controls = pad.controls;
  const selection = state.shipMenuSelection;
  if (controls.some(control => control.id === 'close_services')) {
    return {
      title: pad.prompt,
      options: controls.filter(control => control.id !== 'close_services').map(control =>
        selection?.type === 'service' && selection.id === control.id
          ? { ...serviceControl(selection), selected: true }
          : control)
    };
  }
  if (controls.some(control => control.id === 'close_upgrades')) {
    const options = controls.find(control => control.id === 'upgrade')?.options || [];
    const selected = selection?.type === 'upgrade'
      ? UPGRADE_TRACKS.flatMap(track => content.upgrades[track]).find(upgrade => upgrade.id === selection.id)
      : null;
    return {
      title: pad.prompt,
      options: [...(selected ? [{ ...upgradeOption(selected), selected: true }] : []), ...options]
    };
  }
  const options = controls.filter(control => ['open_services', 'open_upgrades'].includes(control.id));
  return options.length ? { title: 'Servicios de la nave', options } : null;
}

export function buildScreenView(state, content, padConnected = false) {
  const mission = content.missions.find(entry => entry.id === state.selectedMissionId);
  const mapStages = ['GALAXY_MAP', 'PLANET_MAP', 'LOCATION_MAP'];
  const inRoom = ['ROOM_SCENE', 'ROOM_TURN', 'ROOM_RESULT', 'ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE', 'MISSION_COMPLETE'].includes(state.stage);
  const focusedPlanetId = inRoom ? state.currentPlanetId : state.selectedPlanetId;
  const planet = state.galaxy?.planets.find(entry => entry.id === focusedPlanetId);
  const planetLocations = planet ? getPlanetLocations(planet) : [];
  const selectedLocation = planetLocations.find(location => location.id === state.selectedLocationId) || null;
  const selectedLocationRecord = content.adastra_locations.find(entry => entry.id === selectedLocation?.id) || null;
  const questMarkers = buildSideQuestMarkers(state, content);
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
          focusKey: `${state.activePlayerId || ''}:${state.stage}:${state.selectedSystemId || ''}:${state.currentSystemId || ''}:${focusedPlanetId || ''}:${state.selectedLocationId || ''}`,
          visitedIds: state.visitedPlanets,
          visitedStars: state.visitedStars || [],
          showStarPath: state.stage === 'GALAXY_MAP' && Boolean(state.showStarPath),
          exploration: getExplorationProgress(state),
          artifactMarkers: buildArtifactMarkers(state, content),
          questMarkers,
          playerMarkers: buildPlayerMarkers(state, content),
          travel: state.travel,
          mission: {
            artifactsFound: (state.collectedArtifacts || []).length,
            artifactsTotal: state.keyEventAssignments?.filter(entry => entry.type === 'artifact').length || 0
          }
        }
      }
      : { name: 'none' };
  const activeCharacterEntry = state.stage === 'CHARACTER_SELECT' ? null
    : state.characters.find(player => player.id === state.activePlayerId) || state.characters[0];
  const activeCharacter = content.characters.find(entry => entry.id === activeCharacterEntry?.characterId);
  const roomLabel = inRoom
    ? `Ubicación ${state.roomIndex + 1}`
    : '';
  const stageText = state.saveMessage ? state.saveMessage : {
    TITLE: 'Preparad el móvil y poneos cómodos.',
    INTRO: 'Escuchad la introducción o continuad en el mando.',
    CHARACTER_SELECT: `Elegid vuestros personajes (${state.characters.length}/6) y empezad la partida.`,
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
    TRAVEL_CHOICE: '',
    TRAVEL_RESULT: '',
    TRAVEL_ADRIFT: '',
    MISSION_COMPLETE: '',
    ENDING: '¡Fin de la aventura de prueba!'
  }[state.stage];

  return {
    stage: state.stage,
    title: 'Ad Astra K',
    travelWarning: state.travelWarning ?? null,
    narration: stageText,
    activePlayer: activeCharacter ? {
      name: activeCharacter.name,
      color: activeCharacter.color,
      image: activeCharacter.image
    } : null,
    status: {
      hull: state.ship.hull,
      hullMax: state.ship.hullMax,
      fuel: state.fuel,
      fuelMax: state.ship.fuelMax,
      credits: state.ship.credits,
      upgrades: UPGRADE_TRACKS.flatMap(track => {
        const upgrade = getOwnedUpgrade(state.ship, content, track);
        return upgrade ? [{ id: upgrade.id, icon: upgrade.icon, name: upgrade.name, level: upgrade.level }] : [];
      }),
      health: state.health ?? content.config.player.health,
      maxHealth: state.maxHealth ?? content.config.player.maxHealth,
      timeUnits: state.timeUnits ?? content.config.timeUnits.start,
      maxTimeUnits: content.config.timeUnits.max,
      artifactScore: state.artifactScore ?? 0
    },
    missionProgress: {
      artifactsFound: (state.collectedArtifacts || []).length,
      artifactsTotal: state.keyEventAssignments?.filter(entry => entry.type === 'artifact').length || 0,
      artifactScore: state.artifactScore ?? 0
    },
    artifacts: content.artifacts.map(artifact => ({
      id: artifact.id,
      name: artifact.name,
      visual: { category: 'item', id: artifact.id, image: artifact.image },
      found: (state.collectedArtifacts || []).includes(artifact.id)
    })),
    clueJournal: buildClueJournal(state, content),
    sideQuest: buildSideQuestView(state, content),
    playerScores: state.characters.map(player => {
      const character = content.characters.find(entry => entry.id === player.characterId);
      return {
        id: player.id,
        name: character?.name || 'Jugador',
        image: character?.image || null,
        color: character?.color || '#ffffff',
        score: player.id === state.activePlayerId
          ? state.artifactScore ?? 0
          : player.gameState?.artifactScore ?? 0
      };
    }).sort((a, b) => b.score - a.score),
    encounter: state.sideQuestNotice || (['TRAVEL_CHOICE', 'TRAVEL_RESULT', 'TRAVEL_ADRIFT'].includes(state.stage)
      ? state.stage === 'TRAVEL_CHOICE'
        ? { title: state.interaction?.title, text: state.interaction?.text, visual: state.interaction?.visual, roll: null }
        : { title: state.stage === 'TRAVEL_ADRIFT' ? 'A la deriva' : 'Viaje espacial', text: state.lastResult, roll: state.lastRoll, visual: state.resultVisual || null }
      : state.recoveryPendingStart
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
        : state.stage === 'ROOM_SCENE' && state.lastResult
          ? { title: state.lastResult.startsWith('+') ? 'Exploración' : state.healthMenuOpen ? 'Servicios de salud' : 'Servicios de la nave', text: state.lastResult, roll: null }
        : state.stage === 'ROOM_RESULT'
          ? {
              title: state.resultVisual?.celebration === 'artifact'
                ? '¡Pieza encontrada!'
                : state.lastRoll ? 'Defensa' : 'Exploración',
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
              text: state.interaction.text,
              roll: null
            }
          : null
      : null),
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
            image: state.stage === 'ROOM_SCENE' && state.healthMenuOpen
              ? '/img/locations/hospital.png'
              : state.stage === 'ROOM_SCENE'
                && (state.serviceMenuOpen || (state.upgradeMenuOpen && !state.upgradePurchasedInMenu))
                ? '/img/locations/hangar.jpeg'
                : selectedLocationRecord?.image,
            locationType: selectedLocationRecord?.type
          }
        }
      : null,
    shipMenu: buildShipMenuView(state, content),
    site: ['ROOM_SCENE', 'ROOM_RESULT', 'ROOM_DIALOGUE', 'ROOM_RIDDLE', 'ROOM_DEFENSE'].includes(state.stage)
      && state.site?.locationId === state.currentLocationId
      && !state.serviceMenuOpen && !state.healthMenuOpen && !state.upgradeMenuOpen
      ? buildSiteView(state, content, planet, selectedLocation, activeCharacter, questMarkers)
      : null,
    seed: state.galaxy ? state.seed : '',
    padConnected,
    scene
  };
}
