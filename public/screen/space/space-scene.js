import * as THREE from 'three';
import { createRng } from '/shared/rng.js';
import { createPlanet } from './planet-factory.js';
import { createStarfield } from './starfield.js';
import { createLabels } from './labels.js';
import { createLocationScene } from './location-scene.js';
import { getPixelRatio, getStarCount } from './quality.js';

export class SpaceScene {
  constructor(container, canvas, labelsContainer, onStats) {
    this.container = container;
    this.canvas = canvas;
    this.labelsContainer = labelsContainer;
    this.onStats = onStats;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070b20');
    this.scene.fog = new THREE.FogExp2('#070b20', 0.004);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 300);
    this.camera.position.set(0, 9, 29);
    this.lookTarget = new THREE.Vector3();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(getPixelRatio());
    this.renderer.setSize(container.clientWidth, container.clientHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.ambientLight = new THREE.AmbientLight(0x9cb8e8, 1.35);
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
    this.locationKey = null;
    this.planetObjects = new Map();
    this.geometrySeed = null;
    this.selectedPlanetId = null;
    this.selectedLocation = null;
    this.locations = [];
    this.locationMarkers = new Map();
    this.locationMarkerKey = null;
    this.landingKey = null;
    this.visitedIds = [];
    this.travelKey = null;
    this.swooshStartedAt = 0;
    this.swooshDuration = 2500;
    this.travelDuration = 2500;
    this.cameraTransition = null;
    this.cameraFocusDuration = 1250;
    this.lastStatsAt = performance.now();
    this.lastFrameAt = performance.now();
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
    this.mode = 'space_nav';
    this.scene.background.set('#070b20');
    this.scene.fog.color.set('#070b20');
    this.scene.fog.density = 0.004;
    this.ambientLight.intensity = 1.35;
    this.keyLight.intensity = 65;
    this.starRoot.visible = true;
    this.planetRoot.visible = true;
    this.locationRoot.visible = false;
    this.labelsContainer.hidden = false;
    if (this.geometrySeed !== params.galaxy.seed) this.buildGalaxy(params.galaxy);
    this.visitedIds = params.visitedIds || [];
    const previousPlanetId = this.selectedPlanetId;
    const previousLocationId = this.selectedLocation?.id || null;
    this.selectedPlanetId = params.selectedPlanetId;
    this.selectedLocation = params.selectedLocation || null;
    this.locations = params.locations || [];
    const previousTravelKey = this.travelKey;
    const travelKey = params.travel ? `${params.travel.fromId || 'start'}:${params.travel.toId}` : null;
    this.travelKey = travelKey;
    const planetChanged = previousPlanetId !== this.selectedPlanetId;
    const locationChanged = previousLocationId !== (this.selectedLocation?.id || null);
    const travelStarted = Boolean(travelKey && travelKey !== previousTravelKey);
    this.updateSelection({
      planetChanged,
      locationChanged,
      travelStarted,
      previousPlanetId
    });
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
    this.selectedPlanetId = null;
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
    this.planetObjects.clear();
    this.locationMarkers.clear();
    this.locationMarkerKey = null;
    this.labels?.dispose();
    this.geometrySeed = galaxy.seed;

    this.starfield = createStarfield(THREE, galaxy.seed, getStarCount());
    this.starRoot.add(this.starfield.group);
    const starRandom = createRng(`${galaxy.seed}:twinkle`);
    this.starfield.points.userData.twinkleSpeed = 0.15 + starRandom() * 0.2;

    for (const star of galaxy.stars) {
      const starGeometry = new THREE.SphereGeometry(star.size, 16, 12);
      const starMaterial = new THREE.MeshBasicMaterial({ color: star.color });
      const starMesh = new THREE.Mesh(starGeometry, starMaterial);
      starMesh.position.set(star.position.x, star.position.y, star.position.z);
      this.scene.add(starMesh);
      starMesh.userData.decorativeStar = true;
      this.keyLight.position.copy(starMesh.position);
      const glowGeometry = new THREE.SphereGeometry(star.size * 1.8, 12, 8);
      const glowMaterial = new THREE.MeshBasicMaterial({
        color: star.color,
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.22
      });
      const glow = new THREE.Mesh(glowGeometry, glowMaterial);
      starMesh.add(glow);
      this.starRoot.add(starMesh);
    }

    for (const planet of galaxy.planets) {
      const object = createPlanet(THREE, planet);
      this.planetRoot.add(object);
      this.planetObjects.set(planet.id, object);
    }
    this.labels = createLabels(this.labelsContainer, galaxy);
    this.updateSelection();
  }

