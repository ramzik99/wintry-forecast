import { pointForecast } from './fog.mjs';
import { anchorsForBounds, createAnchoredTerrainOffset } from './terrainAnchors.mjs';
import { TerrainTiles } from './terrainTiles';

export const TERRAIN_MIN_ZOOM = 8;
// TerrainTiles requests tiles at reference zoom minus two. Keep the same
// elevation grid (z7) for every map zoom so a terrain diagnosis cannot jump.
const MAP_DEM_REFERENCE_ZOOM = 9;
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
    const mapBounds = map.getBounds();
    const west = mapBounds.getWest(), rawEast = mapBounds.getEast();
    const east = Math.min(west + 360, rawEast < west ? rawEast + 360 : rawEast);
    const bounds = { south: mapBounds.getSouth(), north: mapBounds.getNorth(), west, east };
    if (![bounds.south, bounds.north, west, east].every(Number.isFinite) || east <= west) return null;
    const limit = new AbortController();
    const timeout = setTimeout(() => limit.abort(), 7_000);
    const request = AbortSignal.any([signal, limit.signal]);
    const coordinates = anchorsForBounds(bounds);
    const columns = new Map();
    let next = 0;
    const demLoad = dem.ensure(bounds, MAP_DEM_REFERENCE_ZOOM, () => !request.aborted && !destroyed, () => {}).catch(() => false);
    const meteo = Promise.all(Array.from({length:Math.min(6, coordinates.length)}, async () => {
      while (!request.aborted && !destroyed && next < coordinates.length) {
        const {id,lat,lon} = coordinates[next++];
        const result = await profile(product, lat, lon, run, request);
        if (!request.aborted && result?.runTime === run) columns.set(id, result.rows.find(row => row.time === valid) ?? null);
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
    const blend = createAnchoredTerrainOffset(columns);
    return (_x: number, _y: number, lat: number, lon: number) => blend(lat, lon, dem.sample(lat, lon, MAP_DEM_REFERENCE_ZOOM));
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
