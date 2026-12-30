<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { map } from '@windy/map';
  import store from '@windy/store';
  import products from '@windy/products';
  import { register, release, singleclick } from '@windy/singleclick';
  import { createFullRenderingParams, getDataZoom } from '@windy/renderUtils';
  import { applyUrlTemplate } from '@windy/tileHelpers';
  import { fetchImageBlob, extractTileHeader } from '@windy/tileLayerSource';
  import { rawDataToCanvasImageSource, getImageData } from '@windy/imageFetch';
  import { getElevation, getMeteogramForecastData } from '@windy/fetch';
  import config from './pluginConfig';
  import { mountControllerDock } from './controllerDock.mjs';
  import { HOUR, LEVELS, nearestRow, pointForecast } from './fog.mjs';
  import { createTerrainSupport, TERRAIN_MIN_ZOOM } from './terrainSupport';
  import { terrainOffset, forecastEstimate, withMapVisibility } from './terrainFog.mjs';
  import { fogViewKey, mountFogCanvas, setFogCanvasVisible, sizeFogCanvas } from './fogOverlay.mjs';
  import { renderFogRaster } from './fogRaster.mjs';
  import { loadFogGrid } from './fogMap.mjs';
  import { createWindyTileReader } from './windyTileReader.mjs';

  type Coordinate = { lat: number; lon: number };
  let panel: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let zoom = 0;
  let minimized = false, mapLoading = false, pointLoading = false;
  let product = '', timestamp = Date.now(), mapError = '', pointError = '';
  let frame: any = null, rows: any[] = [], current: any = null;
  let location: Coordinate | null = null;
  let disposeDock = () => {};
  let mapRequest: AbortController | null = null, pointRequest: AbortController | null = null;
  let delay: ReturnType<typeof setTimeout>, refreshClock: ReturnType<typeof setInterval>;
  let timestampListener: any, productListener: any;
  let active = false;
  let outlook: any[] = [];
  let pointRun: number | null = null;
  const terrainSupport = createTerrainSupport((model, coordinate, signal) =>
    getMeteogramForecastData(model, { ...coordinate, step: 1 }, undefined, { abortSignal: signal }));

  const local = (time: number) => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const utc = (time: number) => new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const temp = (value: number | null) => value === null ? '—' : value.toFixed(1) + ' °C';
  const speed = (value: number | null) => value === null ? '—' : value.toFixed(1) + ' m/s';
  const distance = (value: number) => value < 1000 ? Math.round(value) + ' m' : (value / 1000).toFixed(1) + ' km';
  $: displayedRows = rows.map(row => withMapVisibility(row, frame, location, pointRun));
  $: current = nearestRow(displayedRows, timestamp);
  $: outlook = current ? displayedRows.filter(row => row.time >= current.time && row.time <= current.time + 24 * HOUR) : [];
  $: estimate = current?.estimate;
  $: modelLabel = products[product]?.modelName ?? (product.toUpperCase() || 'Unavailable');

  function mountLoading(element: HTMLElement) {
    map.getContainer().appendChild(element);
    return { destroy: () => element.remove() };
  }

  function clearMap() {
    clearTimeout(delay);
    mapRequest?.abort();
    mapRequest = null;
    frame = null;
    mapLoading = false;
    setFogCanvasVisible(canvas, false);
  }

  function scheduleMap() {
    clearMap();
    zoom = map.getZoom();
    mapError = '';
    if (!active) return;
    mapLoading = true;
    delay = setTimeout(() => void redraw(), 170);
  }

  async function redraw() {
    const request = new AbortController();
    mapRequest = request;
    const requestedView = fogViewKey(map);
    const timeout = setTimeout(() => { request.abort(); if (mapRequest === request) { mapRequest = null; mapLoading = false; mapError = 'Map forecast timed out. Tap Refresh to retry.'; } }, 20_000);
    const reader = createWindyTileReader({ fetchImageBlob, extractTileHeader, decodeImage: rawDataToCanvasImageSource, readPixels: getImageData });
    try {
      const next = await loadFogGrid({ map, models: products, modelId: product, timestamp,
        createParams: createFullRenderingParams, getDataZoom, urlTemplate: applyUrlTemplate, reader, signal: request.signal,
        terrain: terrainSupport.prepare });
      if (request.signal.aborted || mapRequest !== request) return;
      if (requestedView !== fogViewKey(map)) { scheduleMap(); return; }
      const raster = renderFogRaster(next, next.viewport.x, next.viewport.y);
      sizeFogCanvas(canvas, next.viewport);
      canvas.width = raster.width;
      canvas.height = raster.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Map shading is unavailable on this device.');
      ctx.putImageData(new ImageData(raster.image, raster.width, raster.height), 0, 0);
      canvas.dataset.fogZoom = String(zoom);
      canvas.dataset.fogCols = String(next.cols);
      canvas.dataset.fogRows = String(next.rows);
      canvas.dataset.windSamples = String(next.windy);
      canvas.dataset.availableSamples = String(next.available);
      canvas.dataset.terrainSamples = String(next.adjusted);
      canvas.dataset.visibilitySamples = String(next.visibilityCount);
      setFogCanvasVisible(canvas, next.available > 0);
      frame = next;
    } catch (error) {
      if (mapRequest === request && !request.signal.aborted) mapError = error instanceof Error ? error.message : 'Map forecast unavailable.';
    } finally {
      reader.destroy();
      clearTimeout(timeout);
      if (mapRequest === request) {
        mapRequest = null;
        mapLoading = false;
      }
    }
  }

  async function fetchElevation(coordinate: Coordinate, signal: AbortSignal): Promise<number | null> {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    try {
      const response: any = await getElevation(coordinate.lat, coordinate.lon, { abortSignal: limit });
      const height = [response?.data, response?.data?.data, response?.value].find(value => typeof value === 'number' && Number.isFinite(value));
      if (typeof height === 'number') return height;
    } catch {}
    return terrainSupport.elevationAt(coordinate, signal);
  }

  async function loadPoint() {
    pointRequest?.abort();
    if (!active || !location) return;
    const request = new AbortController();
    pointRequest = request;
    rows = [];
    pointRun = null;
    pointError = '';
    pointLoading = true;
    const timeout = setTimeout(() => { request.abort(); if (pointRequest === request) { pointRequest = null; pointLoading = false; pointError = 'Point forecast timed out. Tap Refresh to retry.'; } }, 15_000);
    try {
      const [response, elevation] = await Promise.all([
        getMeteogramForecastData(product, { ...location, step: 1 }, undefined, { abortSignal: request.signal }),
        fetchElevation(location, request.signal).catch(() => null),
      ]);
      if (pointRequest !== request || request.signal.aborted) return;
      const result = pointForecast(response);
      if (!result.rows.some(row => row.risk)) throw new Error('Temperature or dew point is unavailable for this model and location.');
      rows = result.rows.map(raw => ({ ...raw, estimate: forecastEstimate(raw, terrainOffset(raw, elevation)) }));
      pointRun = result.runTime;
    } catch (error) {
      if (pointRequest === request && !request.signal.aborted) pointError = error instanceof Error ? error.message : 'Point forecast unavailable.';
    } finally {
      clearTimeout(timeout);
      if (pointRequest === request) { pointRequest = null; pointLoading = false; }
    }
  }

  function choosePoint(value: any) {
    const lat = Number(value?.lat ?? value?.latlng?.lat);
    const lon = Number(value?.lon ?? value?.lng ?? value?.latlng?.lng);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon)) return;
    location = { lat, lon: ((lon + 180) % 360 + 360) % 360 - 180 };
    minimized = false;
    void loadPoint();
  }

  function clearPoint() {
    pointRequest?.abort();
    pointRequest = null;
    pointLoading = false;
    pointError = '';
    rows = [];
    pointRun = null;
    location = null;
  }

  function zoomToShading() {
    if (map.getZoom() < TERRAIN_MIN_ZOOM) map.setZoom(TERRAIN_MIN_ZOOM);
  }

  function refresh() {
    scheduleMap();
    if (location) void loadPoint();
  }

  export const onopen = (value: unknown) => {
    minimized = false;
    choosePoint(value);
  };

  onMount(() => {
    active = true;
    disposeDock = mountControllerDock(panel);
    canvas = document.createElement('canvas');
    canvas.dataset.fogForecastMap = '';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { position: 'absolute', top: '0', left: '0', pointerEvents: 'none', zIndex: '0', imageRendering: 'pixelated' });
    setFogCanvasVisible(canvas, false);
    mountFogCanvas(canvas, map);
    timestamp = Number(store.get('timestamp')) || Date.now();
    product = String(store.get('product') || '');
    timestampListener = store.on('timestamp', () => { timestamp = Number(store.get('timestamp')); scheduleMap(); });
    productListener = store.on('product', () => { product = String(store.get('product') || ''); refresh(); });
    map.on('movestart', clearMap);
    map.on('moveend', scheduleMap);
    map.on('resize', scheduleMap);
    singleclick.on(config.name, choosePoint);
    register(config.name, 'high');
    refreshClock = setInterval(() => { if (!document.hidden) refresh(); }, 5 * 60_000);
    refresh();
  });

  onDestroy(() => {
    if (!active) return;
    active = false;
    clearMap();
    clearPoint();
    clearInterval(refreshClock);
    map.off('movestart', clearMap);
    map.off('moveend', scheduleMap);
    map.off('resize', scheduleMap);
    singleclick.off(config.name, choosePoint);
    release(config.name, 'high');
    if (timestampListener != null) store.off(timestampListener);
    if (productListener != null) store.off(productListener);
    canvas?.remove();
    terrainSupport.destroy();
    disposeDock();
    panel?.remove();
  });
