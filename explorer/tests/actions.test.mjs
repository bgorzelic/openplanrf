import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseActions, validateAction, validateActions, applyAction, applyAll, describe, MAX_ACTIONS, ACTIONS_HELP } from '../src/actions.js';
import { createProject } from '../src/projects.js';
import { heatmap, floorsOf } from '../src/heatmap.js';
import { runRules } from '../src/rules.js';

const model = () => createProject({ name: 'w', scenario: 'office', floors: 1, now: 1, id: 'p' }).model;
const ap = (m) => m.devices.find((d) => d.type === 'ap');
const reply = (arr, prose = 'Move it.') => `${prose}\n\`\`\`actions\n${JSON.stringify(arr)}\n\`\`\``;

test('parseActions splits prose from the block, accepts a json fence, and drops a malformed block instead of half-running it', () => {
  const p = parseActions(reply([{ do: 'refine_placement' }], 'Try this.'));
  assert.equal(p.prose, 'Try this.'); assert.deepEqual(p.actions, [{ do: 'refine_placement' }]);
  assert.deepEqual(parseActions('x\n```json\n[{"do":"refine_placement"}]\n```').actions, [{ do: 'refine_placement' }]);
  assert.equal(parseActions('x\n```actions\n[{"do":\n```').actions, null);
  assert.equal(parseActions('x\n```actions\n{"do":"refine_placement"}\n```').actions, null, 'an object is not an array');
  assert.deepEqual(parseActions('just prose'), { prose: 'just prose', actions: null });
});

test('move_ap needs a real AP and finite coordinates; ids from another design are refused', () => {
  const m = model(), id = ap(m).id;
  assert.equal(validateAction(m, { do: 'move_ap', id, x: 3, z: 4 }).ok, true);
  assert.match(validateAction(m, { do: 'move_ap', id: 'NOPE', x: 3, z: 4 }).why, /not an access point/);
  assert.match(validateAction(m, { do: 'move_ap', id, x: '3', z: 4 }).why, /numbers in metres/);
  assert.match(validateAction(m, { do: 'move_ap', id, x: NaN, z: 4 }).why, /numbers/);
  assert.match(validateAction(m, { do: 'move_ap', id: m.devices.find((d) => d.type === 'access-switch').id, x: 1, z: 1 }).why, /not an access point/);
});

test('add_wired resolves a room by unique name, defaults to its centre, and refuses unknown or ambiguous rooms and types', () => {
  const m = model(), r = m.rooms[0], v = validateAction(m, { do: 'add_wired', type: 'camera', room: r.name });
  assert.equal(v.ok, true); assert.equal(v.action.x, r.box[0] + r.box[3] / 2); assert.equal(v.action.floor, r.floor);
  assert.match(validateAction(m, { do: 'add_wired', type: 'camera', room: 'Nowhere' }).why, /no room named/);
  assert.match(validateAction(m, { do: 'add_wired', type: 'toaster', room: r.name }).why, /unknown device type/);
  const dup = { ...m, rooms: [...m.rooms, { ...r, floor: 2 }] };
  assert.match(validateAction(dup, { do: 'add_wired', type: 'camera', room: r.name }).why, /not unique/);
});

test('set_requirement is bounded per key; unknown keys and actions are refused; the list is capped', () => {
  const m = model();
  assert.equal(validateAction(m, { do: 'set_requirement', key: 'primary', value: -65 }).ok, true);
  assert.match(validateAction(m, { do: 'set_requirement', key: 'primary', value: -20 }).why, /between -80 and -55/);
  assert.match(validateAction(m, { do: 'set_requirement', key: 'bogus', value: 1 }).why, /unknown requirement/);
  assert.match(validateAction(m, { do: 'rm_rf' }).why, /unknown action/);
  assert.match(validateAction(m, null).why, /not an object/);
  const many = validateActions(m, Array.from({ length: MAX_ACTIONS + 5 }, () => ({ do: 'refine_placement' })));
  assert.equal(many.items.length, MAX_ACTIONS); assert.equal(many.extra, 5);
});

