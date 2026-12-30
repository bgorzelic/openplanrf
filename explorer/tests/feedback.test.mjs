import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { runRules } from '../src/rules.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import {
  appendFeedback, summariseFeedback, tunePolicy, policyHint, rankSuggestions,
  diagnose, repairModel, repairFor, syncFeedback, MAX_ENTRIES, POLICY_DEFAULTS,
} from '../src/feedback.js';

const modelOf = (scenario = 'office', floors = 1) => createProject({ name: 'test', scenario, floors, now: 0 }, null).model;

test('the feedback ledger is append-only, bounded, and normalises a bad entry', () => {
  let list = [];
  for (let i = 0; i < MAX_ENTRIES + 25; i++) list = appendFeedback(list, { intent: 'checks', verdict: i % 2 ? 'wrong' : 'helpful', at: i });
  assert.equal(list.length, MAX_ENTRIES);
  assert.equal(list.at(-1).at, MAX_ENTRIES + 24);
  const one = appendFeedback([], { verdict: 'banana', note: 'x'.repeat(900), actions: ['a', 'a', 'b'] }, 5);
  assert.equal(one[0].verdict, 'wrong');
  assert.equal(one[0].note.length, 500);
  assert.deepEqual(one[0].actions, ['a', 'b']);
});

test('summary counts verdicts, intents and applied actions, and ranks the worst intents first', () => {
  const entries = [
    { intent: 'checks', verdict: 'wrong', actions: ['navigate'], applied: [] },
    { intent: 'checks', verdict: 'bug', actions: ['navigate'], applied: [] },
    { intent: 'bom', verdict: 'helpful', actions: ['navigate'], applied: ['navigate'] },
    { intent: 'bom', verdict: 'helpful', actions: [], applied: [] },
  ];
  const s = summariseFeedback(entries);
  assert.deepEqual(s.byVerdict, { helpful: 2, wrong: 1, bug: 1 });
  assert.equal(s.byIntent.checks.total, 2);
  assert.equal(s.problems[0].intent, 'checks');
  assert.equal(s.byAction.navigate, 1);
  assert.equal(s.byAction['offered:navigate'], 3);
});

test('policy tuning is a threshold, not a trained model: two negatives and no positive adds the hint', () => {
  const entries = [
    { intent: 'rf', verdict: 'wrong' }, { intent: 'rf', verdict: 'bug' },
    { intent: 'bom', verdict: 'wrong' }, { intent: 'bom', verdict: 'helpful' },
  ];
  const p = tunePolicy(entries, POLICY_DEFAULTS, 10);
  assert.equal(policyHint(p, 'rf'), true);
  assert.equal(policyHint(p, 'bom'), false);
  assert.equal(policyHint(p, 'unknown'), false);
  assert.equal(p.version, 2);
  assert.equal(p.updated, 10);
});

test('suggestions rank by the actions this person actually applies', () => {
  const policy = { actions: { 'preview-placement': 5, navigate: 1 } };
  const out = rankSuggestions(['Preview auto-placement', 'Summarise the design', 'BOM'], policy);
  assert.equal(out[0], 'Preview auto-placement');
  assert.equal(new Set(out).size, out.length);
});

test('a real project is reported clean of structural damage', () => {
  const model = modelOf('office', 2);
  const d = diagnose({ model, rf: { ...DEFAULT_RF }, projects: [] });
  assert.ok(!d.findings.some((f) => ['duplicate-device-ids', 'orphan-links', 'bad-rooms', 'devices-missing', 'rooms-missing'].includes(f.id)), JSON.stringify(d.findings));
});

test('diagnosis names every structural problem it can repair', () => {
  const broken = {
    devices: [{ id: 'a', type: 'ap' }, { id: 'a', type: 'ap' }],
    rooms: [{ campus: 1, building: 'B', floor: 1, name: 'R', box: [0, 0, 0, 4, 1, 4] }, { campus: 1, building: 'B', floor: 1, name: 'bad', box: [0, 0] }],
    links: [{ a: 'gone', b: 'a' }],
  };
  const d = diagnose({ model: broken, rf: { calInfo: { calibrated: true } }, projects: [{ id: 'p' }, { id: 'p' }] });
  const ids = d.findings.map((f) => f.id);
  for (const id of ['duplicate-device-ids', 'orphan-links', 'bad-rooms', 'ssids-missing', 'duplicate-projects', 'calibration-unbounded']) assert.ok(ids.includes(id), id);
  assert.ok(d.errors > 0);
  assert.equal(d.healthy, false);
  assert.ok(repairFor('orphan-links'));
  assert.equal(repairFor('ap-unassigned'), null);
});

test('repairModel is pure and fixes only the named record', () => {
  const broken = {
    devices: [{ id: 'a', type: 'ap' }, { id: 'a', type: 'ap' }],
    rooms: [{ campus: 1, building: 'B', floor: 1, name: 'R', box: [0, 0, 0, 4, 1, 4] }, { campus: 1, building: 'B', floor: 1, name: 'bad', box: [0, 0] }],
    links: [{ a: 'gone', b: 'a' }, { a: 'a', b: 'a' }],
  };
  const before = JSON.stringify(broken);
  const noOrphans = repairModel(broken, 'orphan-links');
  assert.equal(noOrphans.links.length, 1);
  assert.equal(JSON.stringify(broken), before, 'the input must not change');

  const noBadRooms = repairModel(broken, 'bad-rooms');
  assert.equal(noBadRooms.rooms.length, 1);

  const deduped = repairModel(broken, 'duplicate-device-ids');
  assert.equal(new Set(deduped.devices.map((d) => d.id)).size, 2);
  assert.equal(deduped.devices[1].id, 'a-2');

  const ssids = repairModel({}, 'add-ssids');
  assert.deepEqual(ssids.ssids, []);
  assert.throws(() => repairModel({}, 'nonsense'), /Unknown repair/);
});

test('diagnosis does not treat a failing design rule as structural damage', () => {
  const model = modelOf('office', 1);
  const results = runRules(model);
  const d = diagnose({ model, rf: { ...DEFAULT_RF }, projects: [] });
  // A failing rule may exist; the integrity report does not echo it as a repair.
  assert.ok(!d.findings.some((f) => results.some((r) => r.id === f.id)));
});

test('server sync is opt-in and posts only the ledger', async () => {
  let calls = 0, seen = null;
  const impl = async (url, init) => {
    calls++; seen = { url, method: init.method, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ ok: true, stored: 2, message: 'Stored.' }) };
  };
  const out = await syncFeedback([
    { intent: 'checks', verdict: 'wrong', at: 1 },
    { intent: 'bom', verdict: 'helpful', at: 2 },
  ], { endpoint: '/api/feedback', client: 'test', expectedUser: 'ann@example.com', fetchImpl: impl });
  assert.equal(out.ok, true);
  assert.equal(out.stored, 2);
  assert.equal(calls, 1);
  assert.equal(seen.url, '/api/feedback');
  assert.equal(seen.method, 'POST');
  assert.equal(seen.body.entries.length, 2);
  assert.equal(seen.body.client, 'test');

  const empty = await syncFeedback([], { fetchImpl: impl });
  assert.equal(empty.skipped, true);
  assert.equal(calls, 1, 'an empty ledger is not sent');

  const down = await syncFeedback([{ intent: 'x' }], { fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(down.ok, false);
});
