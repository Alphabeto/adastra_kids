import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export const SAVE_SCHEMA_VERSION = 3;
export const OLD_SAVE_MESSAGE = 'La partida guardada es de una versión anterior. Empezamos una nueva.';

export function loadSave(filePath, createInitialState, content) {
  if (!existsSync(filePath)) return createInitialState(content);
  try {
    const save = JSON.parse(readFileSync(filePath, 'utf8'));
    if (save?.schemaVersion !== SAVE_SCHEMA_VERSION) {
      return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
    }
    return save;
  } catch {
    return { ...createInitialState(content), saveMessage: OLD_SAVE_MESSAGE };
  }
}

export function writeSave(filePath, state) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
}
