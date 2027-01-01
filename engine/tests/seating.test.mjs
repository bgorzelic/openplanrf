import test from 'node:test';
import assert from 'node:assert/strict';
import { groundY, seatRows, seatsIn, roomClients, crowdShare, CROWD_DB } from '../src/seating.mjs';
import { clientPoint, pathGeometry, pathLossDb, rfReport, DEFAULT_RF } from '../src/rf.mjs';
import { placeAps } from '../src/placement.mjs';
import { planAllBands } from '../src/channelplan.mjs';
import { relativeGainDb } from '../src/antenna.mjs';

// A stand 40 m wide and 16 m deep whose front row runs along z = 16, climbing toward z = 0.
const seating = { front: [[0, 16], [40, 16]], firstM: 1, rowM: 0.8, riseM: 0.4, seats: 1400, online: 0.3 };
const stand = (o = {}) => ({ name: 'North stand', archetype: 'stadium', campus: 'N', building: 'A', floor: 1, box: [0, 0, 0, 40, 11, 16], seating, ...o });
const flat = { ...stand(), seating: undefined };

test('a seat is as high as its row: one step up for every row back from the front edge', () => {
  const r = stand();
  assert.equal(groundY(r, 20, 15.9), 1);
  assert.ok(Math.abs(groundY(r, 20, 14.9) - 1.4) < 1e-9);
  assert.ok(Math.abs(groundY(r, 20, 0.1) - (1 + 19 * 0.4)) < 1e-9);
  assert.equal(groundY({ ...r, box: [0, 5, 0, 40, 11, 16] }, 20, 15.9), 6, 'on top of the floor the stand is on');
});
test('a stand at an angle climbs square to its own front edge', () => {
  const r = stand({ seating: { ...seating, front: [[0, 0], [10, 10]] } }), d = 5 / Math.SQRT2; // the point (5, 0) is 3.54 m from that line: row 5
  assert.ok(Math.abs(groundY(r, 5, 0) - (1 + Math.floor(d / 0.8) * 0.4)) < 1e-9);
  assert.equal(groundY(r, 5, 0), groundY(r, 0, 5));
});
test('a room without seating stays flat', () => { assert.equal(groundY(flat, 20, 1), 0); });
test('seats come from the rows and the seat width, less the aisles', () => {
  assert.equal(seatsIn(stand()), 20 * Math.floor((40 * 0.92) / 0.5));
});
test('the devices in a stand are its seats times the share online; other rooms keep their own figure', () => {
  assert.equal(roomClients(stand()), 420); assert.equal(roomClients({ clients: 12 }), 12); assert.equal(roomClients({}), undefined);
});
test('a stand counts as full until the site says otherwise, and nothing else has a crowd', () => {
  assert.equal(crowdShare({}, stand()), 1); assert.equal(crowdShare({ crowd: 0 }, stand()), 0); assert.equal(crowdShare({ crowd: 0.5 }, stand()), 0.5); assert.equal(crowdShare({ crowd: 1 }, flat), 0);
});

