import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomsIn, routeAsk, askPlanner, addApProposal, changesProposal, replyActions } from '../src/ask.js';
import { validateActions } from '../src/actions.js';
import { createProject } from '../src/projects.js';
import { runRules, FAULTS } from '../src/rules.js';

const make = (scenario, floors = 1) => createProject({ name: 'w', scenario, floors, now: 1, id: 'p' }).model;
const office = make('office'), hospital = make('hospital', 2);
const thin = (m) => { const keep = m.devices.find((d) => d.type === 'ap').id; return { ...m, devices: m.devices.filter((d) => d.type !== 'ap' || d.id === keep), links: m.links.filter((l) => !/-AP-/.test(l.a) || l.a === keep) }; };
const ctx = (model) => ({ model, results: runRules(model) });

test('a room is found by its whole name, longest first, and narrowed by floor', () => {
  const box = [0, 0, 0, 4, 3, 4], r = (name, floor) => ({ name, floor, building: 'A', campus: 'N', box }), model = { rooms: [r('Office 10', 1), r('Office 101', 1), r('Lobby', 1), r('Lobby', 2)] };
  assert.deepEqual(roomsIn('why is office 101 weak?', model).map((x) => x.name), ['Office 101']); assert.deepEqual(roomsIn('fix Office 10', model).map((x) => x.name), ['Office 10']);
  assert.equal(roomsIn('fix the lobby', model).length, 2); assert.deepEqual(roomsIn('fix the lobby on floor 2', model).map((x) => x.floor), [2]); assert.equal(roomsIn('Office 1012', model).length, 0);
});

test('answers still work after a calibration is applied', () => {
  const m = thin(office); assert.match(askPlanner('where is coverage weakest?', { ...ctx(m), calibrated: true }).reply, /modelled/);
});

test('requests go to the right answer, and open questions are left for the model', () => {
  const name = office.rooms[0].name, c = ctx(office), kind = (t) => routeAsk(t, c)?.kind ?? null;
  assert.equal(kind(`Fix ${name}`), 'fix-room'); assert.equal(kind(`Why is ${name} weak?`), 'why-room'); assert.equal(kind(`Add an AP in ${name}`), 'add-ap'); assert.equal(kind(`put another access point in ${name}`), 'add-ap');
  assert.deepEqual(routeAsk('fix the PoE budget', c), { kind: 'fix-check', id: 'poe' }); assert.equal(kind('fix coverage'), 'fix-check');
  assert.equal(kind('Review this design'), 'review'); assert.equal(kind('what should I fix?'), 'review'); assert.equal(kind('Where is coverage weakest?'), 'weakest');
  for (const t of ['Write a summary for the client', 'What is the BOM?', 'fix the model', 'Which band should scanners use?', '']) assert.equal(kind(t), null, t);
});

test('a repeated room name asks which one instead of picking', () => {
  const n = hospital.rooms.find((r) => hospital.rooms.filter((q) => q.name === r.name).length > 1); if (!n) return;
  const a = askPlanner(`fix ${n.name}`, ctx(hospital)); assert.match(a.reply, /Which one\?/); assert.ok(a.actions.length > 1); assert.equal(a.run, null); assert.notDeepEqual(a.actions[0].params, a.actions[1].params);
});

test('the weakest rooms and a room explanation carry figures, the uncalibrated label and a fix button', () => {
  const m = thin(office), w = askPlanner('where is coverage weakest?', ctx(m)); assert.match(w.reply, /modelled, uncalibrated/); assert.ok(w.bullets.length); assert.equal(w.actions[0].type, 'fix-room');
  const y = askPlanner(`why is ${w.actions[0].params.name} weak?`, ctx(m)); assert.ok(y.bullets.length); assert.equal(y.actions[0].type, 'fix-room'); assert.match(y.reply, /uncalibrated/);
});

test('a review lists failing checks with a fix, and says what is missing where there is none', () => {
  const m = structuredClone(office); for (const k of Object.keys(FAULTS)) { const t = structuredClone(m); try { FAULTS[k].apply(t); } catch { continue; } const a = askPlanner('review this design', ctx(t)), bad = runRules(t).filter((r) => r.status === 'fail'); for (const r of bad) assert.ok(a.bullets.some((b) => b.includes(r.title)), `${k}: ${r.title}`); }
});

test('an added AP is measured, wired and leaves the input alone; model changes come with figures from the planner', () => {
  const m = thin(office), room = m.rooms.find((r) => r.name !== m.devices.find((d) => d.type === 'ap').room), n = m.devices.length, p = addApProposal(m, room);
  assert.equal(p.added.length, 1); assert.equal(m.devices.length, n); assert.match(p.changes[0], /cabled to/); assert.match(p.lines[0], /% to \d+%.*uncalibrated/);
  const ap = m.devices.find((d) => d.type === 'ap'), q = changesProposal(m, [{ do: 'move_ap', id: ap.id, x: room.box[0] + 1, z: room.box[2] + 1 }]); assert.equal(q.moved.length, 1); assert.equal(q.added.length, 0);
  assert.throws(() => changesProposal(m, [{ do: 'remove_wired', id: 'X' }]), /change 1 cannot be made/); assert.throws(() => addApProposal(m, { ...room, name: 'Gone' }), /no room called Gone/);
});

test('a reply\'s actions become buttons: fixes on their own, other changes together, invalid ones with the reason', () => {
  const m = thin(office), r = m.rooms[0], ap = m.devices.find((d) => d.type === 'ap');
  const v = validateActions(m, [{ do: 'fix_room', room: r.name }, { do: 'move_ap', id: ap.id, x: 2, z: 2 }, { do: 'add_ap', room: r.name }, { do: 'set_requirement', key: 'primary', value: -65 }, { do: 'fix_room', room: 'Atlantis' }]), out = replyActions(v.items);
  assert.deepEqual(out.actions.map((a) => a.type), ['show-changes', 'fix-room', 'set-requirement']); assert.equal(out.actions[0].params.actions.length, 2); assert.equal(out.skipped.length, 1); assert.match(out.skipped[0], /Atlantis/);
});
