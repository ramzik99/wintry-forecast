# Fog Forecast for Windy

Fog likelihood follows the model and time that you select in Windy. The map highlights elevated and high likelihood. Select a map location for the temperature, dew point, spread, wind, and available model visibility. The point table lists native forecast steps for the next 24 hours from the selected forecast step.

The diagnosis uses the model's near-surface temperature and dew point spread and near-surface wind. High requires a spread at or below 0.5 °C and wind at or below 5 m/s. Elevated covers a spread at or below 1.5 °C with wind at or below 9 m/s or unavailable wind. These are uncalibrated screening thresholds. The map does not distinguish fog formation mechanisms. Low visibility can also result from other phenomena, and valley and coastal fog can fall below the model grid scale.

Fog shading starts automatically when you open the plugin. The overlay is transparent at low likelihood and in areas with missing data. At local zoom levels, fog diagnosed with the model-surface fallback uses fainter shading. Coverage messages identify missing inputs.

Run `npm install`, `npm test`, and `npm run build`.

## Actual terrain

Terrain adjustment runs automatically where supported. At map zoom 8 and closer, the overlay uses the same Terrarium elevation source as Wintry Forecast and local Windy profiles from the same model run and valid time. At a selected point, the elevation is from Windy's elevation lookup. The model surface and valid above-ground profile levels bracket the derived estimate. Below model ground, across unsupported profile gaps, or for elevation differences over 700 m, the plugin falls back to the model-surface estimate. Differences within 20 m retain the surface values. Wind and visibility stay at the model values, and the point forecast automatically shows the terrain-adjusted estimate where supported and the model-surface forecast elsewhere.

This correction accounts for resolved vertical temperature and moisture gradients. It does not explicitly model subgrid cold pools, surface moisture, or fog microphysics.
