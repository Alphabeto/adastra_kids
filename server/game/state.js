export function createInitialState(content) {
  return {
    stage: 'TITLE',
    length: null,
    characters: [],
    selectedMissionId: null,
    seed: 'AZUL-ZORRO-42',
    galaxy: null,
    selectedPlanetId: null,
    selectedLocationId: null,
    travel: null,
    fuel: content?.config.ship.fuel ?? 6,
    visitedPlanets: [],
    currentPlanetId: null,
    roomIndex: 0,
    turnIndex: 0,
    lastResult: ''
  };
}
