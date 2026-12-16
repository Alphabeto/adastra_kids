export function getPlanetLocations(planet) {
  if (!planet?.id || !Array.isArray(planet.locations)) {
    throw new TypeError('A source planet with its location records is required.');
  }
  if (!planet.locations.length) throw new RangeError(`Planet "${planet.id}" has no source locations.`);

  return planet.locations.map(location => {
    const magnitude = Math.hypot(
      location.position.x,
      location.position.y,
      location.position.z
    );
    if (!magnitude) throw new RangeError(`Location "${location.id}" has no usable coordinates.`);
    return {
      ...location,
      surface: {
        x: location.position.x / magnitude,
        y: location.position.y / magnitude,
        z: location.position.z / magnitude
      }
    };
  });
}
