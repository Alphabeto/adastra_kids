import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getFocusedStarCameraPosition } from '../public/screen/space/star-camera.js';

test('focused-star camera continuously circles its target on an inclined orbit', () => {
  const target = new THREE.Vector3(80, -30, 45);
  const initial = getFocusedStarCameraPosition(target, 10, 0);
  assert.deepEqual(initial.toArray(), [80, -27, 55]);
  const initialOffset = initial.clone().sub(target);
  const radius = initialOffset.length();
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.05, 500);
  const orbitAxis = new THREE.Vector3(0, 10, -3).normalize();
  for (const elapsed of [0, 22.5, 45, 67.5, 90]) {
    const position = getFocusedStarCameraPosition(target, 10, elapsed);
    const offset = position.clone().sub(target);
    assert.ok(Math.abs(offset.length() - radius) < 1e-10);
    assert.ok(Math.abs(offset.dot(orbitAxis)) < 1e-10);
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const projected = target.clone().project(camera);
    assert.ok(Math.abs(projected.x) < 1e-10 && Math.abs(projected.y) < 1e-10);
  }
  const quarter = getFocusedStarCameraPosition(target, 10, 22.5).sub(target);
  const halfway = getFocusedStarCameraPosition(target, 10, 45).sub(target);
  const threeQuarters = getFocusedStarCameraPosition(target, 10, 67.5).sub(target);
  assert.ok(Math.abs(quarter.angleTo(initialOffset) - Math.PI / 2) < 1e-10);
  assert.ok(Math.abs(halfway.angleTo(initialOffset) - Math.PI) < 1e-10);
  assert.ok(quarter.dot(threeQuarters) < -radius * radius + 1e-10);
  assert.ok(Math.abs(halfway.y - initialOffset.y) > 1);
  assert.ok(getFocusedStarCameraPosition(target, 10, 90).distanceTo(initial) < 1e-10);
  assert.deepEqual(target.toArray(), [80, -30, 45]);
});
