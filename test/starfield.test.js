import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createStarfield } from '../public/screen/space/starfield.js';

test('background stars form a deterministic, uniformly distributed sphere', () => {
  const first = createStarfield(THREE, 'background-test', 3000);
  const second = createStarfield(THREE, 'background-test', 3000);
  const positions = first.points.geometry.attributes.position;
  assert.deepEqual(positions.array, second.points.geometry.attributes.position.array);
  const octants = new Array(8).fill(0);
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const y = positions.getY(index);
    const z = positions.getZ(index);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 100) < 0.00001);
    octants[(x > 0 ? 1 : 0) + (y > 0 ? 2 : 0) + (z > 0 ? 4 : 0)] += 1;
  }
  assert.ok(octants.every(count => count > 300 && count < 450));
  assert.equal(first.streaks.geometry.attributes.position.count, 480);
});

test('camera-centred sphere covers the viewport from any position or viewing direction', () => {
  const starfield = createStarfield(THREE, 'coverage-test', 3000);
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.05, 500);
  const positions = starfield.points.geometry.attributes.position;
  for (const [position, direction] of [
    [[0, 0, 0], [0, 0, -1]],
    [[900, -400, 800], [1, 0, 0]],
    [[-200, 300, 500], [0, 1, 0]],
    [[10, 20, -900], [0.4, -0.3, 0.8]]
  ]) {
    camera.position.fromArray(position);
    const target = camera.position.clone().add(new THREE.Vector3().fromArray(direction));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    starfield.group.position.copy(camera.position);
    starfield.group.updateMatrixWorld(true);
    const cells = new Array(9).fill(0);
    for (let index = 0; index < positions.count; index += 1) {
      const point = new THREE.Vector3().fromBufferAttribute(positions, index)
        .applyMatrix4(starfield.group.matrixWorld)
        .project(camera);
      if (Math.abs(point.x) >= 1 || Math.abs(point.y) >= 1 || Math.abs(point.z) >= 1) continue;
      const x = Math.floor((point.x + 1) * 1.5);
      const y = Math.floor((point.y + 1) * 1.5);
      cells[y * 3 + x] += 1;
    }
    assert.ok(cells.every(count => count > 0), `Missing background stars in viewport: ${cells}`);
  }
});

test('warm and purple nebula formations are seeded and cover the starfield', () => {
  const first = createStarfield(THREE, 'nebula-test', 100);
  const second = createStarfield(THREE, 'nebula-test', 100);
  const otherSeed = createStarfield(THREE, 'other-nebula', 100);
  const firstCenters = first.nebula.material.uniforms.uCloudCenters.value;
  const secondCenters = second.nebula.material.uniforms.uCloudCenters.value;
  const otherCenters = otherSeed.nebula.material.uniforms.uCloudCenters.value;

  assert.equal(first.nebula.geometry.parameters.radius, 98.5);
  assert.equal(first.nebula.material.side, THREE.BackSide);
  assert.equal(firstCenters.length, 12);
  assert.deepEqual(firstCenters, secondCenters);
  assert.notDeepEqual(firstCenters, otherCenters);
  const octants = new Set(firstCenters.map(center =>
    `${center.x > 0 ? 1 : 0}${center.y > 0 ? 1 : 0}${center.z > 0 ? 1 : 0}`
  ));
  assert.equal(octants.size, 8);
  assert.ok([...first.nebula.material.uniforms.uCloudOpacity.value].every(value => value >= 0.12 && value < 0.18));
  assert.ok(first.nebula.material.uniforms.uCloudColors.value.some(color => color.x > color.z * 3));
  assert.ok(first.nebula.material.uniforms.uCloudColors.value.some(color => color.y > color.z * 2));
  assert.ok(first.nebula.material.uniforms.uCloudColors.value.some(color => color.z > color.x && color.z > color.y));
});
