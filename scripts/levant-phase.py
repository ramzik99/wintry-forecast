"""Download hourly reports and profiles. Run from repo root, then run score-phase.mjs."""
import csv, io, json, re, time
from urllib.request import urlopen
from urllib.parse import urlencode
from datetime import datetime, timedelta
from pathlib import Path

sites = dict(OJAM='402700', OJAI='402720', OLBA='401000', OSDI='400800', LLBG='401800')
windows = [('2022-01-15','2022-01-31','best_match'), ('2023-02-01','2023-02-12','gfs_global'),
           ('2025-01-01','2025-02-28','ecmwf_ifs025')]
levels = [1000,950,925,900,850,800,700,600,500,400,300,250,200,150]
variables = ['temperature','dew_point','geopotential_height']
out = Path('phase-results')
out.mkdir(exist_ok=True)

def fetch(url):
    for i in range(3):
        try:
            with urlopen(url,timeout=50) as f: return f.read().decode()
        except Exception:
            if i==2: raise
            time.sleep(2**(i+1))

def phase(report):
    body = re.split(r'\b(?:TEMPO|BECMG|NOSIG|RMK|INTER|PROB30|PROB40)\b',report)[0]
    codes=set()
    for token in body.replace('=',' ').split():
        if not re.fullmatch(r'[+-]?(?:SH|TS|FZ)?(?:RA|DZ|SN|PL)+',token): continue
        if 'PL' in token: codes.add('PL')
        if 'SN' in token: codes.add('SN')
        if 'RA' in token or 'DZ' in token: codes.add('FZRA' if 'FZ' in token else 'RA')
    return '+'.join(sorted(codes))

def collect(site,station,start,end,model):
    url=f'https://noaa-global-hourly-pds.s3.amazonaws.com/{start[:4]}/{station}99999.csv'
    observations={}
    for r in csv.DictReader(io.StringIO(fetch(url))):
        if not start<=r['DATE'][:10]<=end or r['REPORT_TYPE'] not in ('FM-15','FM-16'): continue
        msg=r.get('REM','')
        if not re.search(r'\b'+site+r' \d{6}Z',msg): continue
        t=datetime.fromisoformat(r['DATE'])
        h=(t+timedelta(minutes=30)).replace(minute=0,second=0)
        offset=abs((t-h).total_seconds())
        if offset>900: continue
        stamp=h.isoformat(timespec='minutes')
        if stamp not in observations or offset<observations[stamp][0]:
            observations[stamp]=(offset,phase(msg),r)
    wet={k:v for k,v in observations.items() if v[1]}
    print(site,start,model,'hours',len(observations),'wet',len(wet),flush=True)
    if not wet: return []
    r=next(iter(wet.values()))[2]
    fields=[f'{v}_{p}hPa' for p in levels for v in variables]
    params=dict(latitude=r['LATITUDE'],longitude=r['LONGITUDE'],start_date=start,end_date=end,
                hourly=','.join(fields),models=model,timezone='GMT')
    archive='https://historical-forecast-api.open-meteo.com/v1/forecast?'+urlencode(params)
    data=json.loads(fetch(archive))['hourly']
    rows=[]
    for i,t in enumerate(data['time']):
        if t not in wet: continue
        offset,obs,r=wet[t]
        profile=[]
        for p in levels:
            vals=[data[f'{v}_{p}hPa'][i] for v in variables]
            if None not in vals: profile.append([p,*vals])
        rows.append(dict(site=site,model=model,time=t,report=r['DATE'],obs=obs,
                         elevation=float(r['ELEVATION']),profile=profile))
    return rows

rows=[]
for start,end,model in windows:
    for site,sid in sites.items():
        try: rows.extend(collect(site,sid,start,end,model))
        except Exception as e: print('Unavailable',site,start,str(e)[:100],flush=True)
        time.sleep(1)
(out/'pairs.json').write_text(json.dumps(rows))
