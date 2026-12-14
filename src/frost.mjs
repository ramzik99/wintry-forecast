// Idealized neutral log profile with assumed thermal roughness of 1 mm.
const fraction = Math.log(51) / Math.log(2001);
export const hour = 3600000;
export const wrap = lon => ((lon+180)%360+360)%360-180;
export function diagnose(air, skin, dew) {
  if (![air,skin].every(t=>Number.isFinite(t)&&t>=-100&&t<=90)) return null;
  const t = skin + fraction * (air - skin);
  // Water dew point -> vapour pressure ratio -> ice saturation temperature.
  const a = Number.isFinite(dew) && dew>=-100 && dew<=60 ?
    17.62 * Math.min(dew,air)/(243.12+Math.min(dew,air)) : null;
  const fp = a===null ? null : Math.min(0,272.62*a/(22.46-a));
  const [label,color] = t<=-2 ? ['−2°C or colder','#553398'] :
    t<=0 ? ['Freezing at 5 cm','#1252aa'] :
    skin<=0 ? ['Surface freeze possible','#006578'] :
    t<=2 ? ['Near freezing','#975100'] : ['Above 2°C','#314453'];
  return {t,skin,air,fp,label,color,ice:fp===null?null:skin<=fp};
}
export function parse(h) {
  const rows = new Map();
  h?.time?.forEach((sec,i)=>{
    const d=diagnose(h.temperature_2m?.[i],h.surface_temperature?.[i],h.dew_point_2m?.[i]);
    if(d && Number.isFinite(sec)) rows.set(sec*1000,{...d,time:sec*1000,
      wind:h.wind_speed_10m?.[i],cloud:h.cloud_cover?.[i],night:h.is_day?.[i]===0});
  });
  return rows;
}
export function outlook(rows,start) {
  const next=Array.from({length:24},(_,i)=>rows.get(start+i*hour)).filter(Boolean);
  if(!next.length) return null;
  return {low:next.reduce((a,b)=>a.t<=b.t?a:b),count:next.length,
    first:next.find(r=>r.t<=0), freezes:next.filter(r=>r.t<=0).length};
}
export function grid(lat,lon) {
  const points=[];
  const y=Math.min(84,Math.max(-84,Math.round(lat*4)/4)), x=Math.round(lon*4)/4;
  for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++)
    points.push({lat:y+j/4,lon:wrap(x+i/4)});
  return points;
}
