import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, createProject, scenarioPlan } from '../src/projects.js';
import { runRules, cableLength, LIMITS } from '../src/rules.js';
import { heroSummary } from '../src/landing.js';
import { rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';

const VERTICALS = ['stadium', 'high-rise', 'apartment', 'hospital', 'hotel', 'airport', 'mall', 'data-center'];
const make = (id, floors) => createProject({ name: id, scenario: id, floors, now: 1, id: `p-${id}` }).model;

test('all eight verticals are offered, each with a name, a description and a floor limit', () => {
  for (const id of VERTICALS) { const s = SCENARIOS.find((x) => x.id === id); assert.ok(s, id); assert.ok(s.name && s.blurb.length > 30 && s.maxFloors >= s.floors, id); }
});

for (const id of VERTICALS) {
  test(`${id}: builds, passes every design rule, cables every AP, keeps every run inside 90 m and reports a finite RF result`, () => {
    const s = SCENARIOS.find((x) => x.id === id), m = make(id, s.floors), aps = m.devices.filter((d) => d.type === 'ap');
    assert.ok(aps.length >= 3, 'APs placed'); assert.ok(aps.every((a) => a.closet && a.port), 'no AP left without a closet');
    const bad = runRules(m).filter((r) => r.status === 'fail'); assert.deepEqual(bad.map((r) => r.id), [], 'no failing design rule');
    for (const l of m.links.filter((x) => x.kind === 'cable')) assert.ok(cableLength(m, l) <= LIMITS.cableMax, `${l.a} run ${cableLength(m, l).toFixed(0)} m`);
    const rf = rfReport(m, DEFAULT_RF); assert.equal(rf.summary.total, aps.length); assert.ok(Number.isFinite(rf.summary.medianSinr));
    const h = heroSummary(m); assert.ok(h.pctPrimary >= 0 && h.pctPrimary <= 100);
  });
}

test('closets scale with the floor: the stadium and the airport need several, a single-closet floor stays as it was', () => {
  const count = (id, f) => make(id, f).devices.filter((d) => d.type === 'access-switch' && d.floor === 1).length;
  assert.ok(count('stadium', 1) >= 4); assert.ok(count('airport', 1) >= 4); assert.equal(count('school', 1), 1); assert.equal(count('office', 1), 1);
});

test('floor limits are per scenario: a tower takes 40, a stadium one, and the old default of 8 still holds for the rest', () => {
  assert.equal(scenarioPlan('high-rise', 99).floors, 40); assert.equal(scenarioPlan('stadium', 5).floors, 1); assert.equal(scenarioPlan('school', 99).floors, 8); assert.equal(scenarioPlan('hotel', 99).floors, 20);
});

test('a 25-floor tower names its devices inside the naming rule (two-digit floors, three-digit AP numbers)', () => {
  const m = make('high-rise', 25), names = runRules(m).find((r) => r.id === 'names');
  assert.deepEqual(names.offenders, []); assert.ok(m.devices.some((d) => /^N-A25-SW-\d\d$/.test(d.id))); assert.ok(m.devices.filter((d) => d.type === 'ap').length > 99);
});

test('hospital and hotel rooms share hallway APs instead of one AP per room', () => {
  for (const [id, arch] of [['hospital', 'ward'], ['hotel', 'hotel_room']]) { const m = make(id, 2), rooms = m.rooms.filter((r) => r.archetype === arch).length, aps = m.devices.filter((d) => d.type === 'ap' && m.rooms.find((r) => r.name === d.room)?.archetype === arch).length; assert.ok(aps > 0 && aps < rooms / 3, `${id}: ${aps} APs serve ${rooms} rooms`); }
});

test('the data hall needs few APs (low client demand) and the shaft in a tower core never gets one', () => {
  const dc = make('data-center', 1), hall = dc.devices.filter((d) => d.type === 'ap' && /Server hall/.test(d.room)).length; assert.ok(hall >= 2 && hall < 16, `${hall} APs in two 1,800 m2 halls (the plain area rule would give 24)`);
  assert.ok(!make('high-rise', 3).devices.some((d) => d.type === 'ap' && /^Core/.test(d.room)));
});

test('the stadium is eight outdoor stands covered by aimed APs, with the share of seats online stated on each', () => {
  const m = make('stadium', 1), stands = m.rooms.filter((r) => r.seating); assert.equal(stands.length, 8); assert.ok(stands.every((r) => r.archetype === 'stadium' && r.seating.online === 0.25));
  assert.ok(m.devices.filter((d) => d.type === 'ap' && d.mount === 'stand').length >= 40); assert.ok(!m.devices.some((d) => d.room === 'Pitch'));
  assert.match(SCENARIOS.find((s) => s.id === 'stadium').blurb, /a quarter of the seats online \(assumed\)/);
});
