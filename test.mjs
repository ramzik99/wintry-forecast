import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnose,parse,outlook,grid,hour} from './src/frost.mjs';
test('calm inversion can flag frost above freezing at screen level',()=>{
 const d=diagnose(2,-4,-2);
 assert.ok(d.t===-4 && d.ice);
 assert.equal(diagnose(2,-4,-10).ice,false);
});
test('surface alone can freeze',()=>assert.equal(diagnose(4,-1,0).label,'At or below 0°C'));
test('zero and missing values',()=>{
 assert.equal(diagnose(null,-1,0).t,-1);
 assert.equal(diagnose(-8,null,-9),null);
 assert.equal(diagnose(-8,3,-9).label,'Above 2°C');
 assert.equal(diagnose(1,NaN,0),null);
 assert.equal(diagnose(0,0,null).ice,null);
 assert.equal(diagnose(0,0,0).t,0);
});
test('hourly outlook excludes gaps and next day boundary',()=>{
 const rows=parse({time:[0,3600,7200,86400],temperature_2m:[1,null,-1,-4],surface_temperature:[1,0,-1,-5]});
 const o=outlook(rows,0);
 assert.equal(o.count,3);assert.equal(o.first.time,hour);assert.equal(o.low.t,-1);
 assert.equal(outlook(rows,25*hour),null);
});
test('surface determines minimum and freeze counts even when air differs',()=>{
 const rows=parse({time:[0,3600,7200,10800],temperature_2m:[-8,10,-9,null],surface_temperature:[1,-3,null,-1]});
 const s=outlook(rows,0);
 assert.equal(s.count,3);
 assert.equal(s.low.t,-3);
 assert.equal(s.first.time,hour);
 assert.equal(s.freezes,2);
 assert.equal(rows.has(2*hour),false);
 assert.equal(rows.get(3*hour).air,null);
});
test('grid wraps',()=>assert.ok(grid(32,179.99).every(p=>p.lon>=-180&&p.lon<180)));
