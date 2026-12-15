import { createRng, pick } from '/shared/rng.js';

function colorFromHex(THREE, hex) {
  return new THREE.Color(hex);
}

export function createPlanet(THREE, data) {
  const random = createRng(data.seed);
  const geometry = new THREE.IcosahedronGeometry(data.radius, 2);
  const sourcePositions = geometry.attributes.position;
  const colors = [];
  const palette = data.palette.map(color => colorFromHex(THREE, color));
  for (let index = 0; index < sourcePositions.count; index += 1) {
    const color = pick(random, palette).clone().lerp(pick(random, palette), random() * 0.28);
    if (data.decorative) color.multiplyScalar(0.65);
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.94,
    metalness: 0.02,
    transparent: Boolean(data.decorative),
    opacity: data.decorative ? 0.72 : 1
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(data.position.x, data.position.y, data.position.z);
  mesh.userData.planetId = data.id;
  mesh.userData.baseRotation = random() * Math.PI;

  const glowGeometry = new THREE.SphereGeometry(data.radius * 1.13, 16, 12);
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: palette[1],
    side: THREE.BackSide,
    transparent: true,
    opacity: data.decorative ? 0.04 : 0.09
  });
  const glow = new THREE.Mesh(glowGeometry, glowMaterial);
  mesh.add(glow);

  if (data.hasRings) {
    const ringGeometry = new THREE.RingGeometry(data.radius * 1.3, data.radius * 1.8, 40);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: palette[2],
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72
    });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.rotation.x = Math.PI / 2.35;
    ring.rotation.y = Math.PI / 10;
    mesh.add(ring);
  }

  const moonOrbits = [];
  for (const moon of data.moons) {
    const orbit = new THREE.Group();
    const moonGeometry = new THREE.IcosahedronGeometry(moon.radius, 1);
    const moonMaterial = new THREE.MeshStandardMaterial({ color: palette[0], flatShading: true });
    const moonMesh = new THREE.Mesh(moonGeometry, moonMaterial);
    moonMesh.position.x = moon.orbitRadius;
    orbit.add(moonMesh);
    orbit.userData.speed = moon.orbitSpeed;
    mesh.add(orbit);
    moonOrbits.push(orbit);
  }
  mesh.userData.moonOrbits = moonOrbits;
  return mesh;
}
