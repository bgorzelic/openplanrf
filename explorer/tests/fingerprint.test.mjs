import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { designFingerprint, evidenceDigest, canonicalJson, sha256Hex, FINGERPRINT_VERSION } from '../src/fingerprint.js';
import { buildReport } from '../src/report.js';
import { bomToCsv, buildBom } from '../src/bom.js';
import { movedModel } from '../src/apdrag.js';
import { createProject, emptyStore, upsertProject, writeStore, saveProjectModel, readStore } from '../src/projects.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { DEFAULT_ROLLOUT } from '../src/rollout.js';
import { DEFAULT_HM } from '../src/heatmap.js';

const m = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const edited = (fn) => { const c = structuredClone(m); fn(c); return c; };
const ap = (c) => c.devices.find((d) => d.type === 'ap');
const base = designFingerprint(m);
// Reverses the property order at every level, leaving array order alone.
const reversed = (v) => Array.isArray(v) ? v.map(reversed) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversed(x)])) : v;

test('moving an access point changes the fingerprint', () => {
  assert.notEqual(designFingerprint(edited((c) => { ap(c).pos[0] += 0.5; })), base);
});

test('a room, a wall, a link and an SSID edit each change the fingerprint', () => {
  for (const fn of [
    (c) => { c.rooms[0].box[3] += 1; },
    (c) => { c.walls = [{ campus: 'N', building: 'A', floor: 1, a: [0, 0], b: [4, 0], material: 'plasterboard' }]; },
    (c) => { c.links.pop(); },
    (c) => { c.ssids[0].name = 'Renamed'; },
  ]) assert.notEqual(designFingerprint(edited(fn)), base, fn.toString());
});

test('RF settings, calibration, rollout, heatmap requirement and BOM edits each change the fingerprint', () => {
  for (const o of [
    { rf: { width: 40 } },
    { rf: { pathN: { 5: 3.1 }, calInfo: { calibrated: true } } },
    { rollout: { wanMbps: 500 } },
    { heatmap: { req: { primary: -65, secondary: -70, snr: 25, maxCochannel: 2 } } },
    { bomEdits: [{ key: 'ap:REF-AP', qty: 70 }] },
  ]) assert.notEqual(designFingerprint(m, o), base, JSON.stringify(o));
});

test('property order, BOM edit order and a JSON round trip do not change the fingerprint', () => {
  assert.equal(designFingerprint(reversed(m)), base);
  assert.equal(designFingerprint(JSON.parse(JSON.stringify(m))), base);
  assert.equal(designFingerprint(edited((c) => { ap(c).scratch = undefined; })), base, 'undefined is dropped when a project is saved');
  const a = { key: 'ap:REF-AP', qty: 70 }, b = { key: 'cable:copper', note: 'x' };
  assert.equal(designFingerprint(m, { bomEdits: [a, b] }), designFingerprint(m, { bomEdits: [b, a] }));
});

test('settings left at their defaults match settings passed explicitly, and the preset label is not a setting', () => {
  assert.equal(designFingerprint(m, { rf: { ...DEFAULT_RF, preset: 'Baseline design' }, rollout: { ...DEFAULT_ROLLOUT }, heatmap: { ...DEFAULT_HM }, bomEdits: [] }), base);
});

test('the fingerprint names its version, so two schemes are never compared as equal', () => {
  assert.match(base, new RegExp(`^${FINGERPRINT_VERSION}-[0-9a-f]{64}$`));
});

test('the report and the BOM CSV carry the same fingerprint for the same inputs', () => {
  const o = { rf: { width: 40, preset: 'Custom' }, bomEdits: [{ key: 'ap:REF-AP', qty: 70 }] }, fp = designFingerprint(m, o);
  const html = buildReport(m, { ...o, generatedAt: '2026-12-22' });
  assert.equal(html.split(fp).length - 1, 1, 'the cover prints it in full');
  assert.ok(html.includes(`fingerprint ${fp.slice(0, 15)}…`), 'the footer prints a visibly shortened one');
  assert.ok(bomToCsv(buildBom(m), { fingerprint: fp }).includes(fp));
});
test('app.js gives the report and the CSV one set of inputs', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /buildReport\(model, \{ \.\.\.reportInputs\(\)/);
  assert.match(app, /fingerprint: designFingerprint\(model, reportInputs\(\)\)/);
});

test('a committed AP move changes the fingerprint, survives the save, and undo restores the original one', () => {
  const store = new Map(), st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = createProject({ name: 'Move', scenario: 'office', floors: 1, id: 'p-move' }); writeStore(st, upsertProject(emptyStore(), p));
  const before = designFingerprint(p.model), a = ap(p.model);
  const moved = movedModel(p.model, a.id, a.pos[0] + 1, a.pos[2]).model;
  const saved = (model) => { saveProjectModel(st, p.id, model); return designFingerprint(readStore(st).projects[0].model); };
  assert.notEqual(designFingerprint(moved), before);
  assert.equal(saved(moved), designFingerprint(moved), 'the saved project prints the same fingerprint as the open one');
  assert.equal(saved(p.model), before, 'undo puts the previous model back');
});

