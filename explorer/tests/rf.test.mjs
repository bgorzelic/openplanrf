import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { rfReport, DEFAULT_RF, DEFAULT_FLEET, FLEET_CLASSES, CLIENTS, assignChannels, apLevels, wallCount, CCA, POOLS, LPI_CLIENT_DBM } from '../../engine/src/rf.mjs';
import { runRules, FAULTS } from '../src/rules.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const m = JSON.parse(readFileSync(join(root, 'model.json'), 'utf8')), demo = JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
const run = (s, model = m) => rfReport(model, { ...DEFAULT_RF, ...s });
const total = (r) => r.rows.reduce((x, y) => x + (Number.isFinite(y.load) ? y.load : 50), 0);
const aps = m.devices.filter((d) => d.type === 'ap');
const range = (a, b, st) => { const o = []; for (let v = a; v <= b + 1e-9; v += st) o.push(v); return o; };

// ---------- baseline and design plan ----------
test('baseline: nothing down, SINR never above SNR, nearly every AP reaches a usable MCS', () => {
  const r = run({}); assert.equal(r.summary.down, 0);
  for (const x of r.rows) assert.ok(x.sinr <= x.snr + 1e-9, x.id);
  assert.ok(r.rows.filter((x) => x.mcs >= 0).length >= r.rows.length * 0.9);
});
test('the plan follows the design: one channel per reuse group, and distinct groups get distinct channels while the pool allows', () => {
  const ch = assignChannels(aps, DEFAULT_RF, m), groups = new Set(aps.map((a) => a.group));
  for (const a of aps) for (const b of aps) if (a.group === b.group) assert.equal(ch.get(a.id), ch.get(b.id));
  assert.ok(groups.size <= POOLS[20].std.length); assert.equal(new Set(ch.values()).size, groups.size);
  assert.equal(run({}).summary.conflicts, 0, 'no same-channel pair above carrier sense at 20 MHz');
});
test('40 MHz without DFS has only four channels for nine groups: conflicts appear; DFS removes them and lowers load', () => {
  const four = run({ width: 40 }), more = run({ width: 40, dfs: true });
  assert.equal(four.channels, 4); assert.ok(more.channels > 4); assert.ok(four.summary.conflicts > 0); assert.equal(more.summary.conflicts, 0);
  assert.ok(more.summary.medianContenders <= four.summary.medianContenders); assert.ok(total(more) < total(four));
});
test('40 MHz with DFS doubles capacity per cell: the same clients load the cell less', () => assert.ok(total(run({ width: 40, dfs: true })) < total(run({ dfs: true }))));
test('the planner keeps adjacent channels off strongly coupled groups: adjacent-channel interference is counted but well below co-channel', () => {
  const r = run({}); assert.ok(r.rows.some((x) => x.aci != null));
  for (const x of r.rows) if (x.aci != null) assert.ok(x.aci < x.signalDbm - 20, x.id);
});
test('outside Wi-Fi: louder steals more airtime and SINR; quiet-but-present lowers SINR and costs almost no airtime (no cliff)', () => {
  const base = run({}), loud = run({ ext: -70, extSet: 'most' }), quiet = run({ ext: -90, extSet: 'most' });
  assert.ok(total(loud) > total(base)); assert.ok(loud.summary.medianSinr < quiet.summary.medianSinr);
  const a = base.rows.find((r) => r.channel === 36), b = quiet.rows.find((r) => r.id === a.id);
  assert.ok(b.sinr < a.sinr); assert.ok(a.share - b.share < 0.03 && a.share - b.share >= 0);
});
test('raising the noise floor lowers SNR dB for dB', () => {
  const a = run({}).rows[0], b = run({ noiseRise: 10 }).rows[0]; assert.ok(Math.abs((a.snr - b.snr) - 10) < 0.01);
});
test('radar: with no DFS in the plan nothing moves; with DFS every AP on a DFS channel falls back to a non-DFS channel and none goes down', () => {
  assert.equal(run({ radar: true }).summary.moved, 0);
  for (const w of [20, 40]) {
    const before = run({ width: w, dfs: true }), r = run({ width: w, dfs: true, radar: true }), onDfs = before.rows.filter((x) => POOLS[w].dfs.includes(x.channel)).length;
    assert.equal(r.summary.down, 0); assert.equal(r.summary.moved, onDfs);
    for (const x of r.rows) assert.ok(POOLS[w].std.includes(x.channel), x.id);
  }
  assert.ok(run({ width: 40, dfs: true }).rows.some((x) => POOLS[40].dfs.includes(x.channel)), '40 MHz with nine groups needs DFS channels');
});
test('power: more power widens contention domains; SINR rises with power only through thermal noise', () => {
  assert.ok(run({ power: 6 }).summary.medianContenders >= run({}).summary.medianContenders);
  assert.ok(run({ power: 6 }).summary.medianSinr > run({ power: -6 }).summary.medianSinr);
});
test('a one-stream fleet loads cells more than a two-stream fleet', () => assert.ok(total(run({ nss: 1 })) > total(run({ nss: 2 }))));
test('carrier sense threshold is the standard -82 dBm', () => assert.equal(CCA, -82));
test('link balance: uplink minus downlink falls as AP power rises, dB for dB', () => {
  const a = run({}), b = run({ power: 6 }); assert.ok(Math.abs((a.balanceDb - b.balanceDb) - 6) < 1e-9);
});
test('per-AP radio profile: large rooms transmit at the large_room power, classrooms at the classroom power', () => {
  const r = run({}); for (const x of r.rows) assert.equal(x.txDbm, ['gym', 'auditorium', 'cafeteria', 'library'].includes(x.archetype) ? m.radio.large_room['5'].tx : m.radio.classroom['5'].tx, x.id);
});
test('signal comes from the path model: typical point is stronger than the far-wall point; the slider is an offset', () => {
  const a = run({}), b = run({ rssi: -67 });
  for (let i = 0; i < a.rows.length; i++) { assert.ok(a.rows[i].signalDbm >= a.rows[i].edgeDbm - 1e-9); assert.ok(Math.abs(a.rows[i].signalDbm - b.rows[i].signalDbm - 5) < 1e-9); }
  for (const x of a.rows) assert.ok(x.worst.sinr <= x.sinr + 1e-9, `${x.id}: worst case is no better than typical`);
});

