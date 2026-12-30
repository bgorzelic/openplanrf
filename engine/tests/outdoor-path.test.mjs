import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knifeEdgeDb, p1411, p2109, blockedLossDb } from '../src/outdoor.mjs';
import { pathGeometry, pathLossDb, DEFAULT_RF as S } from '../src/rf.mjs';

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const room = (name, archetype, box, floor = 1) => ({ campus: 'N', building: 'A', floor, name, archetype, box });
const pt = (x, y, z, r, floor = 1) => ({ campus: 'N', building: 'A', floor, room: r, pos: [x, y, z] });
const yard = room('Yard', 'quad', [-200, 0, -200, 400, 4, 400]);
const loss = (a, b, rooms, band = '5') => pathLossDb(pathGeometry(a, b, rooms, '3d'), band, S);
const block = (h) => Array.from({ length: h / 4 }, (_, i) => room(`B${i + 1}`, 'classroom', [-10, i * 4, -10, 20, 4, 20], i + 1));

test('knife edge, ITU-R P.526 eq. (31): 6 dB at grazing, nothing well clear, about 20 dB at nu = 2.4', () => {
  near(knifeEdgeDb(0), 6.03, 0.02); assert.equal(knifeEdgeDb(-0.78), 0); assert.equal(knifeEdgeDb(-3), 0); near(knifeEdgeDb(2.4), 20.5, 0.4);
});
test('a mast above the roof sees over the building; one below it does not', () => {
  const rooms = [yard, ...block(4)], c = pt(45, 1, 0, 'Yard'), high = pt(-45, 30, 0, 'Yard'), low = pt(-45, 3, 0, 'Yard');
  const g = pathGeometry(c, high, rooms, '3d'); assert.equal(g.los, true); near(loss(c, high, rooms), p1411(g.d, 5.5).lossDb);
  assert.equal(pathGeometry(c, low, rooms, '3d').los, false); assert.ok(loss(c, low, rooms) > loss(c, high, rooms) + 10);
});
test('a taller building casts a deeper shadow close behind it', () => {
  const a = pt(-20, 5, 0, 'Yard'), b = pt(14, 1, 0, 'Yard'), at = (h) => loss(b, a, [yard, ...block(h)]);
  assert.ok(at(4) > loss(b, a, [yard]) + 3); assert.ok(at(8) > at(4) + 2);
});
test('just round a corner costs less than deep behind the building', () => {
  const rooms = [yard, ...block(12)], a = pt(-14, 3, 0, 'Yard'), edge = pt(11, 1, 9.5, 'Yard'), aSide = pt(-14, 3, 9, 'Yard'), deep = pt(11, 1, 0, 'Yard');
  assert.ok(loss(edge, aSide, rooms) < loss(deep, a, rooms) - 3);
});
test('a blocked path is never better than the open one, never worse than the edges allow, and has no jump at 10 m', () => {
  for (const d of [5, 9.9, 10.1, 25, 60, 200]) for (const nu1 of [-0.2, 0.5, 2, 8]) { const x = blockedLossDb(d, 5.5, nu1), open = p1411(d, 5.5).lossDb; assert.ok(x >= open); assert.ok(x <= open + knifeEdgeDb(nu1 * Math.sqrt(5.5)) + 1e-9); }
  near(blockedLossDb(9.99, 5.5, 4), blockedLossDb(10.01, 5.5, 4), 0.1);
  near(blockedLossDb(120, 5.5, 8), p1411(120, 5.5, { los: false }).lossDb); // far away the measured street figure wins
});
test('an upstairs AP heard outside pays for the outside wall, not for floor slabs it never crosses', () => {
  const rooms = [yard, ...block(16)], up = pt(8, 14.5, 0, 'B4', 4), c = pt(30, 1, 0, 'Yard'), g = pathGeometry(c, up, rooms, '3d');
  assert.equal(g.floors, 0); const el = Math.atan2(13.5, 22) * 180 / Math.PI;
  near(loss(c, up, rooms), p1411(g.d, 5.5).lossDb + p2109(5.5, { thetaDeg: el }) + 0, 0.01);
});
test('outdoor signal fades with the walls it crosses once they add up to more than the entry loss', () => {
  const rooms = [yard, ...Array.from({ length: 12 }, (_, i) => room(`R${i}`, 'classroom', [i * 3, 0, 0, 3, 4, 10]))], ap = pt(-10, 3, 5, 'Yard');
  const l = (i) => loss(pt(i * 3 + 1.5, 1, 5, `R${i}`), ap, rooms), open = (i) => p1411(pathGeometry(pt(i * 3 + 1.5, 1, 5, `R${i}`), ap, rooms, '3d').d, 5.5).lossDb;
  assert.ok(Math.abs(l(0) - open(0) - p2109(5.5)) < 3); near(l(11) - open(11), 12 * 3.5, 0.01); assert.ok(l(11) > l(6));
  assert.equal(pathGeometry(pt(34, 1, 5, 'R11'), ap, rooms, '3d').los, true); // the rooms of its own building are inside loss, not an obstacle outside it
});
test('the path costs the same both ways', () => {
  const rooms = [yard, ...block(8)]; for (const [a, b] of [[pt(-30, 3, 4, 'Yard'), pt(25, 1, 2, 'Yard')], [pt(3, 5.5, 2, 'B2', 2), pt(40, 1, 0, 'Yard')]]) near(loss(a, b, rooms), loss(b, a, rooms), 1e-6);
});
test('a path straight down through a building has no way round: no signal, never NaN, at any length', () => {
  for (const d of [5, 10, 25, 200]) assert.equal(blockedLossDb(d, 5.5, Infinity), Infinity);
  const rooms = [yard, ...block(16)]; assert.equal(loss(pt(0, 30, 0, 'Yard'), pt(0, -1, 0, 'Yard'), rooms), Infinity);
});
test('a device marked outdoor is blocked by buildings even when the site has no outdoor area drawn', () => {
  const rooms = block(12), a = { ...pt(-20, 3, 0, null), outdoor: true }, b = { ...pt(20, 1, 0, null), outdoor: true };
  assert.equal(pathGeometry(a, b, rooms, '3d').los, false); near(loss(a, b, rooms), loss(pt(-20, 3, 0, 'Yard'), pt(20, 1, 0, 'Yard'), [yard, ...rooms]));
});
