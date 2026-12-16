const textureRoot = '/screen/space/images/planets/';
const BODY_POSITION_SCALE = 0.02;
const BODY_RADIUS_SCALE = 0.0000015;

export function getPlanetRenderData(planet) {
  return {
    ...planet,
    visualRadius: planet.radius * BODY_RADIUS_SCALE,
    renderPosition: {
      x: planet.position.x * BODY_POSITION_SCALE,
      y: planet.position.y * BODY_POSITION_SCALE,
      z: planet.position.z * BODY_POSITION_SCALE
    }
  };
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
    color: data.palette[1],
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.045
  });
  mesh.add(new THREE.Mesh(glowGeometry, glowMaterial));
  return mesh;
}
