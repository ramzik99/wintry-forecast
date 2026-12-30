import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseFog, instant, nearestRow, pointForecast, toCelsius, HOUR } from '../src/fog.mjs';
import { terrainOffset, diagnoseAtTerrain, blendedOffset, withMapVisibility } from '../src/terrainFog.mjs';
import { renderFogRaster, UNAVAILABLE } from '../src/fogRaster.mjs';
import { loadFogGrid, fogGridSize, MAX_FOG_SAMPLES } from '../src/fogMap.mjs';

test('fog likelihood uses the surface spread and wind without treating missing data as dry', () => {
  assert.deepEqual(diagnoseFog(8, 7.5, 5), { spread: 0.5, level: 1, hasWind: true });
  assert.equal(diagnoseFog(8, 7.5, 7).level, 1);
  assert.equal(diagnoseFog(8, 7.5, null).level, 1);
  assert.equal(diagnoseFog(8, 7.5, 10).level, 1);
  assert.equal(diagnoseFog(8, 6, 1).level, 0);
  assert.equal(diagnoseFog(8, 9, 1), null);
  assert.equal(diagnoseFog(8, null, 1), null);
  assert.equal(toCelsius(273.15, 'K'), 0);
  assert.equal(toCelsius(0, '°C'), 0);
});

test('point data preserves forecast times, zero visibility and missing values', () => {
  const run = '2026-12-05T00:00:00Z', start = Date.parse(run);
  const data = { hours:[0, 1, 3, 12], 'temp-surface':[278, 278, 280, 281], 'dewpoint-surface':[278, null, 279, 280],
    'wind_u-surface':[3, 0, 0, 0], 'wind_v-surface':[4, 0, 0, 0], 'visibility-surface':[0, null, 500, 900] };
  const response = { data: { data, header: { refTime: run } } };
  const { rows, runTime } = pointForecast(response);
  assert.equal(runTime, start);
  assert.equal(instant('2026/12/05/00'), start);
  assert.equal(instant('202612050000'), start);
  assert.equal(rows[0].wind, 5);
  assert.equal(rows[0].visibility, 0);
  assert.equal(rows[1].risk, null);
  assert.equal(nearestRow(rows, start + 2.5 * HOUR).time, start + 3 * HOUR);
  assert.equal(nearestRow(rows, start + 7 * HOUR), null);
  assert.equal(nearestRow(rows, start - 1), null);
  assert.equal(pointForecast({ data: { data: { ...data, hours:[0, 2, 1, 4] }, header: { refTime: run } } }).rows.length, 0);
});

const valid = Date.parse('2026-12-05T00:00:00Z');
function fixture() {
  const map = { getSize:()=>({x:45,y:45}), getZoom:()=>6, containerPointToLatLng:()=>({lat:32,lng:36}) };
  const models = { ecmwf: { overlays:['temp','dewpoint','wind'], getCalendar:async()=>({timestamps:[valid,valid+HOUR]}) } };
  const getTile = name => ({
    valid:true, width:2, height:2, pixels:new Uint8ClampedArray(16), header:{
      decoderRmin: name==='temp'?279 : name==='dewpoint'?278.6 : 3, decoderRstep:0,
      decoderGmin:4, decoderGstep:0,
    },
  });
  return {
    map, models, modelId:'ecmwf', timestamp:valid,
    createParams:async (overlay, options)=>({...options, path:'2026120500', refTime:valid, fullPath:overlay}),
    getDataZoom:()=>3, urlTemplate:path=>path, reader:{get:async path=>({value:getTile(path)})}, terrain:async()=>()=>({temperature:0,dewPoint:0}), signal:new AbortController().signal,
  };
}

test('map grid collocates native fields and uses both wind components', async () => {
  const options = fixture();
  const calls = [];
  const get = options.reader.get;
  options.reader.get = async (...args) => { calls.push(args[0]); return get(...args); };
  const grid = await loadFogGrid(options);
  assert.equal(grid.cols, 12);
  assert.equal(grid.rows, 12);
  assert.equal(grid.available, 144);
  assert.equal(grid.windy, 144);
  assert.equal(grid.elevated, 144);
  assert.deepEqual(calls.sort(), ['dewpoint','temp','wind']);
  assert.equal(grid.valid, valid);
  assert.equal(grid.classes[0], 1);
  options.models.ecmwf.overlays.pop();
  const weak = await loadFogGrid(options);
  assert.equal(weak.windy, 0);
  assert.equal(weak.classes[0], 1);
});

