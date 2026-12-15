import { createRng } from '/shared/rng.js';

const defaultPalette = ['#9dc8db', '#58869a', '#293f54'];

function material(THREE, color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.88,
    metalness: 0.04,
    ...options
  });
}

function addBox(THREE, parent, color, position, size, options = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(...size),
    material(THREE, color, options)
  );
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function addRock(THREE, parent, color, position, scale, detail = 1) {
  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, detail),
    material(THREE, color, { flatShading: true })
  );
  rock.position.set(...position);
  rock.scale.set(...scale);
  parent.add(rock);
  return rock;
}

function addRidge(THREE, parent, color, random, z, height, opacity = 1) {
  const segments = 22;
  const positions = [];
  const indices = [];
  for (let index = 0; index <= segments; index += 1) {
    const x = -70 + index * (140 / segments);
    const peak = height * (0.25 + random() * 0.75);
    positions.push(x, -8, z, x, peak - 2, z);
    if (index < segments) {
      const base = index * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  parent.add(new THREE.Mesh(
    geometry,
    material(THREE, color, { side: THREE.DoubleSide, transparent: opacity < 1, opacity })
  ));
}

function addTree(THREE, parent, x, z, size, trunkColor, leafColor, shape = 'cone') {
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 0.07, size * 0.11, size * 0.62, 6),
    material(THREE, trunkColor)
  );
  trunk.position.set(x, size * 0.31, z);
  parent.add(trunk);
  const crownGeometry = shape === 'sphere'
    ? new THREE.IcosahedronGeometry(size * 0.42, 1)
    : new THREE.ConeGeometry(size * 0.42, size * 0.8, 7);
  const crown = new THREE.Mesh(crownGeometry, material(THREE, leafColor, { flatShading: true }));
  crown.position.set(x, size * 0.82, z);
  parent.add(crown);
}

function createTerrain(THREE, parent, random, palette, biomeId) {
  const geometry = new THREE.PlaneGeometry(150, 150, 48, 48);
  const positions = geometry.attributes.position;
  const colorAttribute = new Float32Array(positions.count * 3);
  const low = new THREE.Color(palette[2]);
  const high = new THREE.Color(palette[1]);
  const rugged = biomeId === 'cuevas_cristal' || biomeId === 'hielo' ? 1.5 : 0.65;
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const y = positions.getY(index);
    const wave = Math.sin(x * 0.11) * Math.cos(y * 0.075) * rugged;
    const elevation = wave + (random() - 0.5) * 0.22;
    positions.setZ(index, elevation);
    const color = low.clone().lerp(high, Math.max(0, Math.min(1, (elevation + 1.6) / 3.2)));
    colorAttribute.set([color.r, color.g, color.b], index * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colorAttribute, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  parent.add(ground);
}

function createExterior(THREE, parent, params, random, palette) {
  const biomeId = params.biomeId;
  createTerrain(THREE, parent, random, palette, biomeId);
  addRidge(THREE, parent, palette[2], random, -34, 15, 1);
  addRidge(THREE, parent, palette[1], random, -27, 9, 0.78);

  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(biomeId === 'desierto_dos_soles' ? 3.2 : 2.2, 20, 14),
    new THREE.MeshBasicMaterial({ color: palette[0] })
  );
  sun.position.set(-15, 14, -45);
  parent.add(sun);
  if (biomeId === 'desierto_dos_soles') {
    const secondSun = sun.clone();
    secondSun.scale.setScalar(0.65);
    secondSun.position.set(13, 10, -42);
    parent.add(secondSun);
  }

  for (let index = 0; index < 38; index += 1) {
    const x = (random() - 0.5) * 58;
    const z = 5 - random() * 31;
    const size = 0.35 + random() * 1.25;
    if (biomeId === 'selva' || biomeId === 'luna_caramelo') {
      addTree(
        THREE, parent, x, z, size * (biomeId === 'selva' ? 2 : 1.2),
        palette[2], random() > 0.5 ? palette[1] : palette[0],
        biomeId === 'luna_caramelo' ? 'sphere' : 'cone'
      );
    } else if (biomeId === 'hielo' || biomeId === 'cuevas_cristal') {
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(size, 0),
        material(THREE, random() > 0.5 ? palette[0] : palette[1], {
          flatShading: true,
          metalness: 0.18,
          emissive: palette[1],
          emissiveIntensity: biomeId === 'cuevas_cristal' ? 0.3 : 0.08
        })
      );
      crystal.position.set(x, size * 0.72, z);
      crystal.scale.y = 1.8 + random() * 1.8;
      crystal.rotation.y = random() * Math.PI;
      parent.add(crystal);
    } else if (biomeId === 'chatarreria') {
      const scrap = addBox(
        THREE, parent, random() > 0.5 ? palette[0] : palette[2],
        [x, size * 0.45, z], [size * 1.5, size * 0.9, size]
      );
      scrap.rotation.y = random() * Math.PI;
    } else {
      addRock(THREE, parent, palette[2], [x, size * 0.25, z], [size, size * 0.6, size * 0.8]);
    }
  }
}

