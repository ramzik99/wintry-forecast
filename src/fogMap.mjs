import { diagnoseFog, instant, toCelsius } from './fog.mjs';
import { forecastEstimate } from './terrainFog.mjs';
import { UNAVAILABLE } from './fogRaster.mjs';
import { channelAt } from './windyTileReader.mjs';

const wrap = lon => ((lon + 180) % 360 + 360) % 360 - 180;

export const MAX_FOG_SAMPLES = 60_000;
// Ask the provider for one source resolution at every map zoom. getDataZoom
// still honours each model and field's own supported tile resolution.
export const FOG_FIELD_REFERENCE_ZOOM = 9;

/** Screen-space density, not a claim of finer native model resolution. */
export function fogGridSize(width, height, zoom) {
  const stride = zoom >= 9 && Math.min(width, height) >= 520 ? 3 : 4;
  const shrink = Math.min(1, Math.sqrt(MAX_FOG_SAMPLES * stride ** 2 / Math.max(1, width * height)));
  let cols = Math.min(MAX_FOG_SAMPLES, Math.max(1, Math.ceil(width * shrink / stride)));
  let rows = Math.max(1, Math.ceil(height * shrink / stride));
  // Round down only when rounding both axes up exceeds the budget.
  if (cols * rows > MAX_FOG_SAMPLES) {
    cols = Math.min(MAX_FOG_SAMPLES, Math.max(1, Math.floor(width * shrink / stride)));
    rows = Math.min(rows, Math.floor(MAX_FOG_SAMPLES / cols));
  }
  return { cols, rows };
}

function createYieldGate(signal) {
  let deadline = performance.now() + 8;
  let pause = null;
  return () => {
    // Workers share one yield instead of each queueing a separate timer.
    if (!pause && performance.now() >= deadline) {
      pause = new Promise(resolve => setTimeout(resolve, 0)).then(() => {
        signal.throwIfAborted();
        deadline = performance.now() + 8;
      }).finally(() => { pause = null; });
    }
    return pause;
  };
}

function tilePosition(latitude, longitude, zoom) {
  const scale = 2 ** zoom;
  const phi = Math.max(-85.05112, Math.min(85.05112, latitude)) * Math.PI / 180;
  const x = (wrap(longitude) + 180) / 360 * scale;
  const y = Math.max(0, Math.min(scale - 1e-7, (1 - Math.asinh(Math.tan(phi)) / Math.PI) * scale / 2));
  const column = Math.floor(x), row = Math.floor(y);
  return { z: zoom, x: column, y: row, fraction: { x: x - column, y: y - row } };
}

function aligned(a, b) {
  if (instant(a.path) !== instant(b.path)) return false;
  const aRun = instant(a.refTime), bRun = instant(b.refTime);
  return aRun === null || bRun === null || aRun === bRun;
}

