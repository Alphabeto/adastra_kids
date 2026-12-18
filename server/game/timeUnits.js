export function getTimeUnitsMax(content) {
  return content.config.timeUnits.max;
}

function getEngineEffects(state, content) {
  const level = state.ship.engineLevel;
  if (level === 0) return null;
  const upgrade = content.upgrades.engine.find(entry => entry.level === level);
  if (!upgrade) throw new RangeError(`Nivel de motor desconocido: ${level}.`);
  return upgrade.effects;
}

function systemTravel(state, planet) {
  const position = state.position || { systemId: state.galaxy?.homeSystemId };
  return position.systemId !== planet.systemId;
}

export function getTravelCost(state, content, planet, locationId) {
  const costs = content.config.timeUnits.costs;
  const position = state.position || { systemId: state.galaxy?.homeSystemId };
  if (systemTravel(state, planet)) {
    const effects = getEngineEffects(state, content);
    return effects ? Math.max(1, Math.round(costs.starTravel * effects.timeMultiplier)) : costs.starTravel;
  }
  if (position.planetId !== planet.id) return costs.planetTravel;
  if (position.locationId !== locationId) return costs.locationTravel;
  return 0;
}

export function getFuelCost(state, content, planet) {
  if (planet.id === state.currentPlanetId || state.visitedPlanets.includes(planet.id)) return 0;
  if (!systemTravel(state, planet)) return 1;
  const effects = getEngineEffects(state, content);
  return effects ? Math.max(1, Math.round(effects.fuelMultiplier)) : 1;
}

export function canAfford(state, cost) {
  return (state.timeUnits ?? 0) >= cost;
}

export function spendTimeUnits(state, cost) {
  return { ...state, timeUnits: Math.max(0, (state.timeUnits ?? 0) - cost) };
}

export function mustPassTurn(state, content) {
  return (state.timeUnits ?? 0) < content.config.timeUnits.minActionCost;
}
