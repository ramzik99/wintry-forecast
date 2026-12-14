# Frost forecast for Windy

Experimental air temperature at 5 cm above short grass. This branch is a standalone project. Keep it separate from the Wintry Forecast main branch.

Select a land location and move Windy's timeline. The panel rounds to the nearest hour in the device time zone. Select the low or first freezing sample to jump to that time. The 24 h window includes the chosen hour. Check the sample count for gaps. The first freezing sample may be within an existing freeze.

At zoom 7 or closer, **Show local grid** displays 49 temperature labels around the selected site. Use Recenter after moving the point. Purple means ≤ −2°C, blue means up to 0°C, teal means surface freezing with positive 5 cm air, amber means positive to 2°C and slate means warmer. No water mask is applied. Ignore water and mixed coastal cells.

## Method and limits

[Open-Meteo ECMWF](https://open-meteo.com/en/docs/ecmwf-api) supplies IFS 0.25° surface and screen temperatures, screen dew point, cloud and 10 m wind. The model is fixed regardless of Windy's background. Requests send the initial map centre, selected coordinates and optional grid to Open-Meteo. Results are cached in memory for 30 minutes. Use subject to [provider terms](https://open-meteo.com/en/terms). Data via Open-Meteo, ECMWF, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Values are processed here.

The diagnostic is Ts + ln(51)/ln(2001) × (T2 − Ts), an idealized shifted logarithmic temperature profile with assumed thermal roughness 1 mm. Skin temperature is used as a proxy for the lower boundary. Wind and cloud provide context only. No direct 5 cm field, soil temperature, stability correction or frost probability is implied. The frost point uses Magnus approximations over water and ice with screen humidity, capped at 0°C. A surface at or below this threshold can support ice deposition. Actual ice depends on local moisture, exposure and duration.

Strong inversions, cold drainage, snow, urban surfaces, vegetation and differences between model and actual terrain can cause large errors. Hourly output can be interpolated. This experimental model has no measured skill estimate. Validate against paired grass and screen sensors before relying on it for crop decisions.

## Development

Use Node 22. Run npm install, npm test, then npm run build. The GitHub build archives dist. For local testing run npm start and load https://localhost:9999/plugin.js in Windy's development loader. Check time changes, missing hours, point selection, grid and cleanup on closure. [Windy publishing guide](https://docs.windy-plugins.com/getting-started/publishing-plugin.html).
