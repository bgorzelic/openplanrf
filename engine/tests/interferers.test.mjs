import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, addSource, onChannel, activeSources, deferChance, clash, radarHits, DFS_DETECT_DBM } from '../src/interferers.mjs';
import { rfReport, DEFAULT_RF, apLevels } from '../src/rf.mjs';

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const rooms = [0, 1, 2, 3].map((i) => ({ campus: 'N', building: 'A', floor: 1, name: `R${i}`, archetype: 'classroom', box: [i * 10, 0, 0, 10, 4, 10] }));
const base = () => ({ rooms, devices: rooms.map((r, i) => ({ id: `AP-${i}`, type: 'ap', campus: 'N', building: 'A', floor: 1, room: r.name, archetype: 'classroom', group: 'ABCD'[i], pos: [i * 10 + 5, 3, 5] })) });
const src = (kind, x, o = {}) => addSource({ rooms }, kind, { pos: [x, 1, 5], floor: 1, campus: 'N', ...o });

test('every kind says where its numbers come from or that they are assumed', () => { for (const k of Object.values(KINDS)) assert.ok(k.source || k.assumption, k.name); });
test('a microwave oven is in every 2.4 GHz channel part of the time and in no 5 or 6 GHz channel', () => {
  const o = src('microwave', 5); for (const c of [1, 6, 11]) { const h = onChannel(o, '2.4', c, 20); near(h.duty, 0.5 * 0.2); near(h.offsetDb, 0); }
  assert.equal(onChannel(o, '5', 36, 20), null); assert.equal(onChannel(o, '6', 1, 20), null);
});
test('a neighbour on the same channel lands in full, beside it after rejection, and far off hardly at all', () => {
  const n = src('wifi', 5, { band: '5', channel: 36, widthMHz: 20 }); near(onChannel(n, '5', 36, 20).offsetDb, 0); assert.ok(onChannel(n, '5', 36, 20).co);
  const adj = onChannel(n, '5', 40, 20), far = onChannel(n, '5', 149, 20); assert.ok(!adj.co && adj.offsetDb < 0 && far.offsetDb < adj.offsetDb);
  near(onChannel(src('wifi', 5, { band: '5', channel: 38, widthMHz: 40 }), '5', 36, 20).offsetDb, -3.01, 0.01); // half of a 40 MHz signal
});
test('Wi-Fi waits for other Wi-Fi at -82 dBm but for anything else only at -62 dBm', () => {
  assert.ok(deferChance(src('wifi', 0, { band: '5', channel: 36 }), -72, 4) > 0.95); assert.ok(deferChance(src('video', 0), -72, 4) < 0.05); near(deferChance(src('video', 0), -62, 4), 0.5, 0.01);
});
test('switched-off sources and models without any change nothing at all', () => {
  const a = rfReport(base(), DEFAULT_RF), m = base(); m.interferers = [{ ...src('video', 5), on: false }]; assert.deepEqual(rfReport(m, DEFAULT_RF), a); assert.equal(activeSources(m).length, 0);
});
test('a video sender on the channel next to an AP ruins that AP, less so the ones further off', () => {
  const a = rfReport(base(), DEFAULT_RF), hit = a.rows[1], m = base(), f = 5000 + 5 * hit.channel; m.interferers = [src('video', 14, { lowMHz: f - 8, highMHz: f + 8 })];
  const b = rfReport(m, DEFAULT_RF); assert.ok(b.rows[1].sinr < hit.sinr - 10); assert.ok(b.rows[1].share < hit.share); assert.deepEqual(b.rows[1].sources.map((s) => s.id), [m.interferers[0].id]);
  assert.ok(a.rows[3].sinr - b.rows[3].sinr < hit.sinr - b.rows[1].sinr);
});
test('moving away from the source gets the signal quality back', () => {
  const m = base(), c = rfReport(m, DEFAULT_RF).rows[1].channel, f = 5000 + 5 * c; m.interferers = [src('video', 14, { lowMHz: f - 8, highMHz: f + 8 })];
  const stay = rfReport(m, DEFAULT_RF), go = rfReport(m, { ...DEFAULT_RF, avoidSources: true }); assert.notEqual(go.rows[1].channel, c); assert.ok(go.rows[1].sinr > stay.rows[1].sinr + 10); assert.ok(go.rows[1].moved);
});
test('radar moves only the APs that hear it on its own channels, and adds no interference', () => {
  const m = base(), s = { ...DEFAULT_RF, dfs: true }, c0 = rfReport(m, s); // plenty of non-DFS channels, so put an AP on radar by hand
  const aps = m.devices, r = src('radar', 5, { levelDbm: DFS_DETECT_DBM + 3 }), ch = [36, 120, 100, 124];
  assert.deepEqual(radarHits([r], aps, ch, 20), [1, 3]); assert.deepEqual(radarHits([{ ...r, levelDbm: DFS_DETECT_DBM - 3 }], aps, ch, 20), []);
  m.interferers = [r]; const c1 = rfReport(m, s); near(c1.rows[0].sinr, c0.rows[0].sinr, 1e-9); assert.equal(onChannel(r, '5', 120, 20), null);
});
test('a source placed by position finds its own room and floor, and knows when it is outdoors', () => {
  const m = { rooms: [...rooms, { campus: 'N', building: 'A', floor: 1, name: 'Yard', archetype: 'courtyard', box: [0, 0, 20, 40, 4, 20] }] };
  assert.equal(addSource(m, 'microwave', { pos: [15, 1, 5] }).room, 'R1'); const y = addSource(m, 'wifi', { pos: [5, 1, 30] }); assert.equal(y.room, 'Yard');
  assert.equal(addSource(m, 'wifi', { pos: [90, 1, 90] }).outdoor, true); assert.throws(() => addSource(m, 'laser', { pos: [0, 0, 0] }), /unknown/);
});
test('neighbour Wi-Fi that an AP can hear takes turns with it: airtime goes, the link stays', () => {
  const a = rfReport(base(), DEFAULT_RF), hit = a.rows[1], m = base(); m.interferers = [src('wifi', 14, { band: '5', channel: hit.channel, duty: 0.35 })];
  const b = rfReport(m, DEFAULT_RF).rows[1]; assert.ok(hit.sinr - b.sinr < 3, `lost ${hit.sinr - b.sinr} dB`); assert.ok(b.share < hit.share - 0.1); near(b.sources[0].airtime, 0.35, 0.01);
  near(clash(m.interferers[0], 1), 0); near(clash(m.interferers[0], 0), 1); near(clash(src('video', 14), 1), 1); // hidden Wi-Fi still collides, and a source that never listens always does
});
test('a source on one campus does nothing on another: separate campuses are separate sites', () => {
  const two = () => { const m = base(); m.rooms = [...m.rooms, ...rooms.map((r) => ({ ...r, campus: 'S' }))]; m.devices.push(...base().devices.map((d) => ({ ...d, id: `S-${d.id}`, campus: 'S' }))); return m; };
  const a = rfReport(two(), DEFAULT_RF), m = two(), c = a.rows.find((r) => r.id === 'S-AP-1'), f = 5000 + 5 * c.channel; m.interferers = [src('video', 14, { lowMHz: f - 8, highMHz: f + 8 })];
  const b = rfReport(m, DEFAULT_RF); near(b.rows.find((r) => r.id === 'S-AP-1').sinr, c.sinr); assert.deepEqual(b.rows.find((r) => r.id === 'S-AP-1').sources, []); assert.equal(b.rows.find((r) => r.id === 'AP-1').sources.length, 1);
});
test('moving off interference stays on channels the region allows', () => {
  const room = { campus: 'N', building: 'A', floor: 1, name: 'R', archetype: 'classroom', box: [0, 0, 0, 10, 3, 10] }, m = { site: { region: 'EU' }, rooms: [room], devices: [{ id: 'a', type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'R', archetype: 'classroom', pos: [5, 2.7, 5], group: 'A' }] };
  m.interferers = [36, 40, 44, 48].map((channel, i) => addSource(m, 'wifi', { id: `I${i}`, channel, eirpDbm: 30 - i, duty: 1, pos: [4, 1, 4], floor: 1, campus: 'N', room: 'R' }));
  const ch = rfReport(m, { ...DEFAULT_RF, avoidSources: true }).rows[0].channel; assert.ok([36, 40, 44, 48].includes(ch), `channel ${ch}`);
});
test('a fleet with every share at 0 counts as no fleet, not as a pass', () => {
  const m = { rooms: [], devices: [{ id: 'a', type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'R', archetype: 'classroom', pos: [5, 2.7, 5] }] }, r = rfReport(m, { ...DEFAULT_RF, fleet: { shares: { 'intel-ax203': 0 }, sixShare: 0.6 } });
  assert.deepEqual(r.rows, rfReport(m, DEFAULT_RF).rows); assert.ok(Number.isFinite(r.rows[0].mcs));
});
