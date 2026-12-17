import test from 'node:test';
import assert from 'node:assert/strict';
import { anchorsForBounds, createAnchoredTerrainOffset } from '../src/terrainAnchors.mjs';

const profile = anchor => ({
  modelElevation:500 + (anchor.id % 6) * 10,
  temperature:8, dewPoint:7,
  levels:[{height:800,temperature:11,dewPoint:6},{height:1300,temperature:4,dewPoint:2}],
});
const rows = bounds => new Map(anchorsForBounds(bounds).map(a => [a.id,profile(a)]));

test('the same location uses the same terrain correction after panning and zooming', () => {
  const wide = rows({ west:32, east:39, north:35, south:29 });
  const close = rows({ west:35.75, east:35.85, north:32.06, south:31.99 });
  assert.ok(wide.size > close.size);
  const a = createAnchoredTerrainOffset(wide)(32.02,35.79,720);
  const b = createAnchoredTerrainOffset(close)(32.02,35.79,720);
  assert.ok(a);
  assert.deepEqual(a,b);
  const missing = new Map([...close].slice(0,1));
  assert.equal(createAnchoredTerrainOffset(missing)(32.02,35.79,720),null);
});

test('profile anchors do not jump or duplicate across the antimeridian', () => {
  const crossing = {west:179.7,east:-179.7,north:10.1,south:9.9};
  const across = rows(crossing);
  const unwrapped = rows({...crossing,east:180.3});
  assert.deepEqual([...across.keys()], [...unwrapped.keys()]);
  const blend = createAnchoredTerrainOffset(across);
  assert.ok(blend(10,180.1,700));
  assert.ok(Math.abs(blend(10,180.1,700).temperature - blend(10,-179.9,700).temperature) < 1e-10);
  assert.ok(anchorsForBounds({west:-180,east:180,north:85,south:-85}).length<=48);
});
