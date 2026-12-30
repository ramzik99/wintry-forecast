import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const dir=mkdtempSync(join(tmpdir(),'frost-layout-'));
const css=readFileSync('src/plugin.svelte','utf8').split('<style>')[1].split('</style>')[0].replace(/:global\(([^)]+)\)/g,'$1');
for(const [device,width,height] of [['desktop',1366,640],['desktop',1024,510],['desktop',462,480],['mobile',320,568],['mobile',390,844],['mobile',844,390]]){
 const file=join(dir,'check.html');
 writeFileSync(file,`<!doctype html><style>body{margin:0}#plugin-windy-plugin-frost-forecast{position:fixed;right:0;bottom:0;height:200px;width:${device==='mobile'?'100%':'320px'};padding:14px;box-sizing:border-box}${css}</style>
 <body id="device-${device}"><div id="plugin-windy-plugin-frost-forecast"><section>
 <header>Surface temperature <span>°C</span></header><small>ECMWF 0.25° · Tue 21:00 · device time</small>
 <div class="value"><strong>−2.0°</strong>−2°C or colder</div>
 <div style="height:340px"></div>
 <article><button>First ≤0° · Wednesday 05:00 ↗</button></article>
 <button>Recenter grid</button><button>Hide</button><footer>Experimental · May miss frost pockets.</footer>
 </section></div><script>
 const p=document.querySelector('section'),r=p.getBoundingClientRect(),host=p.parentElement.getBoundingClientRect();
 p.scrollTop=p.scrollHeight;
 const ok=r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight+1 && p.scrollWidth<=p.clientWidth && Math.abs(host.height-r.height)<1 && document.querySelector('footer').getBoundingClientRect().bottom<=r.bottom+1 && (document.body.id==='device-mobile'?r.height<=innerHeight*.45 && document.querySelector('button').offsetHeight>=44:r.left<20 && r.bottom<=innerHeight-88);
 document.title=ok?'PASS':'FAIL '+JSON.stringify([innerWidth,innerHeight,r,host]);
 </script>`);
 const html=execFileSync('google-chrome',['--headless','--no-sandbox','--disable-gpu','--user-data-dir='+dir,'--window-size='+width+','+height,'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
 assert.match(html,/<title>PASS<\/title>/);
 console.log(device,width,height,'passed');
}
