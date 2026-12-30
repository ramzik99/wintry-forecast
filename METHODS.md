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

## Validation status

Unit and browser tests check implementation, data coverage and visible behavior. Synthetic rain, snow, melting/refreezing and terrain-boundary tests are physical sanity checks, not independent forecast-skill evidence.

No verified observational skill score or calibrated uncertainty is available. A defensible evaluation needs forecasts archived before their valid times, time-matched reports of falling precipitation, station elevations, and event/site holdouts. Assess rain, snow, mixed and freezing types separately across lead times, comparing against raw ECMWF/Windy. Webcams can support visible falling phase when time and location are established; snow already on a slope cannot verify present falling type or depth.

Do not tune thresholds on the same cases used to report validation skill.
