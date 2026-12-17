export function getVisitedLocations(state) {
  if (Array.isArray(state.teamVisitedLocations)) return state.teamVisitedLocations;

  const visited = new Set();
  for (const playerState of [state, ...(state.characters || []).map(player => player.gameState).filter(Boolean)]) {
    for (const id of playerState.completedLocations || []) visited.add(id);
    if (playerState.currentLocationId != null) {
      visited.add(playerState.currentLocationId);
    }
  }
  return [...visited];
}

export function getExplorationProgress(state) {
  const locationIds = getVisitedLocations(state);
  const visited = new Set(locationIds);
  const planetIds = [];
  const systemIds = [];
  for (const system of state.galaxy?.systems || []) {
    const explorable = system.planets.filter(planet => planet.locations.length > 0);
    for (const planet of explorable) {
      if (planet.locations.every(location => visited.has(location.id))) planetIds.push(planet.id);
    }
    if (explorable.length && explorable.every(planet => planet.locations.every(location => visited.has(location.id)))) {
      systemIds.push(system.id);
    }
  }
  return { locationIds, planetIds, systemIds };
}
