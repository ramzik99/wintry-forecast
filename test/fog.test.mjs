import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseFog, instant, nearestRow, pointForecast, toCelsius, HOUR } from '../src/fog.mjs';
import { loadFogGrid } from '../src/fogMap.mjs';

test('fog likelihood uses the surface spread and wind without treating missing data as dry', () => {
  assert.deepEqual(diagnoseFog(8, 7.5, 5), { spread: 0.5, level: 2, hasWind: true });
  assert.equal(diagnoseFog(8, 7.5, 7).level, 1);
  assert.equal(diagnoseFog(8, 7.5, null).level, 1);
  assert.equal(diagnoseFog(8, 7.5, 10).level, 0);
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
    getDataZoom:()=>3, urlTemplate:path=>path, reader:{get:async path=>({value:getTile(path)})}, signal:new AbortController().signal,
  };
}

test('map grid collocates native fields and uses both wind components', async () => {
  const options = fixture();
  const grid = await loadFogGrid(options);
  assert.equal(grid.available, 9);
  assert.equal(grid.windy, 9);
  assert.equal(grid.elevated, 9);
  assert.equal(grid.valid, valid);
  assert.deepEqual([...grid.image.slice(0, 4)], [172, 79, 228, 204]);
  options.models.ecmwf.overlays.pop();
  const weak = await loadFogGrid(options);
  assert.equal(weak.windy, 0);
  assert.deepEqual([...weak.image.slice(0, 4)], [57, 207, 227, 148]);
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
