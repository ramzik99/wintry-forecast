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
  import { terrainOffset, diagnoseAtTerrain } from './terrainFog.mjs';
  import { loadFogGrid } from './fogMap.mjs';
  import { createWindyTileReader } from './windyTileReader.mjs';

  type Coordinate = { lat: number; lon: number };
  let panel: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let terrainEnabled = true, zoom = 0;
  let shading = true, minimized = false, mapLoading = false, pointLoading = false;
  let product = '', timestamp = Date.now(), mapError = '', pointError = '';
  let frame: any = null, rows: any[] = [], current: any = null;
  let location: Coordinate | null = null;
  let disposeDock = () => {};
  let mapRequest: AbortController | null = null, pointRequest: AbortController | null = null;
  let delay: ReturnType<typeof setTimeout>, refreshClock: ReturnType<typeof setInterval>;
  let timestampListener: any, productListener: any;
  let active = false;
  let outlook: any[] = [];
  let pointRun: number | null = null, actualElevation: number | null = null;
  const terrainSupport = createTerrainSupport((model, coordinate, signal) =>
    getMeteogramForecastData(model, { ...coordinate, step: 1 }, undefined, { abortSignal: signal }));

  const local = (time: number) => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const utc = (time: number) => new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const temp = (value: number | null) => value === null ? '—' : value.toFixed(1) + ' °C';
  const speed = (value: number | null) => value === null ? '—' : value.toFixed(1) + ' m/s';
  const distance = (value: number) => value < 1000 ? Math.round(value) + ' m' : (value / 1000).toFixed(1) + ' km';
  $: current = nearestRow(rows, timestamp);
  $: outlook = current ? rows.filter(row => row.time >= current.time && row.time <= current.time + 24 * HOUR) : [];
  $: estimate = current && terrainEnabled ? current.estimate : current;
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
    if (canvas) canvas.hidden = true;
  }

  function scheduleMap() {
    clearMap();
    zoom = map.getZoom();
    mapError = '';
    if (!active || !shading) return;
    mapLoading = true;
    delay = setTimeout(() => void redraw(), 170);
  }

  async function redraw() {
    const request = new AbortController();
    mapRequest = request;
    const timeout = setTimeout(() => { request.abort(); if (mapRequest === request) { mapRequest = null; mapLoading = false; mapError = 'Map forecast timed out. Tap Refresh to retry.'; } }, 20_000);
    const reader = createWindyTileReader({ fetchImageBlob, extractTileHeader, decodeImage: rawDataToCanvasImageSource, readPixels: getImageData });
    try {
      const next = await loadFogGrid({ map, models: products, modelId: product, timestamp,
        createParams: createFullRenderingParams, getDataZoom, urlTemplate: applyUrlTemplate, reader, signal: request.signal,
        terrain: terrainEnabled ? terrainSupport.prepare : null });
      if (request.signal.aborted || mapRequest !== request) return;
      canvas.width = next.cols;
      canvas.height = next.rows;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Map shading is unavailable on this device.');
      ctx.putImageData(new ImageData(next.image, next.cols, next.rows), 0, 0);
      canvas.dataset.windSamples = String(next.windy);
      canvas.dataset.terrainAdjusted = String(next.adjusted);
      canvas.hidden = false;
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

  function toggleShading() {
    if (shading) scheduleMap();
    else { clearMap(); mapError = ''; }
  }

  async function fetchElevation(coordinate: Coordinate, signal: AbortSignal): Promise<number | null> {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    try {
      const response: any = await getElevation(coordinate.lat, coordinate.lon, { abortSignal: limit });
      return [response?.data, response?.data?.data, response?.value].find(value => typeof value === 'number' && Number.isFinite(value)) ?? null;
    } catch { return null; }
  }

  async function loadPoint() {
    pointRequest?.abort();
    if (!active || !location) return;
    const request = new AbortController();
    pointRequest = request;
    rows = [];
    pointRun = null;
    actualElevation = null;
    pointError = '';
    pointLoading = true;
    const timeout = setTimeout(() => { request.abort(); if (pointRequest === request) { pointRequest = null; pointLoading = false; pointError = 'Point forecast timed out. Tap Refresh to retry.'; } }, 15_000);
    try {
      const [response, elevation] = await Promise.all([
        getMeteogramForecastData(product, { ...location, step: 1 }, undefined, { abortSignal: request.signal }),
        fetchElevation(location, request.signal),
      ]);
      if (pointRequest !== request || request.signal.aborted) return;
      const result = pointForecast(response);
      if (!result.rows.some(row => row.risk)) throw new Error('Temperature or dew point is unavailable for this model and location.');
      rows = result.rows.map(raw => ({ ...raw, estimate: diagnoseAtTerrain(raw, terrainOffset(raw, elevation)) }));
      actualElevation = elevation;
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
    actualElevation = null;
    location = null;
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
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '0' });
    canvas.hidden = true;
    const surface = map.getContainer().querySelector('.maplibregl-canvas-container') || map.getContainer();
    surface.appendChild(canvas);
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
    <button class="restore" on:click={() => minimized = false}>Fog Forecast</button>
  {:else}
    <section class="fog-panel" aria-label="Fog Forecast">
      <header class="panel-head">
        <div><h2>Fog Forecast</h2><p class="model">{modelLabel}{#if frame?.run} · {utc(frame.run)}{/if}</p></div>
        <button type="button" class="minimize" aria-label="Minimize Fog Forecast" on:click={() => minimized = true}>−</button>
      </header>
      <div class="toolbar">
        <label><input type="checkbox" bind:checked={shading} on:change={toggleShading} /> Map shading</label>
        <button type="button" class="refresh" on:click={() => { terrainSupport.retry(); refresh(); }}>Refresh</button>
      </div>
      <label class="terrain-switch"><input type="checkbox" bind:checked={terrainEnabled} on:change={toggleShading} /> Actual terrain</label>
      {#if shading}
        <div class="fog-key" aria-label="Fog likelihood colours">
          <span><i aria-hidden="true"></i> Elevated</span>
          <span><i class="fog-key-high" aria-hidden="true"></i> High</span>
        </div>
        {#if mapError}
          <p class="message warning" role="status">{mapError}</p>
        {:else if frame}
          <p class="message" data-testid="fog-map-ready">{local(frame.valid)}{frame.elevated ? '' : ' · No elevated likelihood in sampled area'}</p>
          {#if terrainEnabled}
            {#if zoom < TERRAIN_MIN_ZOOM}
              <p class="message">Model terrain · zoom in for actual terrain shading.</p>
            {:else if frame.adjusted}
              <p class="message" data-testid="fog-terrain-map">Actual terrain adjusted{frame.adjusted + frame.similar < frame.available ? ' where supported · model fallback elsewhere' : ''}.</p>
            {:else}
              <p class="message">Model surface · no supported elevation adjustment in view.</p>
            {/if}
          {/if}
          {#if frame.available < frame.cols * frame.rows || frame.windy < frame.available}
            <p class="message">Some areas have limited model coverage.</p>
          {/if}
        {/if}
      {/if}
      <div class="point">
        {#if location}
          <div class="point-head">
            <strong>{location.lat.toFixed(2)}°, {location.lon.toFixed(2)}°</strong>
            <button type="button" aria-label="Clear selected location" on:click={clearPoint}>×</button>
          </div>
          {#if pointLoading}
            <p role="status" class="message">Loading point forecast…</p>
          {:else if pointError}
            <p role="status" class="message warning">{pointError}</p>
          {:else if current}
            <div class="point-result" data-testid="fog-point-ready">
              <strong style:color={estimate?.risk ? LEVELS[estimate.risk.level].color : undefined}>{estimate?.risk ? LEVELS[estimate.risk.level].label + ' likelihood' : 'Likelihood unavailable'}</strong>
              <time datetime={new Date(current.time).toISOString()}>{local(current.time)}</time>
            </div>
            {#if terrainEnabled}
              <p class="message" data-testid="fog-terrain-point">{estimate.terrain === 'adjusted' ? 'Actual terrain estimate' : estimate.terrain === 'similar' ? 'Actual and model elevations are similar' : 'Model surface estimate · terrain correction unavailable'}</p>
            {/if}
            {#if actualElevation !== null || current.modelElevation !== null}
              <p class="message" data-testid="fog-point-elevation">Actual terrain {actualElevation === null ? '—' : Math.round(actualElevation) + ' m'} · Model {current.modelElevation === null ? '—' : Math.round(current.modelElevation) + ' m'}</p>
            {/if}
            <dl data-testid="fog-raw-values">
              <div><dt>Temperature</dt><dd>{temp(current.temperature)}</dd></div>
              <div><dt>Dew point</dt><dd>{temp(current.dewPoint)}</dd></div>
              <div><dt>T − Td</dt><dd>{temp(current.risk?.spread ?? null)}</dd></div>
              <div><dt>Wind</dt><dd>{speed(current.wind)}</dd></div>
              {#if current.visibility !== null}<div><dt>Model visibility</dt><dd>{distance(current.visibility)}</dd></div>{/if}
            </dl>
            {#if terrainEnabled && estimate.terrain === 'adjusted'}
              <dl class="adjusted-values" aria-label="Terrain-adjusted values">
                <div><dt>Adjusted temperature</dt><dd>{temp(estimate.temperature)}</dd></div>
                <div><dt>Adjusted dew point</dt><dd>{temp(estimate.dewPoint)}</dd></div>
                <div><dt>Adjusted T − Td</dt><dd>{temp(estimate.risk?.spread ?? null)}</dd></div>
              </dl>
            {/if}
            <details>
              <summary>Next 24 hours</summary>
              {#if pointRun}<p class="message">Point model run {utc(pointRun)}</p>{/if}
              <div class="table-wrap">
                <table>
                  <thead><tr><th scope="col">Valid time</th><th scope="col">T − Td</th><th scope="col">Likelihood</th></tr></thead>
                  <tbody>
                    {#each outlook as row (row.time)}
                      {@const shown = terrainEnabled ? row.estimate : row}
                      <tr><td><button type="button" on:click={() => store.set('timestamp', row.time)}>{local(row.time)}</button></td><td>{temp(shown.risk?.spread ?? null)}</td><td style:color={shown.risk ? LEVELS[shown.risk.level].color : undefined}>{shown.risk ? LEVELS[shown.risk.level].label : '—'}{terrainEnabled && shown.terrain === 'adjusted' ? ' · adjusted' : ''}</td></tr>
                    {/each}
                  </tbody>
                </table>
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
        <p>Small temperature–dew point spreads indicate near-saturation. Wind moderates the estimate. High likelihood requires a spread of 0.5 °C or less and wind at or below 5 m/s. The actual terrain estimate uses Windy’s vertical temperature and dew-point profile where the local height is bracketed. The model input values, wind and visibility are shown as supplied. Local fog can vary within a model grid cell.</p>
      </details>
    </section>
  {/if}
</div>

<style>
  .fog-dock{position:fixed;left:12px;bottom:108px;z-index:10000;width:310px;max-width:calc(100vw - 24px);color:#edf4ff;font:13px/1.4 system-ui,sans-serif}
  .fog-panel,.restore{background:#142032;border:1px solid #52627c;border-radius:12px;box-shadow:0 4px 20px #0006}
  .fog-panel{padding:12px;max-height:calc(100dvh - 145px);overflow:auto;box-sizing:border-box}
  .panel-head,.toolbar,.point-head,.point-result{display:flex;align-items:center;justify-content:space-between;gap:8px}
  h2{font-size:17px;line-height:1.2;margin:0;color:#f2f7ff;letter-spacing:.01em}
  .model{margin:4px 0 0;color:#afc2d9;font-size:11px}
  button{background:#21324b;color:#edf4ff;border:1px solid #52627c;border-radius:6px;padding:4px 8px;font:inherit;cursor:pointer}
  button:focus-visible,summary:focus-visible,input:focus-visible{outline:2px solid #8ce5ee;outline-offset:2px}
  .minimize{min-width:30px}.restore{padding:8px 12px}.toolbar{margin-top:9px}
  label{display:flex;align-items:center;gap:7px;cursor:pointer}
  input{accent-color:#75d7e1;margin:0;width:16px;height:16px}
  .refresh{font-size:11px}
  .terrain-switch{margin-top:6px}
  .fog-key{position:static;display:flex;flex-wrap:wrap;gap:14px;margin:8px 0 0;padding:0;background:transparent;font-size:11px;font-weight:600}
  .fog-key span{display:flex;align-items:center;gap:5px;color:#dbe9fa;background:transparent}
  .fog-key i{display:inline-block;width:10px;height:10px;border-radius:2px;background:#59cad9}
  .fog-key .fog-key-high{background:#c68aee}
  .adjusted-values{padding-top:5px;border-top:1px solid #3a4a62;color:#c9f1f5}
  p{margin:0}.message{color:#b0c5db;font-size:11px;margin:6px 0 0}.warning{color:#ffd39c}.pick{font-size:12px}
  .point{border-top:1px solid #3a4a62;margin-top:9px;padding-top:8px}
  .point-head strong{font-size:12px;color:#c8d8eb}
  .point-result{margin:8px 0 4px}.point-result time{color:#b8cbe0;font-size:10px}
  dl{margin:4px 0 2px;display:grid;grid-template-columns:1fr 1fr;gap:3px 12px}
  dt{font-size:10px;color:#b0c5db}dd{margin:0;font-variant-numeric:tabular-nums}
  details{margin:7px 0 0}summary{cursor:pointer;color:#bfddf0;font-size:11px}
  .method p{font-size:11px;color:#b0c5db;margin:5px 0 0}
  .table-wrap{max-height:190px;overflow:auto}
  table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:11px}
  th,td{padding:3px 2px;text-align:left;border-bottom:1px solid #3a4a62}
  td button{padding:3px 2px;font-size:inherit;border:0;background:transparent;text-decoration:underline}
  .map-status{position:absolute;z-index:1000;top:max(64px,20%);left:50%;transform:translateX(-50%);pointer-events:none;display:flex;gap:7px;align-items:center;padding:8px 11px;border-radius:8px;background:#111c2aed;color:#f1f7ff;font:600 12px system-ui,sans-serif;white-space:nowrap}
  .spinner{width:12px;height:12px;border:2px solid #415471;border-top-color:#83ecf3;border-radius:50%;animation:spin .8s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  @media(prefers-reduced-motion:reduce){.spinner{animation:none}}
  @media(max-width:600px){
    .fog-dock{left:8px;bottom:8px;width:calc(100vw - 16px);max-width:none}
    .fog-dock:global(.mobile-docked){position:relative;left:auto;bottom:auto;width:auto;margin:4px 8px calc(8px + env(safe-area-inset-bottom,0px))}
    .fog-panel{padding:8px 10px;max-height:48dvh;overscroll-behavior:contain}.toolbar{margin-top:5px}
    .toolbar label,.toolbar button,.minimize{min-height:34px}
  }
</style>
