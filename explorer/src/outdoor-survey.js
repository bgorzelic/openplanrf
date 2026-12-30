// Outdoor survey ingestion and measured-vs-modelled analysis. This module does not fit or apply
// calibration parameters; outdoor observations stay separate from the indoor calibration path.
import { DEFAULT_RF, OUTDOOR_ARCHETYPES, apTxDbm, AP_GAIN, pathGeometry, pathLossDb, pointInRoom, attachWalls } from '../../engine/src/rf.mjs';

export const OUTDOOR_SIGNAL_REQUIREMENT_DBM = -67;
export const OUTDOOR_SURVEY_COLUMNS = ['x_m', 'y_m', 'band', 'rssi', 'ap'];
const BANDS = new Set(['2.4', '5', '6']);
const DEFAULT_CLIENT_HEIGHT_M = 1; // assumed handset height above local ground

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('the CSV has an unclosed quoted field');
  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows.filter((r) => !(r.length === 1 && r[0].startsWith('#')));
}

const isOutdoorRoom = (room) => OUTDOOR_ARCHETYPES.has(String(room?.archetype ?? '').toLowerCase());
const roomMatches = (room, ap, floor) => (room.floor ?? 1) === floor && (room.campus == null || room.campus === ap.campus)
  && (room.building == null || room.building === ap.building) && isOutdoorRoom(room);

function roomAt(model, ap, floor, x, y) {
  return (model.rooms || []).find((r) => roomMatches(r, ap, floor) && r.box && pointInRoom(r, x, y));
}

function countBy(items, keyOf) {
  const out = {};
  for (const item of items) {
    const key = String(keyOf(item) ?? 'Unknown');
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

function metrics(samples) {
  const errors = samples.map((s) => s.errorDb).filter(Number.isFinite);
  if (!errors.length) return { n: 0, rmse: null, mae: null, bias: null, within5: null, p90: null };
  const abs = errors.map(Math.abs).sort((a, b) => a - b);
  return {
    n: errors.length,
    rmse: Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length),
    mae: abs.reduce((sum, e) => sum + e, 0) / errors.length,
    bias: errors.reduce((sum, e) => sum + e, 0) / errors.length,
    within5: errors.filter((e) => Math.abs(e) <= 5).length / errors.length,
    p90: abs[Math.min(abs.length - 1, Math.floor(0.9 * abs.length))],
  };
}

function groupedMetrics(samples, keyOf) {
  const groups = new Map();
  for (const sample of samples) {
    const key = String(keyOf(sample) ?? 'Unknown');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sample);
  }
  return Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, xs]) => [key, metrics(xs)]));
}