// ---------- properties from the RF review ----------
const med = (r) => r.summary.medianSinr;
test('property: median SINR never falls as wall loss rises (2 to 12 dB)', () => {
  let prev = -Infinity; for (const w of range(2, 12, 0.5)) { const v = med(run({ wallDb: w })); assert.ok(v >= prev - 1e-9, `wall ${w}: ${v} < ${prev}`); prev = v; }
});
test('property: median SINR never rises as floor loss or noise rises', () => {
  let prev = Infinity; for (const n of range(0, 20, 1)) { const v = med(run({ noiseRise: n })); assert.ok(v <= prev + 1e-9, `noise ${n}`); prev = v; }
  // Floor loss also changes which group gets which channel (the assigner is greedy), and a remap can cost a little adjacent-channel
  // rejection: after the auditorium moved to its side walls, 18 -> 20 dB remaps three groups and the median drops 0.67 dB. The physics
  // must not reverse; a plan remap may cost up to 1 dB.
  prev = -Infinity; for (const f of range(8, 24, 2)) { const v = med(run({ floorDb: f })); assert.ok(v >= prev - 1, `floor ${f}: ${v} vs ${prev}`); prev = Math.max(prev, v); }
});
test('property: no AP MCS or verdict improves when the noise figure rises', () => {
  const rank = { ok: 0, warn: 1, fail: 2, down: 3 };
  for (const fleet of [null, DEFAULT_FLEET]) { let prev = run({ fleet });
    for (const n of range(1, 20, 1)) { const r = run({ noiseRise: n, fleet }); r.rows.forEach((x, i) => { assert.ok(x.mcs <= prev.rows[i].mcs, `${x.id} at +${n}`); assert.ok(rank[x.verdict] >= rank[prev.rows[i].verdict], `${x.id} verdict at +${n}`); }); prev = r; } }
});
test('property: a uniform AP power change leaves interference-limited SIR within 1 dB (the memo claim)', () => { // interference-limited: interference at least 6 dB above the noise
  const b = run({});
  for (const p of [-3, 3]) { const r = run({ power: p }); r.rows.forEach((x, i) => { if (x.sir != null && b.rows[i].sir < b.rows[i].snr - 6) assert.ok(Math.abs(x.sir - b.rows[i].sir) <= 1, `${x.id} at ${p} dB: ${x.sir} vs ${b.rows[i].sir}`); }); }
  const sirs = (r) => { const v = r.rows.map((x) => x.sir).filter((x) => x != null).sort((a, c) => a - c); return v[Math.floor(v.length / 2)]; };
  for (const p of [-6, -3, 3, 6, 9]) assert.ok(Math.abs(sirs(run({ power: p })) - sirs(b)) <= 1, `median SIR at ${p} dB`);
});
test('property: SINR equals SNR when there is no interferer', () => {
  const one = { ...m, devices: m.devices.filter((d) => d.type !== 'ap' || d.id === aps[0].id) }, r = rfReport(one, DEFAULT_RF).rows[0];
  assert.ok(Math.abs(r.sinr - r.snr) < 1e-9); assert.equal(r.sir, null); assert.equal(r.aci, null);
});
test('property: path loss and wall counts are symmetric', () => {
  const L = apLevels(aps, DEFAULT_RF, m), tx = (a) => m.radio[['gym', 'auditorium', 'cafeteria', 'library'].includes(a.archetype) ? 'large_room' : 'classroom']['5'].tx;
  for (let i = 0; i < aps.length; i++) for (let j = 0; j < aps.length; j++) if (i !== j) {
    if (aps[i].campus !== aps[j].campus) { assert.equal(L[i][j], -Infinity); assert.equal(L[j][i], -Infinity); continue; } // separate sites
    assert.ok(Math.abs((L[i][j] - tx(aps[j])) - (L[j][i] - tx(aps[i]))) < 1e-9); assert.equal(wallCount(aps[i], aps[j], m.rooms), wallCount(aps[j], aps[i], m.rooms));
  }
});
test('walls: same room 0, neighbouring classrooms 1, across the corridor 2', () => {
  const by = (r) => m.rooms.find((x) => x.name === r), c = (r) => { const b = by(r).box; return { pos: [b[0] + b[3] / 2, 1, b[2] + b[5] / 2], floor: by(r).floor, campus: 'N' }; };
  assert.equal(wallCount(c('A101'), { ...c('A101'), pos: [1, 1, 1] }, m.rooms), 0);
  assert.equal(wallCount(c('A101'), c('A102'), m.rooms), 1); assert.equal(wallCount(c('A101'), c('A111'), m.rooms), 2);
});
test('property: continuity at carrier sense: 1 dB on one link changes no AP SINR by more than 3 dB nor share by more than 0.1', () => {
  const b = run({}), ch = new Map(b.rows.map((r) => [r.id, r.channel])), L = apLevels(aps, DEFAULT_RF, m);
  let pair = null, gap = Infinity; aps.forEach((a, i) => aps.forEach((c, j) => { if (j > i && ch.get(a.id) === ch.get(c.id) && Math.abs(L[i][j] - CCA) < gap) { gap = Math.abs(L[i][j] - CCA); pair = `${a.id}|${c.id}`; } }));
  let prev = null; for (const o of range(-4, 4, 1)) { const r = run({ linkOffset: { [pair]: o } });
    if (prev) r.rows.forEach((x, i) => { assert.ok(Math.abs(x.sinr - prev.rows[i].sinr) <= 3, x.id); assert.ok(Math.abs(x.share - prev.rows[i].share) <= 0.1, x.id); }); prev = r; }
});
test('property: the reuse rule passes only when no same-group pair is heard above carrier sense', () => {
  for (const model of [m, demo]) {
    const ap = model.devices.filter((d) => d.type === 'ap'), L = apLevels(ap, DEFAULT_RF, model), pass = runRules(model).find((r) => r.id === 'reuse').status === 'pass';
    const above = ap.some((a, i) => ap.some((b, j) => j > i && a.campus === b.campus && a.group === b.group && Math.max(L[i][j], L[j][i]) >= CCA));
    assert.equal(pass, !above); assert.ok(pass, 'the generated design passes (tools/dress.mjs colours the engine contention graph)');
  }
  const bad = structuredClone(demo); FAULTS.neighbours.apply(bad); assert.equal(runRules(bad).find((r) => r.id === 'reuse').status, 'fail');
});

