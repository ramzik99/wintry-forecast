// Screen-space samples belong to exactly one map camera and viewport.
export function fogViewKey(map) {
  const {x, y} = map.getSize();
  const gl = map.maplibreMap;
  const centre = map.getCenter();
  const rounded = value => Number.isFinite(value) ? Number(value).toFixed(7) : '';
  return [x, y, centre.lat, centre.lng, map.getZoom(), gl?.getBearing?.(), gl?.getPitch?.()]
    .map(rounded).join(':');
}

export function setFogCanvasVisible(canvas, shown) {
  if (!canvas) return;
  canvas.hidden = !shown;
  // Windy's own canvas rules must not override the browser's [hidden] rule.
  canvas.style.setProperty('display', shown ? 'block' : 'none', 'important');
}

export function mountFogCanvas(canvas, map) {
  const root = map.getContainer();
  const gl = map.maplibreMap;
  const surface = gl?.getCanvasContainer?.() || root.querySelector('.maplibregl-canvas-container') || root;
  // Clean out an orphan left by a previous install of this same plugin only.
  for (const old of root.querySelectorAll('canvas[data-fog-forecast-map]')) {
    if (old !== canvas) old.remove();
  }
  surface.appendChild(canvas);
}

export function sizeFogCanvas(canvas, viewport) {
  // Sample positions are CSS pixels, independent of the graphics backing store.
  canvas.style.width = `${viewport.x}px`;
  canvas.style.height = `${viewport.y}px`;
}