  updateSelection({
    planetChanged = false,
    locationChanged = false,
    travelStarted = false,
    previousPlanetId = null
  } = {}) {
    const selected = this.planetObjects.get(this.selectedPlanetId);
    const previousPlanet = planetChanged ? this.planetObjects.get(previousPlanetId) : null;
    if (selected && this.selectedLocation) selected.rotation.y = selected.userData.baseRotation;
    this.updateLocationMarkers(selected);
    const focusedMarker = this.locationMarkers.get(this.selectedLocation?.id);
    this.marker.visible = Boolean(selected) && !this.selectedLocation;
    if (selected) {
      const radius = selected.geometry.parameters.radius;
      this.marker.position.set(selected.position.x, selected.position.y - radius * 0.08, selected.position.z);
      this.marker.scale.setScalar(radius / 1.2);
      if (focusedMarker && locationChanged) {
        const markerPosition = focusedMarker.getWorldPosition(new THREE.Vector3());
        const surfaceDirection = markerPosition.clone().sub(selected.position).normalize();
        const cameraPosition = markerPosition.clone().addScaledVector(surfaceDirection, radius * 3);
        this.beginCameraTransition(cameraPosition, markerPosition, 800);
      } else if (planetChanged || travelStarted) {
        const distance = radius * (travelStarted ? 4.2 : 7.5);
        const position = new THREE.Vector3(
          selected.position.x,
          selected.position.y + distance * 0.32,
          selected.position.z + distance * 0.95
        );
        const previousRadius = previousPlanet?.geometry.parameters.radius;
        const previousPosition = previousPlanet && !this.cameraTransition
          ? new THREE.Vector3(
            previousPlanet.position.x,
            previousPlanet.position.y + previousRadius * 7.5 * 0.32,
            previousPlanet.position.z + previousRadius * 7.5 * 0.95
          )
          : null;
        this.beginCameraTransition(
          position,
          selected.position,
          this.cameraFocusDuration,
          previousPosition ? { position: previousPosition, target: previousPlanet.position } : null
        );
      }
    } else if (planetChanged) {
      this.beginCameraTransition(new THREE.Vector3(0, 9, 29), new THREE.Vector3(), this.cameraFocusDuration);
    } else if (locationChanged) {
      this.beginCameraTransition(null, new THREE.Vector3(), 800);
    }
  }

  beginCameraTransition(position, target, duration, startPose = null) {
    const currentPosition = this.camera.position.clone();
    const currentQuaternion = this.camera.quaternion.clone();
    const fromPosition = startPose?.position.clone() || currentPosition.clone();
    if (startPose) {
      this.camera.position.copy(fromPosition);
      this.camera.lookAt(startPose.target);
    }
    const fromQuaternion = this.camera.quaternion.clone();
    this.camera.position.copy(position || fromPosition);
    this.camera.lookAt(target);
    const toPosition = position?.clone() || fromPosition.clone();
    const toQuaternion = this.camera.quaternion.clone();
    this.camera.position.copy(currentPosition);
    this.camera.quaternion.copy(currentQuaternion);
    this.cameraTransition = {
      fromPosition,
      toPosition,
      fromQuaternion,
      toQuaternion,
      startedAt: performance.now(),
      duration
    };
  }

  updateLocationMarkers(planet) {
    const key = planet && this.locations.length
      ? `${planet.userData.planetId}:${this.selectedLocation?.id || ''}:${this.locations.map(location => location.id).join(',')}`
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
    for (const location of this.locations) {
      const surface = new THREE.Vector3(location.surface.x, location.surface.y, location.surface.z).normalize();
      const marker = new THREE.Group();
      marker.position.copy(surface).multiplyScalar(radius * 1.008);
      marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), surface);
      const selected = location.id === this.selectedLocation?.id;
      const size = radius * (selected ? 0.12 : 0.085);
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(size, 0),
        new THREE.MeshBasicMaterial({
          color: location.color,
          depthTest: false,
          depthWrite: false
        })
      );
      diamond.position.y = radius * (selected ? 0.19 : 0.14);
      diamond.renderOrder = 5;
      marker.add(diamond);
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(size * 1.15, size * 1.5, 24),
        new THREE.MeshBasicMaterial({
          color: location.color,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
          transparent: true,
          opacity: selected ? 0.95 : 0.6
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = radius * 0.035;
      halo.renderOrder = 5;
      marker.add(halo);
      planet.add(marker);
      this.locationMarkers.set(location.id, marker);
    }
  }

  render(now) {
    if (this.disposed) return;
    const elapsed = now * 0.001;
    if (this.mode === 'space_nav') {
      for (const planet of this.planetObjects.values()) {
        planet.rotation.y = planet.userData.baseRotation + (
          this.selectedLocation && planet.userData.planetId === this.selectedPlanetId
            ? 0
            : elapsed * (planet.userData.decorative ? 0.025 : 0.055)
        );
        for (const orbit of planet.userData.moonOrbits) orbit.rotation.y += orbit.userData.speed * 0.016;
      }
      this.marker.rotation.z += 0.004;
      for (const [locationId, locationMarker] of this.locationMarkers) {
        locationMarker.children[0].rotation.y += locationId === this.selectedLocation?.id ? 0.018 : 0.008;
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
    } else if (this.mode === 'space_nav' && !this.selectedPlanetId) {
      this.camera.position.x = Math.sin(elapsed * 0.08) * 1.4;
      this.camera.position.y = 9 + Math.cos(elapsed * 0.06) * 0.45;
      this.camera.position.z = 29 + Math.cos(elapsed * 0.08) * 0.8;
      this.camera.lookAt(0, 0, 0);
    }
    if (this.mode === 'space_nav') this.starRoot.rotation.y = Math.sin(elapsed * 0.06) * 0.035;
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
        this.planetObjects,
        this.visitedIds,
        this.selectedPlanetId,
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
    for (const object of [...this.scene.children]) {
      if (object === this.starRoot || object === this.planetRoot || object === this.locationRoot || object === this.marker) continue;
      object.traverse?.(child => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
      this.scene.remove(object);
    }
    this.marker.geometry.dispose();
    this.marker.material.dispose();
    this.renderer.dispose();
  }
}
