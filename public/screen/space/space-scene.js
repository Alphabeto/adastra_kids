import * as THREE from 'three';
import { createRng } from '/shared/rng.js';
import { createPlanet } from './planet-factory.js';
import { createStarfield } from './starfield.js';
import { createLabels } from './labels.js';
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
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(getPixelRatio());
    this.renderer.setSize(container.clientWidth, container.clientHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(new THREE.AmbientLight(0x9cb8e8, 1.35));
    this.keyLight = new THREE.PointLight(0xffe6b5, 65, 110);
    this.scene.add(this.keyLight);
    this.starRoot = new THREE.Group();
    this.scene.add(this.starRoot);
    this.starfield = null;
    this.planetRoot = new THREE.Group();
    this.scene.add(this.planetRoot);
    this.planetObjects = new Map();
    this.geometrySeed = null;
    this.selectedPlanetId = null;
    this.visitedIds = [];
    this.travelKey = null;
    this.travelStartedAt = 0;
    this.travelDuration = 2500;
    this.cameraTarget = new THREE.Vector3(0, 9, 29);
    this.lookTarget = new THREE.Vector3();
    this.cameraEaseStartedAt = 0;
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

  update(params) {
    if (!params?.galaxy) return;
    if (this.geometrySeed !== params.galaxy.seed) this.buildGalaxy(params.galaxy);
    this.visitedIds = params.visitedIds || [];
    this.selectedPlanetId = params.selectedPlanetId;
    this.updateSelection();
    const travelKey = params.travel ? `${params.travel.fromId || 'start'}:${params.travel.toId}` : null;
    if (travelKey && travelKey !== this.travelKey) {
      this.travelStartedAt = performance.now();
      this.container.classList.add('hyperspace');
      window.setTimeout(() => this.container.classList.remove('hyperspace'), this.travelDuration);
    }
    this.travelKey = travelKey;
  }

  buildGalaxy(galaxy) {
    this.lastGalaxy = galaxy;
    this.clearGroup(this.starRoot);
    this.clearGroup(this.planetRoot);
    this.planetObjects.clear();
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

  updateSelection() {
    const selected = this.planetObjects.get(this.selectedPlanetId);
    this.marker.visible = Boolean(selected);
    if (selected) {
      const radius = selected.geometry.parameters.radius;
      this.marker.position.set(selected.position.x, selected.position.y - radius * 0.08, selected.position.z);
      this.marker.scale.setScalar(radius / 1.2);
      this.cameraTarget.set(selected.position.x, selected.position.y + 4.5, selected.position.z + 11);
      this.lookTarget.set(selected.position.x, selected.position.y, selected.position.z);
      this.cameraEaseStartedAt = performance.now();
    } else {
      this.cameraTarget.set(0, 9, 29);
      this.lookTarget.set(0, 0, 0);
    }
  }

  render(now) {
    if (this.disposed) return;
    const elapsed = now * 0.001;
    for (const planet of this.planetObjects.values()) {
      planet.rotation.y = planet.userData.baseRotation + elapsed * (planet.userData.decorative ? 0.025 : 0.055);
      for (const orbit of planet.userData.moonOrbits) orbit.rotation.y += orbit.userData.speed * 0.016;
    }
    this.marker.rotation.z += 0.004;
    const easeProgress = Math.min(1, (now - this.cameraEaseStartedAt) / 1500);
    const ease = easeProgress * easeProgress * (3 - 2 * easeProgress);
    const moveFactor = Math.max(0.025, Math.min(0.12, ease * 0.12));
    this.camera.position.lerp(this.cameraTarget, moveFactor);
    if (!this.selectedPlanetId) {
      this.camera.position.x = Math.sin(elapsed * 0.08) * 1.4;
      this.camera.position.y = 9 + Math.cos(elapsed * 0.06) * 0.45;
      this.camera.position.z = 29 + Math.cos(elapsed * 0.08) * 0.8;
    }
    this.camera.lookAt(this.lookTarget);
    this.starRoot.rotation.y = Math.sin(elapsed * 0.06) * 0.035;
    const jumpProgress = this.travelKey
      ? Math.min(1, (now - this.travelStartedAt) / this.travelDuration)
      : 1;
    const jumping = Boolean(this.travelKey) && jumpProgress < 1;
    this.starRoot.scale.z = jumping ? 1 + Math.sin(jumpProgress * Math.PI) * 5 : 1;
    if (this.starfield) {
      this.starfield.points.material.uniforms.uTime.value =
        elapsed * this.starfield.points.userData.twinkleSpeed + this.starfield.points.userData.twinkleOffset;
      this.starfield.streaks.material.opacity = jumping ? Math.sin(jumpProgress * Math.PI) * 0.9 : 0;
    }
    this.renderer.render(this.scene, this.camera);
    this.labels?.update(
      this.camera,
      this.planetObjects,
      this.visitedIds,
      this.selectedPlanetId,
      this.container.clientWidth,
      this.container.clientHeight
    );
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
      if (object === this.starRoot || object === this.planetRoot || object === this.marker) continue;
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