</script>

{#if mapLoading}
  <div class="map-status" use:mountLoading role="status"><span class="spinner" aria-hidden="true"></span>Updating fog map…</div>
{/if}
<div class="fog-dock" bind:this={panel}>
  {#if minimized}
    <button type="button" class="restore" aria-expanded="false" on:click={() => minimized = false}><span aria-hidden="true">🌫️</span> Fog Forecast <span aria-hidden="true">＋</span></button>
  {:else}
    <section class="fog-panel" aria-label="Fog Forecast">
      <header class="panel-head">
        <div class="heading"><h2>Fog Forecast</h2><p class="model" data-testid={frame ? "fog-map-ready" : undefined}>{modelLabel}{#if frame} <span aria-hidden="true">·</span> Valid {local(frame.valid)}{/if}</p></div>
        <div class="header-actions">
          <button type="button" class="refresh" on:click={() => { terrainSupport.retry(); refresh(); }}>Refresh</button>
          <button type="button" class="minimize" aria-expanded="true" aria-label="Minimize Fog Forecast" on:click={() => minimized = true}>−</button>
        </div>
      </header>
      {#if zoom < TERRAIN_MIN_ZOOM}
        <div class="zoom-hint" data-testid="fog-zoom-hint">
          <p>Zoom in for terrain detail.</p>
          <button type="button" on:click={zoomToShading}>Zoom in</button>
        </div>
      {/if}
      {#if mapError}
        <p class="message warning" role="status">{mapError}</p>
      {:else if frame}
        <div class="fog-key" aria-label="Fog likelihood colours">
          {#if frame.available}
            <span><i class="fog-key-low" aria-hidden="true"></i> Low</span>
            <span><i aria-hidden="true"></i> Elevated</span>
            <span><i class="fog-key-high" aria-hidden="true"></i> High</span>
          {/if}
          {#if frame.available && frame.available < frame.cols * frame.rows}
            <span><i class="fog-key-unknown" aria-hidden="true"></i> No estimate</span>
          {/if}
        </div>
        {#if !frame.available}
          <p class="message">Surface data unavailable in this view.</p>
        {:else}
          <p class="message" data-testid="fog-source">{frame.adjusted === 0 ? 'Model surface' : frame.adjusted === frame.available ? 'Terrain adjusted' : 'Terrain adjusted where available · model surface elsewhere'}{#if !frame.visibilityCount} · No visibility data{:else if frame.visibilityCount < frame.available} · Partial visibility data{/if}</p>
          {#if !frame.elevated}<p class="message">Low fog likelihood in sampled areas.</p>{/if}
          {#if frame.windy < frame.available}
            <p class="message">Wind is unavailable in some areas.</p>
          {/if}
        {/if}
      {/if}
      <div class="point">
        {#if location}
          <div class="point-head">
            <strong>{location.lat.toFixed(2)}°, {location.lon.toFixed(2)}°</strong>
            <button type="button" class="minimize" aria-label="Clear selected location" on:click={clearPoint}>×</button>
          </div>
          {#if pointLoading}
            <p role="status" class="message">Loading point forecast…</p>
          {:else if pointError}
            <p role="status" class="message warning">{pointError}</p>
          {:else if current}
            {#if estimate}
            <div class="point-result" data-testid="fog-point-ready">
              <strong class="risk-badge" style:--risk={estimate?.risk ? LEVELS[estimate.risk.level].color : undefined}>{estimate?.risk ? LEVELS[estimate.risk.level].label + ' likelihood' : 'Likelihood unavailable'}</strong>
              <time datetime={new Date(current.time).toISOString()}>{local(current.time)}</time>
            </div>
            <p class="message" data-testid="fog-terrain-point">{estimate.adjusted ? 'Terrain-adjusted forecast' : 'Model surface forecast'}</p>
            <dl class="point-values" aria-label="Selected point values">
              <div><dt>Temperature</dt><dd>{temp(estimate.temperature)}</dd></div>
              <div><dt>Dew point</dt><dd>{temp(estimate.dewPoint)}</dd></div>
              <div><dt>T − Td</dt><dd>{temp(estimate.risk?.spread ?? null)}</dd></div>
            </dl>
            <p class="message point-weather">Model wind {speed(estimate.wind)}{#if estimate.visibility !== null} · Visibility {distance(estimate.visibility)}{:else} · Visibility unavailable{/if}</p>
            {:else}
              <p class="message" data-testid="fog-point-unsupported">Surface data unavailable at this time.</p>
            {/if}
            <details>
              <summary>Next 24 hours</summary>
              {#if pointRun}<p class="message">Point model run {utc(pointRun)}</p>{/if}
              <div class="table-wrap">
                <table>
                  <thead><tr><th scope="col">Valid time</th><th scope="col">T − Td</th><th scope="col">Visibility</th><th scope="col">Likelihood</th></tr></thead>
                  <tbody>
                    {#each outlook as row (row.time)}
                      {@const shown = row.estimate}
                      <tr><td><button type="button" on:click={() => store.set('timestamp', row.time)}>{local(row.time)}</button></td><td>{temp(shown?.risk?.spread ?? null)}</td><td>{row.visibility === null ? '—' : distance(row.visibility)}</td><td style:color={shown?.risk ? LEVELS[shown?.risk.level].color : undefined}>{shown?.risk ? LEVELS[shown?.risk.level].label : '—'}</td></tr>
                    {/each}
                  </tbody>
                </table>
                {#if outlook.some(row => row.visibility === null)}<p class="message">Without visibility, likelihood is capped at Elevated.</p>{/if}
                {#if outlook.some(row => row.estimate && !row.estimate.adjusted)}<p class="message">* Model surface</p>{/if}
              </div>
            </details>
          {:else}
            <p class="message">Point data unavailable at the selected time.</p>
          {/if}
        {:else}
          <p class="message pick">Tap the map for a point forecast.</p>
        {/if}
      </div>
      <details class="method">
        <summary>How likelihood is estimated</summary>
        <p>{#if frame?.run}Map model run: {utc(frame.run)}. {/if}High requires model visibility below 1 km and T − Td ≤ 1 °C. Elevated means T − Td ≤ 0.5 °C in any wind, or ≤ 1.5 °C with light wind (≤ 5 m/s) or visibility below 1 km. Terrain correction uses supported temperature and dew point profiles. Wind and visibility stay at model level. Rain or dust can also limit visibility. These categories are uncalibrated.</p>
      </details>
    </section>
  {/if}
</div>

<style>
  .fog-dock{position:fixed;left:14px;bottom:108px;z-index:10000;width:330px;max-width:calc(100vw - 28px);color:#f3f7fd;color-scheme:dark;font:13px/1.4 system-ui,sans-serif}
  .fog-panel,.restore{background:#152234;border:1px solid #52647c;border-radius:12px;box-shadow:0 4px 20px #0007}
  .fog-panel{padding:12px;max-height:calc(100dvh - 122px);overflow:auto;box-sizing:border-box;overscroll-behavior:contain}
  .panel-head,.header-actions,.point-head,.point-result,.zoom-hint{display:flex;align-items:center;justify-content:space-between;gap:8px}
  .heading{min-width:0}
  h2{font:700 17px/1.2 system-ui,sans-serif;margin:0;color:#f2f7ff}
  .model{margin:4px 0 0;color:#c4d2e4;font-size:12px;overflow-wrap:anywhere}
  button{background:#23354c;color:#f3f7fd;border:1px solid #52647c;border-radius:7px;padding:5px 9px;min-height:34px;font:600 12px/1.2 system-ui,sans-serif;cursor:pointer}
  button:hover{background:#2d4663}
  button:focus-visible,summary:focus-visible{outline:2px solid #8ce5ee;outline-offset:2px}
  .minimize{min-width:36px;font-size:18px;line-height:1}
  .restore{display:flex;align-items:center;gap:8px;padding:8px 12px}
  .zoom-hint{margin-top:8px;font-size:12px;color:#cfdbeb}
  .zoom-hint button{flex:none}
  .fog-key{position:static;display:flex;flex-wrap:wrap;gap:6px 10px;margin:9px 0 0;padding:0;background:transparent;font-size:12px;font-weight:600}
  .fog-key span{display:flex;align-items:center;gap:5px;color:#dbe9fa;background:transparent}
  .fog-key i{display:inline-block;width:12px;height:12px;border-radius:3px;background:#39cfe3}
  .fog-key .fog-key-high{background:#ac4fe4}
  .fog-key .fog-key-low{background:transparent;box-shadow:inset 0 0 0 1px #a4b5c9}
  .fog-key .fog-key-unknown{background:radial-gradient(circle,#dbe9fa 1px,transparent 1.2px) 0 0/4px 4px,#425266}
  p{margin:0}.message{color:#c4d2e4;font-size:12px;margin:6px 0 0}.warning{color:#ffd39c}
  .point{border-top:1px solid #3a4a62;margin-top:10px;padding-top:7px}
  .point-head strong{font-size:12px;color:#c8d8eb}
  .point-result{margin:7px 0 4px;flex-wrap:wrap}.point-result time{color:#c4d2e4;font-size:11px}
  .risk-badge{border-radius:6px;background:#23354c;color:var(--risk,#f3f7fd);padding:4px 7px;font-size:12px}
  .point-values{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:7px 0 0}
  .point-values div{padding:6px;background:#1d2e44;border-radius:6px}
  .point-values dt{font-size:11px;color:#c4d2e4}
  .point-values dd{margin:2px 0 0;font-weight:650;font-variant-numeric:tabular-nums}
  .point-weather{font-variant-numeric:tabular-nums}
  details{margin:7px 0 0}summary{cursor:pointer;color:#cde7fc;font-size:12px;padding:4px 0}
  .method p{font-size:12px;color:#c4d2e4;margin:5px 0 0}
  .table-wrap{max-height:190px;overflow:auto}
  table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:12px}
  th,td{padding:3px 2px;text-align:left;border-bottom:1px solid #3a4a62}
  td button{padding:3px 2px;font-size:inherit;border:0;background:transparent;text-decoration:underline}
  .map-status{position:absolute;z-index:1000;top:max(64px,20%);left:50%;transform:translateX(-50%);pointer-events:none;display:flex;gap:7px;align-items:center;padding:8px 11px;border-radius:8px;background:#111c2aed;color:#f1f7ff;font:600 12px system-ui,sans-serif;white-space:nowrap}
  .spinner{width:12px;height:12px;border:2px solid #415471;border-top-color:#83ecf3;border-radius:50%;animation:spin .8s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  @media(prefers-reduced-motion:reduce){.spinner{animation:none}}
  @media(max-width:600px){
    .fog-dock{left:8px;bottom:calc(105px + env(safe-area-inset-bottom,0px));width:calc(100% - 16px);max-width:none}
    .fog-dock:global(.mobile-docked){position:relative;left:auto;bottom:auto;width:auto;margin:4px 8px calc(8px + env(safe-area-inset-bottom,0px))}
    .fog-panel{padding:8px 10px;max-height:min(39dvh,340px)}
    .header-actions button,.point-head button,.restore,.zoom-hint button{min-height:44px}
    .minimize{min-width:44px}
  }
</style>
