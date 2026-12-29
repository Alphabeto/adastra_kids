import { buildPadView } from './views.js';

const buttonActions = {
  start: { type: 'START_GAME' },
  intro: { type: 'REPLAY_INTRO' },
  confirm_characters: { type: 'CONFIRM_CHARACTERS' },
  continue: { type: 'CONTINUE' },
  pass_turn: { type: 'PASS_TURN' },
  leave_location: { type: 'LEAVE_LOCATION' },
  repair: { type: 'SHIP_SERVICE', serviceId: 'repair' },
  refuel: { type: 'SHIP_SERVICE', serviceId: 'refuel' },
  emergency_repair: { type: 'SHIP_SERVICE', serviceId: 'emergency_repair' },
  open_services: { type: 'OPEN_SERVICES' },
  close_services: { type: 'CLOSE_SERVICES' },
  leave_ship_services: { type: 'LEAVE_SHIP_SERVICES' },
  open_health: { type: 'OPEN_HEALTH' },
  close_health: { type: 'CLOSE_HEALTH' },
  open_upgrades: { type: 'OPEN_UPGRADES' },
  close_upgrades: { type: 'CLOSE_UPGRADES' },
  help_friend: { type: 'HELP_FRIEND' },
  accept_side_quest: { type: 'ACCEPT_SIDE_QUEST' },
  reject_side_quest: { type: 'REJECT_SIDE_QUEST' },
  ask_pieces: { type: 'ASK_INFORMANT', topic: 'pieces' },
  ask_place: { type: 'ASK_INFORMANT', topic: 'place' },
  skill_ingenio: { type: 'ROOM_ACTION', skill: 'ingenio' },
  skill_labia: { type: 'ROOM_ACTION', skill: 'labia' },
  skill_agilidad: { type: 'ROOM_ACTION', skill: 'agilidad' },
  pass: { type: 'PASS_TURN' },
};

const choiceActions = {
  character: (value) => ({ type: 'SELECT_CHARACTER', characterId: value }),
  player_category: (value) => ({ type: 'SELECT_PLAYER_CATEGORY', puzzleLevel: value }),
  mission: (value) => ({ type: 'SELECT_MISSION', missionId: value }),
  drop_item: (value) => ({ type: 'DROP_ITEM', itemId: value }),
  riddle_answer: (value) => ({ type: 'RESOLVE_RIDDLE', answer: value }),
  defense: (value) => ({ type: 'RESOLVE_DEFENSE', skill: value }),
  travel_choice: (value) => ({ type: 'RESOLVE_TRAVEL', choiceId: value }),
  upgrade: (value) => ({ type: 'BUY_UPGRADE', upgradeId: value }),
  health_service: (value) => ({ type: 'HEALTH_SERVICE', serviceId: value })
};

const inventoryActions = {
  inventory: { type: 'OPEN_INVENTORY' },
  close_inventory: { type: 'CLOSE_INVENTORY' }
};

export function resolvePadAction(state, content, message) {
  if (message?.type !== 'control' || typeof message.payload?.controlId !== 'string') return null;
  const { controlId, value } = message.payload;
  const control = buildPadView(state, content).controls.find(entry => entry.id === controlId);
  if (!control) return null;

  if (control.type === 'dpad') {
    if (control.siteControls) {
      if (['up', 'down', 'left', 'right'].includes(value) && !control.disabled?.[value]) return { type: 'NAVIGATE_SITE', direction: value };
      if (value === 'select' && !control.disabled?.select) return { type: 'SELECT_SITE_PLACE', placeId: state.site.focusPlaceId };
      if (value === 'zoomOut' && !control.disabled?.zoomOut) return { type: 'LEAVE_LOCATION' };
      return null;
    }
    if (value === 'dismissPath' && state.stage === 'GALAXY_MAP' && state.showStarPath) {
      return { type: 'DISMISS_STAR_PATH' };
    }
    const galaxyControl = ['home', 'path'].includes(value) && control.galaxyControls;
    if (!galaxyControl && !['left', 'right', 'up', 'down', 'select', 'zoomIn', 'zoomOut'].includes(value)) return null;
    if (control.disabled?.[value]) return null;
    if (value === 'home') return { type: 'SELECT_HOME_STAR' };
    if (state.showStarPath && value !== 'path') return { type: 'DISMISS_STAR_PATH' };
    if (value === 'path') return { type: 'TOGGLE_STAR_PATH' };
    if (value === 'select') return { type: 'SELECT_MAP_TARGET' };
    if (value === 'zoomIn' || value === 'zoomOut') {
      return { type: 'NAVIGATE_MAP_LEVEL', direction: value === 'zoomIn' ? 'in' : 'out' };
    }
    return { type: 'NAVIGATE_MAP', direction: value };
  }

  if (control.type === 'choice') {
    if (!control.options.some(option => option.id === value && !option.disabled)) return null;
    return choiceActions[controlId]?.(value) || null;
  }

  if (control.type !== 'button' || value !== true) return null;
  if (control.disabled) return null;
  if (state.showStarPath) return { type: 'DISMISS_STAR_PATH' };
  return buttonActions[controlId] || inventoryActions[controlId] || null;
}