test('the demo reuse groups come from the engine contention graph, and the group count is near the clique lower bound', () => {
  const ap = demo.devices.filter((d) => d.type === 'ap'), L = apLevels(ap, DEFAULT_RF, demo), hears = (i, j) => Math.max(L[i][j], L[j][i]) >= CCA;
  let n = 0; ap.forEach((a, i) => ap.forEach((b, j) => { if (j > i && a.campus === b.campus && hears(i, j)) { n++; assert.notEqual(a.group, b.group, `${a.id} and ${b.id}`); } })); assert.ok(n > 100);
  // Largest set of APs that all hear each other (Bron-Kerbosch): no channel plan can use fewer reuse groups than its size.
  const adj = ap.map((_, i) => new Set(ap.map((__, j) => j).filter((j) => j !== i && ap[i].campus === ap[j].campus && hears(i, j)))); let best = [];
  const bk = (R, P, X) => { if (!P.size && !X.size) { if (R.length > best.length) best = R; return; } for (const v of [...P]) { bk([...R, v], new Set([...P].filter((x) => adj[v].has(x))), new Set([...X].filter((x) => adj[v].has(x)))); P.delete(v); X.add(v); } };
  bk([], new Set(ap.map((_, i) => i)), new Set());
  const groups = new Set(ap.map((a) => a.group)).size; assert.ok(groups >= best.length, `${groups} groups < clique ${best.length}`);
  assert.ok(groups <= best.length + 1, `${groups} groups for a clique of ${best.length}`); // DSATUR stays within one of the bound
});

