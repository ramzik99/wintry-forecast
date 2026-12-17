# Fog Forecast for Windy

Fog likelihood follows the model and time that you select in Windy. The map highlights elevated and high likelihood. Select a map location for the temperature, dew point, spread, wind, and available model visibility. The point table lists native forecast steps for the next 24 hours from the selected forecast step.

The diagnosis uses the model's near-surface temperature and dew point spread and near-surface wind. High requires a spread at or below 0.5 °C and wind at or below 5 m/s. Elevated covers a spread at or below 1.5 °C with wind at or below 9 m/s or unavailable wind. These are uncalibrated screening thresholds. The map does not distinguish fog formation mechanisms. Low visibility can also result from other phenomena, and valley and coastal fog can fall below the model grid scale.

Fog shading starts automatically when you open the plugin. Clear areas inside the displayed forecast indicate low likelihood. Faint neutral dots distinguish unavailable terrain-adjusted guidance from low likelihood. A fully unavailable view shows a message without drawing over the map. Forecast category edges are rendered without blending. The map samples roughly every four screen pixels on phones or at zoom 8, and three pixels closer in on larger screens, bounded to 60,000 cells per frame. Decoded tiles are reused across samples and sampling yields to map interactions. The sharper terrain-adjusted display does not increase native weather-model resolution. Shading appears at zoom 8 and closer, where terrain-adjusted forecasts are available. Use **Zoom in** if the map is too far out. The map key appears only when there is a forecast frame, and it distinguishes low likelihood from missing estimates. Minimize the panel to see more of the map without hiding the shading.

Run `npm install`, `npm test`, and `npm run build`.

## Actual terrain

Terrain adjustment runs automatically where supported. At map zoom 8 and closer, the overlay uses the same Terrarium elevation source as Wintry Forecast at a fixed map sampling resolution and blends geographically anchored Windy profiles from the same model run and valid time. Zooming changes screen detail, not the source resolutions or terrain profile anchors; subpixel boundary differences and changes in available coverage are still possible. At a selected point, the elevation is from Windy's elevation lookup. The model surface and valid above-ground profile levels bracket the derived estimate. Below model ground, across unsupported profile gaps, or for elevation differences over 700 m, the terrain estimate is unavailable. Wind and visibility stay at the model values, and the point forecast displays terrain-adjusted likelihood wherever supported.

This correction accounts for resolved vertical temperature and moisture gradients. It does not explicitly model subgrid cold pools, surface moisture, or fog microphysics.
