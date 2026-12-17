import * as THREE from 'three';

export function getStarPathPoints(systems, visitedStars, scale) {
  const positions = new Map(systems.map(system => [system.id, system.position]));
  return visitedStars.flatMap(id => {
    const position = positions.get(id);
    return position ? [new THREE.Vector3(position.x * scale, position.y * scale, position.z * scale)] : [];
  });
}

export function getGalaxyOverview(systems, scale, camera, visitedStars = []) {
  const points = systems.map(system => new THREE.Vector3(
    system.position.x * scale, system.position.y * scale, system.position.z * scale
  ));
  const bounds = new THREE.Box3().setFromPoints(points);
  const galaxyCenter = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(1, ...points.map(point => point.distanceTo(galaxyCenter)));
  const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov) / 2;
  const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect);
  const halfFov = Math.min(verticalHalfFov, horizontalHalfFov);
  const galaxyDistance = radius / Math.sin(halfFov) * 1.2;
  const pathPoints = getStarPathPoints(systems, visitedStars, scale);
  if (!pathPoints.length) {
    return { center: galaxyCenter.clone(), galaxyCenter, distance: galaxyDistance, radius };
  }
  const pathCenter = new THREE.Box3().setFromPoints(pathPoints).getCenter(new THREE.Vector3());
  const center = galaxyCenter.clone().lerp(pathCenter, 0.5);
  const pathRadius = Math.max(1, ...pathPoints.map(point => point.distanceTo(center)));
  const orbitAllowance = 2 * center.distanceTo(galaxyCenter) * Math.sin(THREE.MathUtils.degToRad(5));
  const distance = Math.max(galaxyDistance * 0.7, pathRadius / Math.sin(halfFov) * 1.2 + orbitAllowance);
  return { center, galaxyCenter, distance, radius };
}

export function getOverviewCameraPosition(center, galaxyCenter, distance, elapsedSeconds) {
  const angle = THREE.MathUtils.degToRad(10) * Math.sin(elapsedSeconds * Math.PI / 15);
  const offset = center.clone().add(new THREE.Vector3(0, 0, distance)).sub(galaxyCenter);
  return galaxyCenter.clone().add(offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle));
}