/** Parse a local-coordinate outdoor survey CSV. Per-row problems are returned in `rejected`. */
export function parseOutdoorSurveyCsv(text, model) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('the outdoor survey CSV is empty');
  const headers = rows.shift().map((h) => h.trim().toLowerCase());
  for (const name of OUTDOOR_SURVEY_COLUMNS) if (!headers.includes(name)) throw new Error(`outdoor survey CSV needs a "${name}" column`);
  if (new Set(headers).size !== headers.length) throw new Error('the CSV has duplicate column names');
  const aps = new Map((model.devices || []).filter((d) => d.type === 'ap').flatMap((d) => [[String(d.id), d], ...(d.name ? [[String(d.name), d]] : [])]));
  const readings = [], rejected = [];
  rows.forEach((cells, i) => {
    const rowNumber = i + 2, values = Object.fromEntries(headers.map((h, j) => [h, cells[j] ?? '']));
    const ap = aps.get(values.ap), x = Number(values.x_m), y = Number(values.y_m), floor = values.floor === '' ? 1 : Number(values.floor);
    const rssi = Number(values.rssi), band = values.band, heightM = values.height_m === '' || values.height_m == null ? DEFAULT_CLIENT_HEIGHT_M : Number(values.height_m);
    const latPresent = values.latitude != null && values.latitude !== '', lonPresent = values.longitude != null && values.longitude !== '';
    const latitude = latPresent ? Number(values.latitude) : null, longitude = lonPresent ? Number(values.longitude) : null;
    const why = !ap ? `AP "${values.ap}" is not in this design`
      : !BANDS.has(band) ? `band "${band}" must be 2.4, 5 or 6`
      : !Number.isFinite(rssi) || rssi > 0 || rssi < -110 ? `rssi "${values.rssi}" is not a plausible dBm value`
      : !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(floor) || floor < 1 ? 'position or floor is not valid'
      : !Number.isFinite(heightM) || heightM < 0.2 || heightM > 10 ? 'height_m must be between 0.2 and 10 metres'
      : latPresent !== lonPresent || (latPresent && (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180)) ? 'latitude and longitude must be a valid coordinate pair'
      : null;
    if (why) { rejected.push({ row: rowNumber, why }); return; }
    const home = roomAt(model, ap, floor, x, y);
    const insideIndoor = (model.rooms || []).some((r) => roomMatches({ ...r, archetype: 'indoor' }, ap, floor) && r.box && pointInRoom(r, x, y));
    if (insideIndoor && !home) { rejected.push({ row: rowNumber, why: 'position is inside a modeled indoor room, not an outdoor area' }); return; }
    readings.push({
      row: rowNumber, x, y, floor, band, rssi, ap: ap.id,
      zone: values.zone || home?.name || 'Unmapped outdoor area',
      heightM,
      latitude, longitude,
      timestamp: values.timestamp || null,
      client: values.client || null,
      survey: values.survey || null,
      adapter: values.adapter || null,
      bssid: values.bssid || null,
      channel: values.channel || null,
      widthMHz: values.width_mhz === '' || values.width_mhz == null ? null : Number.isFinite(Number(values.width_mhz)) ? Number(values.width_mhz) : null,
      method: values.method || null,
      weather: values.weather || null,
      temperatureC: values.temperature_c === '' || values.temperature_c == null ? null : Number.isFinite(Number(values.temperature_c)) ? Number(values.temperature_c) : null,
      windMps: values.wind_mps === '' || values.wind_mps == null ? null : Number.isFinite(Number(values.wind_mps)) ? Number(values.wind_mps) : null,
      losObserved: values.los_observed ? values.los_observed.toLowerCase() : null,
      notes: values.notes || null,
    });
  });
  const provenance = {
    inputRows: rows.length,
    acceptedRows: readings.length,
    rejectedRows: rejected.length,
    columns: headers,
    hasLatitudeLongitude: readings.some((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude)),
    hasTimestamps: readings.some((r) => r.timestamp),
    clients: [...new Set(readings.map((r) => r.client).filter(Boolean))].sort(),
    surveys: [...new Set(readings.map((r) => r.survey).filter(Boolean))].sort(),
    adapters: [...new Set(readings.map((r) => r.adapter).filter(Boolean))].sort(),
    methods: [...new Set(readings.map((r) => r.method).filter(Boolean))].sort(),
    weatherConditions: [...new Set(readings.map((r) => r.weather).filter(Boolean))].sort(),
  };
  return { readings, rejected, provenance };
}

