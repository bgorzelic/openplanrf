import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { heatmap, floorsOf, legend, legendHtml, requirementOf, layerOf, weakestFloor, DEFAULT_REQ } from '../src/heatmap.js';
import { LOOKS, STEP_DB, lookOf, rampAt, reqColor, channelTint, smoothClass, smoothField, paintRequirement } from '../src/looks.js';
import { siteCoverage, weakestByRoom } from '../src/coverage.js';
import { createProject } from '../src/projects.js';
import { rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const m = JSON.parse(readFileSync(join(root, 'model.json'), 'utf8')), template = readFileSync(join(root, 'template.html'), 'utf8'), app = readFileSync(join(root, 'src/app.js'), 'utf8');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = (typeof c === 'string' ? rgb(c) : c).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// a row of cells, by default in one room
const grid = (vals, room = vals.map(() => 0)) => ({ nx: vals.length, nz: 1, nc: vals.length, cell: 1, room });
const row = (look, vals, { scale = 10, req = -67, room } = {}) => { const g = grid(vals, room), w = vals.length * scale, f = smoothField(g, vals, w, scale), p = paintRequirement(look, f, w, scale, req), y = scale >> 1; return { w, f, ...p, at: (x) => [...p.px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)], line: (k) => p.lines.filter((q) => q[2] === k).map((q) => q[0]) }; };

