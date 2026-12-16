import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { capturePlayerState, SAVE_SCHEMA_VERSION } from './state.js';

export { SAVE_SCHEMA_VERSION };
export const OLD_SAVE_MESSAGE = 'La partida guardada es de una versión anterior. Empezamos una nueva.';

function migrateSave(save) {
  if (save?.schemaVersion !== 3) return null;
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
    activePlayerSeat,
    absoluteDay: 3546,
    gameDay: 1,
    timeUnits: 500,
    characters: characters.map(player => ({
      ...player,
      gameState: { ...legacyPlayerState }
    }))
  };
}

export function loadSave(filePath, createInitialState, content) {
  if (!existsSync(filePath)) return createInitialState(content);
  try {
    const save = JSON.parse(readFileSync(filePath, 'utf8'));
    if (save?.schemaVersion === SAVE_SCHEMA_VERSION) return save;
    const migrated = migrateSave(save);
    if (migrated) return migrated;
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  } catch {
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  }
}

export function writeSave(filePath, state) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
}
