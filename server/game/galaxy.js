import { createRng } from '../../shared/rng.js';

export const SYSTEM_NEIGHBORHOOD_SIZE = 10;

const TEXTURE_BY_BODY_TYPE = {
  planet_frozen: 'Planet_Ice.jpg',
  planet_jungle: 'Planet_Green512.jpg',
  planet_earthlike: 'Planet_Earth512.jpg',
  planet_ocean: 'Planet_Blue512.jpg',
  planet_gas_giant: 'Planet_Gas.jpg',
  planet_desert: 'Planet_Mars.jpg',
  planet_lava: 'Planet_Lava.jpg',
  planet_dust: 'Planet_Brown.jpg',
  planet_rocky: 'Planet_Rocky.jpg',
  planet_city: 'Planet_Chthonian.jpg'
};

const LOCATION_COLORS = {
  Orbit: '#8fc7ff',
  city: '#ffcf73',
  forest: '#81dfa0',
  mountain: '#d1b4ff',
  plain: '#f3e7a1',
  sea: '#69d9ff'
};

function sourcePosition(record) {
  return { x: record.x, y: record.y, z: record.z };
}

function starColor(value) {
  const digits = String(value || '').replace(/^(?:0x|ox)/i, '');
  return /^[\da-f]{1,6}$/i.test(digits) ? `#${digits.padStart(6, '0')}` : '#b9ddff';
}

export function generateGalaxy(seed, content) {
  const { adastra_systems: sourceSystems, adastra_bodies: sourceBodies, adastra_locations: sourceLocations} = content;
  if (!Array.isArray(sourceSystems) || !Array.isArray(sourceBodies) || !Array.isArray(sourceLocations)) {
    throw new TypeError('Ad Astra system, body, and location data must be loaded before generating a map.');
  }
  const locationsByBody = new Map();
  for (const location of sourceLocations) {
    const bodyLocations = locationsByBody.get(location.body) || [];
    bodyLocations.push({
      id: location.id,
      bodyId: location.body,
      name: location.name || `Location ${location.id}`,
      type: location.type || 'plain',
      position: sourcePosition(location),
      color: LOCATION_COLORS[location.type] || '#a8d7ff'
    });
    locationsByBody.set(location.body, bodyLocations);
  }

  const bodiesBySystem = new Map();
  for (const body of sourceBodies) {
      const planet = {
      id: body.id,
      systemId: body.system,
      name: body.name || `Body ${body.id}`,
      type: body.type || null,
      position: sourcePosition(body),
      radius: body.radius,
      texture: TEXTURE_BY_BODY_TYPE[body.type] || 'Planet_Rocky.jpg',
      locations: locationsByBody.get(body.id) || []
    };
    const systemBodies = bodiesBySystem.get(body.system) || [];
    systemBodies.push(planet);
    bodiesBySystem.set(body.system, systemBodies);
  }

  const candidates = sourceSystems.filter(system => (bodiesBySystem.get(system.id) || []).length > 0);
  if (candidates.length < SYSTEM_NEIGHBORHOOD_SIZE) {
    throw new RangeError(`At least ${SYSTEM_NEIGHBORHOOD_SIZE} systems with bodies are required to build the map.`);
  }
  const random = createRng(seed);
  const homeSystem = candidates[Math.floor(random() * candidates.length)];
  const neighbors = candidates
    .filter(system => system.id !== homeSystem.id)
    .sort((first, second) => {
      const firstDistance = Math.hypot(
        first.x - homeSystem.x,
        first.y - homeSystem.y,
        first.z - homeSystem.z
      );
      const secondDistance = Math.hypot(
        second.x - homeSystem.x,
        second.y - homeSystem.y,
        second.z - homeSystem.z
      );
      return firstDistance - secondDistance || first.id - second.id;
    })
    .slice(0, SYSTEM_NEIGHBORHOOD_SIZE - 1);
  const systems = [homeSystem, ...neighbors].map(system => ({
    id: system.id,
    name: system.name?.trim() || `System ${system.id}`,
    position: sourcePosition(system),
    starColor: starColor(system.star_color),
    starRadius: system.star_radius,
    planets: bodiesBySystem.get(system.id)
  }));
  const planets = systems.flatMap(system => system.planets);

  return {
    seed,
    homeSystemId: homeSystem.id,
    systems,
    planets
  };
}

export function moveSystemSelection(systems, currentId, direction) {
  const directionData = {
    left: { axis: 'x', sign: -1 },
    right: { axis: 'x', sign: 1 },
    up: { axis: 'y', sign: 1 },
    down: { axis: 'y', sign: -1 }
  }[direction];
  if (!directionData || !systems.length) return currentId;

  const groupName = system => {
    const name = system.name?.trim() || `System ${system.id}`;
    return (name.match(/^\S+\s+(.+)$/)?.[1] || name).toLowerCase();
  };
  const ordered = systems.slice().sort((first, second) => {
    const firstGroup = groupName(first);
    const secondGroup = groupName(second);
    const groupOrder = firstGroup < secondGroup ? -1 : firstGroup > secondGroup ? 1 : 0;
    return (groupOrder
      || first.position[directionData.axis] - second.position[directionData.axis]
      || first.id - second.id) * directionData.sign;
  });
  const currentIndex = ordered.findIndex(system => system.id === currentId);
  return ordered[((currentIndex < 0 ? 0 : currentIndex) + 1) % ordered.length].id;
}

function selectionName(item) {
  const name = item.name?.trim() || String(item.id);
  return name.replace(
    /(\s+)(?=[MDCLXVI]+$)M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i,
    (suffix, space) => {
      const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
      const digits = suffix.trim().toUpperCase();
      let value = 0;
      for (let index = 0; index < digits.length; index += 1) {
        const digit = values[digits[index]];
        value += digit < (values[digits[index + 1]] || 0) ? -digit : digit;
      }
      return `${space}${value}`;
    }
  );
}

export function moveSelection(items, currentId, direction) {
  const step = { left: -1, right: 1, up: 1, down: -1 }[direction];
  if (!step || !items.length) return currentId;

  const ordered = items.slice().sort((first, second) => (
    selectionName(first).localeCompare(selectionName(second), undefined, { numeric: true, sensitivity: 'base' })
    || String(first.id).localeCompare(String(second.id), undefined, { numeric: true })
  ));
  const current = items.find(item => item.id === currentId) || items[0];
  const currentIndex = ordered.findIndex(item => item.id === current.id);
  return ordered[(currentIndex + step + ordered.length) % ordered.length].id;
}
