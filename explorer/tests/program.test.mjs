import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM_TYPES, MAX_ROOMS, parseProgram, normaliseProgram, groundProgram, programPlan } from '../src/program.js';
import { createDescribedProject, buildModel } from '../src/projects.js';
import { draftProject } from '../src/intake.js';
import { SCENARIOS } from '../src/projects.js';
import { runRules } from '../src/rules.js';

const short = (p) => p && p.rooms.map((r) => `${r.count} ${r.type}${r.w ? ` ${r.w}x${r.d}` : ''}${r.clients != null ? ` c${r.clients}` : ''}${r.floor ? ` f${r.floor}` : ''}`).sort();
const overlaps = (rooms) => { let n = 0; rooms.forEach((a, i) => rooms.slice(i + 1).forEach((b) => { if (a.floor === b.floor && a.x < b.x + b.w - 0.02 && b.x < a.x + a.w - 0.02 && a.z < b.z + b.d - 0.02 && b.z < a.z + a.d - 0.02) n++; })); return n; };

test('parseProgram reads counts, floors, people, sizes and floors named in the sentence', () => {
  const p = parseProgram('A three-storey primary school with 24 classrooms, a gym and a library'); assert.equal(p.floors, 3); assert.deepEqual(short(p), ['1 gym', '1 library', '24 classroom']);
  assert.deepEqual(short(parseProgram('A clinic with 12 exam rooms, 4 offices and a waiting room for 40')), ['1 waiting c40', '12 exam', '4 office']);
  assert.deepEqual(short(parseProgram('two-floor office: 10 offices per floor, 3 conference rooms, an open-plan area for 60 people and a server room on the second floor')), ['1 open-office c60', '1 server f2', '20 office', '3 meeting']);
  assert.deepEqual(short(parseProgram('A warehouse 60 m by 40 m, 6 offices, a break room')), ['1 cafeteria', '1 warehouse 60x40', '6 office']);
  const w = parseProgram('5,000 sq ft warehouse with two offices').rooms.find((r) => r.type === 'warehouse'); assert.equal(w.count, 1); assert.ok(Math.abs(w.w * w.d - 464.5) < 5);
});

test('a sentence that names no countable room is left to the templates, and a missing number is reported, not guessed', () => {
  for (const t of ['A 20-floor office tower', 'A warehouse in Tampa', 'A hotel with 8 floors of guest rooms', 'A hospital with some offices', 'a two-floor office', 'A 20,000-seat stadium', 'my garage', '', undefined]) assert.equal(parseProgram(t), null, String(t));
  const p = parseProgram('A school with 10 classrooms and offices'); assert.deepEqual(short(p), ['10 classroom']); assert.match(p.notes.join(), /No number was given for offices/);
});

test('normaliseProgram drops unknown types and bad counts, and says when it draws less than was asked', () => {
  assert.equal(normaliseProgram({ floors: 1, rooms: [{ type: 'spaceport', count: 3 }, { type: 'office', count: 0 }, { type: 'office', count: 'x' }] }), null); assert.equal(normaliseProgram(null), null);
  const p = normaliseProgram({ floors: 99, rooms: [{ type: 'guest', count: 900 }] }); assert.equal(p.floors, 10); assert.ok(p.rooms[0].count <= MAX_ROOMS); assert.equal(p.notes.length, 2);
  assert.match(normaliseProgram({ floors: 1, rooms: [{ type: 'warehouse', count: 1, w: 400, d: 300 }] }).notes.join(), /largest room/);
});

test('a model\'s room list is kept only where the sentence has the number', () => {
  const text = 'riverside school, twelve teaching spaces and a gym, 2 floors';
  const p = groundProgram({ floors: 2, rooms: [{ type: 'classroom', count: 12, w: 9, d: 9, clients: 28 }, { type: 'gym', count: 1 }, { type: 'library', count: 1 }, { type: 'office', count: 6 }] }, text);
  assert.deepEqual(short(p), ['1 gym', '12 classroom']); // invented sizes, head count, library and offices are gone; 6 is half of 12 but not in the text
});

test('every layout has the rooms asked for, a corridor to each floor, no overlaps, and is the same every time', () => {
  for (const rooms of [[{ type: 'classroom', count: 24 }], [{ type: 'gym', count: 1 }, { type: 'office', count: 7 }, { type: 'classroom', count: 11 }], ROOM_TYPES.map((t) => ({ type: t.id, count: 2 })), [{ type: 'office', count: 1 }]]) for (const floors of [1, 3]) {
    const p = { floors, rooms }, a = programPlan(p), named = a.rooms.filter((r) => !/^(Corridor|IT room) /.test(r.name) && r.archetype !== 'parking');
    assert.equal(overlaps(a.rooms), 0); assert.equal(named.length, normaliseProgram(p).rooms.reduce((n, r) => n + (r.type === 'parking' ? 0 : r.count), 0)); assert.equal(new Set(a.rooms.map((r) => `${r.floor}|${r.name}`)).size, a.rooms.length, 'names are unique');
    assert.deepEqual(programPlan(p), a); for (let f = 1; f <= a.floors; f++) assert.ok(a.rooms.some((r) => r.floor === f), `floor ${f} has rooms`);
    for (const r of named) if (a.rooms.filter((x) => x.floor === r.floor).length > 1) assert.ok(a.rooms.some((c) => /^Corridor /.test(c.name) && c.floor === r.floor && c.x < r.x + r.w && r.x < c.x + c.w && (Math.abs(c.z + c.d - r.z) < 0.02 || Math.abs(r.z + r.d - c.z) < 0.02)), `${r.name} opens on a corridor`);
  }
});

