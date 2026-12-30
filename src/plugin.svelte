<script>
  import {onMount,onDestroy} from 'svelte';
  import {map} from '@windy/map';
  import store from '@windy/store';
  import {hour,wrap,parse,grid,outlook} from './frost.mjs';

  let site, point=new Map(), field=[], marker, layer, listener, timer;
  let active={}, error='', regionError='', busy=false, mapping=false;
  const cache=new Map();
  const slot=()=>Math.round(store.get('timestamp')/hour)*hour;
  let time=slot();
  const stamp=t=>new Date(t).toLocaleString(undefined,{weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
  const fmt=v=>Number.isFinite(v)?(v!==0&&Math.abs(v)<0.05?(v<0?'−0.0':'+0.0'):v.toFixed(1))+'°':'—';
  const coord=p=>p.lat.toFixed(3)+'°, '+p.lon.toFixed(3)+'°';
  export function isEnabled(){return true}
  export function selectMapPoint(lat,lon){
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90)return;
    site={lat,lon:wrap(lon)};
    marker?.remove();
    marker=L.circleMarker([lat,lon],{radius:7,color:'#fff',fillColor:'#121e34',fillOpacity:1,weight:3,interactive:false}).addTo(map);
    load('point',[site]);
  }
  async function load(key,places){
    const regional=key==='region';
    active[key]?.abort();
    const c=active[key]=new AbortController();
    const timeout=setTimeout(()=>c.abort(),20000);
    if(regional){mapping=true;regionError='';field=[]}
    else {busy=true;error='';point=new Map()}
    try{
      const params=new URLSearchParams({
        latitude:places.map(p=>p.lat.toFixed(5)).join(','),
        longitude:places.map(p=>p.lon.toFixed(5)).join(','),
        hourly:'temperature_2m,surface_temperature,dew_point_2m,wind_speed_10m,cloud_cover,is_day',
        models:'ecmwf_ifs025',timeformat:'unixtime',wind_speed_unit:'ms',
        forecast_hours:'169',past_hours:'24',cell_selection:'nearest'
      });
      let data=cache.get(String(params));
      if(!data||Date.now()-data.saved>1800000){
        const res=await fetch('https://api.open-meteo.com/v1/ecmwf?'+params,{signal:c.signal});
        if(!res.ok)throw new Error(res.status===429?'Request limit reached. Try later.':'Forecast unavailable ('+res.status+').');
        const raw=await res.json();
        const list=Array.isArray(raw)?raw:[raw];
        const rows=list.map(v=>parse(v.hourly));
        if(rows.length!==places.length||!rows.some(r=>r.size))throw new Error('Surface temperature unavailable.');
        data={saved:Date.now(),rows};
        if(cache.size>=16)cache.delete(cache.keys().next().value);
        cache.set(String(params),data);
      }
      if(active[key]!==c)return;
      if(regional)field=places.map((p,i)=>({...p,rows:data.rows[i]}));
      else point=data.rows[0];
    }catch(e){
      if(active[key]!==c)return;
      const msg=c.signal.aborted?'Timed out. Retry.':e.message;
      if(regional)regionError=msg;else error=msg;
    }finally{
      clearTimeout(timeout);
      if(active[key]===c){if(regional)mapping=false;else busy=false}
    }
  }
  function showRegion(){
    if(map.getZoom()<7){regionError='Zoom to level 7 or closer.';return}
    if(Math.abs(site.lat)>84){regionError='Regional grid limited to 84° latitude.';return}
    load('region',grid(site.lat,site.lon));
  }
  function clearRegion(){
    active.region?.abort();active.region=null;field=[];regionError='';mapping=false;
  }
  function paint(points,at){
    layer?.remove();
    if(!points.length)return;
    layer=L.layerGroup().addTo(map);
    for(const p of points){
      const d=p.rows.get(at);
      if(!d)continue;
      const lon=p.lon+360*Math.round((map.getCenter().lng-p.lon)/360);
      const icon=L.divIcon({className:'surface-frost-sample',iconSize:[40,20],iconAnchor:[20,10],
        html:'<div style="border:1px solid #ffffff99;border-radius:6px;text-align:center;font:600 12px/19px system-ui;color:white;background:'+d.color+'">'+fmt(d.t)+'</div>'});
      L.marker([p.lat,lon],{icon,interactive:false,keyboard:false,zIndexOffset:-200}).addTo(layer);
    }
  }
  function redraw(){paint(map.getZoom()>=7?field:[],time)}
  $: paint(map.getZoom()>=7?field:[],time);
  $: d=point.get(time);
  $: summary=outlook(point,time);
  onMount(()=>{
    listener=store.on('timestamp',()=>time=slot());
    map.on('moveend',redraw);
    if(!site){const p=map.getCenter();selectMapPoint(p.lat,p.lng)}
    timer=setInterval(()=>{if(site&&!busy)selectMapPoint(site.lat,site.lon);
      if(field.length&&!mapping)load('region',field.map(({lat,lon})=>({lat,lon})))},1800000);
  });
  onDestroy(()=>{
    clearInterval(timer);map.off('moveend',redraw);
    if(listener!=null)store.off(listener);
    for(const c of Object.values(active))c?.abort();
    active={};marker?.remove();layer?.remove();
  });
</script>
<section aria-label="Surface frost forecast" tabindex="0">
  <header>Surface temperature <span>°C</span></header>
  <small>ECMWF 0.25° · {stamp(time)} · device time</small>
  {#if site}<small>{coord(site)} · Tap map to move</small>{/if}
  <div aria-live="polite">
    {#if busy}Reading forecast…
    {:else if error}{error} <button on:click={()=>selectMapPoint(site.lat,site.lon)}>Retry</button>
    {:else if d}
      <div class="value" style:background={d.color}><strong>{fmt(d.t)}</strong>{d.label}</div>
      <div class="pair"><span>2 m air <b>{fmt(d.air)}</b></span><span>Frost point <b>{fmt(d.fp)}</b></span></div>
      <div class="pair"><span>Wind {d.wind?.toFixed(1)??'—'} m/s</span><span>Cloud {d.cloud??'—'}%</span></div>
      {#if d.skin<=0}<p>{d.ice===null?'Moisture unknown':d.ice?'Hoar frost possible':'Dry freeze possible'}</p>{/if}
    {:else}No data for this hour. Choose a time within the next seven days.{/if}
    {#if summary}
      <article>
        <small>Surface · 24 h · {summary.count}/24 samples</small>
        <button on:click={()=>store.set('timestamp',summary.low.time)}>Low {fmt(summary.low.t)} · {stamp(summary.low.time)} ↗</button>
        {#if summary.first}
          <button on:click={()=>store.set('timestamp',summary.first.time)}>First ≤0° · {stamp(summary.first.time)} ↗</button>
        {/if}
        <small>{summary.freezes} hourly samples ≤ 0°C</small>
      </article>
    {/if}
  </div>
  {#if site}
    <button disabled={mapping} on:click={showRegion}>{mapping?'Loading…':field.length?'Recenter grid':'Show local grid'}</button>
    {#if field.length||mapping}<button on:click={clearRegion}>Hide</button>{/if}
    {#if regionError}<small>{regionError}</small>{/if}
    {#if field.length}<small>Grid at zoom 7+ · Interpret over land only · Blank if missing</small>{/if}
  {/if}
  <footer>Experimental · May miss frost pockets. Coordinates sent to <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.</footer>
</section>
<style>
  /* Move Windy's embedded shell, including its native close button. */
  :global(#device-desktop #plugin-windy-plugin-frost-forecast){
    position:fixed!important;inset:76px auto auto 14px!important;
    top:76px!important;left:14px!important;right:auto!important;bottom:auto!important;
    width:286px!important;max-width:calc(100vw - 96px)!important;
    margin:0!important;transform:none!important;border-radius:12px!important;
    box-shadow:0 5px 20px #0004;
  }
  :global(#device-desktop #plugin-windy-plugin-frost-forecast),
  :global(#device-mobile #plugin-windy-plugin-frost-forecast){
    height:auto!important;min-height:0!important;max-height:none!important;
    padding:0!important;overflow:visible!important;background:transparent!important;
    box-sizing:border-box!important;
  }
  section{
    box-sizing:border-box;width:100%;min-width:0;margin:0;
    max-height:calc(100vh - 174px);max-height:calc(100dvh - 174px);
    overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;
    scrollbar-color:#60859f #112337;overflow-wrap:anywhere;
    padding:0 12px 10px;border-radius:12px;background:#112337;color:#f5fbff;
    font:14px/1.38 system-ui;font-variant-numeric:tabular-nums;
  }
  header,.pair,.value{display:flex;align-items:center;justify-content:space-between;gap:6px}
  header{position:sticky;top:0;background:#112337;padding:9px 30px 5px 0;font-size:17px;font-weight:700}
  header span,small,footer{display:block;color:#c2d6e7;font-size:12px}
  .value{padding:6px 10px;border-radius:8px;margin:7px 0;font-weight:600}
  strong{font-size:26px}p{margin:5px 0}
  article{border-block:1px solid #365066;margin:7px 0;padding:6px 0}
  button{cursor:pointer;background:#264560;color:white;border:0;border-radius:7px;max-width:100%;
    padding:6px 10px;margin:3px 2px 3px 0;min-height:34px;font:600 13px/1.3 system-ui;white-space:normal}
  article button{display:block;width:100%;text-align:left}
  button:hover,button:focus-visible{background:#416884}footer{margin-top:6px}a{color:#87e7ff;text-decoration:underline}
  :global(#device-mobile) section{
    max-height:38vh;max-height:38dvh;border-radius:0;touch-action:pan-y;
    padding:0 calc(12px + env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) calc(12px + env(safe-area-inset-left,0px));
  }
  :global(#device-mobile) button{min-height:44px}
  @media(max-width:600px){
    :global(#device-desktop #plugin-windy-plugin-frost-forecast){left:8px!important;max-width:calc(100vw - 68px)!important}
    section{font-size:13px}
    button{min-height:44px}
  }
  @media(max-height:480px){
    :global(#device-desktop #plugin-windy-plugin-frost-forecast){top:60px!important}
    section{max-height:calc(100vh - 150px);max-height:calc(100dvh - 150px)}
    header{position:static}
    :global(#device-mobile) section{max-height:44vh;max-height:44dvh}
  }
</style>
