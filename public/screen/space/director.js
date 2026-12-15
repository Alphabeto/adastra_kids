import { SpaceScene } from './space-scene.js';
import { detectWebGL, getQuality, setQuality } from './quality.js';

let container;
let canvas;
let labelsContainer;
let scene = null;
let enabled = true;
let available = false;
let disposed = false;
let lastView = null;
let frameHandle = 0;
let onFailure = () => {};
let onStats = () => {};
let stats = { fps: 0, calls: 0, triangles: 0 };

export function mount(canvasContainer, failureHandler, statsHandler) {
  container = canvasContainer;
  onFailure = failureHandler || onFailure;
  onStats = statsHandler || onStats;
  canvas = document.createElement('canvas');
  canvas.className = 'space-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  labelsContainer = document.createElement('div');
  labelsContainer.className = 'space-labels';
  container.replaceChildren(canvas, labelsContainer);
  available = detectWebGL();
  if (available) {
    try {
      scene = new SpaceScene(container, canvas, labelsContainer, value => {
        stats = value;
        onStats(stats);
      });
    } catch (error) {
      disableAfterFailure(error);
    }
  } else {
    onFailure(new Error('WebGL is not available in this browser.'));
  }
  disposed = false;
  frameHandle = requestAnimationFrame(renderFrame);
  update(lastView);
  return available;
}

function renderFrame(now) {
  if (disposed) return;
  if (!document.hidden && enabled && available && scene) {
    try {
      scene.render(now);
    } catch (error) {
      disableAfterFailure(error);
    }
  }
  frameHandle = requestAnimationFrame(renderFrame);
}

function disableAfterFailure(error) {
  console.error('3D space scene failed.', error);
  scene?.dispose();
  scene = null;
  available = false;
  onFailure(error);
  update(lastView);
}

export function update(view) {
  if (view) lastView = view;
  const sceneName = lastView?.scene?.name;
  const hasScene = sceneName === 'space_nav' || sceneName === 'planet_location';
  if (container) container.hidden = !hasScene || !enabled || !available;
  if (hasScene && enabled && available && scene) {
    try {
      scene.update(lastView.scene);
    } catch (error) {
      disableAfterFailure(error);
    }
  }
}

export function setEnabled(value) {
  enabled = Boolean(value);
  update(lastView);
}

export function setRenderQuality(value) {
  setQuality(value);
  scene?.setQuality();
}

export function getStats() {
  return { ...stats, available, quality: getQuality() };
}

export function dispose() {
  disposed = true;
  cancelAnimationFrame(frameHandle);
  scene?.dispose();
  scene = null;
  container?.replaceChildren();
  container = null;
}
