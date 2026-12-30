# Method and interpretation

## Scope

Wintry forecast diagnoses precipitation type at actual local terrain and displays an atmospheric snowline estimate. It provides a point forecast, sounding, and forecast/sounding image exports. It does not predict snowfall depth or existing ground snow. Earlier experimental snow-layer and terrain-flow outputs are absent from the product.

## Data and time

Calculations use sampled ECMWF profiles and liquid precipitation through the available 144-hour horizon. Map and point profile requests both use a one-hour sampling setting; the source may supply longer intervals. Source-run checks reject older/mismatched data. Forecast gaps stay missing, and a complete 24-hour total requires continuous known coverage.

Internally, precipitation amounts are three-hour-equivalent liquid millimetres. For an overlap of dt hours, liquid input is P3 × dt / 3; rate displays divide P3 by three. Positive traces are wet. Zero is dry; missing or invalid values are not dry.

## Atmospheric profile and terrain

All complete supplied pressure levels at or above 1000 hPa in altitude are retained: currently 1000, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200 and 150 hPa. Each usable level requires temperature, dew point and geopotential height. The surface entry is separate. Missing fields are not fabricated.

No source-model-orography mask is applied. Values below model terrain may be source extrapolations. The classifier and sounding clip the resulting profile at actual local terrain, interpolating its boundary. Precipitation cannot melt or refreeze in layers below that boundary. If actual terrain is below the lowest supplied level, its endpoint thermodynamic values are held down to terrain and flagged internally as extrapolated.

Map terrain comes from Mapzen Terrain Tiles, served by the public AWS dataset. Point terrain comes from Windy’s elevation service. Interpolated weather samples and differing terrain sources can cause small map/point differences. A whole-frame coarse-terrain fallback avoids mixing partial DEM patches with fine terrain.

## Wet bulb and snowline

Pressure-aware wet bulb is solved numerically from temperature, dew point and pressure using the ventilated psychrometer relation.

The displayed snowline is the lowest resolved positive-to-nonpositive wet-bulb crossing with increasing height, including an elevated melting layer above a cold surface. It is a wet-bulb-zero diagnostic, not a verified prediction of the lowest falling-snow or accumulation height.

An entirely nonpositive column has no resolved crossing. The existing bounded downward extrapolation supplies a continuous mapping diagnostic. The assumed gradient is constrained to −12 to −1 °C/km (default −6 °C/km), with at most 4000 m of downward extrapolation. The contour display floor is −500 m; raw diagnostic values remain separate.

## Precipitation type

