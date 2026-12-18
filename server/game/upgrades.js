import { isServiceLocation } from './services.js';

export const UPGRADE_TRACKS = ['engine', 'hull', 'tank', 'shields', 'scanner'];

export function getOwnedUpgrade(ship, content, track) {
  const level = ship[`${track}Level`];
  if (level === 0) return null;
  const upgrade = content.upgrades[track].find(entry => entry.level === level);
  if (!upgrade) throw new RangeError(`Nivel de mejora desconocido: ${track} ${level}.`);
  return upgrade;
}

export function getNextUpgrades(state, content) {
  if (!isServiceLocation(state, content)) return [];
  return UPGRADE_TRACKS.flatMap(track => {
    const level = state.ship[`${track}Level`];
    if (!Number.isInteger(level) || level < 0 || level > content.upgrades[track].length) {
      throw new RangeError(`Nivel de mejora desconocido: ${track} ${level}.`);
    }
    const upgrade = content.upgrades[track][level];
    return upgrade ? [{ ...upgrade, track, disabled: state.ship.credits < upgrade.cost }] : [];
  });
}
