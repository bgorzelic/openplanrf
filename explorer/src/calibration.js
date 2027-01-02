// Calibration from survey readings: parse a plain CSV, rebuild each reading with the heatmap's own geometry, fit with the engine's
// tested fitter, and say honestly whether the result earns the word "calibrated". Pure functions, no DOM; runs in the browser and in node.
import { fit, evaluate, crossValidate, DEFAULTS, FSPL1 } from '../../engine/src/calibrate.mjs';
import { attachWalls, pathGeometry, wallLossDb, apTxDbm, gainStepDb, patternDb, AP_GAIN, CLIENT_HEIGHT_M, DEFAULT_RF } from '../../engine/src/rf.mjs';
import { canonicalJson, sha256Hex } from './fingerprint.js';
import { readSurveyCsv, numberIn, floorIn } from './survey-csv.js';

export const POINT_FLOOR = 150; // readings needed before the word "calibrated" is allowed (assumption, starting at the report's own figure)
export const MIN_BAND = 20;     // readings a band needs before it is fitted at all
const MIN_BLOCKS = 5;           // spatial blocks needed for held-out error to mean anything
const BLOCK_M = 10;
const KEYS = ['pathN', 'levelOff', 'wallScale', 'calInfo'];

// Bind the fit to the prediction inputs, leaving its fitted coefficients out of the digest.
// v2: fits made before 2027-01-01 stopped short of the best values (see DECISIONS.md), so they read as stale until the readings are fitted again.
// The AP records include antenna, radio profile and band configuration; room, wall and slab geometry can change the sampled paths.
export function calibrationFingerprint(model, settings = {}) {
  const rf = { ...DEFAULT_RF, ...settings };
  for (const key of [...KEYS, 'preset']) delete rf[key];
  const { rooms, walls, levels, foliage, radio } = model;
  const aps = model.devices.filter((device) => device.type === 'ap').map((device) => ({
    id: device.id, pos: device.pos, campus: device.campus, building: device.building, floor: device.floor,
    room: device.room, archetype: device.archetype, outdoor: device.outdoor, antenna: device.antenna, gains: device.gains,
    radioProfile: device.ztp?.radio_profile, radio: device.ztp?.radio,
  }));
  return `fit-v2-${sha256Hex(canonicalJson({ rooms, walls, levels, foliage, radio, aps, rf }))}`;
}

export function effectiveCalibration(patch, model, settings) {
  if (!patch?.calInfo) return {};
  if (patch.calInfo.withdrawn) return { calInfo: { ...patch.calInfo, calibrated: false } };
  if (patch.calInfo.fitFingerprint === calibrationFingerprint(model, settings)) return patch;
  return { calInfo: { ...patch.calInfo, calibrated: false, stale: true } };
}

// A proposed model must use the same effective fit as that model would after commit.
export function rfForModel(model, settings = {}) {
  const rf = { ...settings }, patch = Object.fromEntries(KEYS.filter((key) => Object.hasOwn(rf, key)).map((key) => [key, rf[key]]));
  for (const key of KEYS) delete rf[key];
  return { ...rf, ...effectiveCalibration(patch, model, rf) };
}

export function parseReadings(text, model) {
  const { rows } = readSurveyCsv(text, ['x_m', 'y_m', 'band', 'rssi', 'ap'], 'survey CSV');
  const aps = new Map(model.devices.filter((d) => d.type === 'ap').flatMap((d) => [[d.id, d], ...(d.name ? [[d.name, d]] : [])]));
  const readings = [], rejected = [];
  for (const { line: row, values: o } of rows) {
    const ap = aps.get(o.ap), rssi = numberIn(o.rssi), x = numberIn(o.x_m), y = numberIn(o.y_m), floor = ap ? floorIn(o.floor, ap, model.rooms) : null;
    const why = !ap ? `AP "${o.ap}" is not in this design`
      : !FSPL1[o.band] ? `band "${o.band}" must be 2.4, 5 or 6`
      : !Number.isFinite(rssi) || rssi > 0 || rssi < -110 ? `rssi "${o.rssi}" is not a plausible dBm value`
      : !Number.isFinite(x) || !Number.isFinite(y) ? 'position is missing or not a number'
      : floor == null ? `floor "${o.floor}" is not in the building of ${o.ap}` : null;
    if (why) rejected.push({ row, why }); else readings.push({ row, x, y, floor, band: o.band, rssi, ap: ap.id });
  }
  return { readings, rejected };
}

