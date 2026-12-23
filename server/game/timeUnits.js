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

export function getStarTravelCost(state, content) {
  const cost = content.config.timeUnits.costs.starTravel;
  const effects = getEngineEffects(state, content);
  return effects && cost > 0 ? Math.max(1, Math.round(cost * effects.timeMultiplier)) : cost;
}

export function getStarFuelCost(state, content) {
  const costs = content.config.travel.fuelCosts;
  const effects = getEngineEffects(state, content);
  return effects ? Math.max(1, Math.round(costs.starTravel * effects.fuelMultiplier)) : costs.starTravel;
}

export function getTravelCost(state, content, planet, locationId) {
  const costs = content.config.timeUnits.costs;
  const position = state.position || { systemId: state.galaxy?.homeSystemId };
  if (systemTravel(state, planet)) {
    return getStarTravelCost(state, content);
  }
  if (position.planetId !== planet.id) return position.planetId != null ? costs.planetTravel : 0;
  if (position.locationId != null && position.locationId !== locationId) return costs.locationTravel;
  return 0;
}

export function getFuelCost(state, content, planet) {
  if (systemTravel(state, planet)) return getStarFuelCost(state, content);
  return state.position?.planetId != null && state.position.planetId !== planet.id ? content.config.travel.fuelCosts.planetTravel : 0;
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
