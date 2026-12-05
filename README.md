# Fog Forecast for Windy

Fog likelihood follows the model and time that you select in Windy. The map highlights elevated and high likelihood. Select a map location for the temperature, dew point, spread, wind, and available model visibility. The point table lists native forecast steps for the next 24 hours from the selected forecast step.

The diagnosis uses the model's near-surface temperature and dew point spread and near-surface wind. High requires a spread at or below 0.5 °C and wind at or below 5 m/s. Elevated covers a spread at or below 1.5 °C with wind at or below 9 m/s or unavailable wind. These are uncalibrated screening thresholds. The map does not distinguish fog formation mechanisms. Low visibility can also result from other phenomena, and valley and coastal fog can fall below the model grid scale.

Switch off Map shading to view Windy's native map layer. The overlay is transparent at low likelihood and in areas with missing data. Coverage messages identify missing inputs.

Run `npm install`, `npm test`, and `npm run build`.
