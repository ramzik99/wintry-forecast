export const HOUR = 3_600_000;
export const LEVELS = [
  { label: 'Low', color: '#99acbf', rgba: [0, 0, 0, 0] },
  { label: 'Elevated', color: '#67dbe7', rgba: [57, 207, 227, 148] },
  { label: 'High', color: '#e5afff', rgba: [172, 79, 228, 204] },
];

export function toCelsius(value, unit) {
  if (!Number.isFinite(value)) return null;
  const isCelsius = typeof unit === 'string' && /^(°?c|celsius)$/i.test(unit);
  const celsius = isCelsius || (!unit && value < 100) ? value : value - 273.15;
  return celsius >= -95 && celsius <= 65 ? celsius : null;
}

// Visibility alone includes dust and precipitation. Require moisture as well.
// Tight saturation can occur in windy upslope and marine flow.
export function diagnoseFog(temperature, dewPoint, wind, visibility = null) {
  if (!Number.isFinite(temperature) || !Number.isFinite(dewPoint) || dewPoint > temperature + 0.4) return null;
  const spread = Math.max(0, temperature - dewPoint);
  const hasWind = Number.isFinite(wind) && wind >= 0;
  const poorVisibility = Number.isFinite(visibility) && visibility >= 0 && visibility < 1000;
  const possible = spread <= 0.5 || (spread <= 1.5 && (poorVisibility || (hasWind && wind <= 5)));
  const level = poorVisibility && spread <= 1 ? 2 : possible ? 1 : 0;
  return { spread, level, hasWind };
}

export function instant(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 1e9 ? value < 1e12 ? value * 1000 : value : null;
  }
  if (typeof value !== 'string') return null;
  const compact = value.replaceAll('/', '');
  const stamp = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(compact);
  const time = stamp
    ? Date.parse(stamp[1] + '-' + stamp[2] + '-' + stamp[3] + 'T' + stamp[4] + ':' + (stamp[5] || '00') + ':00Z')
    : /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}

export function pointForecast(response) {
  const body = response?.data;
  const data = body?.data ?? body;
  const runTime = instant(body?.header?.refTime ?? data?.refTime);
  const axis = data?.hours ?? data?.ts;
  if (!Array.isArray(axis) || !axis.length) return { rows: [], runTime };
  const value = (key, index) => data?.[key]?.[index];
  const rows = [];
  const pressureLevels = Object.keys(data).flatMap(key => /^temp-(\d+(?:\.\d+)?h)$/.exec(key)?.[1] ?? []);
  const reportedElevation = body?.header?.modelElevation;
  for (let i = 0; i < axis.length; i++) {
    const raw = axis[i];
    const time = instant(raw) ?? (runTime !== null && Number.isFinite(raw) && raw >= 0 && raw < 1000 ? runTime + raw * HOUR : null);
    if (time === null || (i > 0 && time <= rows[i - 1].time)) return { rows: [], runTime };
    const temperature = toCelsius(value('temp-surface', i), data.units?.['temp-surface']);
    const dewPoint = toCelsius(value('dewpoint-surface', i), data.units?.['dewpoint-surface']);
    const u = value('wind_u-surface', i);
    const v = value('wind_v-surface', i);
    const wind = Number.isFinite(u) && Number.isFinite(v) ? Math.hypot(u, v) : null;
    const vis = value('visibility-surface', i);
    const unit = String(data.units?.['visibility-surface'] ?? 'm').toLowerCase();
    const rawVisibility = !Number.isFinite(vis) ? null : unit === 'km' ? vis * 1000 : unit === 'm' ? vis : null;
    const visibility = Number.isFinite(rawVisibility) && rawVisibility >= 0 ? rawVisibility : null;
    const surfaceHeight = Number.isFinite(reportedElevation) ? reportedElevation : value('gh-surface', i);
    const modelElevation = Number.isFinite(surfaceHeight) && surfaceHeight >= -500 && surfaceHeight <= 9000 ? surfaceHeight : null;
    const levels = pressureLevels.map(level => ({
      height: value('gh-' + level, i),
      temperature: toCelsius(value('temp-' + level, i), data.units?.['temp-' + level]),
      dewPoint: toCelsius(value('dewpoint-' + level, i), data.units?.['dewpoint-' + level]),
    }));
    rows.push({ time, temperature, dewPoint, wind, visibility, modelElevation, levels, risk: diagnoseFog(temperature, dewPoint, wind, visibility) });
  }
  return { rows, runTime };
}

export function nearestRow(rows, timestamp) {
  if (!rows.length || timestamp < rows[0].time || timestamp > rows.at(-1).time) return null;
  const closest = rows.reduce((best, row) => Math.abs(row.time - timestamp) < Math.abs(best.time - timestamp) ? row : best);
  return Math.abs(closest.time - timestamp) <= 3 * HOUR ? closest : null;
}