Both point and map call the same terrain-clipped implementation of [Birk et al. (2021)](https://doi.org/10.1175/WAF-D-20-0118.1). Phase is conditional on precipitation. The independently displayed wet-bulb-zero height does not choose a category.

1. Split linear wet-bulb segments at 0 °C. Integrate all warm portions and the cold layer below the lowest warm portion. Multiply degree-metres by 9.80665 / 273.15 for J/kg (Eq. 1). If there is no warm portion there is no refreezing energy.
2. Compute vapour pressure from liquid dew point, referenced to ice saturation below freezing and liquid saturation above. Interpolate the 75% humidity crossings. Require a continuous moist layer deeper than 1 km. Ignore sources above more than 1.5 km of continuous dry air. Apply Eq. 2 to the coldest qualifying temperature. The ice percentage goes from zero at −7 °C to 100 at −15 °C.
3. Apply the appendix equations for snow, pellets and liquid, including the weak-melt factor below 5 J/kg and the ice adjustment. Positive surface wet bulb assigns liquid to rain, otherwise to freezing rain. The four occurrence percentages can overlap. They must not be normalized or interpreted as local calibrated odds.

### Plugin display conventions

The paper gives four overlapping outputs. To keep six familiar colours, display the leading signal, with ties between pellets and liquid going to pellets when they beat snow. Simultaneous rain and snow signals of at least 50% map to mix. Snow with surface wet bulb at least −0.7 °C is shown as wet snow. Other competing signals lower confidence. Freezing drizzle is grouped with freezing rain.

An unresolved source layer or a moist profile cut off above −15 °C gives a low-confidence ice-origin scenario. The source probability and four percentages are withheld. This fallback can miss supercooled liquid. Profile gaps, terrain extrapolation, overlap and near-freezing temperatures affect confidence. These rules are display choices and are not fitted to Levant observations.

## Rendering

Profiles and precipitation are interpolated before diagnosis; categorical type colours are not blended. Every wet, classified pixel has alpha 255. Dry pixels retain the neutral terrain. Unsupported samples receive a sparse slate dot mask, including where precipitation exists but classification fails. Terrain illumination changes luminance while preserving opacity. The raster uses nearest-neighbour sampling. The standard pass remains opaque. Only the separate pass above the outdoor basemap uses 42% opacity (MapLibre zoom 11 and above) to retain embedded geography. This display setting does not affect the phase diagnosis.

Windy’s interface and labels remain above the overlay.

## Historical station comparison

This is a test of **phase given reported precipitation**. It does not verify the precipitation mask, timing, totals, accumulation or the 144-hour range.

Stations are Amman–Marka (OJAM), Queen Alia (OJAI), Beirut (OLBA), Damascus (OSDI) and Ben Gurion (LLBG). Station coordinates and elevation come from [NOAA Global Hourly](https://registry.opendata.aws/noaa-isd/). Parse the present weather in FM-15/16 reports and exclude forecast and remarks groups. Use the nearest report within 15 minutes of each UTC hour, once per station. Group drizzle with rain, freezing drizzle with freezing rain, and wet snow with snow. Keep mixed codes as sets. Unsupported phenomena and dry hours are outside this comparison.

[Open-Meteo Historical Forecast](https://open-meteo.com/en/docs/historical-forecast-api) supplies temperature, dew point and geopotential height. Its archive stitches short leads. These are different inputs from Windy's operational profiles. The study uses the same usable levels, wet-bulb solver and station terrain for both algorithms. At least five complete levels are required, with the top at or above 500 hPa and the bottom no more than 200 m above the station. The windows are 15–31 January 2022 (best match), 1–12 February 2023 (GFS Global), and January–February 2025 (ECMWF IFS 0.25°). Model effects cannot be separated from differences between these periods.

**Exact** means identical phase sets after grouping. **Snow CSI** counts any snow, including mixtures, as hits divided by hits plus misses plus false alarms. Adjacent hourly reports in one storm are correlated. Report counts are not independent events. No threshold fitting was performed on these pairs.

Reproduce from a full clone with Node 24 and Python 3:

```sh
mkdir -p phase-results
git show bda8298e4fe2f1f612f96563ec6718dc9240ab17:src/precipType.ts > phase-results/baseline.ts
python scripts/levant-phase.py
node scripts/score-phase.mjs
```

Inspect retrieval messages for failed site windows before comparing results. The scripts write paired profiles, row classifications and grouped metrics to phase-results. Data attribution: NOAA NCEI, Open-Meteo (CC BY 4.0), ECMWF and NOAA GFS.

### Results from the December 2026 comparison

[Run and data archive](https://github.com/ramzik99/wintry-forecast/actions/runs/52711771292) · [Tested preview](https://github.com/ramzik99/wintry-forecast/actions/runs/52712093549)

Each arrow runs from 1000.1.35 to the revised classifier. Station and model rows are two breakdowns of the same sample. Unresolved ice counts are for the revised classifier only.

| Sample | Hours | Unresolved ice | Exact | Snow hits | Snow misses | Snow false alarms |
|---|---:|---:|---:|---:|---:|---:|
| all | 1050 | 58 | 991 → 1014 | 21 → 20 | 0 → 1 | 39 → 16 |
| OJAM | 275 | 24 | 238 → 253 | 17 → 16 | 0 → 1 | 21 → 6 |
| best_match | 400 | 1 | 355 → 370 | 18 → 18 | 0 → 0 | 28 → 13 |
| OJAI | 185 | 7 | 170 → 174 | 4 → 4 | 0 → 0 | 11 → 7 |
| OLBA | 368 | 23 | 365 → 368 | 0 → 0 | 0 → 0 | 3 → 0 |
| OSDI | 30 | 2 | 26 → 27 | 0 → 0 | 0 → 0 | 4 → 3 |
| LLBG | 192 | 2 | 192 → 192 | 0 → 0 | 0 → 0 | 0 → 0 |
| gfs_global | 323 | 13 | 315 → 317 | 1 → 0 | 0 → 1 | 6 → 3 |
| ecmwf_ifs025 | 327 | 44 | 321 → 327 | 2 → 2 | 0 → 0 | 5 → 0 |

Exact agreement rose from 94.4% to 96.6%. Snow CSI rose from 0.350 to 0.541, with one additional miss at Amman–Marka. The 58 unresolved ice cases include the low-confidence ice-origin fallback. Damascus had only 22 matched reporting hours before wet filtering in the 2025 window.

The 1,050 classified hours included 1,023 rain or drizzle, 19 snow, two mixed rain and snow, three ice pellets and three freezing rain or drizzle. A rain-only forecast would therefore reach 97.4% exact agreement but miss all snow. There is too little evidence to claim improved freezing-rain or pellet skill. The ECMWF subset had only two snow-positive hours. Validate on independent storms and archived Windy runs across lead times before operational use.
