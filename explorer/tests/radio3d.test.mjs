import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patternShape, patternText, sinrLoss, paintLoss, groundHeatmap, groundOnly, LOSS_STEPS, GROUND_M } from '../src/radio3d.js';
import { createProject } from '../src/projects.js';
import { floorsOf, heatmap } from '../src/heatmap.js';
import { placeSource } from '../src/interference-ui.js';
import { PRESETS } from '../../engine/src/antenna.mjs';
import { DEFAULT_RF, rfReport } from '../../engine/src/rf.mjs';

const clinic = createProject({ name: 'x', scenario: 'clinic-campus', floors: 1, now: 1, id: 'p' }).model, f = floorsOf(clinic)[0], ch = rfReport(clinic, DEFAULT_RF).rows[0].channel;
const canvas = (w, h) => { const c = { width: w, height: h, data: null }; c.getContext = () => ({ createImageData: (a, b) => ({ data: new Uint8ClampedArray(a * b * 4) }), putImageData: (i) => { c.data = i.data; } }); return c; };
const radius = (s, i) => Math.hypot(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]);

test('the antenna shape is full size at the peak and points where the antenna points', () => {
  const s = patternShape({ ...PRESETS['sector-60'], azimuthDeg: 90, tiltDeg: 0 }, { size: 6 }), n = s.share.length; let best = 0; for (let i = 0; i < n; i++) if (radius(s, i) > radius(s, best)) best = i;
  assert.ok(Math.abs(radius(s, best) - 6) < 0.05); assert.ok(s.pos[3 * best + 2] > 5.9, 'azimuth 90 is +z');
  assert.ok(s.index.every((i) => i < n)); assert.equal(s.even, false);
});
test('an antenna with no pattern is a sphere, and the words say so', () => { const s = patternShape(undefined, { size: 3 }); for (let i = 0; i < s.share.length; i++) assert.ok(Math.abs(radius(s, i) - 3) < 1e-4); assert.match(patternText(undefined), /even in every direction/); });
test('a mast antenna is weaker straight up and down than level', () => { const s = patternShape(PRESETS['omni-mast'], { size: 1 }); assert.ok(radius(s, 0) < 0.5); });

test('a video sender on an access point\'s channel costs signal quality, and the map shows it', () => {
  const room = clinic.rooms.find((r) => r.name === 'Waiting room'), src = placeSource(clinic, 'video', room), base = heatmap(clinic, DEFAULT_RF, f, { bands: ['5'] }), at = base.aps.filter((a) => a.here).map((a) => a.id), plan = new Map(base.aps.map((a) => [a.id, at.includes(a.id) ? 149 : 36]));
  const r = sinrLoss(src, DEFAULT_RF, f, '5', { channels: { 5: plan } }); assert.ok(r.worst > 3, `worst ${r.worst}`); assert.ok(r.areaM2 > 0);
  const px = paintLoss(r, canvas).data; let painted = 0; for (let i = 3; i < px.length; i += 4) if (px[i]) painted++; assert.ok(painted > 0, 'the picture is not blank');
  assert.ok(Math.abs(painted / 144 - r.areaM2) < 0.35 * r.areaM2 + 5, 'about the area that the words give');
});
test('a source that is switched off costs nothing', () => { const m = placeSource(clinic, 'video', clinic.rooms[0]); m.interferers[0].on = false; const r = sinrLoss(m, DEFAULT_RF, f, '5'); assert.equal(r.areaM2, 0); assert.ok(LOSS_STEPS[0][0] === 1); });
test('the open ground surrounds the rooms and leaves them out', () => {
  const g = groundHeatmap(clinic, DEFAULT_RF, f, { bands: ['5'] }), only = groundOnly(g), x = Math.min(...clinic.rooms.map((r) => r.box[0])); assert.ok(g.x0 <= x - GROUND_M + 0.01); assert.ok(only.room.some((r) => r === 0));
  for (let c = 0; c < g.nc; c++) if (only.room[c] === 0) assert.ok(g.rooms[g.room[c]].ground);
});
