export function getTimeUnitsMax(content) {
  return content.config.timeUnits.max;
}

export function getTravelCost(state, content, planet, locationId) {
  const costs = content.config.timeUnits.costs;
  const position = state.position || { systemId: state.galaxy?.homeSystemId };
  if (position.systemId !== planet.systemId) return costs.starTravel;
  if (position.planetId !== planet.id) return costs.planetTravel;
  if (position.locationId !== locationId) return costs.locationTravel;
  return 0;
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
