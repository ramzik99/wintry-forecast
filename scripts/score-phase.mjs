import {readFileSync,writeFileSync} from 'node:fs';
import {wetBulbFromDewpoint} from '../src/snowLevel.ts';
import {terrainPrecipitationType as revised} from '../src/precipType.ts';
import {terrainPrecipitationType as previous} from '../phase-results/baseline.ts';
const pairs=JSON.parse(readFileSync('phase-results/pairs.json'));
const classes={snow:'SN','wet-snow':'SN',mix:'RA+SN',rain:'RA','freezing-rain':'FZRA','ice-pellets':'PL'};
const rows=[];
for(const {profile,...row} of pairs){
 const p=profile.map(([pressureHpa,tempC,dewpointC,heightM])=>({pressureHpa,tempC,dewpointC,heightM,level:pressureHpa+'h',wetBulbC:wetBulbFromDewpoint(tempC,dewpointC,pressureHpa)})).sort((a,b)=>a.heightM-b.heightM);
 if(p.length<5 || !p.every(a=>Number.isFinite(a.wetBulbC)) || p.at(-1).pressureHpa>500 || p[0].heightM>row.elevation+200)continue;
 const old=previous(p,row.elevation), now=revised(p,row.elevation);
 if(!old||!now)continue;
 rows.push({...row,previous:classes[old.key],revised:classes[now.key],ice:now.iceProbability,confidence:now.confidence});
}
const summary={};
for(const key of ['all',...new Set(rows.flatMap(r=>[r.site,r.model]))]){
 const sample=rows.filter(r=>key==='all'||key===r.site||key===r.model);
 const n=fn=>sample.filter(fn).length;
 const stats={N:sample.length,unknownIce:n(r=>r.ice===null)};
 for(const m of ['previous','revised']){
  stats[m]={exact:n(r=>r.obs===r[m])};
  for(const p of ['SN','RA','PL','FZRA']){
   const hits=n(r=>r.obs.split('+').includes(p)&&r[m].split('+').includes(p));
   const misses=n(r=>r.obs.split('+').includes(p)&&!r[m].split('+').includes(p));
   const falseAlarms=n(r=>!r.obs.split('+').includes(p)&&r[m].split('+').includes(p));
   stats[m][p]={hits,misses,falseAlarms,CSI:hits/(hits+misses+falseAlarms)|| (misses+falseAlarms?0:null)};
  }
 }
 summary[key]=stats;
 console.log('SCORE',key,stats.N,stats.unknownIce,...['previous','revised'].map(m=>[stats[m].exact,stats[m].SN.hits,stats[m].SN.misses,stats[m].SN.falseAlarms].join('/')));
}
console.log('PAIRS',pairs.length,'TYPES',JSON.stringify(Object.fromEntries([...new Set(rows.map(r=>r.obs))].map(k=>[k,rows.filter(r=>r.obs===k).length]))));
for(const [file,data] of Object.entries({rows,summary}))writeFileSync('phase-results/'+file+'.json',JSON.stringify(data,null,2));
if(!rows.length)throw Error('No usable matched reports');