export async function loadFogGrid({ map, models, modelId, timestamp, createParams, getDataZoom, urlTemplate, reader, signal, terrain }) {
  const model = models[modelId];
  if (!model?.overlays?.includes('temp') || !model.overlays.includes('dewpoint')) {
    throw new Error('This model does not supply temperature and dew point shading.');
  }
  const calendar = await model.getCalendar();
  signal.throwIfAborted();
  if (!Array.isArray(calendar?.timestamps) || !calendar.timestamps.length ||
      timestamp < calendar.timestamps[0] || timestamp > calendar.timestamps.at(-1)) {
    throw new Error('Outside the model forecast range.');
  }
  const request = async overlay => {
    const params = await createParams(overlay, { product: modelId, overlay, level: 'surface' }, timestamp);
    if (params.product !== modelId || params.level !== 'surface' || !Number.isFinite(instant(params.path))) {
      throw new Error('Windy did not return the selected surface forecast.');
    }
    return params;
  };
  const [temperature, dewPoint, nativeWind, nativeVis] = await Promise.all([
    request('temp'), request('dewpoint'),
    model.overlays.includes('wind') ? request('wind').catch(() => null) : null,
    model.overlays.includes('visibility') ? request('visibility').catch(() => null) : null,
  ]);
  signal.throwIfAborted();
  if (!aligned(temperature, dewPoint)) throw new Error('Temperature and dew point are from different forecast frames.');
  const wind = nativeWind && aligned(temperature, nativeWind) ? nativeWind : null;
  const visibility = nativeVis && aligned(temperature, nativeVis) ? nativeVis : null;
  const valid = instant(temperature.path), run = instant(temperature.refTime);
  const terrainFrame = terrain({ map, product: modelId, valid, run, signal }).catch(() => null);
  const pixelSize = map.getSize();
  const { cols, rows } = fogGridSize(pixelSize.x, pixelSize.y, map.getZoom());
  const layer = params => params ? { params, zoom:getDataZoom(params, Math.min(FOG_FIELD_REFERENCE_ZOOM, map.getZoom()+1)), tiles:new Map() } : null;
  const tLayer = layer(temperature), tdLayer = layer(dewPoint), wLayer = layer(wind), vLayer = layer(visibility);
  const classes = new Uint8Array(cols * rows).fill(UNAVAILABLE);
  const rawSamples = Array(classes.length);
  const points = Array(classes.length);
  const yieldIfNeeded = createYieldGate(signal);
  let next = 0, available = 0, adjusted = 0, visibilityCount = 0, windy = 0, elevated = 0;

  function locate(layer, lat, lon) {
    if (!layer) return null;
    const position = tilePosition(lat, lon, layer.zoom);
    const key = position.y * 2 ** layer.zoom + position.x;
    let entry = layer.tiles.get(key);
    if (!entry) {
      entry = { tile:null, pending:null };
      layer.tiles.set(key, entry);
      const url = urlTemplate(layer.params.fullPath, position);
      const target = entry;
      target.pending = reader.get(url, signal).then(token => { target.tile = token?.value; })
        .catch(() => {}).finally(() => { target.pending = null; });
    }
    return { entry, fraction:position.fraction };
  }

  function channel(located, params, letter) {
    return located ? channelAt(located.entry.tile, params, located.fraction, letter) : NaN;
  }

  await Promise.all(Array.from({ length: 24 }, async () => {
    while (next < rawSamples.length && !signal.aborted) {
      const index = next++;
      if ((index & 63) === 0) {
        const pause = yieldIfNeeded();
        if (pause) await pause;
      }
      const point = map.containerPointToLatLng([
        (index % cols + 0.5) / cols * pixelSize.x, (Math.floor(index / cols) + 0.5) / rows * pixelSize.y,
      ]);
      const { lat, lng } = point;
      if (Math.abs(lat) > 85 || (model.pointIsInBounds && !model.pointIsInBounds({ lat, lon: wrap(lng) }))) continue;
      const t = locate(tLayer, lat, lng), td = locate(tdLayer, lat, lng), flow = locate(wLayer, lat, lng);
      const vis = locate(vLayer, lat, lng);
      if (vis?.entry.pending || t?.entry.pending || td?.entry.pending || flow?.entry.pending) {
        await Promise.all([t?.entry.pending, td?.entry.pending, flow?.entry.pending, vis?.entry.pending]);
        signal.throwIfAborted();
      }
      const u = channel(flow, wind, 'R'), v = channel(flow, wind, 'G');
      const speed = Math.hypot(u, v);
      const air = toCelsius(channel(t, temperature, 'R'), 'K');
      const dew = toCelsius(channel(td, dewPoint, 'R'), 'K');
      const windSpeed = speed <= 100 ? speed : null;
      const metres = channel(vis, visibility, 'R');
      const range = Number.isFinite(metres) && metres >= 0 ? metres : null;
      const risk = diagnoseFog(air, dew, windSpeed, range);
      if (risk) {
        points[index] = point;
        rawSamples[index] = { temperature: air, dewPoint: dew, wind: windSpeed, visibility: range, risk };
      }
    }
  }));
  const offsetAt = await terrainFrame;
  signal.throwIfAborted();
  for (let i = 0; i < rawSamples.length; i++) {
    if ((i & 127) === 0) {
      const pause = yieldIfNeeded();
      if (pause) await pause;
    }
    const sample = rawSamples[i];
    if (!sample) continue;
    const { lat, lng } = points[i];
    const offset = offsetAt?.((i % cols + 0.5) / cols, (Math.floor(i / cols) + 0.5) / rows, lat, lng);
    const estimate = forecastEstimate(sample, offset);
    if (!estimate) continue;
    const risk = estimate.risk;
    available++;
    if (estimate.adjusted) adjusted++;
    if (sample.visibility !== null) visibilityCount++;
    if (risk.hasWind) windy++;
    if (risk.level) elevated++;
    classes[i] = risk.level;
  }
  // Reuse only the visibility tiles already loaded for this view.
  function visibilityAt(lat, lon) {
    if (!vLayer || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const pos = tilePosition(lat, lon, vLayer.zoom);
    const tile = vLayer.tiles.get(pos.y * 2 ** vLayer.zoom + pos.x)?.tile;
    if (!tile) return null;
    const m = channelAt(tile, visibility, pos.fraction, 'R');
    return Number.isFinite(m) && m >= 0 ? m : null;
  }
  return { visibilityAt, classes, rows, cols, available, adjusted, visibilityCount, windy, elevated, valid, run, viewport: pixelSize };
}
