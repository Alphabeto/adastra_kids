export const CONDITION_NAMES = new Set([
  'hasItem',
  'hasTag',
  'flag',
  'classIs',
  'playerIs',
  'locationDone',
  'planetCleared',
  'missionProgressAtLeast',
  'hullAtMost',
  'all',
  'any',
  'not'
]);

export function validateCondition(condition, label = 'condition') {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    throw new Error(`${label} debe ser un objeto.`);
  }
  const keys = Object.keys(condition);
  if (keys.length !== 1 && !(keys.length === 2 && keys.includes('missionProgressAtLeast') && keys.includes('key'))) {
    throw new Error(`${label} debe contener exactamente una condición.`);
  }
  const name = keys[0];
  if (!CONDITION_NAMES.has(name)) throw new Error(`Condición desconocida "${name}" en ${label}.`);
  if (name === 'all' || name === 'any') {
    if (!Array.isArray(condition[name])) throw new Error(`${label}.${name} debe ser una lista.`);
    condition[name].forEach((entry, index) => validateCondition(entry, `${label}.${name}[${index}]`));
  } else if (name === 'not') {
    validateCondition(condition[name], `${label}.not`);
  }
  return true;
}

export function evaluateCondition(state, condition, ctx = {}) {
  validateCondition(condition);
  const content = ctx.content;
  if (Object.hasOwn(condition, 'all')) return condition.all.every(entry => evaluateCondition(state, entry, ctx));
  if (Object.hasOwn(condition, 'any')) return condition.any.some(entry => evaluateCondition(state, entry, ctx));
  if (Object.hasOwn(condition, 'not')) return !evaluateCondition(state, condition.not, ctx);

  if (Object.hasOwn(condition, 'hasItem')) return (state.inventory || []).includes(condition.hasItem);
  if (Object.hasOwn(condition, 'hasTag')) {
    const items = content?.items || [];
    return (state.inventory || []).some(itemId => {
      const item = items.find(entry => entry.id === itemId);
      return item?.tags?.includes(condition.hasTag);
    });
  }
  if (Object.hasOwn(condition, 'flag')) {
    const expected = Object.hasOwn(condition, 'equals') ? condition.equals : true;
    return (state.flags || {})[condition.flag] === expected;
  }
  if (Object.hasOwn(condition, 'classIs')) {
    const active = ctx.activeCharacter;
    return active?.class === condition.classIs;
  }
  if (Object.hasOwn(condition, 'playerIs')) return ctx.activePlayerId === condition.playerIs;
  if (Object.hasOwn(condition, 'locationDone')) return (state.completedLocations || []).includes(condition.locationDone);
  if (Object.hasOwn(condition, 'planetCleared')) return (state.clearedPlanets || []).includes(condition.planetCleared);
  if (Object.hasOwn(condition, 'missionProgressAtLeast')) {
    const spec = condition.missionProgressAtLeast;
    if (spec && typeof spec === 'object') {
      const key = spec.key || condition.key;
      return (state.missionProgress?.[key] ?? 0) >= spec.atLeast;
    }
    const key = condition.key || 'fragmentsCollected';
    return (state.missionProgress?.[key] ?? 0) >= spec;
  }
  if (Object.hasOwn(condition, 'hullAtMost')) return (state.ship?.hull ?? 0) <= condition.hullAtMost;
  throw new Error(`Condición desconocida.`);
}