const ap = (o = {}) => ({ id: 'AP-1', type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'North stand', archetype: 'stadium', outdoor: true, pos: [20, 12, 0], group: 'A', ...o });
test('a client in a stand is held at its row height, and a full stand costs the measured crowd loss on every band', () => {
  const r = stand(), rooms = [r], full = clientPoint({}, r, 20, 10, 1), empty = clientPoint({ crowd: 0 }, r, 20, 10, 1), half = clientPoint({ crowd: 0.5 }, r, 20, 10, 1);
  assert.ok(Math.abs(full.pos[1] - (1 + 7 * 0.4 + 1)) < 1e-9);
  for (const b of ['2.4', '5', '6']) { const L = (p) => pathLossDb(pathGeometry(p, ap(), rooms), b, DEFAULT_RF);
    assert.ok(Math.abs(L(full) - L(empty) - CROWD_DB) < 1e-9, b); assert.ok(Math.abs(L(half) - L(empty) - CROWD_DB / 2) < 1e-9, b); }
});
test('the RF report takes a stand by its seats, its slope and its crowd', () => {
  const m = (r, o = {}) => ({ devices: [ap()], rooms: [r], ...o }), row = (r, o) => rfReport(m(r, o)).rows[0];
  const few = row(stand({ seating: { ...seating, seats: 100 } })), many = row(stand()), empty = row(stand(), { crowd: 0 });
  assert.ok(many.duty > few.duty, 'more seats, more airtime');
  assert.ok(Math.abs(empty.signalDbm - many.signalDbm - CROWD_DB) < 1e-6);
});
test('placement puts a stand\'s access points behind its back row and aims each one at its own seats', () => {
  const { aps } = placeAps([stand()], { clientsPerAp: 70 }); assert.equal(aps.length, 6); // 420 devices at 70 each, whatever the default is
  const spots = new Set();
  for (const a of aps) {
    assert.ok(a.y < 0.5, 'along the back edge'); assert.ok(a.z > 1 + 19 * 0.4 + 2, 'above the heads in the top row');
    const [tx, ty, tz] = a.target; assert.ok(tx > 0 && tx < 40 && tz > 0 && tz < 16); assert.ok(Math.abs(ty - (groundY(stand(), tx, tz) + 1)) < 0.02);
    assert.ok(relativeGainDb(a.antenna, [a.x, a.z, a.y], a.target) > -0.1, 'the beam points at those seats'); spots.add(a.target.join());
  }
  assert.equal(spots.size, 6);
});
test('a stand antenna is the narrowest whose beam still spans its own patch of seats', () => {
  const kind = (r) => new Set(placeAps([r], { clientsPerAp: 70 }).aps.map((a) => a.antenna.preset)), far = stand({ box: [0, 0, 0, 40, 40, 48], seating: { ...seating, front: [[0, 48], [40, 48]], seats: 5000 } });
  assert.deepEqual([...kind(stand())], ['sector-60']); assert.ok(kind(far).has('patch-30') || kind(far).has('stadium-narrow-20'), 'a long throw takes a narrower beam');
});
test('an area with no devices expected gets no access points', () => {
  for (const archetype of ['field', 'parking', 'plaza']) assert.equal(placeAps([{ name: 'Pitch', archetype, clients: 0, box: [0, 0, 0, 105, 1, 68] }]).aps.length, 0, archetype);
});
// An old grandstand: a walk along the front, ten rows, and a deck behind the last one, all under a roof.
const covered = () => stand({ seating: { ...seating, rows: 10, aisleM: 3, mountM: 2.5, seats: 300 } });
test('a stand may have a walk before its first row and a deck behind its last', () => {
  const r = covered(), rows = seatRows(r);
  assert.equal(groundY(r, 20, 14), 1, 'on the walk'); assert.ok(Math.abs(groundY(r, 20, 12.9) - 1.4) < 1e-9, 'first row, one step up'); assert.ok(Math.abs(groundY(r, 20, 0.5) - 5.4) < 1e-9, 'the deck, one step over the tenth row');
  assert.equal(rows.length, 10); assert.ok(Math.abs(rows[0].from[1] - 12.6) < 1e-9); assert.ok(Math.abs(rows[0].y - 1.4) < 1e-9); assert.ok(Math.abs(rows.at(-1).y - 5) < 1e-9);
  assert.equal(seatsIn(r), 10 * Math.floor((40 * 0.92) / 0.5), 'nobody sits on the walk or the deck');
});
test('under a roof the access points hang where the stand says, over the last row of seats', () => {
  for (const a of placeAps([covered()]).aps) { assert.ok(Math.abs(a.z - (5 + 2.5)) < 0.01, String(a.z)); assert.ok(a.y >= 5 - 1e-9 && a.y < 5.3); assert.ok(a.target[2] > 5 && a.target[2] < 13, 'aimed at the rows, not the walk'); }
});
test('two antennas over neighbouring seats never share a channel, though they can hardly hear each other', () => {
  const r = stand({ name: 'Long stand', box: [0, 0, 0, 110, 11, 16], seating: { ...seating, front: [[0, 16], [110, 16]], seats: 4200 } }), aps = placeAps([r]).aps.map((a, i) => ({ ...ap({ id: `AP-${i}`, room: r.name, mount: 'stand' }), pos: [a.x, a.z, a.y], antenna: a.antenna }));
  assert.ok(aps.length > 9, 'more antennas than channels'); const ch = planAllBands({ rooms: [r], devices: aps }).aps.map((a) => a.ch5);
  aps.forEach((a, i) => aps.forEach((b, j) => { if (j > i && Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]) < 20) assert.notEqual(ch[i], ch[j], `${a.id} and ${b.id}`); }));
});
