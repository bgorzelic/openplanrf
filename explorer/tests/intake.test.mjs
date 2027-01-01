import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntake, guessIntake, draftProject, intakeSystem } from '../src/intake.js';
import { SCENARIOS } from '../src/projects.js';

const SC = SCENARIOS;
const sse = (t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\ndata: [DONE]\n\n`;
const okFetch = (text) => async () => ({ ok: true, status: 200, body: { async *[Symbol.asyncIterator]() { yield new TextEncoder().encode(sse(text)); } } });

test('parseIntake reads JSON from prose or a fence, clamps floors, cleans the name, and rejects unknown scenarios and non-JSON', () => {
  assert.deepEqual(parseIntake('Sure!\n```json\n{"scenario":"school","floors":3,"name":"Oak Primary","reason":"classrooms"}\n```', SC), { scenario: 'school', floors: 3, name: 'Oak Primary', reason: 'classrooms' });
  assert.equal(parseIntake('{"scenario":"office","floors":99,"name":"x"}', SC).floors, 8);
  assert.equal(parseIntake('{"scenario":"office","floors":0,"name":"x"}', SC).floors, 1);
  assert.equal(parseIntake('{"scenario":"office","floors":"two","name":"x"}', SC).floors, SC.find((s) => s.id === 'office').floors, 'a non-number falls back to the scenario default');
  assert.equal(parseIntake('{"scenario":"office","name":"<img src=x onerror=1>\\n  Big   Tower"}', SC).name, 'img src=x onerror=1 Big Tower');
  assert.equal(parseIntake('{"scenario":"spaceport","floors":2}', SC), null);
  assert.equal(parseIntake('no json here', SC), null); assert.equal(parseIntake('{"scenario":', SC), null); assert.equal(parseIntake(undefined, SC), null);
  assert.equal(parseIntake(`{"scenario":"school","name":"${'n'.repeat(200)}"}`, SC).name.length, 60);
});

test('guessIntake maps typical descriptions to a scenario and reads floors from digits or words', () => {
  const g = (s) => guessIntake(s, SC);
  assert.equal(g('A three-storey primary school with 24 classrooms').scenario, 'school'); assert.equal(g('A three-storey primary school with 24 classrooms').floors, 3);
  assert.equal(g('2 floors of open-plan office, about 40 desks').scenario, 'office'); assert.equal(g('2 floors of open-plan office, about 40 desks').floors, 2);
  assert.equal(g('Distribution warehouse with a small office block').scenario, 'warehouse');
  assert.equal(g('my garage').scenario, 'blank');
  assert.equal(g('school with 12 floors').floors, 8, 'clamped');
  assert.equal(g('five-story office').floors, 5);
  assert.match(g('Riverside middle school, three floors').name, /^Riverside middle school/);
  assert.match(g('school').reason, /Matched on keywords/);
});

test('draftProject: a reachable model drafts it; no model, a bad reply, or an unreachable server fall back to keywords and say why', async () => {
  const brief = 'a two-floor office', settings = { endpoint: 'localhost:11434', model: 'm1', apiKey: '' };
  const a = await draftProject({ brief, settings, scenarios: SC, fetchImpl: okFetch('{"scenario":"office","floors":2,"name":"Two floor office","reason":"offices"}') });
  assert.equal(a.source, 'model'); assert.equal(a.model, 'm1'); assert.equal(a.draft.scenario, 'office');
  const b = await draftProject({ brief, settings: { ...settings, model: '' }, scenarios: SC }); assert.equal(b.source, 'keywords'); assert.match(b.note, /No model is set/);
  const c = await draftProject({ brief, settings, scenarios: SC, fetchImpl: okFetch('I cannot do that') }); assert.equal(c.source, 'keywords'); assert.match(c.note, /did not return a usable answer/);
  const d = await draftProject({ brief, settings, scenarios: SC, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }); assert.equal(d.source, 'keywords'); assert.match(d.note, /Could not reach/); assert.equal(d.draft.scenario, 'office');
  await assert.rejects(() => draftProject({ brief: '   ', settings, scenarios: SC }), /Describe the site/);
});

test('the system prompt lists every scenario id and demands one JSON object', () => {
  const t = intakeSystem(SC); for (const s of SC) assert.ok(t.includes(`"${s.id}"`), s.id); assert.match(t, /ONE JSON object/);
});

test('the brief sent to the model is length-capped and carries only the typed text', async () => {
  let sent; const f = async (u, i) => { sent = JSON.parse(i.body); return okFetch('{"scenario":"blank","floors":1,"name":"x"}')(); };
  await draftProject({ brief: 'x'.repeat(5000), settings: { endpoint: 'h:1', model: 'm' }, scenarios: SC, fetchImpl: f });
  assert.equal(sent.messages.length, 2); assert.equal(sent.messages[1].content.length, 600); assert.ok(!/project|model\.json|openplan\.projects/.test(sent.messages[1].content));
});

test('guessIntake knows the vertical building types, most specific first, and clamps floors to each scenario\'s own limit', () => {
  const g = (s) => guessIntake(s, SC);
  const cases = [['A 20,000-seat stadium', 'stadium'], ['a regional hospital with 6 floors', 'hospital'], ['Hospital with some offices', 'hospital'], ['45-storey office tower', 'high-rise'], ['A 12 floor apartment building', 'apartment'], ['luxury hotel and resort', 'hotel'], ['International airport terminal', 'airport'], ['two-floor shopping mall', 'mall'], ['colocation data center', 'data-center'], ['A private clinic', 'hospital']];
  for (const [text, id] of cases) assert.equal(g(text).scenario, id, text);
  assert.equal(g('45-storey tower').floors, 40); assert.equal(g('apartment block of 30 floors').floors, 12); assert.equal(g('stadium with 4 levels').floors, 1);
  assert.equal(g('three-storey primary school').scenario, 'school');
});

test('guessIntake reads written floor counts whole and skips a building type that is ruled out', () => {
  const g = (s) => guessIntake(s, SC); assert.equal(g('a twenty-five storey office tower').floors, 25); assert.equal(g('twelve-storey apartment block').floors, 12); assert.equal(g('office with no warehouse').scenario, 'office');
});
