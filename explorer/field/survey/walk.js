// Local adapter for the field app. Only retain geometry and the fields used by the RF model.
import { DEFAULTS, predict, metrics } from '../../../engine/src/calibrate.mjs';
import { outdoorAp, pointInRoom } from '../../../engine/src/rf.mjs';
import { buildObservations, calibrate, calibrationFingerprint, MIN_BAND } from '../../src/calibration.js';

export const MAX_BYTES = 8_000_000;
const pair = p => ({ x: p.x, y: p.y });
const finite = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const span = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function parseWalk(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) throw Error('Choose a field JSON file up to 8 MB.');
  let src;
  try { src = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw Error('This file is not valid JSON. Export a new walk from the field app.'); }
  if (src?.schema !== 'openplan-survey/taps' || src.version !== 1 || typeof src.simulated !== 'boolean')
    throw Error('Expected openplan-survey/taps v1 with an explicit simulation flag.');
  const { width, height } = src.plan || {};
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 100_000))
    throw Error('Missing or invalid plan dimensions.');
  const inside = p => finite(p) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  if (!Array.isArray(src.refs) || src.refs.length !== 2 || !src.refs.every(inside) || span(...src.refs) < 5)
    throw Error('Mark A and B at least five pixels apart inside the picture.');
  if (!Array.isArray(src.readings) || !src.readings.length || src.readings.length > 5000)
    throw Error('Choose a walk with 1 to 5,000 readings.');
  const radios = new Set();
  const readings = src.readings.map((r, i) => {
    if (!inside(r) || !Number.isFinite(r.rssi) || r.rssi > 0 || r.rssi < -110 ||
        !['2.4', '5', '6'].includes(r.band) || typeof r.radio !== 'string' || !/^[a-f0-9]{0,8}$/.test(r.radio))
      throw Error('Check position, dBm, band or radio tag at reading ' + (i + 1) + '.');
    if (r.radio) radios.add(r.radio);
    return { ...pair(r), rssi: r.rssi, band: r.band, radio: r.radio, row: i + 1 };
  });
  if (radios.size > 100) throw Error('Split this walk into smaller files with up to 100 radios each.');
  return { refs: src.refs.map(pair), readings, radios: [...radios], simulated: src.simulated };
}

// Two control points determine uniform scale, rotation and translation. Pixel y and plan z both increase downwards.
export function registration([a, b], [A, B]) {
  if (![a, b, A, B].every(finite) || span(a, b) < 5 || span(A, B) < 0.1)
    throw Error('Set two different plan marks at least 0.1 m apart.');
  const x = b.x - a.x, y = b.y - a.y, u = B.x - A.x, v = B.y - A.y, norm = x*x + y*y;
  const c = (x*u + y*v) / norm, s = (x*v - y*u) / norm;
  return p => ({ x: A.x + c*(p.x-a.x) - s*(p.y-a.y), y: A.y + s*(p.x-a.x) + c*(p.y-a.y) });
}

export function floorScope(model, floor) {
  const same = r => r.campus === floor.campus && r.building === floor.building;
  const rooms = model.rooms.filter(r => same(r) && r.floor === floor.floor);
  if (!rooms.length) throw Error('Choose a floor with rooms.');
  const x0 = Math.min(...rooms.map(r => r.box[0])), y0 = Math.min(...rooms.map(r => r.box[2]));
  const x1 = Math.max(...rooms.map(r => r.box[0] + r.box[3])), y1 = Math.max(...rooms.map(r => r.box[2] + r.box[5]));
  const aps = model.devices.filter(d => d.type === 'ap' && same(d) && !outdoorAp(d));
  return { rooms, aps, x0, y0, x1, y1 };
}

export function previewWalk(walk, { model, rf, floor, marks, mapping }) {
  const { rooms, aps, x0, y0, x1, y1 } = floorScope(model, floor);
  const transform = registration(walk.refs, marks);
  if (marks.some(p => p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1))
    throw Error('Both marks must be within the selected floor bounds.');
  const readings = [], rejected = [];
  for (const r of walk.readings) {
    const ap = r.radio && mapping.get(r.radio);
    const { x, y } = transform(r);
    let why = '';
    if (!r.radio) why = 'missing radio tag';
    else if (!aps.some(a => a.id === ap)) why = 'radio not mapped to an indoor AP in this building';
    else if (!rooms.some(q => pointInRoom(q, x, y))) why = 'outside mapped rooms on this floor';
    if (why) rejected.push({ row: r.row, why });
    else readings.push({ row: r.row, x, y, ap, floor: floor.floor, rssi: r.rssi, band: r.band });
  }
  const { obs, skipped } = buildObservations(model, readings, rf);
  const omit = new Set(skipped.map(s => s.row));
  const usable = readings.filter(r => !omit.has(r.row));
  const pred = obs.map(o => predict(o, DEFAULTS));
  if (!pred.every(Number.isFinite)) throw Error('The baseline RF prediction could not be calculated.');
  const points = usable.map((r, i) => ({ ...r, predicted: pred[i], error: pred[i] - r.rssi }));
  return {
    simulated: walk.simulated, readings: usable, rejected: [...rejected, ...skipped], points,
    stats: metrics(pred, usable.map(r => r.rssi)), fingerprint: calibrationFingerprint(model, rf),
    enough: ['2.4', '5', '6'].some(b => usable.filter(r => r.band === b).length >= MIN_BAND),
  };
}

export function fitWalk(preview, model, rf) {
  if (preview.simulated !== false) throw Error('Simulated walks are preview only.');
  if (preview.fingerprint !== calibrationFingerprint(model, rf))
    throw Error('The design or RF settings changed. Review the walk again.');
  const res = calibrate(model, preview.readings, rf);
  if (!res.n) throw Error('A fit requires at least ' + MIN_BAND + ' usable readings on one band.');
  return { fieldWalk: true, res, rejected: preview.rejected, fitFingerprint: res.fitFingerprint, fileName: 'Field walk' };
}
