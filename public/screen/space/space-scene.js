import * as THREE from 'three';
import { createRng } from '/shared/rng.js';
import {
  createPlanet,
  getSystemPlanetRenderData,
  loadPlanetTexture
} from './planet-factory.js';
import { createStarfield } from './starfield.js';
import { createLabels } from './labels.js';
import { createLocationScene } from './location-scene.js';
import { getPixelRatio, getStarCount } from './quality.js';
import { getGalaxyOverview, getOverviewCameraPosition, getStarPathPoints } from './star-path.js';
import { getFocusedStarCameraPosition } from './star-camera.js';

const SYSTEM_SCALE = 0.18;
const STAR_VISUAL_RADIUS = 0.2;
const STAR_CAMERA_DISTANCE = 10;
const SYSTEM_ENTRY_DURATION = 1000;
const SYSTEM_FOCUS_DURATION = 1250;
const LOCATION_CAMERA_HEIGHT = 1.8;
const STAR_SURFACE_TEXTURE = '/screen/space/images/stars/sun_surface.png';
const EMPTY_ARTIFACT_MARKERS = {
  found: { systemIds: [], planetIds: [], locationIds: [] },
  hinted: { planetIds: [], locationIds: [] }
};
const MARKER_COLORS = { default: 0xf6d67e, found: 0x3ddc84, hinted: 0xb8f5c8 };
const EMPTY_EXPLORATION = { locationIds: [], planetIds: [], systemIds: [] };
function loadStarSurfaceTexture(THREE, cache) {
  if (cache.has(STAR_SURFACE_TEXTURE)) return cache.get(STAR_SURFACE_TEXTURE);
  const texture = new THREE.TextureLoader().load(
    STAR_SURFACE_TEXTURE,
    undefined,
    undefined,
    error => console.error('Could not load the star surface texture.', error)
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  cache.set(STAR_SURFACE_TEXTURE, texture);
  return texture;
}

function scaledPosition(position, scale) {
  return new THREE.Vector3(position.x * scale, position.y * scale, position.z * scale);
}

export class SpaceScene {
  constructor(container, canvas, labelsContainer, onStats) {
    this.container = container;
    this.canvas = canvas;
    this.labelsContainer = labelsContainer;
    this.onStats = onStats;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070b20');
    this.scene.fog = new THREE.FogExp2('#070b20', 0.002);
    this.backgroundScene = new THREE.Scene();
    this.backgroundScene.background = new THREE.Color('#070b20');
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.05, 500);
    this.defaultCameraNear = this.camera.near;
    this.camera.position.set(0, 10, 52);
    this.lookTarget = new THREE.Vector3();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(getPixelRatio());
    this.renderer.setSize(container.clientWidth, container.clientHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.ambientLight = new THREE.AmbientLight(0x9cb8e8, 1.15);
    this.scene.add(this.ambientLight);
    this.keyLight = new THREE.PointLight(0xffe6b5, 65, 110);
    this.scene.add(this.keyLight);
    this.starRoot = new THREE.Group();
    this.scene.add(this.starRoot);
    this.starfield = null;
    this.planetRoot = new THREE.Group();
    this.scene.add(this.planetRoot);
    this.locationRoot = new THREE.Group();
    this.scene.add(this.locationRoot);
    this.mode = 'space_nav';
    this.navigationLevel = 'system';
    this.locationMapRotation = null;
    this.systemPlanetGroups = new Map();
    this.locationKey = null;
    this.starObjects = new Map();
    this.planetObjects = new Map();
    this.locationMarkers = new Map();
    this.textureCache = new Map();
    this.geometrySeed = null;
    this.selectedSystemId = null;
    this.selectedPlanetId = null;
    this.selectedLocationId = null;
    this.selectedLocation = null;
    this.landingKey = null;
    this.visitedIds = [];
    this.showStarPath = false;
    this.starPathRoot = null;
    this.starPathKey = null;
    this.overviewCamera = null;
    this.overviewStartedAt = 0;
    this.starFocusStartedAt = 0;
    this.visitedStars = [];
    this.exploration = EMPTY_EXPLORATION;
    this.artifactMarkers = EMPTY_ARTIFACT_MARKERS;
    this.homeSystemRing = null;
    this.travelKey = null;
    this.swooshStartedAt = 0;
    this.swooshDuration = 2500;
    this.swooshTimeout = null;
    this.travelDuration = 2500;
    this.cameraTransition = null;
    this.systemEntryTransition = null;
    this.systemFocus = null;
    this.systemFocusTarget = null;
    this.systemFocusTransition = null;
    this.systemRotationTransition = null;
    this.locationRotationTransition = null;
    this.cameraFocusDuration = 700;
    this.lastStatsAt = performance.now();
    this.frameCount = 0;
    this.stats = { fps: 0, calls: 0, triangles: 0 };
    this.disposed = false;
    this.labels = null;
    this.selectionHalo = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0xf6d67e,
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.selectionHalo.visible = false;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
  }

  update(sceneView) {
    if (sceneView?.name === 'planet_location') {
      this.updateLocation(sceneView.params);
      return;
    }
    const params = sceneView?.name === 'space_nav' ? sceneView.params : null;
    if (!params?.galaxy) return;
    const returningToMap = this.mode !== 'space_nav';
    this.mode = 'space_nav';
    this.scene.background = null;
    this.scene.fog.color.set('#070b20');
    this.scene.fog.density = 0.002;
    this.ambientLight.intensity = 1.15;
    this.keyLight.intensity = 65;
    this.starRoot.visible = true;
    this.locationRoot.visible = false;
    this.labelsContainer.hidden = false;
    const galaxyChanged = this.geometrySeed !== params.galaxy.seed;
    if (galaxyChanged) this.buildGalaxy(params.galaxy);

    const previousLevel = this.navigationLevel;
    const previousStarPath = this.showStarPath;
    const previousSystemId = this.selectedSystemId;
    const previousPlanetId = this.selectedPlanetId;
    const previousLocationId = this.selectedLocationId;
    const systemSelectionChanged = previousSystemId !== params.selectedSystemId;
    const planetSelectionChanged = previousPlanetId !== params.selectedPlanetId;
    const previousTravelKey = this.travelKey;
    this.navigationLevel = params.navigationLevel || 'system';
    this.showStarPath = this.navigationLevel === 'system' && Boolean(params.showStarPath);
    const enteringSystemView = !returningToMap
      && !galaxyChanged
      && previousLevel === 'system'
      && this.navigationLevel === 'planet';
    this.selectedSystemId = params.selectedSystemId;
    this.selectedPlanetId = params.selectedPlanetId;
    this.selectedLocationId = params.selectedLocationId;
    if (this.navigationLevel === 'location'
      && (previousLevel !== 'location' || previousPlanetId !== this.selectedPlanetId)) {
      this.locationMapRotation = this.planetRoot.rotation.y;
    } else if (this.navigationLevel !== 'location') {
      this.locationMapRotation = null;
    }
    this.selectedLocation = params.selectedLocation || null;
    this.visitedIds = params.visitedIds || [];
    this.exploration = params.exploration || EMPTY_EXPLORATION;
    this.artifactMarkers = params.artifactMarkers || EMPTY_ARTIFACT_MARKERS;
    const travelKey = params.travel
      ? `${params.travel.planetId}:${params.travel.locationId}`
      : null;
    this.travelKey = travelKey;
    const travelStarted = Boolean(travelKey && travelKey !== previousTravelKey);
    const selectionChanged = previousSystemId !== this.selectedSystemId
      || previousPlanetId !== this.selectedPlanetId
      || previousLocationId !== this.selectedLocationId;
    if (returningToMap || galaxyChanged || previousLevel !== this.navigationLevel || selectionChanged || travelStarted || previousStarPath !== this.showStarPath) {
      this.updateSelection({
        focusLocation: returningToMap
          || galaxyChanged
          || previousLevel !== this.navigationLevel
          || planetSelectionChanged,
        animateSystemChange: !returningToMap
          && !galaxyChanged
          && previousLevel === 'system'
          && this.navigationLevel === 'system'
          && systemSelectionChanged,
        animatePlanetChange: !returningToMap
          && !galaxyChanged
          && this.navigationLevel === 'planet'
          && !systemSelectionChanged
          && (previousLevel !== 'planet' || planetSelectionChanged),
        enteringSystemView
      });
    }
    const previousStarPathKey = this.starPathKey;
    this.visitedStars = params.visitedStars || [];
    this.updateStarPath(params.galaxy, this.visitedStars);
    this.labels?.setSelection(
      this.navigationLevel,
      this.selectedSystemId,
      this.selectedPlanetId,
      this.selectedLocationId,
      this.showStarPath ? this.visitedStars : null
    );
    if (this.showStarPath && (returningToMap || galaxyChanged || !previousStarPath || previousStarPathKey !== this.starPathKey)) {
      if (!previousStarPath || returningToMap || galaxyChanged) {
        this.overviewStartedAt = performance.now() + this.cameraFocusDuration;
      }
      this.focusGalaxyOverview();
    }
    this.scene.fog.density = this.showStarPath ? 0 : 0.002;
    if (this.homeSystemRing) this.homeSystemRing.visible = this.navigationLevel === 'system';
    if (this.navigationLevel === 'location') {
      this.updateLocationMarkers(this.planetObjects.get(this.selectedPlanetId));
    }

    if (enteringSystemView) this.startHyperspace(SYSTEM_ENTRY_DURATION);
    if (travelStarted) {
      this.startHyperspace(this.travelDuration);
    }
    this.landingKey = null;
  }

  updateLocation(params) {
    if (!params) return;
    this.mode = 'planet_location';
    this.starRoot.visible = false;
    this.planetRoot.visible = false;
    this.selectionHalo.visible = false;
    this.labelsContainer.hidden = true;
    if (this.starPathRoot) this.starPathRoot.visible = false;
    this.locationRoot.visible = true;
    const key = `${params.seed}:${params.type}:${params.interiorType || ''}`;
    if (key !== this.locationKey) {
      this.clearGroup(this.locationRoot);
      const location = createLocationScene(THREE, params);
      this.locationRoot.add(location.group);
      this.locationKey = key;
      this.locationAppearance = { background: location.background, fog: location.fog };
    }
    this.scene.background = new THREE.Color(this.locationAppearance.background);
    this.scene.fog.color.set(this.locationAppearance.fog);
    this.scene.fog.density = params.type === 'interior' ? 0.012 : 0.006;
    this.ambientLight.intensity = params.type === 'interior' ? 1.8 : 1.25;
    this.keyLight.intensity = params.type === 'interior' ? 32 : 48;
    this.keyLight.position.set(-12, 16, 9);
    if (params.landingKey && params.landingKey !== this.landingKey) {
      this.startHyperspace(this.travelDuration);
    }
    this.landingKey = params.landingKey || null;
    this.travelKey = null;
    this.cameraTransition = null;
    this.systemFocus = null;
    this.systemFocusTarget = null;
    this.systemFocusTransition = null;
    this.systemEntryTransition = null;
    this.systemRotationTransition = null;
    this.camera.position.set(0, params.type === 'interior' ? 6.4 : 7, params.type === 'interior' ? 17 : 18);
    this.lookTarget.set(0, params.type === 'interior' ? 2.5 : 1.4, params.type === 'interior' ? -5 : -8);
    this.camera.lookAt(this.lookTarget);
  }

  buildGalaxy(galaxy) {
    this.lastGalaxy = galaxy;
    this.clearGroup(this.starRoot);
    this.clearGroup(this.backgroundScene);
    this.clearGroup(this.planetRoot);
    this.clearGroup(this.locationRoot);
    this.starObjects.clear();
    this.planetObjects.clear();
    this.systemPlanetGroups.clear();
    this.locationMarkers.clear();
    this.labels?.dispose();
    this.homeSystemRing = null;
    this.geometrySeed = galaxy.seed;
    this.locationKey = null;
    this.locationMarkerKey = null;
    this.starPathKey = null;
    this.starPathRoot = new THREE.Group();
    this.starRoot.add(this.starPathRoot);

    this.starfield = createStarfield(THREE, galaxy.seed, getStarCount());
    this.backgroundScene.add(this.starfield.group);
    const starRandom = createRng(`${galaxy.seed}:twinkle`);
    this.starfield.points.userData.twinkleSpeed = 0.15 + starRandom() * 0.2;

    for (const system of galaxy.systems) {
      const systemPosition = scaledPosition(system.position, SYSTEM_SCALE);
      const star = new THREE.Mesh(
        new THREE.SphereGeometry(STAR_VISUAL_RADIUS, 64, 48),
        new THREE.MeshBasicMaterial({
          map: loadStarSurfaceTexture(THREE, this.textureCache),
          color: system.starColor,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false
        })
      );
      star.position.copy(systemPosition);
      star.userData.systemId = system.id;
      this.starRoot.add(star);
      this.starObjects.set(system.id, star);
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(STAR_VISUAL_RADIUS * 1.8, 16, 12),
        new THREE.MeshBasicMaterial({
          color: system.starColor,
          side: THREE.BackSide,
          transparent: true,
          opacity: 0.2
        })
      );
      star.add(glow);

      const systemGroup = new THREE.Group();
      systemGroup.position.copy(systemPosition);
      this.planetRoot.add(systemGroup);
      this.systemPlanetGroups.set(system.id, systemGroup);
      const planets = getSystemPlanetRenderData(
        system.planets,
        STAR_VISUAL_RADIUS * 1.8
      );
      for (const planet of planets) {
        const renderData = {
          ...planet,
          rotation: (planet.id % 17) * 0.21
        };
        const object = createPlanet(THREE, renderData, this.textureCache);
        systemGroup.add(object);
        this.planetObjects.set(planet.id, object);
      }
    }
    const home = this.starObjects.get(galaxy.homeSystemId);
    if (home) {
      this.keyLight.position.copy(home.position);
      this.homeSystemRing = new THREE.Mesh(
        new THREE.RingGeometry(STAR_VISUAL_RADIUS * 2.15, STAR_VISUAL_RADIUS * 2.28, 64),
        new THREE.MeshBasicMaterial({
          color: 0xffb52e,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
          depthWrite: false
        })
      );
      this.homeSystemRing.renderOrder = 5;
      home.add(this.homeSystemRing);
    }
    this.labels = createLabels(this.labelsContainer, galaxy);
  }

  updateStarPath(galaxy, visitedStars) {
    if (!this.starPathRoot) return;
    this.starPathRoot.visible = this.showStarPath;
    if (!this.showStarPath) return;
    const key = JSON.stringify(visitedStars);
    if (key === this.starPathKey) return;
    this.clearGroup(this.starPathRoot);
    this.starPathKey = key;
    const points = getStarPathPoints(galaxy.systems, visitedStars, SYSTEM_SCALE);
    if (!points.length) return;
    if (points.length > 1) {
      this.starPathRoot.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xf6d67e, depthTest: false, transparent: true, opacity: 0.9 })
      ));
    }
    this.starPathRoot.add(new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.PointsMaterial({ color: 0xffd77f, size: 9, sizeAttenuation: false, depthTest: false })
    ));
  }

  focusGalaxyOverview() {
    const { center, galaxyCenter, distance, radius } = getGalaxyOverview(
      this.lastGalaxy.systems, SYSTEM_SCALE, this.camera, this.visitedStars
    );
    this.starRoot.updateMatrixWorld(true);
    center.applyMatrix4(this.starRoot.matrixWorld);
    galaxyCenter.applyMatrix4(this.starRoot.matrixWorld);
    this.overviewCamera = { center, galaxyCenter, distance };
    this.camera.far = Math.max(500, distance + radius * 2 + center.distanceTo(galaxyCenter));
    this.camera.updateProjectionMatrix();
    const now = performance.now();
    const elapsed = Math.max(0, (now - this.overviewStartedAt) / 1000);
    this.overviewStartedAt = now + this.cameraFocusDuration - elapsed * 1000;
    this.beginCameraTransition(
      getOverviewCameraPosition(center, galaxyCenter, distance, elapsed), center, this.cameraFocusDuration
    );
  }

  startHyperspace(duration) {
    if (this.swooshTimeout !== null) window.clearTimeout(this.swooshTimeout);
    this.swooshStartedAt = performance.now();
    this.swooshDuration = duration;
    this.container.style.setProperty('--hyperspace-duration', `${duration}ms`);
    this.container.classList.remove('hyperspace');
    void this.container.offsetWidth;
    this.container.classList.add('hyperspace');
    this.swooshTimeout = window.setTimeout(() => {
      this.container?.classList.remove('hyperspace');
      this.container?.style.removeProperty('--hyperspace-duration');
      this.swooshTimeout = null;
      this.swooshStartedAt = 0;
    }, duration);
  }

  updateSelection({
    focusLocation = false,
    animateSystemChange = false,
    animatePlanetChange = false,
    enteringSystemView = false
  } = {}) {
    const selectedSystem = this.starObjects.get(this.selectedSystemId);
    const selected = this.planetObjects.get(this.selectedPlanetId);
    if (this.navigationLevel !== 'location') this.locationRotationTransition = null;
    if (this.navigationLevel !== 'planet') {
      this.systemRotationTransition = null;
      this.systemFocus = null;
      this.systemFocusTransition = null;
      this.systemEntryTransition = null;
    }
    if (this.navigationLevel !== 'location'
      && this.navigationLevel !== 'planet'
      && this.camera.near !== this.defaultCameraNear) {
      this.camera.near = this.defaultCameraNear;
      this.camera.updateProjectionMatrix();
    }
    this.planetRoot.visible = this.navigationLevel !== 'system';
    for (const group of this.systemPlanetGroups.values()) group.visible = false;
    if (this.navigationLevel !== 'system') {
      const visibleSystemGroup = selected?.parent || this.systemPlanetGroups.get(this.selectedSystemId);
      if (visibleSystemGroup) visibleSystemGroup.visible = true;
    }
    const focusedObject = this.navigationLevel === 'system' ? selectedSystem : selected;
    this.updateLocationMarkers(this.navigationLevel === 'location' ? selected : null);
    const showSelectionHalo = Boolean(selected) && this.navigationLevel === 'planet';
    this.selectionHalo.visible = showSelectionHalo;
    if (showSelectionHalo) {
      if (this.selectionHalo.parent !== selected) selected.add(this.selectionHalo);
      this.selectionHalo.position.set(0, 0, 0);
      this.selectionHalo.scale.setScalar(selected.geometry.parameters.radius * 1.18);
    } else {
      this.selectionHalo.removeFromParent();
    }
    if (this.navigationLevel === 'planet' && selectedSystem && enteringSystemView && selected) {
      const starPosition = selectedSystem.getWorldPosition(new THREE.Vector3());
      const fromPosition = this.camera.position.clone();
      const offset = fromPosition.clone().sub(starPosition);
      const fromDistance = offset.length();
      const direction = fromDistance > 0
        ? offset.normalize()
        : new THREE.Vector3(0, 0, 1);
      this.camera.lookAt(starPosition);
      this.camera.near = Math.min(this.defaultCameraNear, selected.geometry.parameters.radius * 0.1);
      this.camera.updateProjectionMatrix();
      this.cameraTransition = null;
      this.systemFocus = null;
      this.systemFocusTransition = null;
      this.systemFocusTarget = starPosition.clone();
      this.systemEntryTransition = {
        star: selectedSystem,
        planet: selected,
        direction,
        fromDistance,
        toDistance: STAR_CAMERA_DISTANCE,
        startedAt: performance.now(),
        duration: SYSTEM_ENTRY_DURATION
      };
    } else if (this.navigationLevel === 'planet' && selectedSystem && selected) {
      this.beginSystemPlanetFocus(selectedSystem, selected, animatePlanetChange);
    }
    if (selected) {
      const radius = selected.geometry.parameters.radius;
      const planetPosition = selected.getWorldPosition(new THREE.Vector3());
      if (this.navigationLevel === 'location') {
        const cameraDistance = radius * (1 + LOCATION_CAMERA_HEIGHT);
        const cameraPosition = planetPosition.clone().add(new THREE.Vector3(0, 0, cameraDistance));
        const location = selected.userData.locations.find(entry => entry.id === this.selectedLocationId);
        if (location) {
          const cameraWorldDirection = focusLocation
            ? cameraPosition.clone().sub(planetPosition).normalize()
            : this.camera.position.clone().sub(planetPosition).normalize();
          const parentRotation = selected.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
          const cameraDirection = cameraWorldDirection.applyQuaternion(parentRotation);
          const localSurface = new THREE.Vector3(
            location.position.x,
            location.position.y,
            location.position.z
          ).normalize();
          const targetRotation = new THREE.Quaternion().setFromUnitVectors(localSurface, cameraDirection);
          this.locationRotationTransition = {
            planet: selected,
            from: selected.quaternion.clone(),
            to: targetRotation,
            startedAt: performance.now(),
            duration: SYSTEM_FOCUS_DURATION
          };
        } else {
          this.locationRotationTransition = null;
        }
        if (focusLocation) {
          this.camera.near = Math.min(this.defaultCameraNear, radius * 0.1);
          this.camera.updateProjectionMatrix();
          this.beginCameraTransition(cameraPosition, planetPosition, this.cameraFocusDuration);
        }
      } else if (this.navigationLevel === 'system' && selectedSystem) {
        const target = selectedSystem.getWorldPosition(new THREE.Vector3());
        const position = getFocusedStarCameraPosition(target, STAR_CAMERA_DISTANCE, 0);
        this.starFocusStartedAt = performance.now() + this.cameraFocusDuration;
        this.beginCameraTransition(
          position,
          target,
          this.cameraFocusDuration,
          animateSystemChange ? 3 : 0
        );
      }
    } else if (focusedObject) {
      const target = focusedObject.getWorldPosition(new THREE.Vector3());
      const position = getFocusedStarCameraPosition(target, STAR_CAMERA_DISTANCE, 0);
      this.starFocusStartedAt = performance.now() + this.cameraFocusDuration;
      this.beginCameraTransition(position, target, this.cameraFocusDuration);
    }
  }

  beginSystemPlanetFocus(star, planet, animateRotation = true) {
    const systemGroup = planet.parent;
    if (!systemGroup) return;

    const orbitDistance = planet.position.length();
    const radius = planet.geometry.parameters.radius;
    const lateralOffset = orbitDistance * 0.25;
    const targetDirection = new THREE.Vector3(
      lateralOffset,
      0,
      Math.sqrt(Math.max(0, orbitDistance ** 2 - lateralOffset ** 2))
    ).normalize();
    if (animateRotation) {
      const currentDirection = planet.position
        .clone()
        .applyQuaternion(systemGroup.quaternion)
        .normalize();
      const rotationDelta = new THREE.Quaternion()
        .setFromUnitVectors(currentDirection, targetDirection);
      this.systemRotationTransition = {
        group: systemGroup,
        from: systemGroup.quaternion.clone(),
        to: rotationDelta.multiply(systemGroup.quaternion.clone()).normalize(),
        startedAt: performance.now(),
        duration: SYSTEM_FOCUS_DURATION
      };
    }

    const fromTarget = this.systemFocusTarget?.clone()
      || star.getWorldPosition(new THREE.Vector3());
    this.camera.near = Math.min(this.defaultCameraNear, radius * 0.1);
    this.camera.updateProjectionMatrix();
    this.systemFocus = { planet, distance: radius * 8 };
    this.cameraTransition = null;
    this.systemFocusTransition = {
      fromPosition: this.camera.position.clone(),
      fromTarget,
      planet,
      distance: radius * 8,
      startedAt: performance.now(),
      duration: SYSTEM_FOCUS_DURATION
    };
  }

  markerState(locationId) {
    if (this.exploration.locationIds.includes(locationId)) return 'visited';
    if (this.artifactMarkers.found.locationIds.includes(locationId)) return 'found';
    if (this.artifactMarkers.hinted.locationIds.includes(locationId)) return 'hinted';
    return 'default';
  }

  updateLocationMarkers(planet) {
    const key = planet
      ? `${planet.userData.planetId}:${this.selectedLocationId || ''}:${planet.userData.locations.map(location => `${location.id}${this.markerState(location.id)[0]}`).join(',')}`
      : null;
    if (key === this.locationMarkerKey) return;
    for (const marker of this.locationMarkers.values()) {
      marker.parent?.remove(marker);
      marker.traverse(child => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
    }
    this.locationMarkers.clear();
    this.locationMarkerKey = key;
    if (!planet) return;

    const radius = planet.geometry.parameters.radius;
    for (const location of planet.userData.locations) {
      const surface = new THREE.Vector3(
        location.position.x,
        location.position.y,
        location.position.z
      ).normalize();
      const selected = location.id === this.selectedLocationId;
      const marker = new THREE.Group();
      const orbiting = location.type === 'Orbit';
      marker.position.copy(surface).multiplyScalar(radius * (orbiting ? 1.25 : 1.025));
      marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), surface);
      const size = radius * 0.035;
      const markerColor = this.markerState(location.id) === 'visited'
        ? 0x9ca3af
        : MARKER_COLORS[this.markerState(location.id)];
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(size * 0.72, size * 0.09, 6, 24),
        new THREE.MeshBasicMaterial({
          color: markerColor,
          transparent: true,
          opacity: selected ? 1 : 0.72,
          depthTest: false,
          depthWrite: false
        })
      );
      ring.renderOrder = 5;
      marker.add(ring);
      const crosshairGeometry = new THREE.BufferGeometry();
      crosshairGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -size * 0.55, 0, 0, -size * 0.12, 0, 0,
        size * 0.12, 0, 0, size * 0.55, 0, 0,
        0, -size * 0.55, 0, 0, -size * 0.12, 0,
        0, size * 0.12, 0, 0, size * 0.55, 0
      ], 3));
      const crosshairs = new THREE.LineSegments(
        crosshairGeometry,
        new THREE.LineBasicMaterial({
          color: markerColor,
          transparent: true,
          opacity: selected ? 1 : 0.72,
          depthTest: false,
          depthWrite: false
        })
      );
      crosshairs.renderOrder = 5;
      marker.add(crosshairs);
      planet.add(marker);
      this.locationMarkers.set(location.id, marker);
    }
  }

  beginCameraTransition(position, target, duration, arcMagnitude = 0) {
    const fromPosition = this.camera.position.clone();
    const fromQuaternion = this.camera.quaternion.clone();
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    const toQuaternion = this.camera.quaternion.clone();
    this.camera.position.copy(fromPosition);
    this.camera.quaternion.copy(fromQuaternion);
    this.cameraTransition = {
      fromPosition,
      toPosition: position.clone(),
      fromQuaternion,
      toQuaternion,
      startedAt: performance.now(),
      duration,
      arc: arcMagnitude
        ? new THREE.Vector3(
          -(position.z - fromPosition.z),
          0,
          position.x - fromPosition.x
        ).normalize().multiplyScalar(arcMagnitude)
        : null
    };
  }

  render(now) {
    if (this.disposed) return;
    const elapsed = now * 0.001;
    if (this.mode === 'space_nav') {
      const mapRotation = this.showStarPath
        ? this.starRoot.rotation.y
        : Math.sin(elapsed * 0.025) * 0.02;
      this.starRoot.rotation.y = mapRotation;
      this.planetRoot.rotation.y = this.navigationLevel === 'location'
        ? this.locationMapRotation ?? this.planetRoot.rotation.y
        : mapRotation;
      if (this.navigationLevel === 'planet') {
        const selectedSystemGroup = this.systemPlanetGroups.get(this.selectedSystemId);
        for (const planet of selectedSystemGroup?.children || []) {
          planet.rotation.y = planet.userData.baseRotation + elapsed * 0.04;
        }
      }
      if (this.locationRotationTransition) {
        const transition = this.locationRotationTransition;
        const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
        const eased = progress * progress * (3 - 2 * progress);
        transition.planet.quaternion.slerpQuaternions(transition.from, transition.to, eased);
        if (progress === 1) this.locationRotationTransition = null;
      }
      if (this.systemRotationTransition) {
        const transition = this.systemRotationTransition;
        const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
        const eased = 0.5 - Math.cos(Math.PI * progress) * 0.5;
        transition.group.quaternion.slerpQuaternions(transition.from, transition.to, eased);
        if (progress === 1) this.systemRotationTransition = null;
      }
    }
    if (
      this.mode === 'space_nav'
      && this.navigationLevel === 'planet'
      && this.systemEntryTransition
    ) {
      const transition = this.systemEntryTransition;
      const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
      const eased = 0.5 - Math.cos(Math.PI * progress) * 0.5;
      const starPosition = transition.star.getWorldPosition(new THREE.Vector3());
      const distance = THREE.MathUtils.lerp(transition.fromDistance, transition.toDistance, eased);
      this.camera.position.copy(starPosition).addScaledVector(transition.direction, distance);
      this.camera.lookAt(starPosition);
      if (progress === 1) {
        this.systemEntryTransition = null;
        this.beginSystemPlanetFocus(transition.star, transition.planet);
      }
    }
    if (this.mode === 'space_nav' && this.cameraTransition) {
      const transition = this.cameraTransition;
      const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
      const eased = progress * progress * (3 - 2 * progress);
      this.camera.position.lerpVectors(transition.fromPosition, transition.toPosition, eased);
      if (transition.arc) {
        this.camera.position.addScaledVector(transition.arc, Math.sin(Math.PI * eased));
      }
      this.camera.quaternion.slerpQuaternions(
        transition.fromQuaternion,
        transition.toQuaternion,
        eased
      );
      if (progress === 1) this.cameraTransition = null;
    } else if (
      this.mode === 'space_nav'
      && this.navigationLevel === 'planet'
      && this.systemFocusTransition
    ) {
      const transition = this.systemFocusTransition;
      const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
      const eased = 0.5 - Math.cos(Math.PI * progress) * 0.5;
      const planetPosition = transition.planet.getWorldPosition(new THREE.Vector3());
      const focusTarget = new THREE.Vector3().lerpVectors(
        transition.fromTarget,
        planetPosition,
        eased
      );
      const targetPosition = planetPosition.clone().add(
        new THREE.Vector3(0, 0, transition.distance)
      );
      this.camera.position.lerpVectors(transition.fromPosition, targetPosition, eased);
      this.camera.lookAt(focusTarget);
      this.systemFocusTarget = focusTarget.clone();
      if (progress === 1) this.systemFocusTransition = null;
    } else if (this.mode === 'space_nav' && this.navigationLevel === 'planet' && this.systemFocus) {
      const planetPosition = this.systemFocus.planet.getWorldPosition(new THREE.Vector3());
      this.camera.position.copy(planetPosition).add(
        new THREE.Vector3(0, 0, this.systemFocus.distance)
      );
      this.camera.lookAt(planetPosition);
      this.systemFocusTarget = planetPosition.clone();
    } else if (this.mode === 'space_nav' && this.navigationLevel === 'system' && this.showStarPath && this.overviewCamera) {
      const { center, galaxyCenter, distance } = this.overviewCamera;
      const orbitElapsed = Math.max(0, (now - this.overviewStartedAt) / 1000);
      this.camera.position.copy(getOverviewCameraPosition(center, galaxyCenter, distance, orbitElapsed));
      this.camera.lookAt(center);
    } else if (this.mode === 'space_nav' && this.navigationLevel === 'system' && !this.showStarPath) {
      const star = this.starObjects.get(this.selectedSystemId);
      if (star) {
        const target = star.getWorldPosition(new THREE.Vector3());
        const orbitElapsed = Math.max(0, (now - this.starFocusStartedAt) / 1000);
        this.camera.position.copy(getFocusedStarCameraPosition(target, STAR_CAMERA_DISTANCE, orbitElapsed));
        this.camera.lookAt(target);
      }
    }
    const swooshProgress = this.swooshStartedAt
      ? Math.min(1, (now - this.swooshStartedAt) / this.swooshDuration)
      : 1;
    const jumping = swooshProgress < 1;
    if (this.starfield && this.mode === 'space_nav') {
      this.starfield.group.position.copy(this.camera.position);
      this.starfield.points.material.uniforms.uTime.value =
        elapsed * this.starfield.points.userData.twinkleSpeed + this.starfield.points.userData.twinkleOffset;
      this.starfield.streaks.material.opacity = jumping ? Math.sin(swooshProgress * Math.PI) * 0.9 : 0;
    }
    if (this.homeSystemRing) this.homeSystemRing.quaternion.copy(this.camera.quaternion);
    if (this.mode === 'space_nav') {
      this.renderer.render(this.backgroundScene, this.camera);
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.camera);
      this.renderer.autoClear = true;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.mode === 'space_nav') {
      this.labels?.update(
        this.camera,
        this.starObjects,
        this.planetObjects,
        this.locationMarkers,
        this.visitedIds,
        this.artifactMarkers,
        this.exploration,
        this.container.clientWidth,
        this.container.clientHeight
      );
    }
    this.frameCount += 1;
    if (now - this.lastStatsAt >= 1000) {
      this.stats = {
        fps: Math.round(this.frameCount * 1000 / (now - this.lastStatsAt)),
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles
      };
      this.onStats?.(this.stats);
      this.frameCount = 0;
      this.lastStatsAt = now;
    }
  }

  resize() {
    if (!this.container.clientWidth || !this.container.clientHeight) return;
    this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
    this.camera.updateProjectionMatrix();
    if (this.mode === 'space_nav' && this.showStarPath && this.lastGalaxy) this.focusGalaxyOverview();
    this.renderer.setPixelRatio(getPixelRatio());
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight, false);
  }

  setQuality() {
    if (!this.lastGalaxy || !this.starfield) return;
    this.backgroundScene.remove(this.starfield.group);
    this.starfield.group.traverse(child => {
      child.geometry?.dispose();
      child.material?.dispose();
    });
    this.starfield = createStarfield(THREE, this.lastGalaxy.seed, getStarCount());
    this.backgroundScene.add(this.starfield.group);
    const random = createRng(`${this.lastGalaxy.seed}:twinkle`);
    this.starfield.points.userData.twinkleSpeed = 0.15 + random() * 0.2;
    this.resize();
  }

  clearGroup(group) {
    while (group.children.length) {
      const object = group.children[0];
      group.remove(object);
      object.traverse?.(child => {
        child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material?.dispose();
      });
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.swooshTimeout !== null) window.clearTimeout(this.swooshTimeout);
    this.resizeObserver.disconnect();
    this.labels?.dispose();
    this.clearGroup(this.starRoot);
    this.clearGroup(this.backgroundScene);
    this.clearGroup(this.planetRoot);
    this.clearGroup(this.locationRoot);
    for (const texture of this.textureCache.values()) texture.dispose();
    this.textureCache.clear();
    this.selectionHalo.geometry.dispose();
    this.selectionHalo.material.dispose();
    this.renderer.dispose();
  }
}
