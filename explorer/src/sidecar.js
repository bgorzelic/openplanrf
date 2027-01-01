// Shape checks for what is saved beside a project. Being valid JSON is not enough: the panes and the report read these fields without looking
// again, so a value of the wrong shape would break the workspace each time it opens. Pure, no DOM.
import { readRfSettings } from './rf-settings.js';
const BANDS = ['2.4', '5', '6'];
const num = Number.isFinite, str = (v) => typeof v === 'string', obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const none = (v) => v === undefined || v === null, opt = (v, ok) => none(v) || ok(v), list = (v, ok) => Array.isArray(v) && v.every(ok);
const perBand = (v) => obj(v) && BANDS.every((b) => num(v[b]));

// An empty object is a calibration that was removed.
export const validCalibration = (v) => obj(v) && (Object.keys(v).length === 0 || (perBand(v.pathN) && perBand(v.levelOff) && num(v.wallScale) && v.wallScale >= 0 && validCalInfo(v.calInfo)));
const validCalInfo = (c) => obj(c) && num(c.n) && list(c.bands, (b) => BANDS.includes(b)) && list(c.floors, num) && typeof c.calibrated === 'boolean' && list(c.reasons, str)
  && (c.calibrated ? num(c.held) && num(c.base) : opt(c.held, num) && opt(c.base, num));
export const validBomEdits = (v) => list(v, (e) => obj(e) && str(e.key) && opt(e.qty, (q) => num(q) && q >= 0) && opt(e.note, str) && opt(e.hidden, (h) => typeof h === 'boolean'));

const scalar = (v) => none(v) || ['string', 'number', 'boolean'].includes(typeof v);
const flat = (v) => obj(v) && Object.values(v).every(scalar);
const reading = (r) => flat(r) && ['row', 'x', 'y', 'floor', 'rssi'].every((k) => num(r[k])) && BANDS.includes(r.band) && str(r.ap) && str(r.zone) && ['heightM', 'latitude', 'longitude'].every((k) => opt(r[k], num));
const LISTS = ['columns', 'clients', 'surveys', 'adapters', 'methods', 'weatherConditions'];
const COUNTS = ['inputRows', 'acceptedRows', 'rejectedRows'];
const provenance = (p) => obj(p) && Object.entries(p).every(([k, v]) => (LISTS.includes(k) ? list(v, str) : COUNTS.includes(k) ? opt(v, num) : scalar(v)));
export const validOutdoorSurvey = (v) => obj(v) && opt(v.parsed, (p) => obj(p) && list(p.readings, reading) && opt(p.rejected, (x) => list(x, (r) => flat(r) && num(r.row))) && opt(p.provenance, provenance))
  && opt(v.fileName, str) && opt(v.georef, flat) && opt(v.thresholdDbm, num) && opt(v.elevation, flat) && opt(v.sources, (x) => list(x, flat));

const CHECK = { calibration: validCalibration, bomEdits: validBomEdits, outdoorSurvey: validOutdoorSurvey, rfSettings: (v) => !!readRfSettings(v) };
export const validSidecar = (kind, text) => { try { return str(text) && CHECK[kind](JSON.parse(text)); } catch { return false; } };
