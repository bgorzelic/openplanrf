import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { runRules } from '../src/rules.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { runAgent, intentOf, snapshotOf, redactText, SNAPSHOT_SCHEMA } from '../src/agent-core.js';

const modelOf = (scenario = 'office', floors = 1) => createProject({ name: 'test', scenario, floors, now: 0 }, null).model;
const stateOf = (scenario = 'office', floors = 2) => {
  const model = modelOf(scenario, floors);
  return { model, results: runRules(model), rf: { ...DEFAULT_RF }, bomEdits: [], undoDepth: 0 };
};
const deepFreeze = (o) => { for (const v of Object.values(o ?? {})) if (v && typeof v === 'object') deepFreeze(v); return Object.freeze(o); };
const types = new Set(['navigate', 'preview-placement', 'apply-placement', 'undo', 'export-report', 'repair-model', 'withdraw-calibration']);

test('intent classification covers the actions a beta tester will type, fastest cases first', () => {
  const cases = {
    'what is failing?': 'checks',
    'next step': 'next',
    'summarise the design': 'status',
    'how many APs are placed': 'status',
    'preview auto-placement': 'autoplace',
    'what is in the BOM?': 'bom',
    'show coverage': 'rf',
    'is this calibrated?': 'calibrate',
    'export the report': 'report',
    'undo': 'undo',
    'is anything sent to the cloud?': 'privacy',
    'this answer is wrong': 'feedback',
    'self-heal the model': 'heal',
    'what have you learned?': 'learn',
    'why does ap-count fail?': 'explain',
    'hello there': 'fallback',
    '': 'help',
  };
  for (const [text, intent] of Object.entries(cases)) assert.equal(intentOf(text), intent, text);
});

test('every intent returns a bounded answer, only known action types, and the offline flag', () => {
  const s = stateOf();
  const questions = ['help', 'status', 'what is failing', 'next', 'preview auto-placement', 'bom', 'rf', 'calibrate', 'report', 'undo', 'privacy', 'feedback', 'self-heal', 'what have you learned', 'why does ap-count fail', 'nonsense'];
  for (const q of questions) {
    const a = runAgent({ text: q, ...s });
    assert.ok(a.reply.length > 0, q);
    assert.equal(a.offline, true, q);
    assert.equal(a.snapshot.schema, SNAPSHOT_SCHEMA, q);
    assert.ok(Array.isArray(a.bullets) && a.bullets.length <= 12, q);
    assert.ok(Array.isArray(a.actions) && a.actions.length <= 10, q);
    for (const act of a.actions) assert.ok(types.has(act.type), `${q}: ${act.type}`);
  }
});

test('the core never mutates the model it is given', () => {
  const s = stateOf('school', 2);
  const before = JSON.stringify(s.model);
  deepFreeze(s.model); // a write in runAgent would throw in strict mode
  for (const q of ['status', 'preview auto-placement', 'self-heal', 'what is in the BOM', 'what is failing']) runAgent({ text: q, ...s });
  assert.equal(JSON.stringify(s.model), before);
});

test('a knob question answers from the catalogue, not from a keyword guess', () => {
  const s = stateOf();
  const a = runAgent({ text: 'what does noiseRise do?', ...s });
  assert.equal(a.intent, 'knob');
  assert.match(a.reply, /noiseRise/);
  assert.match(a.reply, /0 dB/);
  assert.ok(a.bullets.some((b) => /Effect:/.test(b)));
  assert.ok(a.actions.some((x) => x.type === 'navigate' && x.params.tab === 'rf'));
  assert.equal(runAgent({ text: 'what does clientsPerAp do', ...s }).intent, 'knob');
});

test('a rule question explains the rule it names, with its status and offenders', () => {
  const s = stateOf();
  const anyRule = s.results[0];
  const a = runAgent({ text: `explain ${anyRule.id}`, ...s });
  assert.equal(a.intent, 'explain');
  assert.match(a.reply, new RegExp(anyRule.id));
});

