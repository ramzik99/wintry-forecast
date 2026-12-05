import { diagnoseFog, instant, LEVELS, toCelsius } from './fog.mjs';
import { diagnoseAtTerrain } from './terrainFog.mjs';
import { channelAt } from './windyTileReader.mjs';

const MODEL_FALLBACK_OPACITY = 0.4;
const wrap = lon => ((lon + 180) % 360 + 360) % 360 - 180;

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

export async function loadFogGrid({ map, models, modelId, timestamp, createParams, getDataZoom, urlTemplate, reader, signal, terrain = null }) {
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
  const [temperature, dewPoint, nativeWind] = await Promise.all([
    request('temp'), request('dewpoint'),
    model.overlays.includes('wind') ? request('wind').catch(() => null) : null,
  ]);
  signal.throwIfAborted();
  if (!aligned(temperature, dewPoint)) throw new Error('Temperature and dew point are from different forecast frames.');
  const wind = nativeWind && aligned(temperature, nativeWind) ? nativeWind : null;
  const valid = instant(temperature.path), run = instant(temperature.refTime);
  const terrainFrame = terrain ? terrain({ map, product: modelId, valid, run, signal }).catch(() => null) : null;
  const pixelSize = map.getSize();
  const spacing = terrain ? 10 : 15;
  const cols = Math.max(1, Math.min(terrain ? 128 : 90, Math.ceil(pixelSize.x / spacing)));
  const rows = Math.max(1, Math.min(terrain ? 96 : 64, Math.ceil(pixelSize.y / spacing)));
  const mapZoom = map.maplibreMap?.getZoom?.() ?? map.getZoom() - 1;
  const renderZoom = Math.round(Math.max(2, Math.min(10, mapZoom))) + 1;
  const fieldZoom = new Map([temperature, dewPoint, wind].filter(Boolean).map(params => [params, getDataZoom(params, renderZoom)]));
  const points = Array.from({ length: cols * rows }, (_, i) => map.containerPointToLatLng([
    (i % cols + 0.5) / cols * pixelSize.x, (Math.floor(i / cols) + 0.5) / rows * pixelSize.y,
  ]));
  const image = new Uint8ClampedArray(cols * rows * 4);
  const requests = new Map();
  const rawSamples = Array(points.length).fill(null);
  let next = 0, available = 0, windy = 0, elevated = 0, adjusted = 0, similar = 0, fallbackShaded = 0;
  function read(params, lat, lon) {
    if (!params) return null;
    const position = tilePosition(lat, lon, fieldZoom.get(params));
    const url = urlTemplate(params.fullPath, position);
    if (!requests.has(url)) requests.set(url, reader.get(url, signal).catch(() => null));
    return requests.get(url).then(token => token && { tile: token.value, fraction: position.fraction });
  }
  function channel(entry, params, letter) {
    return entry ? channelAt(entry.tile, params, entry.fraction, letter) : NaN;
  }
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (next < points.length && !signal.aborted) {
      const index = next++;
      const { lat, lng } = points[index];
      if (Math.abs(lat) > 85 || (model.pointIsInBounds && !model.pointIsInBounds({ lat, lon: wrap(lng) }))) continue;
      const [t, td, flow] = await Promise.all([read(temperature, lat, lng), read(dewPoint, lat, lng), read(wind, lat, lng)]);
      const u = channel(flow, wind, 'R'), v = channel(flow, wind, 'G');
      const speed = Math.hypot(u, v);
      const air = toCelsius(channel(t, temperature, 'R'), 'K');
      const dew = toCelsius(channel(td, dewPoint, 'R'), 'K');
      const windSpeed = speed <= 100 ? speed : null;
      const risk = diagnoseFog(air, dew, windSpeed);
      if (risk) rawSamples[index] = { temperature: air, dewPoint: dew, wind: windSpeed, risk };
    }
  }));
  const offsetAt = await terrainFrame;
  signal.throwIfAborted();
  for (let i = 0; i < rawSamples.length; i++) {
    const sample = rawSamples[i];
    if (!sample) continue;
    const { lat, lng } = points[i];
    const offset = offsetAt?.((i % cols + 0.5) / cols, (Math.floor(i / cols) + 0.5) / rows, lat, lng);
    const estimate = diagnoseAtTerrain(sample, offset);
    const risk = estimate.risk;
    available++;
    if (risk.hasWind) windy++;
    if (risk.level) elevated++;
    if (estimate.terrain === 'adjusted') adjusted++;
    if (estimate.terrain === 'similar') similar++;
    const rgba = LEVELS[risk.level].rgba;
    const pixel = i * 4;
    image.set(rgba, pixel);
    if (terrain && estimate.terrain === 'unavailable' && risk.level) {
      image[pixel + 3] = Math.round(rgba[3] * MODEL_FALLBACK_OPACITY);
      fallbackShaded++;
    }
  }
  if (!available) throw new Error('No temperature and dew point data for this area and time.');
  return { image, rows, cols, available, windy, elevated, adjusted, similar, fallbackShaded, valid, run };
}
