import { diagnoseFog } from './fog.mjs';

const SURFACE_HEIGHT = 2;
const MAX_LAYER_DEPTH = 800;
const MAX_ELEVATION_OFFSET = 700;

function validPair(temperature, dewPoint) {
  return Number.isFinite(temperature) && Number.isFinite(dewPoint) && dewPoint <= temperature + 0.4;
}

function mix(a, b, weight) { return a + (b - a) * weight; }

// Compile once per viewport profile, not once for every raster cell.
function prepareColumn(column) {
  if (!Number.isFinite(column?.modelElevation) || !validPair(column.temperature, column.dewPoint)) return null;

  const ground = column.modelElevation + SURFACE_HEIGHT;
  const levels = (column.levels ?? []).filter(level => Number.isFinite(level.height) && level.height > ground)
    .sort((a, b) => a.height - b.height);
  let lower = { height: ground, temperature: column.temperature, dewPoint: column.dewPoint };
  const segments = [];
  for (const upper of levels) {
    const depth = upper.height - lower.height;
    if (depth <= 0) continue;
    if (depth > MAX_LAYER_DEPTH || !validPair(upper.temperature, upper.dewPoint)) break;
    segments.push({ lower, upper, depth });
    lower = upper;
  }
  return elevation => {
    const offset = elevation - column.modelElevation;
    if (!Number.isFinite(elevation) || offset < 0 || offset > MAX_ELEVATION_OFFSET) return null;
    if (offset === 0) return { temperature: 0, dewPoint: 0 };
    const target = elevation + SURFACE_HEIGHT;
    for (const { lower, upper, depth } of segments) {
      if (upper.height < target) continue;
      const weight = (target - lower.height) / depth;
      return {
        temperature: mix(lower.temperature, upper.temperature, weight) - column.temperature,
        dewPoint: mix(lower.dewPoint, upper.dewPoint, weight) - column.dewPoint,
      };
    }
    return null;
  };
}

export function terrainOffset(column, elevation) {
  return prepareColumn(column)?.(elevation) ?? null;
}

export function diagnoseAtTerrain(raw, adjustment) {
  if (!raw.risk || !adjustment) return null;
  const temperature = raw.temperature + adjustment.temperature;
  // Enforce saturation on the derived values only. The Windy inputs remain separate.
  const dewPoint = Math.min(temperature, raw.dewPoint + adjustment.dewPoint);
  const risk = diagnoseFog(temperature, dewPoint, raw.wind, raw.visibility);
  return risk ? { ...raw, temperature, dewPoint, risk } : null;
}

export function createBlendedOffset(columns, side) {
  const prepared = columns.map(prepareColumn);
  return (x, y, elevation) => {
    if (!Number.isFinite(elevation)) return null;
    const cx = Math.min(side - 1, Math.max(0, x * (side - 1)));
    const cy = Math.min(side - 1, Math.max(0, y * (side - 1)));
    const x0 = Math.floor(cx), y0 = Math.floor(cy);
    const x1 = Math.min(side - 1, x0 + 1), y1 = Math.min(side - 1, y0 + 1);
    const fx = cx - x0, fy = cy - y0;
    const corners = [[x0,y0,(1-fx)*(1-fy)], [x1,y0,fx*(1-fy)], [x0,y1,(1-fx)*fy], [x1,y1,fx*fy]];
    const result = { temperature: 0, dewPoint: 0 };
    let surface = 0, surfaceWeight = 0, supportedWeight = 0;
    for (const [col, row, weight] of corners) {
      if (weight < 1e-8) continue;
      const column = columns[row * side + col];
      if (!Number.isFinite(column?.modelElevation)) continue;
      surface += column.modelElevation * weight;
      surfaceWeight += weight;
      const adjustment = prepared[row * side + col]?.(elevation);
      if (!adjustment) continue;
      result.temperature += adjustment.temperature * weight;
      result.dewPoint += adjustment.dewPoint * weight;
      supportedWeight += weight;
    }
    if (surfaceWeight < 0.7 || supportedWeight < 0.7) return null;
    const offset = elevation - surface / surfaceWeight;
    if (offset < 0 || offset > MAX_ELEVATION_OFFSET) return null;
    return { temperature: result.temperature / supportedWeight, dewPoint: result.dewPoint / supportedWeight };
  };
}

export function blendedOffset(columns, x, y, side, elevation) {
  return createBlendedOffset(columns, side)(x, y, elevation);
}

export function forecastEstimate(raw, offset) {
  if (!raw?.risk) return null;
  const adjusted = diagnoseAtTerrain(raw, offset);
  return adjusted ? { ...adjusted, adjusted: true } : { ...raw, adjusted: false };
}

export function withMapVisibility(row, frame, location, run) {
  if (!row?.estimate || row.visibility != null || !location || !frame ||
      !Number.isFinite(run) || frame.run !== run || frame.valid !== row.time) return row;
  const visibility = frame.visibilityAt(location.lat, location.lon);
  if (!Number.isFinite(visibility) || visibility < 0) return row;
  const { temperature, dewPoint, wind } = row.estimate;
  const risk = diagnoseFog(temperature, dewPoint, wind, visibility);
  return { ...row, visibility, estimate: { ...row.estimate, visibility, risk } };
}