test('only signal and SNR layers are coloured from their requirement; an unknown look falls back to light', () => {
  assert.equal(STEP_DB, 5); assert.equal(requirementOf(layerOf('primary'), DEFAULT_REQ), -67); assert.equal(requirementOf(layerOf('snr'), DEFAULT_REQ), 25);
  for (const id of ['rate', 'margin', 'sinr', 'channel', 'cochannel', 'req']) assert.equal(requirementOf(layerOf(id), DEFAULT_REQ), null, id);
  assert.equal(lookOf('nope'), LOOKS.light);
});
test('light steps every 5 dB either side of the requirement, and exactly the requirement meets it', () => {
  const at = (x) => LOOKS.light.stops.find((s) => s.at === x).color, hexOf = (x) => `#${reqColor('light', x).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  assert.equal(hexOf(0), at(0)); assert.equal(hexOf(4.99), at(0)); assert.equal(hexOf(5), at(5)); assert.equal(hexOf(60), at(25));
  assert.equal(hexOf(-0.01), at(-5)); assert.equal(hexOf(-5.01), at(-10)); assert.equal(hexOf(-200), LOOKS.light.stops[0].color);
});
test('red is short of the requirement and green has room to spare, with no blue, purple or pink in any scale', () => {
  for (const id of ['light', 'dark']) {
    const [r0, g0] = reqColor(id, -12), [r1, g1] = reqColor(id, 20); assert.ok(r0 > g0 * 1.5, `${id} short is red`); assert.ok(g1 > r1 * 1.2, `${id} strong is green`);
    for (const c of [...LOOKS[id].stops.map((s) => s.color), ...LOOKS[id].ramp, ...LOOKS[id].volume, LOOKS[id].pass, LOOKS[id].fail]) { const [r, g, bl] = rgb(c); assert.ok(bl <= Math.max(g, r * 0.75) && bl < Math.max(r, g), `${id} ${c}`); }
  }
});
test('the scales can be read without colour vision: dark and the plain ramp brighten with signal; light darkens above the requirement and is hatched below it', () => {
  const rises = (cs, dir, id) => { for (let i = 1; i < cs.length; i++) assert.ok(dir * (lum(cs[i]) - lum(cs[i - 1])) > 0, `${id} ${cs[i - 1]} -> ${cs[i]}`); };
  rises(LOOKS.dark.stops.map((s) => s.color), 1, 'dark'); rises(LOOKS.light.stops.filter((s) => s.at >= 0).map((s) => s.color), -1, 'light'); rises(LOOKS.light.stops.filter((s) => s.at < 0).map((s) => s.color), 1, 'light, short');
  const px = row('light', [-80, -80, -80, -80]).px, shades = new Set(); for (let i = 0; i < px.length; i += 4) shades.add(px[i]); assert.ok(shades.size > 1, 'a flat field short of the requirement still shows hatching');
  for (const id of ['light', 'dark']) { rises(LOOKS[id].ramp, 1, id); assert.deepEqual(rampAt(id, 0), rgb(LOOKS[id].ramp[0])); assert.deepEqual(rampAt(id, 1), rgb(LOOKS[id].ramp.at(-1))); assert.deepEqual(rampAt(id, NaN), rampAt(id, 0)); }
});
test('the requirement line stands 3:1 off the fills either side of it, in both looks', () => {
  const L = LOOKS.light, D = LOOKS.dark; assert.ok(contrast(L.line, reqColor('light', -3)) >= 3); assert.ok(contrast(L.line, reqColor('light', 3)) >= 3);
  assert.ok(contrast(D.line, reqColor('dark', -3)) >= 3); assert.ok(contrast(D.line, reqColor('dark', 3)) >= 3);
});
test('the requirement line sits where the field crosses it and nowhere else', () => {
  for (const look of ['light', 'dark']) {
    const r = row(look, [-79, -73, -61, -55]), xs = r.line(0); assert.ok(xs.length, look); assert.ok(xs.every((x) => Math.abs(x - 19.5) <= 3), `${look} ${xs}`);
    assert.equal(row(look, [-60, -60, -60, -60]).lines.length, 0, 'a flat field has no line');
  }
});
test('a jump at a wall is not a contour, and the field does not blend through the wall', () => {
  const r = row('light', [-60, -60, -80, -80], { room: [0, 0, 1, 1] }); assert.equal(r.lines.length, 0);
  assert.equal(r.f.F[5 * r.w + 19], -60); assert.equal(r.f.F[5 * r.w + 20], -80);
});
test('5 dB lines are written in light, short of the requirement too; an unmodelled field paints nothing', () => {
  const r = row('light', [-84, -76, -68, -60, -52], { scale: 30 }); for (const k of [-10, -5, 5, 10]) assert.ok(r.line(k).length, `${k} dB`);
  const none = row('light', [NaN, NaN]); assert.ok(none.px.every((v) => v === 0)); assert.equal(row('light', [-60, -60], { room: [-1, -1] }).px[3], 0);
});
test('the legend is one scale with the requirement marked on it, in either look, and has no stray values', () => {
  const f = floorsOf(m)[0], r = heatmap(m, DEFAULT_RF, f, { report: rfReport(m, DEFAULT_RF), bands: ['5'] });
  for (const look of ['light', 'dark']) {
    const lg = legend(r, '5', 'primary', look), h = legendHtml(lg); assert.equal(lg.kind, 'scale'); assert.equal(lg.mark.label, '-67 required');
    assert.ok(lg.mark.t > 0 && lg.mark.t < 1); assert.match(lg.note, /Requirement -67 dBm or better: \d/); assert.ok(!/undefined|NaN/.test(h)); assert.match(h, /-67 required/);
    assert.equal(legend(r, '5', 'rate', look).kind, 'ramp');
  }
  assert.match(legend(r, '5', 'primary').note, /5 dB.*hatching is short/); assert.ok(legend(r, '5', 'primary').hatch, 'short is hatched, not only orange');
});
test('the plan opens on the floor that meets the primary requirement least; ties keep the first floor', () => {
  const rep = rfReport(m, DEFAULT_RF), floors = floorsOf(m), results = floors.map((f) => heatmap(m, DEFAULT_RF, f, { report: rep, bands: ['5'] }));
  assert.match(floors[weakestFloor(results, '5')].label, /Commons \(B\), floor 1/);
  assert.equal(weakestFloor(results.map(() => results[0]), '5'), 0); assert.equal(weakestFloor([results[0]], '5'), 0); assert.equal(weakestFloor([], '5'), 0);
});
test('site coverage covers every floor, shows the weakest one and names the weakest room', () => {
  const s = siteCoverage(m); assert.equal(s.floors, 8); assert.ok(s.pct > 99 && s.pct < 100); assert.match(s.shown.floor.label, /Commons \(B\), floor 1/); assert.equal(s.weakest.name, 'Storage'); assert.ok(s.weakest.dbm < s.req);
  const by = weakestByRoom(s.shown.res, '5'); assert.equal(by.length, s.shown.res.rooms.length); assert.equal(by[0].dbm, s.weakest.dbm); assert.ok(by.every((r, i) => !i || r.dbm >= by[i - 1].dbm));
  const second = weakestByRoom(s.shown.res, '5', 'secondary'); assert.equal(second.length, by.length); for (const r of second) assert.ok(r.dbm <= by.find((q) => q.index === r.index).dbm, 'the second AP is never stronger than the best');
  const yard = siteCoverage(createProject({ name: 'y', scenario: 'distribution-yard', floors: 1, now: 1, id: 'y' }).model); assert.ok(yard.pct > 95 && yard.pct < 100); assert.equal(yard.weakest.name, 'Locker room');
  assert.equal(siteCoverage(null), null); assert.equal(siteCoverage({ ...m, devices: m.devices.filter((d) => d.type !== 'ap') }), null);
});
test('page text meets WCAG AA on every surface it sits on, in both themes', () => {
  const tokens = (re) => Object.fromEntries([...template.match(re)[1].matchAll(/--([\w]+):(#[0-9A-Fa-f]{6})/g)].map((x) => [x[1], x[2]]));
  const light = tokens(/:root\{([^}]*)\}/), dark = { ...light, ...tokens(/:root\[data-theme=dark\]\{([^}]*)\}/) };
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    for (const ink of ['ink', 'mute', 'acc2', 'bad', 'warn', 'ok', 'short']) for (const on of ['bg', 'panel', 'sub']) assert.ok(contrast(t[ink], t[on]) >= 4.5, `${name}: ${ink} on ${on} ${contrast(t[ink], t[on]).toFixed(2)}`);
    for (const fill of ['acc', 'acc2', 'bad', 'warn']) assert.ok(contrast(t.on, t[fill]) >= 4.5, `${name}: on ${fill}`);
    assert.ok(contrast(t.short, t.shortt) >= 4.5, name); assert.ok(contrast(t.edge, t.panel) >= 3, `${name}: control edge`);
  }
});
test('the theme is set before first paint, can be switched from both screens, and never changes a printed report', () => {
  assert.ok(template.indexOf("localStorage.getItem('openplan.theme')") < template.indexOf('<style>')); assert.equal((template.match(/data-theme-switch/g) || []).length, 2);
  assert.match(app, /const hmImage = [^\n]*look: 'light'/);
});

test('channels are neutral tints, evenly spaced and all different; colour is left for signal and state', () => {
  for (const id of ['light', 'dark']) {
    const t = Array.from({ length: 8 }, (_, i) => channelTint(id, i, 8)); assert.equal(new Set(t.map(String)).size, 8, id);
    for (const c of t) assert.ok(Math.max(...c) - Math.min(...c) <= 16, `${id} ${c}`);
    assert.deepEqual(channelTint(id, 0, 1), t[0]);
  }
});
test('whole-number cells get smooth edges that stay inside their own room', () => {
  const res = { nx: 4, nz: 2, room: Int16Array.from([0, 0, 1, 1, 0, 0, 1, -1]) }, C = smoothClass(res, [3, 3, 5, 5, 3, 3, 5, -1], 40, 20);
  for (let j = 0; j < 20; j++) for (let i = 0; i < 40; i++) assert.equal(C[j * 40 + i], i < 20 ? 3 : 5, `${i},${j}`); // the wall at 20 is a clean edge; the empty corner cell borrows its room
  const one = { nx: 4, nz: 4, room: new Int16Array(16) }, D = smoothClass(one, [1, 2, 2, 2, 1, 1, 2, 2, 1, 1, 1, 2, 1, 1, 1, 1], 80, 80), edges = new Set();
  for (let j = 0; j < 80; j++) edges.add(D.subarray(j * 80, j * 80 + 80).indexOf(2)); assert.ok(edges.size > 20, 'a diagonal edge is a line, not four steps');
});