test('redaction removes addresses, identifiers, tokens and paths from free text', () => {
  const raw = 'mail me at ops@example.org, AP 10.20.30.40, mac aa:bb:cc:dd:ee:ff, key sk-live_ABCDEFGH12345678, path /Users/pat/private/plan.pdf, id 123e4567-e89b-12d3-a456-426614174000, auth Bearer abc.def.ghi';
  const out = redactText(raw);
  for (const secret of ['ops@example.org', '10.20.30.40', 'aa:bb:cc:dd:ee:ff', 'sk-live_ABCDEFGH12345678', '/Users/pat/private/plan.pdf', '123e4567-e89b-12d3-a456-426614174000', 'abc.def.ghi']) {
    assert.ok(!out.includes(secret), `leaked ${secret}`);
  }
  assert.match(out, /<email>/);
  assert.match(out, /<ip>/);
  assert.match(out, /<mac>/);
});

test('redaction holds on a generated corpus (property check)', () => {
  const emails = ['a@b.co', 'first.last+tag@sub.example.org.uk', 'x_y-z@ex.io'];
  const ips = ['1.2.3.4', '192.168.100.200', '255.255.255.255'];
  const macs = ['00:11:22:33:44:55', 'AA-BB-CC-DD-EE-FF', 'de:ad:be:ef:00:01'];
  for (let i = 0; i < 300; i++) {
    const e = emails[i % emails.length], ip = ips[i % ips.length], m = macs[i % macs.length];
    const text = `row ${i}: ${e} from ${ip} mac ${m}`;
    const out = redactText(text);
    assert.ok(!out.includes(e) && !out.includes(ip) && !out.includes(m), text);
    assert.ok(out.includes(`row ${i}`), 'redaction should keep harmless text');
  }
});

test('the snapshot is aggregates only: no room names, device ids, coordinates or SSIDs', () => {
  const model = modelOf('office', 2);
  model.rooms[0].name = 'Sensitive Board Room';
  model.devices[0].id = 'AP-CUSTOMER-SECRET-1';
  model.ssids[0].name = 'Customer-Private-SSID';
  const s = snapshotOf({ model, results: runRules(model), rf: { ...DEFAULT_RF } });
  const text = JSON.stringify(s);
  for (const secret of ['Sensitive Board Room', 'AP-CUSTOMER-SECRET-1', 'Customer-Private-SSID']) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes('"rooms"'));
  assert.equal(s.counts.rooms, model.rooms.length);
});

test('repeated negative feedback makes the answer add the raw tool link (local policy, not retraining)', () => {
  const s = stateOf();
  const feedback = [
    { at: 1, intent: 'status', verdict: 'wrong', note: '', actions: [], applied: [] },
    { at: 2, intent: 'status', verdict: 'bug', note: '', actions: [], applied: [] },
  ];
  const policy = { version: 2, intents: { status: { total: 2, negative: 2, helpful: 0, hint: true } }, actions: {}, updated: 2 };
  const a = runAgent({ text: 'summarise the design', ...s, feedback, policy });
  assert.ok(a.actions.some((x) => x.type === 'navigate' && x.params.tab === 'overview'));
  assert.ok(a.bullets.some((b) => /marked this kind of answer wrong/i.test(b)));
});

test('self-heal finds structural damage and offers a repair, without applying it', () => {
  const broken = {
    devices: [{ id: 'a', type: 'ap' }, { id: 'a', type: 'ap' }],
    rooms: [{ campus: 1, building: 'B', floor: 1, name: 'R', box: [0, 0, 0, 4, 1, 4] }, { campus: 1, building: 'B', floor: 1, name: 'bad', box: [0, 0] }],
    links: [{ a: 'gone', b: 'a' }],
    ssids: [],
  };
  const a = runAgent({ text: 'self-heal', model: broken, rf: {} });
  assert.equal(a.intent, 'heal');
  assert.ok(a.actions.some((x) => x.type === 'repair-model' && x.params.fix === 'orphan-links'));
  assert.ok(a.actions.some((x) => x.type === 'repair-model' && x.params.fix === 'duplicate-device-ids'));
  assert.equal(broken.devices.length, 2, 'the core must not repair by itself');
});
