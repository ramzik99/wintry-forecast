import type { ProfilePoint } from './snowLevel';

export type TerrainPrecipTypeKey =
  | 'snow'
  | 'wet-snow'
  | 'mix'
  | 'rain'
  | 'ice-pellets'
  | 'freezing-rain';

export type TerrainPrecipConfidence = 'high' | 'medium' | 'low';

export interface TerrainPrecipType {
  key: TerrainPrecipTypeKey;
  label: string;
  icon: string;
  detail: string;
  confidence: TerrainPrecipConfidence;
  surfaceWetBulbC: number;
  meltingDegreeMetres: number;
  refreezingDegreeMetres: number;
  meltingJkg: number;
  refreezingJkg: number;
  iceProbability: number | null;
  probabilities: ReturnType<typeof phaseProbabilities> | null;
}

/** Qualify a model estimate without discarding its best-supported phase. */
export function precipitationLabel(phase: Pick<TerrainPrecipType, 'label' | 'confidence'>, confidence = phase.confidence): string {
  return confidence === 'low' ? `${phase.label} possible` : phase.label;
}

function interpolateAtHeight(a: ProfilePoint, b: ProfilePoint, heightM: number): ProfilePoint {
  const dz = b.heightM - a.heightM;
  const f = Math.abs(dz) < 1e-6 ? 0 : (heightM - a.heightM) / dz;
  const lerp = (x: number, y: number) => x + f * (y - x);
  const logP = lerp(Math.log(a.pressureHpa), Math.log(b.pressureHpa));
  return {
    level: a.level,
    pressureHpa: Math.exp(logP),
    heightM,
    tempC: lerp(a.tempC, b.tempC),
    dewpointC: lerp(a.dewpointC, b.dewpointC),
    wetBulbC: lerp(a.wetBulbC, b.wetBulbC),
  };
}

/** Clip at actual local terrain, interpolating its boundary; never use model orography. */
export function terrainProfile(profile: ProfilePoint[], terrainM: number): { points: ProfilePoint[]; extrapolated: boolean } | null {
  // Map columns are already valid and ordered. Keep that fast path allocation-free.
  let p=profile;
  for(let i=0;i<p.length;i++){
    if(!Number.isFinite(p[i].heightM)||!Number.isFinite(p[i].wetBulbC)||(i>0&&p[i].heightM<p[i-1].heightM)){
      p=profile.filter(v=>Number.isFinite(v.heightM)&&Number.isFinite(v.wetBulbC)).sort((a,b)=>a.heightM-b.heightM);break;
    }
  }
  if (p.length < 2 || !Number.isFinite(terrainM)) return null;
  if (terrainM > p[p.length - 1].heightM) return null;

  let surface: ProfilePoint;
  let extrapolated = false;
  let start = 0;

  if (terrainM < p[0].heightM) {
    surface = { ...p[0], heightM: terrainM };
    extrapolated = true;
  } else {
    let bracket = -1;
    for (let i = 0; i < p.length - 1; i++) {
      if (terrainM >= p[i].heightM && terrainM <= p[i + 1].heightM) {
        bracket = i;
        break;
      }
    }
    if (bracket < 0) return null;
    surface = interpolateAtHeight(p[bracket], p[bracket + 1], terrainM);
    start = bracket + 1;
  }

  const points=[surface];
  for(let i=start;i<p.length;i++)if(p[i].heightM>terrainM+1)points.push(p[i]);
  if (points.length < 2) return null;
  return { points, extrapolated };
}

function integrateSigned(points: ProfilePoint[], sign: 'positive' | 'negative', ceilingM = Infinity): number {
  let sum = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a.heightM >= ceilingM) break;
    const upper = Math.min(b.heightM, ceilingM);
    if (upper <= a.heightM) continue;
    const fraction = (upper - a.heightM) / Math.max(1e-6, b.heightM - a.heightM);
    const twB = a.wetBulbC + fraction * (b.wetBulbC - a.wetBulbC);
    const fa = sign === 'positive' ? Math.max(0, a.wetBulbC) : Math.max(0, -a.wetBulbC);
    const fb = sign === 'positive' ? Math.max(0, twB) : Math.max(0, -twB);
    // A layer crossing zero contributes only on the selected side of the crossing.
    const signedFraction = a.wetBulbC * twB < 0
      ? (fa > 0 ? Math.abs(a.wetBulbC) : Math.abs(twB)) / (Math.abs(a.wetBulbC) + Math.abs(twB))
      : 1;
    sum += 0.5 * (fa + fb) * (upper - a.heightM) * signedFraction;
  }
  return sum;
}

// Birk et al. (2021), Eqs. 1, 2, 7–9 and appendix. Probabilities
// describe occurrence conditional on precipitation and may overlap.
const percent = (value: number) => Math.max(0, Math.min(100, value));
const ENERGY_PER_DEGREE_METRE = 9.80665 / 273.15;

export function icePercent(t: number) {
  if (t <= -15) return 100;
  if (t >= -7) return 0;
  return percent((((-0.065*t - 3.1544)*t - 56.414)*t - 449.6)*t - 1308);
}