/** Compare each measured RSSI to the same AP's current outdoor RF prediction at that point. */
export function analyzeOutdoorSurvey(model, parsed, rf = DEFAULT_RF, options = {}) {
  const readings = Array.isArray(parsed) ? parsed : (parsed?.readings || []);
  const thresholdDbm = Number.isFinite(options.thresholdDbm) ? options.thresholdDbm : OUTDOOR_SIGNAL_REQUIREMENT_DBM;
  const settings = { ...DEFAULT_RF, ...rf }, rooms = model.rooms || [], devices = new Map((model.devices || []).map((d) => [d.id, d]));
  attachWalls(model);
  const samples = [], skipped = [];
  for (const reading of readings) {
    const ap = devices.get(reading.ap);
    if (!ap || ap.type !== 'ap') { skipped.push({ row: reading.row, why: 'AP is no longer present in this design' }); continue; }
    const pt = { pos: [reading.x, reading.heightM ?? DEFAULT_CLIENT_HEIGHT_M, reading.y], floor: reading.floor, campus: ap.campus, building: ap.building,
      room: reading.zone === 'Unmapped outdoor area' ? undefined : reading.zone, outdoor: true };
    const geo = pathGeometry(pt, ap, rooms, settings.paths);
    if (!geo.mode) { skipped.push({ row: reading.row, why: 'sample does not form an outdoor RF path in the current model' }); continue; }
    const predictedDbm = apTxDbm(ap, model, reading.band) + (settings.power || 0) + AP_GAIN[reading.band]
      - pathLossDb(geo, reading.band, settings) + (settings.rssi - DEFAULT_RF.rssi);
    const errorDb = predictedDbm - reading.rssi;
    samples.push({ ...reading, predictedDbm, errorDb, mode: geo.mode, distanceM: geo.d, lineOfSightModelled: geo.los,
      measuredPass: reading.rssi >= thresholdDbm, predictedPass: predictedDbm >= thresholdDbm,
      verdict: Math.abs(errorDb) <= 5 ? 'within-5-db' : errorDb > 5 ? 'model-high' : 'model-low' });
  }
  const passCount = (xs, k) => xs.filter((x) => x[k]).length;
  const byBand = groupedMetrics(samples, (s) => `${s.band} GHz`);
  const byZone = groupedMetrics(samples, (s) => s.zone);
  const bySurvey = groupedMetrics(samples, (s) => s.survey || 'Unspecified survey');
  const bandCoverage = Object.fromEntries([...new Set(samples.map((s) => s.band))].sort((a, b) => Number(a) - Number(b)).map((band) => {
    const xs = samples.filter((s) => s.band === band);
    return [band, { samples: xs.length, measuredAtOrAbove: passCount(xs, 'measuredPass'), predictedAtOrAbove: passCount(xs, 'predictedPass'),
      measuredPassRate: xs.length ? passCount(xs, 'measuredPass') / xs.length : null, predictedPassRate: xs.length ? passCount(xs, 'predictedPass') / xs.length : null }];
  }));
  const disagreement = samples.filter((s) => s.measuredPass !== s.predictedPass).length;
  const surveyDates = [...new Set(readings.map((r) => r.timestamp && Number.isFinite(Date.parse(r.timestamp)) ? new Date(r.timestamp).toISOString().slice(0, 10) : null).filter(Boolean))];
  const warnings = [
    'This is a comparison of measured points with the current model, not a fitted outdoor calibration.',
    'RF predictions remain model estimates; verify AP device class and local regulatory requirements separately.',
    ...(samples.some((s) => s.zone === 'Unmapped outdoor area') ? ['Some points are outside named outdoor areas in the model.'] : []),
    ...(new Set(readings.map((r) => r.survey).filter(Boolean)).size > 1 ? ['Multiple named survey runs are included. Compare the per-run results and verify AP settings and site conditions did not change before interpreting the combined summary.'] : []),
    ...(surveyDates.length > 1 ? ['Readings span multiple dates. Verify that network configuration and site conditions remained comparable across dates.'] : []),
  ];
  return {
    samples,
    rejected: parsed?.rejected || [],
    skipped,
    summary: { ...metrics(samples), thresholdDbm, measuredAtOrAbove: passCount(samples, 'measuredPass'), predictedAtOrAbove: passCount(samples, 'predictedPass'),
      passRateDisagreements: disagreement, passRateAgreement: samples.length ? 1 - disagreement / samples.length : null,
      byVerdict: countBy(samples, (s) => s.verdict), byBand: bandCoverage, byZone, bySurvey },
    provenance: { ...(parsed?.provenance || {}), modelledAgainst: 'current project outdoor RF model', predictionIncludes: ['AP transmit power', 'band antenna gain assumption', 'P.1411 outdoor path loss', 'modeled obstruction and foliage losses', 'configured environment and RF settings'],
      calibrationApplied: false, dataSentToApis: false },
    warnings,
  };
}

/** Compact report payload for an HTML/PDF report renderer. Raw samples remain available on the analysis result. */
export function outdoorSurveyReportSummary(analysis) {
  const s = analysis.summary;
  return {
    title: 'Outdoor survey results',
    sampleCount: s.n,
    bandCounts: Object.fromEntries(Object.entries(s.byBand).map(([band, v]) => [band, v.samples])),
    rmseDb: s.rmse, maeDb: s.mae, biasDb: s.bias, within5Db: s.within5, p90AbsoluteErrorDb: s.p90,
    thresholdDbm: s.thresholdDbm,
    measuredCoverageRate: s.n ? s.measuredAtOrAbove / s.n : null,
    predictedCoverageRate: s.n ? s.predictedAtOrAbove / s.n : null,
    passRateAgreement: s.passRateAgreement,
    byBand: s.byBand,
    byZone: s.byZone,
    rejectedCount: analysis.rejected.length,
    skippedCount: analysis.skipped.length,
    provenance: analysis.provenance,
    warnings: analysis.warnings,
    topModelHighErrors: analysis.samples.filter((x) => x.verdict === 'model-high').sort((a, b) => b.errorDb - a.errorDb).slice(0, 10),
    topModelLowErrors: analysis.samples.filter((x) => x.verdict === 'model-low').sort((a, b) => a.errorDb - b.errorDb).slice(0, 10),
  };
}
