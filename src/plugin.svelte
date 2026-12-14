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
        if(rows.length!==places.length||!rows.some(r=>r.size))throw new Error('Missing forecast fields.');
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
      const icon=L.divIcon({className:'grass-frost-sample',iconSize:[40,20],iconAnchor:[20,10],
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
<section>
  <header>Grass frost <span>5 cm · °C</span></header>
  <small>ECMWF 0.25° · {stamp(time)} · device time</small>
  {#if site}<small>{coord(site)} · Tap map to move</small>{/if}
  <div aria-live="polite">
    {#if busy}Reading forecast…
    {:else if error}{error} <button on:click={()=>selectMapPoint(site.lat,site.lon)}>Retry</button>
    {:else if d}
      <div class="value" style:background={d.color}><strong>{fmt(d.t)}</strong>{d.label}</div>
      <div class="pair"><span>2 m air <b>{fmt(d.air)}</b></span><span>Surface <b>{fmt(d.skin)}</b></span></div>
      <div class="pair"><span>Wind {d.wind??'—'} m/s</span><span>Cloud {d.cloud??'—'}%</span></div>
      {#if d.skin<=0}<p>{d.ice===null?'Moisture unknown':d.ice?'Hoar frost possible':'Dry freeze possible'} · Frost point {fmt(d.fp)}</p>{/if}
    {:else}No data for this hour. Choose a time within the next seven days.{/if}
    {#if summary}
      <article>
        <small>Next 24 h · {summary.count}/24 samples</small>
        <button on:click={()=>store.set('timestamp',summary.low.time)}>Low {fmt(summary.low.t)} · {stamp(summary.low.time)} ↗</button>
        {#if summary.first}
          <button on:click={()=>store.set('timestamp',summary.first.time)}>First ≤0° · {stamp(summary.first.time)} ↗</button>
        {/if}
        <small>{summary.freezes} hourly samples at or below 0°C</small>
      </article>
    {/if}
  </div>
  {#if site}
    <button disabled={mapping} on:click={showRegion}>{mapping?'Loading…':field.length?'Recenter grid':'Show local grid'}</button>
    {#if field.length||mapping}<button on:click={clearRegion}>Hide</button>{/if}
    {#if regionError}<small>{regionError}</small>{/if}
    {#if field.length}<small>Grid at zoom 7+ · Interpret over land only · Blank if missing</small>{/if}
  {/if}
  <footer>Experimental estimate over short grass. Local frost pockets may be missed. Coordinates sent to <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.</footer>
</section>
<style>
  section{width:270px;max-width:90vw;max-height:72vh;overflow:auto;padding:14px;border-radius:14px;background:#112337;color:#f5fbff;font:14px/1.5 system-ui;box-shadow:0 4px 18px #0003}
  header,.pair,.value{display:flex;align-items:center;justify-content:space-between;gap:8px}
  header{font-size:19px;font-weight:700}
  header span,small,footer{display:block;color:#bdd4e6;font-size:12px}
  .value{padding:8px 12px;border-radius:10px;margin:10px 0;font-weight:600}
  strong{font-size:30px}article{border-block:1px solid #365066;margin:10px 0;padding:8px 0}
  button{cursor:pointer;background:#264560;color:white;border:0;border-radius:6px;padding:6px 9px;margin:4px 2px;font:600 13px system-ui}
  button:hover,button:focus{background:#416884}footer{margin-top:8px}a{color:#87e7ff;text-decoration:underline}
  @media(max-width:600px){section{max-height:36vh;width:90vw;padding:9px}}
</style>
