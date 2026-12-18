import { createRng } from '../../../shared/rng.js';

const STARFIELD_RADIUS = 100;
const NEBULA_CLOUD_COUNT = 12;

function createNebula(THREE, seed) {
  const random = createRng(`${seed}:nebula`);
  const centers = [];
  const colors = [];
  const sharpness = new Float32Array(NEBULA_CLOUD_COUNT);
  const opacity = new Float32Array(NEBULA_CLOUD_COUNT);
  const palette = [
    [0.76, 0.20, 0.10],
    [0.82, 0.43, 0.10],
    [0.72, 0.55, 0.18],
    [0.48, 0.20, 0.72],
    [0.62, 0.30, 0.82]
  ];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const phase = random() * Math.PI * 2;
  const paletteOffset = Math.floor(random() * palette.length);

  for (let index = 0; index < NEBULA_CLOUD_COUNT; index += 1) {
    const y = 1 - (2 * (index + 0.5)) / NEBULA_CLOUD_COUNT;
    const angle = index * goldenAngle + phase + (random() - 0.5) * 0.38;
    const horizontal = Math.sqrt(1 - y * y);
    const center = new THREE.Vector3(
      Math.cos(angle) * horizontal,
      y,
      Math.sin(angle) * horizontal
    );
    center.add(new THREE.Vector3(
      random() - 0.5,
      random() - 0.5,
      random() - 0.5
    ).multiplyScalar(0.18)).normalize();
    centers.push(center);
    colors.push(new THREE.Vector3(...palette[(index + paletteOffset) % palette.length]));
    sharpness[index] = 9 + random() * 9;
    opacity[index] = 0.12 + random() * 0.06;
  }

  const geometry = new THREE.SphereGeometry(STARFIELD_RADIUS * 0.985, 48, 32);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uCloudCenters: { value: centers },
      uCloudColors: { value: colors },
      uCloudSharpness: { value: sharpness },
      uCloudOpacity: { value: opacity }
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uCloudCenters[${NEBULA_CLOUD_COUNT}];
      uniform vec3 uCloudColors[${NEBULA_CLOUD_COUNT}];
      uniform float uCloudSharpness[${NEBULA_CLOUD_COUNT}];
      uniform float uCloudOpacity[${NEBULA_CLOUD_COUNT}];
      varying vec3 vDirection;
      float hash(vec3 point) {
        point = fract(point * vec3(0.1031, 0.1030, 0.0973));
        point += dot(point, point.yxz + 33.33);
        return fract((point.x + point.y) * point.z);
      }
      float noise3(vec3 point) {
        vec3 cell = floor(point);
        vec3 fraction = fract(point);
        fraction = fraction * fraction * (3.0 - 2.0 * fraction);
        float c000 = hash(cell);
        float c100 = hash(cell + vec3(1.0, 0.0, 0.0));
        float c010 = hash(cell + vec3(0.0, 1.0, 0.0));
        float c110 = hash(cell + vec3(1.0, 1.0, 0.0));
        float c001 = hash(cell + vec3(0.0, 0.0, 1.0));
        float c101 = hash(cell + vec3(1.0, 0.0, 1.0));
        float c011 = hash(cell + vec3(0.0, 1.0, 1.0));
        float c111 = hash(cell + vec3(1.0, 1.0, 1.0));
        return mix(
          mix(mix(c000, c100, fraction.x), mix(c010, c110, fraction.x), fraction.y),
          mix(mix(c001, c101, fraction.x), mix(c011, c111, fraction.x), fraction.y),
          fraction.z
        );
      }
      void main() {
        vec3 direction = normalize(vDirection);
        float cloudNoise = mix(noise3(direction * 7.0), noise3(direction * 17.0), 0.35);
        vec3 color = vec3(0.0);
        float alpha = 0.0;
        for (int index = 0; index < ${NEBULA_CLOUD_COUNT}; index++) {
          float alignment = max(dot(direction, normalize(uCloudCenters[index])), 0.0);
          float distanceToCloud = max(0.0, 1.0 - alignment + (cloudNoise - 0.5) * 0.12);
          float texture = 0.78 + 0.22 * cloudNoise;
          float cloud = exp(-distanceToCloud * uCloudSharpness[index]) * texture;
          float contribution = cloud * uCloudOpacity[index];
          color += uCloudColors[index] * contribution;
          alpha += contribution;
        }
        gl_FragColor = vec4(color / max(alpha, 0.001), min(alpha, 0.35));
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false
  });
  const nebula = new THREE.Mesh(geometry, material);
  nebula.renderOrder = -1;
  return nebula;
}

export function createStarfield(THREE, seed, count) {
  const random = createRng(`${seed}:starfield`);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const y = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const horizontal = Math.sqrt(1 - y * y);
    positions[index * 3] = Math.cos(angle) * horizontal * STARFIELD_RADIUS;
    positions[index * 3 + 1] = y * STARFIELD_RADIUS;
    positions[index * 3 + 2] = Math.sin(angle) * horizontal * STARFIELD_RADIUS;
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
    const horizontal = Math.hypot(x, z);
    const tangentX = horizontal > 0.001 ? -z / horizontal : 1;
    const tangentZ = horizontal > 0.001 ? x / horizontal : 0;
    streakPositions.push(x, y, z, x + tangentX * 1.4, y, z + tangentZ * 1.4);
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
  const nebula = createNebula(THREE, seed);
  group.add(nebula, points, streaks);
  return { group, nebula, points, streaks };
}
