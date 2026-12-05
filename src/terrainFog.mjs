import { diagnoseFog } from './fog.mjs';

const SURFACE_HEIGHT = 2;
const ELEVATION_TOLERANCE = 20;
const MAX_LAYER_DEPTH = 800;
const MAX_ELEVATION_OFFSET = 700;

function validPair(temperature, dewPoint) {
  return Number.isFinite(temperature) && Number.isFinite(dewPoint) && dewPoint <= temperature + 0.4;
}

function mix(a, b, weight) { return a + (b - a) * weight; }

export function terrainOffset(column, elevation) {
  if (!Number.isFinite(elevation) || !Number.isFinite(column?.modelElevation) ||
      !validPair(column.temperature, column.dewPoint)) return null;
  const offset = elevation - column.modelElevation;
  if (Math.abs(offset) <= ELEVATION_TOLERANCE) return { temperature: 0, dewPoint: 0, adjusted: false };
  if (offset < 0 || offset > MAX_ELEVATION_OFFSET) return null;

  const ground = column.modelElevation + SURFACE_HEIGHT;
  const target = elevation + SURFACE_HEIGHT;
  const levels = (column.levels ?? []).filter(level => Number.isFinite(level.height) && level.height > ground)
    .sort((a, b) => a.height - b.height);
  let lower = { height: ground, temperature: column.temperature, dewPoint: column.dewPoint };
  for (const upper of levels) {
    const depth = upper.height - lower.height;
    if (depth <= 0) continue;
    if (depth > MAX_LAYER_DEPTH || !validPair(upper.temperature, upper.dewPoint)) return null;
    if (upper.height >= target) {
      const weight = (target - lower.height) / depth;
      return {
        temperature: mix(lower.temperature, upper.temperature, weight) - column.temperature,
        dewPoint: mix(lower.dewPoint, upper.dewPoint, weight) - column.dewPoint,
        adjusted: true,
      };
    }
    lower = upper;
  }
  return null;
}

export function diagnoseAtTerrain(raw, adjustment) {
  if (!raw.risk || !adjustment) return { ...raw, terrain: 'unavailable' };
  if (!adjustment.adjusted) return { ...raw, terrain: 'similar' };
  const temperature = raw.temperature + adjustment.temperature;
  // Enforce saturation on the derived values only. The Windy inputs remain separate.
  const dewPoint = Math.min(temperature, raw.dewPoint + adjustment.dewPoint);
  const risk = diagnoseFog(temperature, dewPoint, raw.wind);
  return { ...raw, temperature, dewPoint, risk, terrain: 'adjusted' };
}

export function blendedOffset(columns, x, y, side, elevation) {
  const cx = Math.min(side - 1, Math.max(0, x * (side - 1)));
  const cy = Math.min(side - 1, Math.max(0, y * (side - 1)));
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  const x1 = Math.min(side - 1, x0 + 1), y1 = Math.min(side - 1, y0 + 1);
  const fx = cx - x0, fy = cy - y0;
  const corners = [[x0,y0,(1-fx)*(1-fy)], [x1,y0,fx*(1-fy)], [x0,y1,(1-fx)*fy], [x1,y1,fx*fy]];
  const result = { temperature: 0, dewPoint: 0, adjusted: false };
  let surface = 0, surfaceWeight = 0, supportedWeight = 0;
  for (const [col, row, weight] of corners) {
    if (weight < 1e-8) continue;
    const column = columns[row * side + col];
    if (!Number.isFinite(column?.modelElevation)) continue;
    surface += column.modelElevation * weight;
    surfaceWeight += weight;
    const adjustment = terrainOffset(column, elevation);
    if (!adjustment) continue;
    result.temperature += adjustment.temperature * weight;
    result.dewPoint += adjustment.dewPoint * weight;
    supportedWeight += weight;
    result.adjusted ||= adjustment.adjusted;
  }
  if (surfaceWeight < 0.7 || supportedWeight < 0.7) return null;
  const offset = elevation - surface / surfaceWeight;
  if (offset < -ELEVATION_TOLERANCE || offset > MAX_ELEVATION_OFFSET) return null;
  return { temperature: result.temperature / supportedWeight, dewPoint: result.dewPoint / supportedWeight, adjusted: result.adjusted };
}
