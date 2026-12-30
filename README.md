# Fog Forecast 1.2.0

Open the plugin to see the selected Windy model and forecast time. Tap the map for the next 24 hours. Wind and visibility stay at model resolution.

- **High** requires model visibility below 1 km and a temperature minus dew point spread of at most 1 °C.
- **Elevated** covers the remaining cases with a spread at most 0.5 °C in any wind, or at most 1.5 °C with wind at most 5 m/s or visibility below 1 km.
- **Low** means neither screen was met. Missing temperature or dew point gives no estimate. Missing visibility prevents High. Missing wind cannot qualify as light wind.

These are uncalibrated screening rules. Near-saturation does not establish the presence of fog droplets. Rain, snow and dust can also reduce visibility. Strong winds can transport fog or lift moist air over hills. Local cold pools and shallow fog can be missed.

At overview zoom the map uses model surface data. From zoom 8 it adjusts temperature and dew point where profiles from the matching run and time bracket local terrain within 700 m above model ground. Below model terrain or with insufficient support it retains model surface values. The map reports mixed coverage and the point table marks model surface estimates with an asterisk. The map uses Terrarium elevations and blended profiles. Point forecasts use Windy elevations when available and a local model profile, so small differences are expected.

If the point feed omits visibility, the selected step can reuse a matching map tile. Other hours without visibility cannot reach High.

Run npm install, npm test and npm run build. The live test uses Playwright Chromium and node test/windy-live.mjs.