test('running the report, checks and engine on a design with drawn walls leaves its fingerprint alone', () => {
  const c = edited((x) => { const r = x.rooms[0]; x.walls = [{ campus: r.campus, building: r.building, floor: r.floor, a: [r.box[0], r.box[2]], b: [r.box[0] + 4, r.box[2]], material: 'plasterboard' }]; });
  const before = designFingerprint(c); buildReport(c); assert.equal(designFingerprint(c), before);
});

test('SHA-256 matches the published FIPS 180-4 example vectors', () => {
  for (const [text, hex] of [
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ['a'.repeat(1e6), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
  ]) assert.equal(sha256Hex(text), hex);
});

test('the encoding is fixed: keys sorted at every level, UTF-8, JSON number and undefined rules', () => {
  const text = canonicalJson({ b: [2, undefined, { d: 1, c: -0 }], a: 'é"', z: undefined, n: NaN });
  assert.equal(text, '{"a":"é\\"","b":[2,null,{"c":0,"d":1}],"n":null}');
  assert.equal(sha256Hex(text), createHash('sha256').update(text, 'utf8').digest('hex'));
});

test('a fixed design with fixed settings always gives this fingerprint; if it changes, raise FINGERPRINT_VERSION', () => {
  const o = { rf: Object.fromEntries(Object.keys(DEFAULT_RF).map((k) => [k, 1])), rollout: Object.fromEntries(Object.keys(DEFAULT_ROLLOUT).map((k) => [k, 1])), heatmap: { ...Object.fromEntries(Object.keys(DEFAULT_HM).map((k) => [k, 1])), req: Object.fromEntries(Object.keys(DEFAULT_HM.req).map((k) => [k, 1])) } };
  assert.equal(designFingerprint({ devices: [{ id: 'A', pos: [1, 2, 3] }] }, o), 'v2-1bb791e80a043a021a27cbaee8a925576e9c2938052aa96ced79739169d4c1cf');
});

test('one changed heatmap requirement counts the same as the full set the report fills in', () => {
  const full = { req: { ...DEFAULT_HM.req, primary: -65 } }, part = { req: { primary: -65 } };
  assert.equal(designFingerprint(m, { heatmap: part }), designFingerprint(m, { heatmap: full }));
  assert.equal(designFingerprint(m, { heatmap: { req: {} } }), base); assert.notEqual(designFingerprint(m, { heatmap: part }), base);
});

const survey = { summary: { n: 2, rmse: 4.2, bias: 1 }, samples: [], rejected: [], skipped: [], fileName: 'walk.csv' };
test('the evidence digest covers the survey and the design it was compared with; the design fingerprint does not move with the survey', () => {
  const o = { outdoorSurvey: survey }, d = evidenceDigest(m, o);
  assert.match(d, /^e1-[0-9a-f]{64}$/); assert.equal(designFingerprint(m, o), base); assert.equal(evidenceDigest(m, {}), null); assert.equal(evidenceDigest(m, { outdoorSurvey: null }), null);
  for (const change of [{ summary: { ...survey.summary, rmse: 4.3 } }, { fileName: 'other.csv' }, { rejected: [{ row: 3 }] }, { samples: [{ row: 1, rssi: -60 }] }]) assert.notEqual(evidenceDigest(m, { outdoorSurvey: { ...survey, ...change } }), d, JSON.stringify(change));
  assert.notEqual(evidenceDigest(edited((c) => { ap(c).pos[0] += 1; }), o), d); assert.notEqual(evidenceDigest(m, { ...o, rf: { width: 40 } }), d);
  assert.equal(evidenceDigest(m, { outdoorSurvey: reversed(survey) }), d); assert.equal(evidenceDigest(m, { ...o, author: 'x', title: 'y', generatedAt: 'z' }), d);
});

test('the report prints both values and says what each covers', () => {
  const plain = buildReport(m, { generatedAt: '2026-12-22' }), o = { generatedAt: '2026-12-22', outdoorSurvey: survey }, with_ = buildReport(m, o);
  assert.ok(with_.includes(designFingerprint(m))); assert.equal(with_.split(evidenceDigest(m, o)).length - 1, 1); assert.match(plain, /Evidence digest<\/dt><dd[^>]*>none, no survey in this report/);
  assert.match(plain, /fingerprint identifies the design and its settings.*evidence digest covers that fingerprint and the survey results.*Author, title and date are in neither/);
});