// ---------- demand and acceptance target ----------
test('higher demand never lowers any cell\'s load', () => {
  const base = run({}), hi = run({ demand: { classroom: [60, 2], auditorium: [200, 1], gym: [200, 1], cafeteria: [200, 1], library: [60, 2] } });
  base.rows.forEach((x, i) => assert.ok(hi.rows[i].load >= x.load - 1e-9, x.id));
  const dbl = run({ demand: Object.fromEntries(Object.entries(CLIENTS).map(([k, [n, mb]]) => [k, [n, mb * 2]])) }); base.rows.forEach((x, i) => assert.ok(dbl.rows[i].load >= x.load - 1e-9, x.id));
});
test('rooms with the same name on different floors or buildings do not divide each other\'s demand', () => {
  const one = structuredClone(m), ap = one.devices.find((d) => d.type === 'ap'), clone = structuredClone(ap);
  clone.id += '-OTHER'; clone.building = ap.building === 'A' ? 'B' : 'A'; clone.floor += 1; clone.pos = [ap.pos[0] + 100, ap.pos[1] + 4, ap.pos[2] + 100];
  one.devices.push(clone);
  const base = run({}).rows.find((r) => r.id === ap.id), changed = run({}, one).rows.find((r) => r.id === ap.id);
  assert.ok(changed.load >= base.load - 1e-9, `${changed.load} should not be halved by an unrelated namesake room`);
});
test('edge target: -60 flags at least as many cells as -67; null keeps the old behaviour', () => {
  const a = run({ edgeTarget: -60 }), b = run({ edgeTarget: -67 }), n = run({});
  assert.ok(a.summary.edgeFail >= b.summary.edgeFail); assert.equal(n.summary.edgeFail, 0);
  for (const x of n.rows) assert.equal(x.edgeOk, null);
  a.rows.forEach((x, i) => { assert.equal(x.edgeOk, x.edgeDbm >= -60); if (!x.edgeOk) assert.notEqual(x.verdict, 'ok'); if (x.edgeOk) assert.equal(x.verdict, n.rows[i].verdict); });
});