// One observation per reading, in the engine's terms. Geometry, Tx, antenna gain and every loss except the fitted ones come from rf.js,
// so the fit and the heatmap cannot disagree about a path.
export function buildObservations(model, readings, s) {
  attachWalls(model);
  const ap = new Map(model.devices.map((d) => [d.id, d])), rooms = model.rooms || [], obs = [], skipped = [];
  for (const r of readings) {
    const a = ap.get(r.ap), same = (q) => q.campus === a.campus && (q.building == null || q.building === a.building) && q.floor === r.floor;
    const home = rooms.find((q) => same(q) && r.x >= q.box[0] && r.x < q.box[0] + q.box[3] && r.y >= q.box[2] && r.y < q.box[2] + q.box[5]) || rooms.find(same);
    const pt = { pos: [r.x, (home ? home.box[1] : a.pos[1] - 2.7) + CLIENT_HEIGHT_M, r.y], floor: r.floor, campus: a.campus, building: a.building, room: home?.name };
    const g = pathGeometry(pt, a, rooms, s.paths);
    if (g.mode) { skipped.push({ row: r.row, why: 'outdoor path: calibration covers indoor paths only' }); continue; }
    if (g.d < 1) { skipped.push({ row: r.row, why: 'closer than 1 m to the AP' }); continue; }
    obs.push({ ap: r.ap, band: r.band, rssi: r.rssi, pt, floor: r.floor, dist_m: g.d, tx: apTxDbm(a, model, r.band) + (s.power || 0) + (s.rssi ?? DEFAULT_RF.rssi) - DEFAULT_RF.rssi, gain: AP_GAIN[r.band],
      wallDb: wallLossDb(g, r.band, s), fixedDb: s.floorDb * g.floors - patternDb(g, r.band) - gainStepDb(g.peak, r.band), walls: {},
      block: `${a.campus}|${a.building}|${r.floor}|${Math.floor(r.x / BLOCK_M)}|${Math.floor(r.y / BLOCK_M)}` });
  }
  return { obs, skipped };
}

const count = (xs, f) => xs.reduce((m, x) => ((m[f(x)] = (m[f(x)] || 0) + 1), m), {});

export function calibrate(model, readings, s) {
  const { obs: all, skipped } = buildObservations(model, readings, s), perBand = count(all, (o) => o.band), notes = [], reasons = [];
  const bands = Object.keys(perBand).filter((b) => perBand[b] >= MIN_BAND);
  for (const b of Object.keys(perBand)) if (!bands.includes(b)) notes.push(`${b} GHz: ${perBand[b]} readings, not fitted (needs ${MIN_BAND}).`);
  const obs = all.filter((o) => bands.includes(o.band)), blocks = new Set(obs.map((o) => o.block)).size;
  const coverage = { perBand, perFloor: count(all, (o) => o.floor), blocks };
  if (!obs.length) return { n: 0, bands: [], params: structuredClone(DEFAULTS), before: { n: 0 }, after: { n: 0 }, heldOut: { calibrated: { n: 0 }, uncalibrated: { n: 0 } }, calibrated: false, reasons: ['No band has enough readings to fit.'], notes, skipped, coverage, floors: [] };
  const params = fit(obs, DEFAULTS, { freeOffsets: true }), before = evaluate(obs, DEFAULTS), after = evaluate(obs, params), heldOut = crossValidate(obs, 5, { freeOffsets: true });
  if (obs.length < POINT_FLOOR) reasons.push(`Needs ${POINT_FLOOR} readings to claim calibration; this has ${obs.length}.`);
  if (blocks < MIN_BLOCKS) reasons.push(`Needs readings in ${MIN_BLOCKS} different ${BLOCK_M} m blocks to test on unseen places; this has ${blocks}.`);
  if (!heldOut.calibrated.n || !heldOut.uncalibrated.n) reasons.push('No independent readings were available for validation.');
  else if (!(heldOut.calibrated.rmse < heldOut.uncalibrated.rmse)) reasons.push('On blocks held out of the fit, the fitted model is no better than the typical values.');
  const fitAreas = [...new Map(obs.map((o) => {
    const area = { campus: o.pt.campus, building: o.pt.building, floor: o.floor, band: o.band };
    return [canonicalJson(area), area];
  })).values()];
  return { n: obs.length, bands, params, before, after, heldOut, calibrated: reasons.length === 0, reasons, notes, skipped, coverage, fitAreas, fitFingerprint: calibrationFingerprint(model, s),
    floors: [...new Set(obs.map((o) => o.floor))].sort((a, b) => a - b) };
}

