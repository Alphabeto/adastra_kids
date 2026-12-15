import { createRng } from '/shared/rng.js';

export function createStarfield(THREE, seed, count) {
  const random = createRng(`${seed}:starfield`);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    positions[index * 3] = (random() - 0.5) * 140;
    positions[index * 3 + 1] = (random() - 0.5) * 90;
    positions[index * 3 + 2] = (random() - 0.5) * 100;
    sizes[index] = 0.35 + random() * 1.5;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float size;
      uniform float uTime;
      varying float vTwinkle;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        gl_PointSize = size * (240.0 / max(1.0, -viewPosition.z));
        vTwinkle = 0.68 + 0.32 * sin(uTime + position.x * 2.7 + position.y);
      }
    `,
    fragmentShader: `
      varying float vTwinkle;
      void main() {
        float distanceFromCenter = length(gl_PointCoord - vec2(0.5));
        float alpha = (1.0 - smoothstep(0.08, 0.5, distanceFromCenter)) * vTwinkle;
        gl_FragColor = vec4(0.77, 0.87, 1.0, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
  const points = new THREE.Points(geometry, material);
  points.userData.twinkleOffset = random() * Math.PI * 2;
  const streakPositions = [];
  for (let index = 0; index < Math.min(count, 240); index += 1) {
    const x = positions[index * 3];
    const y = positions[index * 3 + 1];
    const z = positions[index * 3 + 2];
    streakPositions.push(x, y, z, x, y, z - 1.4);
  }
  const streakGeometry = new THREE.BufferGeometry();
  streakGeometry.setAttribute('position', new THREE.Float32BufferAttribute(streakPositions, 3));
  const streakMaterial = new THREE.LineBasicMaterial({
    color: 0xc5ddff,
    transparent: true,
    opacity: 0,
    depthWrite: false
  });
  const streaks = new THREE.LineSegments(streakGeometry, streakMaterial);
  const group = new THREE.Group();
  group.add(points, streaks);
  return { group, points, streaks };
}
