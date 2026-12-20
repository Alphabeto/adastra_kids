import { canAfford } from './timeUnits.js';

function isPlaceServiceLocation(state, content, kind, placeId, locationTypes) {
  if (state.stage !== 'ROOM_SCENE' || state.inventoryOpen || state.interaction) return false;
  if (!placeId || state.site.locationId !== state.currentLocationId || state.site.focusPlaceId !== placeId
    || state.site.currentPlaceId !== placeId
    || !state.site.places.some(place => place.id === placeId && !place.hidden && place.types.includes(kind))
    || !state.site.occupants[placeId]?.some(entry => entry.kind === kind)) return false;
  const position = state.position;
  const location = content.adastra_locations.find(entry => entry.id === position?.locationId && entry.body === position?.planetId);
  const planet = state.galaxy?.planets.find(entry => entry.id === position?.planetId && entry.systemId === position?.systemId);
  if (!location || !planet?.locations.some(entry => entry.id === location.id)
    || state.currentLocationId !== location.id || state.currentPlanetId !== planet.id
    || !locationTypes.includes(location.type)) return false;
  return true;
}

export function isServiceLocation(state, content) {
  return isPlaceServiceLocation(state, content, 'service', state.site?.servicePlaceId, content.config.services.locationTypes);
}

export function getHealthServices(state, content) {
  if (!isPlaceServiceLocation(state, content, 'hospital', state.site?.healthPlaceId, ['city', 'Orbit'])) return [];
  return content.config.healthServices.map(service => ({
    ...service,
    recovered: Math.max(0, Math.min(service.amount, state.maxHealth - state.health)),
    disabled: state.health >= state.maxHealth || state.ship.credits < service.credits || !canAfford(state, service.timeUnits)
  }));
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