// Fitted values go onto the RF settings the heatmap and report already read. Bands that were not fitted keep their typical values.
export function applyCalibration(s, res) {
  if (!res.n) return s;
  const keep = (grp, dflt) => Object.fromEntries(Object.keys(dflt).map((b) => [b, res.bands.includes(b) ? res.params[grp][b] : dflt[b]]));
  return { ...s, pathN: keep('n', DEFAULTS.n), levelOff: keep('offset', DEFAULTS.offset), wallScale: res.params.wallScale ?? 1,
    calInfo: { n: res.n, bands: res.bands, floors: res.floors, calibrated: res.calibrated, held: res.heldOut.calibrated.rmse, base: res.heldOut.uncalibrated.rmse, reasons: res.reasons, ...(res.fitFingerprint ? { fitFingerprint: res.fitFingerprint, fitAreas: res.fitAreas } : {}) } };
}
export function clearCalibration(s) { const o = { ...s }; for (const k of KEYS) delete o[k]; return o; }

// ITU-R P.1238-9 Table 4, office shadow fading: 10 dB at 1.8-2 GHz, 12 dB at 5.2 GHz, 17 dB at 5.8 GHz (one standard deviation). No 2.4 or 6 GHz row, so the note quotes the range and says where it comes from.
export const P1238_SCATTER = { min: 10, max: 17, source: 'ITU-R P.1238-9, offices' };
export const scatterNote = () => `At any one point typical values can be off by ${P1238_SCATTER.min} to ${P1238_SCATTER.max} dB (${P1238_SCATTER.source}, one standard deviation).`;

export function calibrationViewLabel(s, floor, band, clientH = CLIENT_HEIGHT_M) {
  const c = s.calInfo;
  if (c?.stale) return 'Modelled, uncalibrated — saved calibration is stale';
  if (!c?.calibrated) return 'Modelled, uncalibrated';
  const surveyed = Array.isArray(c.fitAreas) && c.fitAreas.some((area) => area?.campus === floor?.campus && area?.building === floor?.building && area?.floor === floor?.floor && area?.band === band);
  return surveyed && clientH === CLIENT_HEIGHT_M ? 'Modelled, calibrated to survey readings' : 'Modelled, extrapolated beyond fitted survey';
}

export function calibrationLabel(s) {
  const c = s.calInfo, f = (x) => x.toFixed(1);
  if (!c) return `Uncalibrated: levels use typical values, not measurements. ${scatterNote()}`;
  if (c.withdrawn) return `Uncalibrated: the fitted calibration was withdrawn. Typical values are used. ${scatterNote()}`;
  if (c.stale) return `Uncalibrated: the saved calibration is stale for these design and RF settings. Typical values are used until you refit or restore the matching settings. ${scatterNote()}`;
  const where = `${c.bands.map((b) => `${b} GHz`).join(' and ')}, floor${c.floors.length > 1 ? 's' : ''} ${c.floors.join(', ')} of this design`;
  return c.calibrated
    ? `Calibrated to ${c.n} readings (${where}, receiver height ${CLIENT_HEIGHT_M} m); held-out RMSE ${f(c.held)} dB against ${f(c.base)} dB uncalibrated. Other bands and floors stay uncalibrated; results beyond surveyed areas or at other heights are extrapolations.`
    : `Uncalibrated: ${c.n} readings fitted (${where}) but not enough to claim calibration. ${c.reasons.join(' ')} ${scatterNote()}`;
}