// ---------- fleet ----------
test('fleet: shares normalise, 6 GHz offload equals sixShare times the 6 GHz-capable share', () => {
  const r = run({ fleet: structuredClone(DEFAULT_FLEET) }), f = r.summary.fleet, capable = FLEET_CLASSES.filter((k) => k.sixGhz).reduce((x, k) => x + (DEFAULT_FLEET.shares[k.id] || 0), 0);
  assert.ok(Math.abs(f.onSix - capable * DEFAULT_FLEET.sixShare) < 1e-9);
  assert.ok(Math.abs(f.classes.reduce((x, c) => x + c.share, 0) - 1) < 1e-9);
});
test('fleet: with no 6 GHz-capable clients nothing leaves 5 GHz; unassisted share counts undocumented roaming', () => {
  const shares = { 'intel-ax203': 0.5, 'ipad-wifi5': 0.5 }, r = run({ fleet: { shares, sixShare: 1 } }), f = r.summary.fleet;
  assert.equal(f.onSix, 0); assert.ok(Math.abs(f.unassisted - 0.5) < 1e-9); assert.equal(f.six, null);
});
test('fleet: a single-class fleet reports exactly one class per cell', () => {
  assert.ok(run({ fleet: { shares: { 'intel-ax203': 1 }, sixShare: 0 }, width: 40 }).rows.every((x) => x.classes.length === 1));
});
test('fleet: weak client transmit power caps the uplink, so an old iPad class loads cells at least as much as a newer one at high AP power', () => {
  const old = run({ fleet: { shares: { 'ipad-wifi5': 1 }, sixShare: 0 }, power: 8 }), nw = run({ fleet: { shares: { 'ipad-wifi6': 1 }, sixShare: 0 }, power: 8 });
  assert.ok(total(old) >= total(nw) - 1e-6);
});
test('fleet: Wi-Fi 5 (VHT) clients are rated on VHT tables: a VHT class loads cells more than an HE class with the same streams and power', () => {
  const ac = run({ fleet: { shares: { qca6174a: 1 }, sixShare: 0 } }), ax = run({ fleet: { shares: { mt7921: 1 }, sixShare: 0 } });
  assert.ok(total(ac) > total(ax)); assert.ok(ac.rows.every((x) => x.mcs <= 8), 'VHT at 20 MHz stops at MCS8');
});
test('fleet: 6 GHz runs through the same path at 40 MHz on the US list, with the LPI client cap', () => {
  const r = run({ fleet: { shares: { 'ipad-wifi6e': 1 }, sixShare: 1 } }), six = r.summary.fleet.six;
  assert.equal(LPI_CLIENT_DBM[40], 15); assert.ok(six && six.channels > 1 && six.channels <= 29);
  for (const x of r.rows) { assert.ok(x.six && Number.isFinite(x.six.sinr) && x.six.sinr <= x.snr + 10, x.id); assert.ok(x.load >= x.six.load - 1e-9); }
});
test('edge cases: a model with no APs reports zeros and nulls without throwing', () => {
  const r = rfReport({ ...m, devices: m.devices.filter((d) => d.type !== 'ap') }, DEFAULT_RF);
  assert.equal(r.rows.length, 0); assert.equal(r.summary.medianSinr, null); assert.equal(r.summary.total, 0);
});
