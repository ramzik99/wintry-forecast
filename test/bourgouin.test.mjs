import test from 'node:test';
import assert from 'node:assert/strict';
import {generationIce,icePercent,phaseProbabilities,terrainPrecipitationType as diagnose} from '../src/precipType.ts';

const p=(heightM,tempC,dewpointC=tempC)=>({tempC,dewpointC,heightM,pressureHpa:850,level:'850h',wetBulbC:tempC});
test('cloud depth and nucleation transition',()=>{
  assert.equal(icePercent(-15),100);
  assert.equal(icePercent(-7),0);
  assert.ok(Math.abs(icePercent(-10)-51)<1e-7);
  assert.equal(generationIce([p(0,-10),p(1000,-16)]),null);
  assert.equal(generationIce([p(0,-10),p(1001,-16)]),100);
  assert.equal(generationIce([p(0,-2),p(1100,-4)]),0);
});
test('a dry gap screens a remote ice source without deleting the lower cloud',()=>{
  const lower=[p(0,-1),p(1200,-3),p(1300,-4,-35)];
  assert.equal(generationIce([...lower,p(3050,-14,-44),p(3250,-15),p(4800,-21)]),0);
  assert.equal(generationIce([...lower,p(1400,-15),p(3000,-21)]),100);
});
test('overlap, small melting energies, refreezing and warm rain',()=>{
  assert.deepEqual(phaseProbabilities(0,0,100,-1),{snow:100,pellets:0,rain:0,freezingRain:0});
  assert.equal(phaseProbabilities(2,5,100,-1).freezingRain,40);
  assert.equal(phaseProbabilities(2,5,50,-1).freezingRain,70);
  assert.equal(phaseProbabilities(2,0,100,1).rain,40);
  assert.equal(phaseProbabilities(0,0,0,0).freezingRain,100);
  assert.equal(phaseProbabilities(30,250,100,-1).pellets,100);
  assert.equal(phaseProbabilities(30,250,100,-1).freezingRain,0);
  assert.equal(phaseProbabilities(10,0,100,1).pellets,0);
  assert.ok(Math.abs(phaseProbabilities(10,0,100,1).snow-84.73576)<0.01);
});
test('terrain clipping and energy units',()=>{
  const col=[p(0,-2),p(1000,2),p(2000,-2),p(4000,-20)];
  const r=diagnose(col,0);
  assert.ok(Math.abs(r.meltingJkg-1000*9.80665/273.15)<1e-8);
  assert.equal(r.refreezingJkg,r.meltingJkg/2);
  assert.equal(r.key,'freezing-rain');
  assert.equal(diagnose(col,1600).meltingJkg,0);
  assert.equal(diagnose(col,1600).key,'wet-snow');
  assert.equal(diagnose(col,1800).key,'snow');
});
test('warm cloud gives supercooled liquid, missing cloud support stays unresolved',()=>{
  const r=diagnose([p(0,-2),p(1200,-4),p(1400,-6,-40),p(3400,-24,-60)],0);
  assert.equal(r.iceProbability,0);
  assert.equal(r.key,'freezing-rain');
  const missing=diagnose([p(0,-2,-20),p(1600,-16,-50)],0);
  assert.equal(missing.probabilities,null);
  assert.equal(missing.confidence,'low');
});
