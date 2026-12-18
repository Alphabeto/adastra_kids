const textureRoot = '/screen/space/images/planets/';
const BODY_POSITION_SCALE = 0.1;
const BODY_DEPTH_SCALE = 0.8;
const BODY_RADIUS_SCALE = 0.0000015;
const PLANET_STAR_GAP = 0.03;
const GLOW_BY_BODY_TYPE = new Map([
  ['planet_frozen', '#e8f7ff'],
  ['planet_jungle', '#58c878'],
  ['planet_earthlike', '#70bde2'],
  ['planet_ocean', '#5ca9ef'],
  ['planet_gas_giant', '#e2bb8a'],
  ['planet_desert', '#edbd72'],
  ['planet_lava', '#f05a3c'],
  ['planet_dust', '#b9a18b'],
  ['planet_rocky', '#b7b7b7'],
  ['planet_city', '#e0bd88']
]);

export function getPlanetRenderData(planet, systemScale = 1) {
  return {
    ...planet,
    visualRadius: planet.radius * BODY_RADIUS_SCALE,
    renderPosition: {
      x: planet.position.x * BODY_POSITION_SCALE * systemScale,
      y: planet.position.y * BODY_POSITION_SCALE * systemScale,
      z: planet.position.z * BODY_DEPTH_SCALE * systemScale
    }
  };
}

export function getSystemPlanetRenderData(planets, starRadius) {
  const basePlanets = planets.map(planet => getPlanetRenderData(planet));
  const systemScale = basePlanets.reduce((scale, planet) => {
    const distance = Math.hypot(
      planet.renderPosition.x,
      planet.renderPosition.y,
      planet.renderPosition.z
    );
    if (distance === 0) {
      throw new RangeError(`Planet "${planet.name}" cannot be positioned at its system's star.`);
    }
    const minimumDistance = starRadius + planet.visualRadius + PLANET_STAR_GAP;
    return Math.max(scale, minimumDistance / distance);
  }, 1);
  return planets.map(planet => getPlanetRenderData(planet, systemScale));
}

export function loadPlanetTexture(THREE, textureName, cache) {
  if (cache.has(textureName)) return cache.get(textureName);
  const texture = new THREE.TextureLoader().load(
    `${textureRoot}${encodeURIComponent(textureName)}`,
    undefined,
    undefined,
    error => console.error(`Could not load planet texture "${textureName}".`, error)
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  cache.set(textureName, texture);
  return texture;
}

export function createPlanet(THREE, data, textureCache) {
  const geometry = new THREE.SphereGeometry(data.visualRadius, 48, 32);
  const material = new THREE.MeshStandardMaterial({
    map: loadPlanetTexture(THREE, data.texture, textureCache),
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.01
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(data.renderPosition.x, data.renderPosition.y, data.renderPosition.z);
  mesh.userData.planetId = data.id;
  mesh.userData.baseRotation = data.rotation || 0;
  mesh.userData.locations = data.locations;

  const glowGeometry = new THREE.SphereGeometry(data.visualRadius * 1.08, 20, 14);
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: GLOW_BY_BODY_TYPE.get(data.type) || '#b7b7b7',
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.045
  });
  mesh.add(new THREE.Mesh(glowGeometry, glowMaterial));
  return mesh;
}