function humidity(p: ProfilePoint) {
  // Dew point is referenced to liquid. Use saturation over ice below zero.
  const t = p.tempC, td = Math.min(t, p.dewpointC);
  const exponent = t < 0 ? 22.46*t/(272.62+t) : 17.67*t/(243.5+t);
  return 100 * Math.exp(17.67*td/(243.5+td) - exponent);
}

export function generationIce(points: ProfilePoint[]): number | null {
  if (!points.length) return null;
  let moistDepth = 0, dryDepth = 0, coldest = Infinity, ice: number | null = null;
  let rh = humidity(points[0]);
  for (let i=1; i<points.length; i++) {
    const a=points[i-1], b=points[i], dz=b.heightM-a.heightM;
    const next=humidity(b);
    if (!Number.isFinite(rh+next) || dz<=0) return null;
    const wetA=rh>75, wetB=next>75;
    const cross = wetA===wetB ? 0 : (75-rh)/(next-rh);
    const start = wetA ? 0 : wetB ? cross : 1;
    const end = wetB ? 1 : wetA ? cross : 1;
    dryDepth += start*dz;
    // Scanning upward, a deep dry layer rules out all sources above it.
    if (dryDepth>1500) break;
    if (end>start) {
      dryDepth=0;
      moistDepth+=(end-start)*dz;
      const dt=b.tempC-a.tempC;
      coldest=Math.min(coldest,a.tempC+dt*start,a.tempC+dt*end);
      if (moistDepth>1000) {
        ice=Math.max(ice ?? 0, icePercent(coldest));
        if (ice===100) return 100;
      }
    }
    if (!wetB) {
      coldest=Infinity; moistDepth=0;
      dryDepth+=(1-end)*dz;
      if (dryDepth>1500) break;
    }
    rh=next;
  }
  return ice;
}

export function phaseProbabilities(me: number, re: number, ice: number, tw: number) {
  const fraction = ice/100;
  const snow = fraction*percent(1540*Math.exp(-0.29*me));
  const pellets = me>0 && re>0 ? fraction*percent(2.3*re-42*Math.log1p(me)+3) : 0;
  const melted = percent(-2.1*re+0.2*me+458)*Math.min(1,me/5);
  const liquid = percent(100-ice+fraction*melted);
  return { snow, pellets, rain:tw>0 ? liquid : 0, freezingRain:tw<=0 ? liquid : 0 };
}

const style = {
  'rain': ['Rain','🌧','Liquid at terrain'],
  'snow': ['Snow','❄','Snow survives melting'],
  'wet-snow': ['Wet snow','❄','Snow near melting'],
  'mix': ['Rain / snow mix','🌨','Rain and snow signals overlap'],
  'ice-pellets': ['Ice pellets','🧊','Refreezing beneath a warm layer'],
  'freezing-rain': ['Freezing rain','⚠','Supercooled liquid possible'],
};

export function terrainPrecipitationType(profile: ProfilePoint[], terrainM: number): TerrainPrecipType | null {
  const prepared=terrainProfile(profile,terrainM);
  if (!prepared) return null;
  const {points,extrapolated}=prepared;
  const tw=points[0].wetBulbC;
  const warm=points.find(p=>p.wetBulbC>0);
  const melt=integrateSigned(points,'positive');
  const cold=warm ? integrateSigned(points,'negative',warm.heightM) : 0;
  const me=melt*ENERGY_PER_DEGREE_METRE, re=cold*ENERGY_PER_DEGREE_METRE;
  // A shallow, still-moist sounding can end inside the generating cloud.
  const top=points[points.length-1];
  const unresolvedTop=top.tempC>-15 && humidity(top)>75;
  const ice=unresolvedTop ? null : generationIce(points);
  // Unresolved ice is not evidence of a warm cloud. Give a qualified
  // ice-origin scenario, withholding the four occurrence probabilities.
  const scores=phaseProbabilities(me,re,ice ?? 100,tw);
  const {snow,pellets,rain,freezingRain}=scores;
  const liquid=Math.max(rain,freezingRain);
  // Display policy only. The four outputs are not mutually exclusive.
  let key: TerrainPrecipTypeKey;
  if (pellets>=liquid && pellets>snow) key='ice-pellets';
  else if (rain>=50 && snow>=50) key='mix';
  else if (snow>=liquid) key=tw>=-0.7 ? 'wet-snow' : 'snow';
  else key=tw>0 ? 'rain' : 'freezing-rain';
  const overlap=Number(snow>=50)+Number(liquid>=50)+Number(pellets>=50)>1;
  let gap=0;
  for(let i=1;i<points.length;i++) {
    if (points[i-1].tempC<=-20 && points[i].tempC<=-20) continue;
    gap=Math.max(gap,points[i].heightM-points[i-1].heightM);
  }
  const confidence = extrapolated || gap>1400 || ice===null || (overlap && key!=='mix') ? 'low'
    : gap>850 || overlap || (ice>0 && ice<100) || Math.abs(tw)<0.5 ? 'medium' : 'high';
  const [label,icon,reason]=style[key];
  const detail=ice===null ? 'Ice source unresolved · assuming ice aloft' : reason;
  return { key,label,icon,detail,confidence,surfaceWetBulbC:tw,
    meltingDegreeMetres:melt,refreezingDegreeMetres:cold,meltingJkg:me,refreezingJkg:re,
    iceProbability:ice,probabilities:ice===null ? null : scores };
}
