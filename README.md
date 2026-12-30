# Wintry forecast

**1000.1.36 preview** uses the Modified Bourgouin wet-bulb energy and cloud ice calculations. The existing six colours use a separate display rule. See [methods](METHODS.md). The install link below still points to the stable release.

A Windy plugin for **snowline and precipitation type at local terrain**, with a point forecast and sounding.

## Install and use

1. Sign in to [Windy](https://www.windy.com/), then choose **Menu → Extend your Windy → Install Windy Plugin**.
2. Paste the [1000.1.35 plugin URL](https://windy-plugins.com/458307/windy-plugin-snowline-map-100m/1000.1.35/plugin.min.js) into Windy’s plugin URL field.
3. Search for a place or click the map.
4. Choose a time on Windy’s timeline. Read the type at that point, then use **Forecast** for timing or **Sounding** for the vertical profile.

Hover or touch the forecast graph to inspect it; tap to select that time on Windy’s timeline. The sounding supports hover/touch values, zoom and Fit. Settings contain colours and metric/imperial units. The controller stays compact; mobile controls sit in Windy’s bottom plugin panel. Hiding the controller keeps overlays active; switching Off removes them.

## What to read

- **Precipitation colours:** rain, snow, wet snow, rain/snow mix, ice pellets or freezing rain, diagnosed from melting and refreezing above actual local terrain. Shading starts at zoom 8 with opaque phase colours and terrain relief. A separate opaque neutral cover hides Windy’s weather colours. At Windy zoom 12 and above, the overlay above the outdoor raster uses 42% opacity to preserve embedded roads and place names.
- **Snowline contours:** estimated wet-bulb-zero height, for comparison with terrain. The snowline alone does not determine precipitation type or snow cover. Elevated warm layers can produce freezing rain or ice pellets below it.
- **Point forecast:** snowline, interval-average precipitation rate, type and next-24-hour liquid total when coverage is complete.
- **Sounding:** temperature, dew point and wet bulb, stopping at an interpolated actual-terrain boundary. The count distinguishes all supplied pressure levels from those above terrain.
- **Diagonal hatching:** dry terrain above the estimated snowline; it is not a forecast of falling or accumulated snow.

The plugin selects Windy’s precipitation-type layer on opening to use its forecast timeline. While **Shading** is active, Windy’s weather colours are covered. Turn off **Shading** to see the selected Windy weather layer. **Plugin calculations use ECMWF**, regardless of the model selected for Windy’s underlying layer. Both map and point requests use the same one-hour sampling setting; available source intervals can be longer. The horizon is the available **144 hours** (subject to source availability). Valid times use your device timezone; ECMWF cycle labels use UTC.

## Save and share

Use **Save image** in the forecast or sounding.

## Interpretation and validation

Precipitation type and snowline are forecasts, not observations. Fine terrain detail does not add atmospheric information beyond ECMWF. All complete supplied pressure levels from 1000 hPa upward are retained (currently 14 levels through 150 hPa), including source extrapolations below model terrain. Melting/refreezing and sounding curves stop at actual terrain.

On the active shading layer, dry areas show neutral terrain. Slate dots mark unsupported precipitation or phase. No snowfall-depth or ground-snow prediction is provided.

Automated tests cover calculations, time coverage, missing data, raster opacity, terrain composition and desktop/mobile use. They do **not** establish forecast skill. In 1,050 historical wet station-hours, snow false alarms fell from 39 to 16, with one extra miss. Only 21 reports included snow. Regional phase probabilities remain uncalibrated. See [METHODS.md](METHODS.md) for the comparison design and limitations.

## Changes in 1000.1.35

Closing the plugin now clears the panel even when lightning data is still loading. On desktop, minus collapses the panel while × requests a full close through Windy. In the point forecast, dark intervals are dry, stripes indicate unknown precipitation or type, and dots indicate a low-confidence phase. These are diagnostic flags, not calibrated probabilities. Bars follow the supported source intervals.

Current release: **1000.1.35**.
