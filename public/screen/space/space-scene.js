import * as THREE from 'three';
import { createRng } from '/shared/rng.js';
import { createPlanet, loadPlanetTexture } from './planet-factory.js';
import { createStarfield } from './starfield.js';
import { createLabels } from './labels.js';
import { createLocationScene } from './location-scene.js';
import { getPixelRatio, getStarCount } from './quality.js';

const SYSTEM_SCALE = 0.18;
const BODY_POSITION_SCALE = 0.075;
const BODY_RADIUS_SCALE = 0.000022;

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
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.05, 500);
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
    this.travelKey = null;
    this.swooshStartedAt = 0;
    this.swooshDuration = 2500;
    this.travelDuration = 2500;
    this.cameraTransition = null;
    this.cameraFocusDuration = 700;
    this.lastStatsAt = performance.now();
    this.frameCount = 0;
    this.stats = { fps: 0, calls: 0, triangles: 0 };
    this.disposed = false;
    this.labels = null;
    this.marker = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.045, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xffec8b })
    );
    this.marker.rotation.x = Math.PI / 2;
    this.marker.visible = false;
    this.scene.add(this.marker);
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
    this.scene.background.set('#070b20');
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
    const previousSystemId = this.selectedSystemId;
    const previousPlanetId = this.selectedPlanetId;
    const previousLocationId = this.selectedLocationId;
    const previousTravelKey = this.travelKey;
    this.navigationLevel = params.navigationLevel || 'system';
    this.selectedSystemId = params.selectedSystemId;
    this.selectedPlanetId = params.selectedPlanetId;
    this.selectedLocationId = params.selectedLocationId;
    this.selectedLocation = params.selectedLocation || null;
    this.visitedIds = params.visitedIds || [];
    const travelKey = params.travel
      ? `${params.travel.planetId}:${params.travel.locationId}`
      : null;
    this.travelKey = travelKey;
    const travelStarted = Boolean(travelKey && travelKey !== previousTravelKey);
    const selectionChanged = previousSystemId !== this.selectedSystemId
      || previousPlanetId !== this.selectedPlanetId
      || previousLocationId !== this.selectedLocationId;
    if (returningToMap || galaxyChanged || previousLevel !== this.navigationLevel || selectionChanged || travelStarted) {
      this.updateSelection();
    }

    if (travelStarted) {
      this.swooshStartedAt = performance.now();
      this.container.classList.remove('hyperspace');
      void this.container.offsetWidth;
      this.container.classList.add('hyperspace');
      window.setTimeout(() => this.container?.classList.remove('hyperspace'), this.swooshDuration);
    }
    this.landingKey = null;
  }

  updateLocation(params) {
    if (!params) return;
    this.mode = 'planet_location';
    this.starRoot.visible = false;
    this.planetRoot.visible = false;
    this.marker.visible = false;
    this.labelsContainer.hidden = true;
    this.locationRoot.visible = true;
    const key = `${params.seed}:${params.type}:${params.interiorType || ''}`;
    if (key !== this.locationKey) {
      this.clearGroup(this.locationRoot);
      const location = createLocationScene(THREE, params);
      this.locationRoot.add(location.group);
      this.locationKey = key;
      this.scene.background.set(location.background);
      this.scene.fog.color.set(location.fog);
      this.scene.fog.density = params.type === 'interior' ? 0.012 : 0.006;
      this.ambientLight.intensity = params.type === 'interior' ? 1.8 : 1.25;
      this.keyLight.intensity = params.type === 'interior' ? 32 : 48;
      this.keyLight.position.set(-12, 16, 9);
    }
    if (params.landingKey && params.landingKey !== this.landingKey) {
      this.container.classList.add('hyperspace');
      window.setTimeout(() => this.container.classList.remove('hyperspace'), this.travelDuration);
    }
    this.landingKey = params.landingKey || null;
    this.travelKey = null;
    this.cameraTransition = null;
    this.camera.position.set(0, params.type === 'interior' ? 6.4 : 7, params.type === 'interior' ? 17 : 18);
    this.lookTarget.set(0, params.type === 'interior' ? 2.5 : 1.4, params.type === 'interior' ? -5 : -8);
    this.camera.lookAt(this.lookTarget);
  }

  buildGalaxy(galaxy) {
    this.lastGalaxy = galaxy;
    this.clearGroup(this.starRoot);
    this.clearGroup(this.planetRoot);
    this.clearGroup(this.locationRoot);
    this.starObjects.clear();
    this.planetObjects.clear();
    this.systemPlanetGroups.clear();
    this.locationMarkers.clear();
    this.labels?.dispose();
    this.geometrySeed = galaxy.seed;
    this.locationMarkerKey = null;

    this.starfield = createStarfield(THREE, galaxy.seed, getStarCount());
    this.starRoot.add(this.starfield.group);
    const starRandom = createRng(`${galaxy.seed}:twinkle`);
    this.starfield.points.userData.twinkleSpeed = 0.15 + starRandom() * 0.2;

    for (const system of galaxy.systems) {
      const systemPosition = scaledPosition(system.position, SYSTEM_SCALE);
      const starRadius = 0.12 + system.starRadius * 0.075;
      const star = new THREE.Mesh(
        new THREE.SphereGeometry(starRadius, 24, 18),
        new THREE.MeshBasicMaterial({ color: system.starColor })
      );
      star.position.copy(systemPosition);
      star.userData.systemId = system.id;
      this.starRoot.add(star);
      this.starObjects.set(system.id, star);
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(starRadius * 1.8, 16, 12),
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
      for (const planet of system.planets) {
        const visualRadius = Math.max(0.055, planet.radius * BODY_RADIUS_SCALE);
        const renderData = {
          ...planet,
          visualRadius,
          renderPosition: {
            x: planet.position.x * BODY_POSITION_SCALE,
            y: planet.position.y * BODY_POSITION_SCALE,
            z: planet.position.z * BODY_POSITION_SCALE
          },
          rotation: (planet.id % 17) * 0.21
        };
        const object = createPlanet(THREE, renderData, this.textureCache);
        systemGroup.add(object);
        this.planetObjects.set(planet.id, object);
      }
    }
    const home = this.starObjects.get(galaxy.homeSystemId);
    if (home) this.keyLight.position.copy(home.position);
    this.labels = createLabels(this.labelsContainer, galaxy);
  }

  updateSelection() {
    const selectedSystem = this.starObjects.get(this.selectedSystemId);
    const selected = this.planetObjects.get(this.selectedPlanetId);
    this.planetRoot.visible = this.navigationLevel !== 'system';
    for (const [systemId, group] of this.systemPlanetGroups) {
      group.visible = this.navigationLevel !== 'system' && systemId === this.selectedSystemId;
    }
    const focusedObject = this.navigationLevel === 'system' ? selectedSystem : selected;
    this.updateLocationMarkers(this.navigationLevel === 'location' ? selected : null);
    const focusedMarker = this.locationMarkers.get(this.selectedLocationId);
    this.marker.visible = Boolean(selected) && this.navigationLevel !== 'system';
    if (selected) {
      const radius = selected.geometry.parameters.radius;
      const planetPosition = selected.getWorldPosition(new THREE.Vector3());
      this.marker.position.copy(planetPosition);
      this.marker.scale.setScalar(radius / 1.2);
      if (this.navigationLevel === 'location' && focusedMarker) {
        const markerPosition = focusedMarker.getWorldPosition(new THREE.Vector3());
        const surfaceDirection = markerPosition.clone().sub(planetPosition).normalize();
        const cameraPosition = markerPosition.clone().addScaledVector(surfaceDirection, radius * 2.8);
        this.beginCameraTransition(cameraPosition, markerPosition, this.cameraFocusDuration);
      } else if (this.navigationLevel === 'planet') {
        const position = planetPosition.clone().add(new THREE.Vector3(0, radius * 0.45, radius * 6.2));
        this.beginCameraTransition(position, planetPosition, this.cameraFocusDuration);
      } else if (this.navigationLevel === 'system' && selectedSystem) {
        const position = selectedSystem.position.clone().add(new THREE.Vector3(0, 4.5, 30));
        this.beginCameraTransition(position, selectedSystem.position, this.cameraFocusDuration);
      }
    } else if (focusedObject) {
      const position = focusedObject.position.clone().add(new THREE.Vector3(0, 4.5, 30));
      this.beginCameraTransition(position, focusedObject.position, this.cameraFocusDuration);
    }
    this.labels?.setSelection(
      this.navigationLevel,
      this.selectedSystemId,
      this.selectedPlanetId,
      this.selectedLocationId
    );
  }

  updateLocationMarkers(planet) {
    const key = planet
      ? `${planet.userData.planetId}:${this.selectedLocationId || ''}:${planet.userData.locations.map(location => location.id).join(',')}`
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
      marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), surface);
      const size = radius * (selected ? 0.14 : 0.09);
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(size, 0),
        new THREE.MeshBasicMaterial({
          color: location.color,
          depthTest: false,
          depthWrite: false
        })
      );
      diamond.position.y = size * 0.65;
      diamond.renderOrder = 5;
      marker.add(diamond);
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(size * 1.2, size * (selected ? 2.1 : 1.7), 24),
        new THREE.MeshBasicMaterial({
          color: location.color,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
          transparent: true,
          opacity: selected ? 0.95 : 0.55
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.renderOrder = 5;
      marker.add(halo);
      planet.add(marker);
      this.locationMarkers.set(location.id, marker);
    }
  }

  beginCameraTransition(position, target, duration) {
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
      duration
    };
  }

  render(now) {
    if (this.disposed) return;
    const elapsed = now * 0.001;
    if (this.mode === 'space_nav') {
      if (this.navigationLevel !== 'system') {
        const selectedSystemGroup = this.systemPlanetGroups.get(this.selectedSystemId);
        for (const planet of selectedSystemGroup?.children || []) {
          planet.rotation.y = planet.userData.baseRotation + elapsed * 0.04;
        }
      }
      this.marker.rotation.z += 0.004;
      for (const [locationId, locationMarker] of this.locationMarkers) {
        if (locationId === this.selectedLocationId) locationMarker.children[0].rotation.y += 0.018;
      }
    }
    if (this.mode === 'space_nav' && this.cameraTransition) {
      const transition = this.cameraTransition;
      const progress = Math.min(1, (now - transition.startedAt) / transition.duration);
      const eased = progress * progress * (3 - 2 * progress);
      this.camera.position.lerpVectors(transition.fromPosition, transition.toPosition, eased);
      this.camera.quaternion.slerpQuaternions(
        transition.fromQuaternion,
        transition.toQuaternion,
        eased
      );
      if (progress === 1) this.cameraTransition = null;
    } else if (this.mode === 'space_nav' && this.navigationLevel === 'system') {
      const home = this.starObjects.get(this.selectedSystemId);
      if (home) {
        this.camera.position.x = home.position.x + Math.sin(elapsed * 0.035) * 1.2;
        this.camera.lookAt(home.position);
      }
    }
    if (this.mode === 'space_nav') {
      const mapRotation = Math.sin(elapsed * 0.025) * 0.02;
      this.starRoot.rotation.y = mapRotation;
      this.planetRoot.rotation.y = mapRotation;
    }
    const swooshProgress = this.swooshStartedAt
      ? Math.min(1, (now - this.swooshStartedAt) / this.swooshDuration)
      : 1;
    const jumping = swooshProgress < 1;
    this.starRoot.scale.z = jumping && this.mode === 'space_nav' ? 1 + Math.sin(swooshProgress * Math.PI) * 5 : 1;
    if (this.starfield && this.mode === 'space_nav') {
      this.starfield.points.material.uniforms.uTime.value =
        elapsed * this.starfield.points.userData.twinkleSpeed + this.starfield.points.userData.twinkleOffset;
      this.starfield.streaks.material.opacity = jumping ? Math.sin(swooshProgress * Math.PI) * 0.9 : 0;
    }
    this.renderer.render(this.scene, this.camera);
    if (this.mode === 'space_nav') {
      this.labels?.update(
        this.camera,
        this.starObjects,
        this.planetObjects,
        this.locationMarkers,
        this.visitedIds,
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
    this.renderer.setPixelRatio(getPixelRatio());
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight, false);
  }

  setQuality() {
    if (!this.lastGalaxy || !this.starfield) return;
    this.starRoot.remove(this.starfield.group);
    this.starfield.group.traverse(child => {
      child.geometry?.dispose();
      child.material?.dispose();
    });
    this.starfield = createStarfield(THREE, this.lastGalaxy.seed, getStarCount());
    this.starRoot.add(this.starfield.group);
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
    this.resizeObserver.disconnect();
    this.labels?.dispose();
    this.clearGroup(this.starRoot);
    this.clearGroup(this.planetRoot);
    this.clearGroup(this.locationRoot);
    for (const texture of this.textureCache.values()) texture.dispose();
    this.textureCache.clear();
    this.marker.geometry.dispose();
    this.marker.material.dispose();
    this.renderer.dispose();
  }
}
