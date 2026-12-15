export function createLabels(container, galaxy) {
  const labels = new Map();
  for (const planet of galaxy.planets) {
    const label = document.createElement('div');
    label.className = `planet-label${planet.decorative ? ' decorative' : ''}`;
    label.textContent = `${planet.visited ? '✔ ' : ''}${planet.emoji} ${planet.name}`;
    label.dataset.planetId = planet.id;
    container.append(label);
    labels.set(planet.id, label);
  }

  function update(camera, objects, visitedIds, selectedPlanetId, width, height) {
    for (const [id, label] of labels) {
      const object = objects.get(id);
      if (!object) continue;
      label.classList.toggle('visited', visitedIds.includes(id));
      label.classList.toggle('selected', selectedPlanetId === id);
      const position = object.position.clone();
      position.y += object.geometry.parameters.radius + 0.65;
      position.project(camera);
      const visible = position.z > -1 && position.z < 1;
      label.hidden = !visible;
      if (visible) {
        label.style.transform = `translate(-50%, -50%) translate(${(position.x * 0.5 + 0.5) * width}px, ${(-position.y * 0.5 + 0.5) * height}px)`;
      }
    }
  }

  function dispose() {
    for (const label of labels.values()) label.remove();
    labels.clear();
  }

  return { update, dispose };
}
