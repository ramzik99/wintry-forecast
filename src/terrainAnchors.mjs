import { createBlendedOffset } from './terrainFog.mjs';

// Geographic stencil shared across every map viewport. Longitude wraps; latitude
// uses the same Mercator space as Windy so the stencil stays aligned when panning.
const SIDE = 192;
const MAX_LAT = 85;
const MAX_NODES = 48;
const wrapX = x => ((x % SIDE) + SIDE) % SIDE;
const key = (x, y) => y * SIDE + wrapX(x);
const gridX = lon => (lon + 180) / 360 * SIDE;
function gridY(lat) {
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2 * SIDE;
}

export function anchorsForBounds({ west, east, north, south }) {
  const left = gridX(west);
  const right = Math.min(left + SIDE, gridX(east < west ? east + 360 : east));
  const top = gridY(north), bottom = gridY(south);
  const centreX = (left + right) / 2, centreY = (top + bottom) / 2;
  const candidates = new Map();
  for (let y = Math.floor(top); y <= Math.ceil(bottom); y++) {
    for (let x = Math.floor(left); x <= Math.ceil(right); x++) {
      const id = key(x, y);
      const distance = (centreX - x) ** 2 + (centreY - y) ** 2;
      const existing = candidates.get(id);
      if (!existing || existing.distance > distance) candidates.set(id, {
        id, distance, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / SIDE))) * 180 / Math.PI,
        lon: wrapX(x) / SIDE * 360 - 180,
      });
    }
  }
  return [...candidates.values()].sort((a,b) => a.distance - b.distance || a.id - b.id).slice(0, MAX_NODES);
}

export function createAnchoredTerrainOffset(rows) {
  const stencils = new Map();
  return (lat, lon, elevation) => {
    if (!Number.isFinite(elevation)) return null;
    const xx = gridX(lon), yy = gridY(lat);
    const x = Math.floor(xx), y = Math.floor(yy), id = key(x, y);
    let offset = stencils.get(id);
    if (!offset) {
      const columns = [rows.get(id), rows.get(key(x+1, y)), rows.get(key(x, y+1)), rows.get(key(x+1, y+1))];
      const blend = createBlendedOffset(columns, 2);
      // Don't let a request that timed out change the value at these coordinates.
      offset = (fx, fy, height) => {
        const weights = [(1-fx)*(1-fy), fx*(1-fy), (1-fx)*fy, fx*fy];
        if (weights.some((weight, index) => weight >= 1e-8 && !columns[index])) return null;
        return blend(fx, fy, height);
      };
      stencils.set(id, offset);
    }
    return offset(xx - x, yy - y, elevation);
  };
}