test('applying move_ap and add_wired changes the design the same way the plan view does, without touching the input model', () => {
  const m = model(), a = ap(m), room = m.rooms.find((r) => r.name !== a.room), x = room.box[0] + 1, z = room.box[2] + 1;
  const moved = applyAction(m, validateAction(m, { do: 'move_ap', id: a.id, x, z }).action);
  assert.equal(moved.model.devices.find((d) => d.id === a.id).room, room.name); assert.deepEqual(ap(m).pos, a.pos, 'input untouched');
  const added = applyAction(m, validateAction(m, { do: 'add_wired', type: 'camera', room: room.name }).action);
  assert.equal(added.model.devices.filter((d) => d.type === 'camera').length, 1); assert.match(added.note, /added N-A1-CAM-01/);
  const gone = applyAction(added.model, { do: 'remove_wired', id: 'N-A1-CAM-01' }); assert.equal(gone.model.devices.some((d) => d.type === 'camera'), false);
  assert.ok(!runRules(added.model).some((r) => r.status === 'fail'), 'the design still passes its rules');
});

test('set_requirement returns a view change and no model; applyAll merges views and stops at the first failure', () => {
  const m = model(), id = ap(m).id;
  const ok = applyAll(m, [{ do: 'set_requirement', key: 'primary', value: -60 }, { do: 'set_requirement', key: 'snr', value: 30 }, validateAction(m, { do: 'move_ap', id, x: 2, z: 2 }).action]);
  assert.deepEqual(ok.view.req, { primary: -60, snr: 30 }); assert.equal(ok.failed, null); assert.equal(ok.notes.length, 3);
  const bad = applyAll(m, [validateAction(m, { do: 'move_ap', id, x: 2, z: 2 }).action, { do: 'remove_wired', id: 'N-A1-CAM-09' }, { do: 'refine_placement' }]);
  assert.equal(bad.failed.index, 1); assert.match(bad.failed.why, /not a wired device/); assert.equal(bad.notes.length, 1, 'later actions did not run');
});

test('refine_placement on the warehouse adds APs and raises modelled coverage; descriptions say what each action does', () => {
  const w = createProject({ name: 'w', scenario: 'warehouse', floors: 1, now: 1, id: 'p' }).model, bare = { ...w, devices: w.devices.filter((d) => d.type !== 'ap' || d.id.endsWith('AP-01')), links: w.links.filter((l) => l.a.endsWith('AP-01') || !/-AP-/.test(l.a)) };
  const r = applyAction(bare, { do: 'refine_placement' }); assert.ok(r.model.devices.filter((d) => d.type === 'ap').length > 1); assert.match(r.note, /refined placement/);
  const share = (m) => heatmap(m, undefined, floorsOf(m)[0], { bands: ['5'] }).bands['5'].stats.pct.primary; assert.ok(share(r.model) > share(bare));
  for (const a of [{ do: 'move_ap', id: 'X', x: 1, z: 2 }, { do: 'add_wired', type: 'camera', room: 'R' }, { do: 'remove_wired', id: 'C' }, { do: 'set_requirement', key: 'snr', value: 25 }, { do: 'refine_placement' }]) assert.ok(describe(a).length >= 8);
});

test('the prompt addendum lists every action the validator accepts and says the user applies', () => {
  for (const k of ['fix_room', 'fix_check', 'add_ap', 'move_ap', 'add_wired', 'remove_wired', 'set_requirement', 'refine_placement', '```actions', 'never claim a change has been made']) assert.ok(ACTIONS_HELP.includes(k), k);
});

test('fix_room, fix_check and add_ap name real rooms and open checks; a repeated room name needs its floor', () => {
  const m = createProject({ name: 'h', scenario: 'hospital', floors: 2, now: 1, id: 'p' }).model, twice = m.rooms.find((r) => m.rooms.filter((q) => q.name === r.name).length > 1), one = m.rooms.find((r) => m.rooms.filter((q) => q.name === r.name).length === 1);
  if (twice) { assert.match(validateAction(m, { do: 'fix_room', room: twice.name }).why, /needs a floor and building/); assert.equal(validateAction(m, { do: 'fix_room', room: twice.name, floor: twice.floor, building: twice.building }).action.floor, twice.floor); }
  if (one) assert.equal(validateAction(m, { do: 'add_ap', room: one.name }).ok, true);
  assert.match(validateAction(m, { do: 'fix_room', room: 'Nowhere' }).why, /no room named/); assert.match(validateAction(m, { do: 'fix_check', id: 'nope' }).why, /no check called/);
  for (const r of runRules(m)) { const v = validateAction(m, { do: 'fix_check', id: r.id }); if (r.status === 'pass' || r.status === 'info') assert.match(v.why, /already passes/); }
});