test('different forecast frames and model fallback are rejected', async () => {
  const options = fixture();
  const create = options.createParams;
  options.createParams = async (field, input) => ({ ...await create(field, input), path:field==='dewpoint'?'2026120501':'2026120500' });
  await assert.rejects(loadFogGrid(options), /different forecast frames/);
  options.createParams = async (field, input) => ({ ...await create(field, input), product:'gfs' });
  await assert.rejects(loadFogGrid(options), /selected surface forecast/);
  await assert.rejects(loadFogGrid({...fixture(), timestamp:valid-HOUR}), /Outside/);
});

test('terrain offsets use an inversion and leave the source sample alone', () => {
  const raw = Object.freeze({ temperature:5, dewPoint:4.7, wind:2, modelElevation:1000,
    levels:[{height:900,temperature:20,dewPoint:5},{height:1202,temperature:7,dewPoint:5.7}],
    risk:diagnoseFog(5,4.7,2),
  });
  const offset = terrainOffset(raw, 1100);
  assert.equal(offset.temperature, 1);
  assert.equal(offset.dewPoint, 0.5);
  const estimate = diagnoseAtTerrain(raw, offset);
  assert.equal(diagnoseAtTerrain(raw, null), null);
  assert.equal(estimate.temperature, 6);
  assert.equal(estimate.dewPoint, 5.2);
  assert.equal(estimate.risk.level, 1);
  assert.equal(raw.risk.level, 1);
  assert.equal(raw.temperature, 5);
  assert.equal(terrainOffset(raw, 800), null);
  assert.equal(terrainOffset(raw, 1400), null);
  assert.equal(terrainOffset(raw, 995), null);
  assert.deepEqual(terrainOffset(raw, 1000), { temperature:0, dewPoint:0 });
  assert.equal(terrainOffset({ ...raw, levels:[{height:2000,temperature:0,dewPoint:-2}] }, 1100), null);
  assert.deepEqual(blendedOffset([raw,raw,raw,raw], 0.5, 0.5, 2, 1100), offset);
  assert.equal(blendedOffset([raw,null,null,raw], 0.5, 0.5, 2, 1100), null);
});

test('terrain fallback preserves valid surface cells and identifies missing weather', async () => {
  const complete = await loadFogGrid(fixture());
  const adjusted = await loadFogGrid({ ...fixture(), terrain:async()=>x=>x < 0.4
    ? {temperature:2,dewPoint:0}
    : x < 0.6 ? {temperature:0,dewPoint:0} : null });
  assert.equal(adjusted.available, 144);
  assert.equal(adjusted.adjusted, 84);
  assert.equal(adjusted.elevated, 84);
  assert.equal(complete.elevated, 144);
  assert.deepEqual([...adjusted.classes.slice(0,12)], [0,0,0,0,0,1,1,1,1,1,1,1]);
  const missing = await loadFogGrid({...fixture(), terrain:async()=>null});
  assert.equal(missing.available, 144);
  assert.equal(missing.adjusted, 0);
  assert.deepEqual(missing.classes, complete.classes);
  const absent = await loadFogGrid({...fixture(),reader:{get:async()=>null}});
  assert.equal(absent.available, 0);
  assert.ok(absent.classes.every(value=>value === UNAVAILABLE));
});

test('forecast raster keeps categorical edges and confines stippling to missing cells', () => {
  const frame = { cols:4, rows:1, classes:new Uint8Array([0, 1, 2, UNAVAILABLE]) };
  const result = renderFogRaster(frame, 40, 13);
  const { image, width, height } = result;
  const pixel = (x,y) => [...image.slice((y*width+x)*4,(y*width+x)*4+4)];
  assert.equal(width,40);
  assert.equal(height,13);
  for(let y=0;y<height;y++){
    assert.deepEqual(pixel(9,y), [0,0,0,0]);
    assert.deepEqual(pixel(10,y), [57,207,227,148]);
    assert.deepEqual(pixel(19,y), [57,207,227,148]);
    assert.deepEqual(pixel(20,y), [172,79,228,204]);
    assert.deepEqual(pixel(29,y), [172,79,228,204]);
    assert.deepEqual(pixel(39,y), [0,0,0,0]);
  }
  assert.deepEqual(pixel(30,0), [0,0,0,0]);
  const dotted = renderFogRaster(frame, 56, 14);
  assert.deepEqual([...dotted.image.slice(42*4,43*4)], [228,232,239,77]);
  const missing = renderFogRaster({cols:1,rows:1,classes:new Uint8Array([UNAVAILABLE]),available:0},56,14);
  assert.ok(missing.image.every(value=>value===0));
  const large = renderFogRaster(frame, 3840, 2160);
  assert.equal(large.width,1600);
  assert.equal(large.height,900);
});