test('typical descriptions become projects with every AP wired and no failing check', () => {
  for (const t of ['A three-storey primary school with 24 classrooms, a gym and a library', 'A clinic with 12 exam rooms, 4 offices and a waiting room for 40', 'a hotel with 120 guest rooms on 6 floors, a lobby and a ballroom for 300', 'A warehouse 60 m by 40 m, 6 offices, a break room']) {
    const p = createDescribedProject({ name: t, program: parseProgram(t), now: 0 }); assert.equal(p.scenario, 'described'); assert.deepEqual(p.model, p.baseline);
    assert.deepEqual(runRules(p.model).filter((r) => r.status === 'fail').map((r) => r.id), [], t); assert.ok(p.model.devices.filter((d) => d.type === 'ap').every((d) => d.closet), t);
  }
  assert.equal(buildModel(programPlan(parseProgram('A clinic with a waiting room for 40'))).rooms[0].clients, 40);
});

test('a described site is a building: walls, a way in, contents, racks indoors and parking outside', () => {
  const m = createDescribedProject({ name: 'x', program: parseProgram('A two-storey clinic with 12 exam rooms, 4 offices, a waiting room for 40 and a parking lot'), now: 0 }).model, inside = (x, z, f) => m.rooms.find((r) => r.floor === f && r.archetype !== 'parking' && x >= r.box[0] && x <= r.box[0] + r.box[3] && z >= r.box[2] && z <= r.box[2] + r.box[5]);
  assert.ok(m.walls.some((w) => w.ext && w.floor === 2)); assert.ok(m.doors.length > 16); assert.equal(m.rooms.find((r) => /^Exam/.test(r.name)).fixture, 'exam');
  for (const d of m.devices.filter((q) => ['access-switch', 'core-switch', 'firewall'].includes(q.type))) assert.match(inside(d.pos[0], d.pos[2], d.floor)?.name ?? 'outside', /^IT room/, d.id);
  const lot = m.rooms.filter((r) => r.archetype === 'parking'); assert.equal(lot.length, 1); assert.ok(m.rooms.every((r) => r === lot[0] || r.box[2] + r.box[5] < lot[0].box[2]));
});

test('draftProject carries the rooms with or without a model, and leaves template sentences alone', async () => {
  const brief = 'a two-floor school with 10 classrooms', a = await draftProject({ brief, settings: {}, scenarios: SCENARIOS }); assert.deepEqual(short(a.draft.program), ['10 classroom']); assert.match(a.note, /no model used/i);
  assert.equal((await draftProject({ brief: 'a two-floor office', settings: {}, scenarios: SCENARIOS })).draft.program, undefined);
  const reply = JSON.stringify({ scenario: 'school', floors: 1, name: 'Oak', reason: '', rooms: [{ type: 'classroom', count: 12 }] }), sse = `data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`;
  const fetchImpl = async () => ({ ok: true, status: 200, body: { async *[Symbol.asyncIterator]() { yield new TextEncoder().encode(sse); } } });
  const m = await draftProject({ brief: 'Oak school, twelve teaching spaces', settings: { endpoint: 'localhost:1', model: 'm' }, scenarios: SCENARIOS, fetchImpl }); assert.equal(m.source, 'model'); assert.deepEqual(short(m.draft.program), ['12 classroom']);
});

test('written numbers are read whole, rooms ruled out are not drawn, and a vague number is asked for', () => {
  for (const [t, want] of [['twenty-five offices and 2 meeting rooms', ['2 meeting', '25 office']], ['thirteen offices', ['13 office']], ['a hundred and two offices', ['102 office']], ['two dozen offices, a dozen labs', ['12 lab', '24 office']], ['12 two-person offices', ['12 office']],
    ['a school with no gym and 12 classrooms', ['12 classroom']], ['12 classrooms, without a gym or a library, and a cafeteria', ['1 cafeteria', '12 classroom']], ["a clinic that doesn't have a lobby, 6 exam rooms", ['6 exam']], ['no more than 12 offices', ['12 office']], ['12 classrooms with no windows and a gym', ['1 gym', '12 classroom']]]) assert.deepEqual(short(parseProgram(t)), want, t);
  assert.match(parseProgram('one hundred classrooms').notes.join(), /^100 rooms were described/); assert.match(parseProgram('two hundred offices').notes.join(), /^200 rooms/);
  const p = parseProgram('dozens of offices and 3 labs'); assert.deepEqual(short(p), ['3 lab']); assert.match(p.notes.join(), /No number was given for offices/); assert.equal(parseProgram('2 million offices'), null);
  assert.deepEqual(short(groundProgram({ floors: 1, rooms: [{ type: 'office', count: 25 }, { type: 'office', count: 5 }, { type: 'gym', count: 1 }] }, 'twenty-five desks, no gym')), ['25 office']);
});
