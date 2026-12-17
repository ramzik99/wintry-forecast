import { pointForecast } from './fog.mjs';
import { createBlendedOffset } from './terrainFog.mjs';
import { TerrainTiles } from './terrainTiles';

export const TERRAIN_MIN_ZOOM = 8;
const GRID_SIDE = 3;
const PROFILE_TTL = 5 * 60_000;

export function createTerrainSupport(fetchProfile: (product: string, coordinate: {lat:number;lon:number}, signal: AbortSignal) => Promise<unknown>) {
  const dem = new TerrainTiles();
  const profiles = new Map<string, { result: ReturnType<typeof pointForecast>; expires: number }>();
  let destroyed = false;

  async function profile(product: string, lat: number, lon: number, run: number, signal: AbortSignal) {
    const coordinate = { lat: Number(lat.toFixed(3)), lon: Number((((lon + 180) % 360 + 360) % 360 - 180).toFixed(3)) };
    const key = [product, coordinate.lat, coordinate.lon].join('/');
    const cached = profiles.get(key);
    if (cached && cached.result.runTime === run && cached.expires > Date.now()) return cached.result;
    try {
      const result = pointForecast(await fetchProfile(product, coordinate, signal));
      if (!signal.aborted && !destroyed && result.rows.length) {
        profiles.delete(key);
        profiles.set(key, { result, expires: Date.now() + PROFILE_TTL });
        while (profiles.size > 48) profiles.delete(profiles.keys().next().value!);
      }
      return result;
    } catch { return null; }
  }

  async function prepare({map, product, valid, run, signal}: any) {
    if (map.getZoom() < TERRAIN_MIN_ZOOM || run === null || signal.aborted || destroyed) return null;
    const size = map.getSize();
    const mapBounds = map.getBounds();
    const bounds = { south: mapBounds.getSouth(), north: mapBounds.getNorth(), west: mapBounds.getWest(), east: mapBounds.getEast() };
    const physicalZoom = Math.max(0, Math.min(22, Math.log2(size.x * 360 / (256 * (bounds.east - bounds.west)))));
    if (!Number.isFinite(physicalZoom)) return null;
    const demZoom = Math.floor(physicalZoom);
    const limit = new AbortController();
    const timeout = setTimeout(() => limit.abort(), 7_000);
    const request = AbortSignal.any([signal, limit.signal]);
    const coordinates = Array.from({ length: GRID_SIDE ** 2 }, (_, i) => map.containerPointToLatLng([
      size.x * (i % GRID_SIDE) / (GRID_SIDE - 1), size.y * Math.floor(i / GRID_SIDE) / (GRID_SIDE - 1),
    ]));
    let columns: any[] = Array(coordinates.length).fill(null), next = 0;
    const demLoad = dem.ensure(bounds, demZoom, () => !request.aborted && !destroyed, () => {}).catch(() => false);
    const meteo = Promise.all(Array.from({length:4}, async () => {
      while (!request.aborted && !destroyed && next < coordinates.length) {
        const index = next++;
        const {lat,lng} = coordinates[index];
        const result = await profile(product, lat, lng, run, request);
        if (!request.aborted && result?.runTime === run) columns[index] = result.rows.find(row => row.time === valid) ?? null;
      }
    }));
    let stop: () => void;
    const interrupted = new Promise<void>(resolve => {
      stop = resolve;
      if (request.aborted) resolve();
      else request.addEventListener('abort', stop, { once: true });
    });
    try { await Promise.race([Promise.all([demLoad, meteo]), interrupted]); }
    finally { clearTimeout(timeout); request.removeEventListener('abort', stop!); }
    if (signal.aborted || destroyed) return null;
    const blend = createBlendedOffset(columns.slice(), GRID_SIDE);
    return (x: number, y: number, lat: number, lon: number) => blend(x, y, dem.sample(lat, lon, demZoom));
  }

  async function elevationAt({lat, lon}: {lat:number; lon:number}, signal: AbortSignal) {
    if (signal.aborted || destroyed || Math.abs(lat) > 85) return null;
    const zoom = 13;
    const bounds = {south:lat-.0001,north:lat+.0001,west:lon-.0001,east:lon+.0001};
    await dem.ensure(bounds, zoom, () => !signal.aborted && !destroyed, () => {}).catch(() => false);
    return signal.aborted || destroyed ? null : dem.sample(lat, lon, zoom);
  }

  return {
    prepare,
    elevationAt,
    retry() { dem.retry(); profiles.clear(); },
    destroy() { destroyed = true; dem.destroy(); profiles.clear(); },
  };
}