test('screen sampling increases near the ground and remains bounded on large displays', () => {
  assert.deepEqual(fogGridSize(390, 844, 9), { cols:98, rows:211 });
  assert.deepEqual(fogGridSize(390, 844, 8), { cols:98, rows:211 });
  assert.deepEqual(fogGridSize(900, 600, 9), { cols:300, rows:200 });
  for (const [width,height] of [[1365,1000],[3840,2160],[100,1_000_000],[1_000_000,1]]) {
    const {cols,rows} = fogGridSize(width,height,12);
    assert.ok(cols > 0 && rows > 0 && cols * rows <= MAX_FOG_SAMPLES);
  }
});

test('cancelling a queued tile request prevents a stale viewport from completing', async () => {
  const options = fixture();
  const controller = new AbortController();
  const get = options.reader.get;
  options.reader.get = async (...args) => {
    controller.abort();
    return get(...args);
  };
  await assert.rejects(loadFogGrid({ ...options, signal:controller.signal }), { name:'AbortError' });
});

test('zoom changes screen detail without changing the weather tile sampling resolution', async () => {
  const options = fixture();
  options.map.getSize = () => ({x:550,y:550});
  const renderZooms = [];
  options.getDataZoom = (_params, zoom) => { renderZooms.push(zoom);return 3; };
  options.map.getZoom = () => 8;
  const wide = await loadFogGrid(options);
  options.map.getZoom = () => 11;
  const detailed = await loadFogGrid(options);
  assert.ok(detailed.cols > wide.cols);
  assert.equal(renderZooms.length, 6);
  assert.equal(new Set(renderZooms).size, 1);
  assert.ok(wide.classes.every(value=>value===1) && detailed.classes.every(value=>value===1));
});

test('low visibility needs near saturation, and wind does not exclude upslope fog', () => {
  assert.equal(diagnoseFog(8,7,14,999).level,2);
  assert.equal(diagnoseFog(8,7,2,1000).level,1);
  assert.equal(diagnoseFog(8,3,1,100).level,0);
  assert.equal(diagnoseFog(8,8,14,null).level,1);
  assert.equal(diagnoseFog(8,8,1,-1).level,1);
  assert.equal(diagnoseFog(8,8,1,0).level,2);
  assert.equal(diagnoseFog(8,6.8,10,900).level,1);
  assert.equal(diagnoseFog(8,7,null,null).level,0);
});

test('visibility must match the forecast frame, and remains optional', async () => {
  const opts = fixture();
  opts.models.ecmwf.overlays.push('visibility');
  const create = opts.createParams;
  const grid = await loadFogGrid(opts);
  assert.equal(grid.visibilityCount,grid.available);
  const raw = { temperature: 5, dewPoint: 5, wind: 12, visibility: null, risk: diagnoseFog(5,5,12) };
  const row = { ...raw, time: valid, estimate: raw };
  const place = {lat:32, lon:36};
  assert.equal(withMapVisibility(row,grid,place,valid).estimate.risk.level,2);
  assert.equal(withMapVisibility(row,grid,place,valid-HOUR),row);
  assert.equal(withMapVisibility({...row,time:valid+HOUR},grid,place,valid).visibility,null);
  assert.equal(withMapVisibility(row,grid,{lat:0,lon:-140},valid),row);
  assert.equal(row.visibility,null);
  assert.equal(grid.classes[0],2);
  for (const change of [{path:'2026120501'}, {refTime:valid-HOUR}]) {
    opts.createParams = async (field, input) => ({...await create(field,input), ...(field==='visibility' ? change : {})});
    const result = await loadFogGrid(opts);
    assert.equal(result.visibilityCount,0);
    assert.equal(result.classes[0],1);
  }
  opts.createParams = (field,input) => field==='visibility' ? Promise.reject(Error('missing')) : create(field,input);
  assert.equal((await loadFogGrid(opts)).classes[0],1);
});
