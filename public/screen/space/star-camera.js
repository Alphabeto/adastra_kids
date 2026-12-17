import * as THREE from 'three';

const ORBIT_PERIOD = 90;

export function getInclinedOrbitPosition(target, initialOffset, elapsedSeconds) {
  const angle = elapsedSeconds * Math.PI * 2 / ORBIT_PERIOD;
  const orbitAxis = new THREE.Vector3(0, initialOffset.z, -initialOffset.y);
  if (orbitAxis.lengthSq() === 0) orbitAxis.set(0, 1, 0);
  orbitAxis.normalize();
  const offset = initialOffset.clone().applyAxisAngle(orbitAxis, angle);
  return target.clone().add(offset);
}

export function getFocusedStarCameraPosition(target, distance, elapsedSeconds) {
  return getInclinedOrbitPosition(target, new THREE.Vector3(0, 3, distance), elapsedSeconds);
}
