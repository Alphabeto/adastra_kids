import { canAfford } from './timeUnits.js';

export function isServiceLocation(state, content) {
  if (state.stage !== 'ROOM_SCENE' || state.inventoryOpen || state.interaction) return false;
  const placeId = state.site?.servicePlaceId;
  if (!placeId || state.site.locationId !== state.currentLocationId || state.site.focusPlaceId !== placeId
    || !state.site.places.some(place => place.id === placeId && place.types.includes('service'))
    || !state.site.occupants[placeId]?.some(entry => entry.kind === 'service')) return false;
  const position = state.position;
  const location = content.adastra_locations.find(entry => entry.id === position?.locationId && entry.body === position?.planetId);
  const planet = state.galaxy?.planets.find(entry => entry.id === position?.planetId && entry.systemId === position?.systemId);
  if (!location || !planet?.locations.some(entry => entry.id === location.id)
    || state.currentLocationId !== location.id || state.currentPlanetId !== planet.id
    || !content.config.services.locationTypes.includes(location.type)) return false;
  return true;
}

export function getShipServices(state, content) {
  if (!isServiceLocation(state, content)) return [];
  const rules = content.config.services;
  return [
    { id: 'repair', label: 'Reparar casco', amount: Math.max(0, Math.min(rules.repair.amount, state.ship.hullMax - state.ship.hull)), price: rules.repair.creditsPerPoint, timeUnits: rules.repair.timeUnits },
    { id: 'refuel', label: 'Repostar', amount: Math.max(0, Math.min(rules.refuel.amount, state.ship.fuelMax - state.fuel)), price: rules.refuel.creditsPerUnit, timeUnits: rules.refuel.timeUnits },
    { id: 'emergency_repair', label: 'Reparación de fortuna', amount: Math.max(0, Math.min(rules.emergencyRepair.amount, state.ship.hullMax - state.ship.hull)), price: 0, timeUnits: rules.emergencyRepair.timeUnits }
  ].map(service => {
    const credits = service.amount * service.price;
    return { ...service, credits, disabled: service.amount <= 0 || state.ship.credits < credits || !canAfford(state, service.timeUnits) };
  });
}
