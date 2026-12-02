# Wintry Forecast 1000.1.29 verification

- Forecast axes, graph, interval support, event outlook, dry-status coverage and terrain-crossing search extend through 168 hours.
- Supplemental ECMWF point precipitation requests default to seven days. The legacy profile API only accepts location and sampling step; its returned range remains authoritative. Inspector requests seven days where accepted.
- Day-seven regression coverage checks late snow events, crossings, dry/missing intervals, full-day precipitation and snow totals, the exact 168-hour boundary, and seven-day request defaults.
- Precipitation opacity is 65% at regional and close zooms, preserving terrain, roads and labels. The neutral weather cover remains opaque to prevent native weather colours bleeding through.
- Local npm test: 100 passed, 0 failed. Local npm run build: passed; package, source config and built plugin metadata all report 1000.1.29.
- Live desktop and mobile forecast/sounding, timeline selection, export, units and cleanup passed with the final 65% opacity build.
- Live ECMWF profile probe on 2026-12-02: 52 samples, first 2026-12-02T03:00:00Z, last 2026-12-09T00:00:00Z, span 165 hours (168 hours from the 00Z model cycle). No profile at +168 hours from the first sample was returned. Missing tails stay blank; no extra profiles are fabricated.
- Dependency installation reported 10 audit findings (2 moderate, 8 high); dependency upgrades are outside this forecast change.

- Live shading checks use actual 65% phase alpha and verify an opaque lower weather cover at regional and close zoom. Wet-location fallback handles an entirely dry Alps forecast without inventing precipitation.
- Caucasus live regression passed: shading mounted, no point-elevation requests, smooth cell boundaries and faster atmospheric interpolation than the comparison release.