function createInterior(THREE, parent, params, random, palette) {
  const kind = params.interiorType || 'room';
  const accent = palette[1];
  const trim = palette[2];
  const floorColor = new THREE.Color(palette[2]).lerp(new THREE.Color('#172334'), 0.55).getHex();
  addBox(THREE, parent, floorColor, [0, -0.3, -1], [24, 0.5, 28]);
  addBox(THREE, parent, trim, [0, 4.1, -14.8], [24, 9, 0.6]);
  addBox(THREE, parent, trim, [-12, 4.1, -1], [0.6, 9, 28]);
  addBox(THREE, parent, trim, [12, 4.1, -1], [0.6, 9, 28]);

  const glow = new THREE.MeshBasicMaterial({ color: palette[0] });
  const panel = new THREE.Mesh(new THREE.BoxGeometry(7, 3.4, 0.12), glow);
  panel.position.set(0, 5.1, -14.4);
  parent.add(panel);

  if (kind === 'hangar') {
    for (const x of [-10.8, -8.7, 8.7, 10.8]) {
      addBox(THREE, parent, accent, [x, 4.5, 2], [0.45, 9, 0.55]);
      addBox(THREE, parent, accent, [x, 8.7, -5], [0.45, 0.45, 14]);
    }
    addBox(THREE, parent, palette[0], [0, 0.02, 2], [0.18, 0.04, 23], {
      emissive: palette[0],
      emissiveIntensity: 0.7
    });
    const vessel = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(1.05, 5.5, 8), material(THREE, palette[0], { flatShading: true }));
    body.rotation.x = -Math.PI / 2;
    body.position.set(0, 1.1, -4);
    vessel.add(body);
    addBox(THREE, vessel, accent, [0, 0.7, -4], [4.5, 0.25, 1.1]);
    parent.add(vessel);
  } else if (kind === 'building') {
    for (const x of [-8, -4, 4, 8]) {
      addBox(THREE, parent, accent, [x, 4, -12], [0.65, 8, 0.75]);
      addBox(THREE, parent, palette[0], [x, 5.2, -11.5], [1.4, 2.2, 0.16], {
        emissive: palette[0],
        emissiveIntensity: 0.25
      });
    }
    addBox(THREE, parent, accent, [0, 2.3, -12], [2.4, 4.6, 0.8]);
  } else {
    for (const x of [-7, 7]) addBox(THREE, parent, accent, [x, 3.6, -8], [0.5, 7.2, 0.5]);
    addBox(THREE, parent, palette[0], [0, 1.3, -5], [5.5, 0.35, 2.4], {
      emissive: palette[0],
      emissiveIntensity: 0.16
    });
    for (let index = 0; index < 5; index += 1) {
      const crate = addBox(
        THREE, parent, index % 2 ? accent : trim,
        [-8 + random() * 16, 0.65, -2 - random() * 8],
        [1.1, 1.3, 1.1]
      );
      crate.rotation.y = random() * Math.PI;
    }
  }

  for (const z of [-11, -3, 5]) {
    addBox(THREE, parent, accent, [0, 8.4, z], [24, 0.24, 0.3]);
  }
}

export function createLocationScene(THREE, params) {
  const palette = params.palette?.length >= 3 ? params.palette : defaultPalette;
  const random = createRng(params.seed);
  const group = new THREE.Group();
  if (params.type === 'interior') createInterior(THREE, group, params, random, palette);
  else createExterior(THREE, group, params, random, palette);
  return {
    group,
    background: params.type === 'interior' ? '#111b2b' : palette[0],
    fog: params.type === 'interior' ? '#111b2b' : palette[0]
  };
}
