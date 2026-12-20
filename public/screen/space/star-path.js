import * as THREE from 'three';
import { getInclinedOrbitPosition } from './star-camera.js';

const OVERVIEW_HEIGHT_RATIO = 0.3;

export function getStarPathPoints(systems, visitedStars, scale, homeSystemId) {
  const positions = new Map(systems.map(system => [system.id, system.position]));
  const visited = visitedStars.filter(id => positions.has(id));
  if (visited.length && visited[0] !== homeSystemId && positions.has(homeSystemId)) {
    visited.unshift(homeSystemId);
  }
  return visited.flatMap(id => {
    const position = positions.get(id);
    return position ? [new THREE.Vector3(position.x * scale, position.y * scale, position.z * scale)] : [];
  });
}

export function getGalaxyOverview(systems, scale, camera, visitedStars = [], homeSystemId) {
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
  const pathPoints = getStarPathPoints(systems, visitedStars, scale, homeSystemId);
  if (!pathPoints.length) {
    return { center: galaxyCenter.clone(), galaxyCenter, distance: galaxyDistance, radius };
  }
  const pathCenter = new THREE.Box3().setFromPoints(pathPoints).getCenter(new THREE.Vector3());
  const center = galaxyCenter.clone().lerp(pathCenter, 0.5);
  const pathRadius = Math.max(1, ...pathPoints.map(point => point.distanceTo(center)));
  const offset = center.clone().sub(galaxyCenter);
  const requiredRadius = pathRadius / Math.sin(halfFov) * 1.2 + offset.length();
  const direction = new THREE.Vector3(0, OVERVIEW_HEIGHT_RATIO, 1);
  const projection = offset.dot(direction);
  const safeDistance = (Math.sqrt(projection ** 2
    + direction.lengthSq() * (requiredRadius ** 2 - offset.lengthSq())) - projection) / direction.lengthSq();
  const distance = Math.max(galaxyDistance * 0.7, safeDistance);
  return { center, galaxyCenter, distance, radius };
}

export function getOverviewCameraPosition(center, galaxyCenter, distance, elapsedSeconds) {
  const offset = center.clone().add(new THREE.Vector3(0, distance * OVERVIEW_HEIGHT_RATIO, distance)).sub(galaxyCenter);
  return getInclinedOrbitPosition(galaxyCenter, offset, elapsedSeconds);
}
