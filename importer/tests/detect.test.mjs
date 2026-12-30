import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  grayMask, filterComponents, detectWalls, closeMask, barrierMask, detectRooms, roomAtPoint, mergeRoomPolygons, polygonArea, defaultParams, traceOuter, label,
  segAngle, segLen, snapOrthogonal, mergeCollinear, inkMask, adaptiveMask, pageGray,
} from '../src/detect.mjs';

// Synthetic RGBA plans: white page, dark rectangles.
const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) });
function rect(img, x, y, w, h, v = 40) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const p = (j * img.width + i) * 4; img.data[p] = img.data[p + 1] = img.data[p + 2] = v; }
}
// Room outline with walls of thickness t; optional door gaps given as {side, from, to} along that side.
function box(img, x, y, w, h, t = 4) { rect(img, x, y, w, t); rect(img, x, y + h - t, w, t); rect(img, x, y, t, h); rect(img, x + w - t, y, t, h); }
const P = { ...defaultParams(100), minWallLenPx: 30 };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

test('threshold respects the gray cut and alpha', () => {
  const img = blank(3, 1);
  rect(img, 0, 0, 1, 1, 174); rect(img, 1, 0, 1, 1, 175);
  img.data[2 * 4] = img.data[2 * 4 + 1] = img.data[2 * 4 + 2] = 0; img.data[2 * 4 + 3] = 0; // transparent black reads as white
  assert.deepEqual([...grayMask(img, 175)], [1, 0, 0]);
});

test('a closed box gives four walls with the right extent and thickness', () => {
  const img = blank(200, 150);
  box(img, 20, 30, 120, 80, 4);
  const { walls, residual } = detectWalls(img, P);
  assert.equal(walls.length, 4);
  const h = walls.filter((w) => w.a[1] === w.b[1]).sort((p, q) => p.a[1] - q.a[1]), v = walls.filter((w) => w.a[0] === w.b[0]).sort((p, q) => p.a[0] - q.a[0]);
  assert.equal(h.length, 2); assert.equal(v.length, 2);
  near(h[0].a[0], 20, 0.01, 'top x0'); near(h[0].b[0], 140, 0.01, 'top x1'); near(h[0].a[1], 32, 0.6, 'top centre');
  near(h[1].a[1], 108, 0.6, 'bottom centre'); near(v[0].a[0], 22, 0.6, 'left centre'); near(v[1].a[0], 138, 0.6, 'right centre');
  near(v[0].a[1], 30, 0.01, 'left y0'); near(v[0].b[1], 110, 0.01, 'left y1');
  for (const w of walls) near(w.thicknessPx, 4, 0.8, 'thickness');
  assert.equal(residual.reduce((s, x) => s + x, 0), 0, 'no raster leftovers for an orthogonal box');
});

test('text-like small blobs are removed, long lines stay', () => {
  const img = blank(200, 100);
  rect(img, 10, 50, 150, 3); // wall
  for (let k = 0; k < 8; k++) rect(img, 20 + k * 9, 20, 6, 10); // a "word": 8 glyphs, 6x10 each, separate components
  rect(img, 170, 10, 20, 2); // short dash, extent 20 < 50
  const m = filterComponents(grayMask(img, 175), 200, 100, 50);
  assert.equal(m.reduce((s, x) => s + x, 0), 150 * 3);
  const { walls } = detectWalls(img, P);
  assert.equal(walls.length, 1);
});

test('collinear pieces merge across a small break but not across a door', () => {
  const img = blank(300, 60);
  rect(img, 10, 20, 100, 4); rect(img, 112, 20, 100, 4); // 2 px break: merges
  rect(img, 10, 40, 100, 4); rect(img, 140, 40, 100, 4); // 30 px door: stays two walls
  const P2 = { ...P, minComponentPx: 20 };
  const { walls } = detectWalls(img, P2);
  const top = walls.filter((w) => w.a[1] < 30), bottom = walls.filter((w) => w.a[1] > 30);
  assert.equal(top.length, 1); near(top[0].a[0], 10, 0.01, 'x0'); near(top[0].b[0], 212, 0.01, 'x1');
  assert.equal(bottom.length, 2);
});

test('two parallel strokes of one wall merge into one thicker wall', () => {
  const img = blank(200, 60);
  rect(img, 20, 20, 150, 2); rect(img, 20, 24, 150, 2); // double-line wall, 2 px gap
  const { walls } = detectWalls(img, { ...P, mergeTolPx: 2 });
  assert.equal(walls.length, 1);
  near(walls[0].thicknessPx, 6, 0.01, 'union thickness'); near(walls[0].a[1], 23, 0.01, 'centre');
});

// Thick polyline drawn into an RGBA buffer (pixel centres within t/2 of a segment).
function stroke(img, pts, t, closed = true) {
  const n = closed ? pts.length : pts.length - 1;
  for (let k = 0; k < n; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const u = Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / L2));
      if (Math.hypot(a[0] + u * dx - x - 0.5, a[1] + u * dy - y - 0.5) <= t / 2) rect(img, x, y, 1, 1);
    }
  }
}
const angDiff = (p, q) => { const d = Math.abs(p - q) % 180; return Math.min(d, 180 - d); };
const nearestAng = (w, set) => Math.min(...set.map((t) => angDiff(segAngle(w), t)));

test('a rotated rectangle vectorises into 4 walls at the right angles', () => {
  const img = blank(260, 220), c = [130, 110], th = (25 * Math.PI) / 180, hw = 80, hh = 50;
  const corner = (sx, sy) => [c[0] + sx * hw * Math.cos(th) - sy * hh * Math.sin(th), c[1] + sx * hw * Math.sin(th) + sy * hh * Math.cos(th)];
  stroke(img, [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], 4);
  const { walls, stats } = detectWalls(img, P);
  assert.equal(walls.length, 4, JSON.stringify(walls));
  for (const w of walls) assert.ok(nearestAng(w, [25, 115]) <= 2, `angle ${segAngle(w).toFixed(1)}`);
  for (const w of walls) near(w.thicknessPx, 4, 1.2, 'thickness from distance transform');
  const lens = walls.map(segLen).sort((a, b) => a - b);
  near(lens[0], 100, 8, 'short side'); near(lens[3], 160, 8, 'long side');
  assert.ok(stats.residualPx < 0.1 * stats.nonOrthoPx, `raster left ${stats.residualPx} of ${stats.nonOrthoPx}`);
});

test('a hexagon vectorises into 6 walls at 0, 60 and 120 degrees', () => {
  const img = blank(300, 260), c = [150, 130], R = 100;
  stroke(img, Array.from({ length: 6 }, (_, k) => [c[0] + R * Math.cos((k * Math.PI) / 3), c[1] + R * Math.sin((k * Math.PI) / 3)]), 4);
  const { walls } = detectWalls(img, P);
  assert.equal(walls.length, 6, JSON.stringify(walls.map((w) => [segAngle(w).toFixed(1), segLen(w).toFixed(0)])));
  for (const w of walls) assert.ok(nearestAng(w, [0, 60, 120]) <= 2, `angle ${segAngle(w).toFixed(1)}`);
  for (const t of [0, 60, 120]) assert.equal(walls.filter((w) => angDiff(segAngle(w), t) <= 2).length, 2);
});

test('near-orthogonal segments snap to 0/90; true diagonals keep their angle', () => {
  assert.deepEqual(snapOrthogonal({ a: [0, 0], b: [100, 3], thicknessPx: 4 }, 3), { a: [0, 1.5], b: [100, 1.5], thicknessPx: 4 });
  const d = snapOrthogonal({ a: [0, 0], b: [100, 10], thicknessPx: 4 }, 3);
  near(segAngle(d), 5.71, 0.01, 'kept');
});

test('parallel strokes of a double-line diagonal wall pair into one wall', () => {
  const ang = (30 * Math.PI) / 180, u = [Math.cos(ang), Math.sin(ang)], n = [-u[1], u[0]];
  const seg = (o) => ({ a: [20 + n[0] * o, 20 + n[1] * o], b: [20 + n[0] * o + u[0] * 150, 20 + n[1] * o + u[1] * 150], thicknessPx: 2 });
  const m = mergeCollinear([seg(0), seg(6)], { tol: 2, gapTol: 3, pairMaxPx: 9 });
  assert.equal(m.length, 1); near(m[0].thicknessPx, 8, 0.01, 'spans both strokes'); near(segAngle(m[0]), 30, 0.5, 'angle');
  assert.equal(mergeCollinear([seg(0), seg(30)], { tol: 2, gapTol: 3, pairMaxPx: 9 }).length, 2, 'two separate walls');
});

test('morphological close bridges a 1 px crack', () => {
  const m = new Uint8Array(20 * 5);
  for (let x = 0; x < 20; x++) if (x !== 10) m[2 * 20 + x] = 1;
  const c = closeMask(m, 20, 5, 1);
  assert.equal(c[2 * 20 + 10], 1);
  assert.equal(c[0], 0);
});

test('two rooms side by side: count and area with a scale', () => {
  // 0.05 m/px. Outer box 300x160 px, shared wall in the middle; interior of each room 144x152 px minus wall halves.
  const img = blank(400, 240), t = 4;
  box(img, 40, 40, 300, 160, t); rect(img, 188, 40, t, 160);
  const { walls, residual } = detectWalls(img, P);
  const barrier = barrierMask(walls, residual, 400, 240), mpp = 0.05;
  const rooms = detectRooms(barrier, 400, 240, { gapPx: 1.2 / mpp, minAreaPx: 4 / mpp ** 2 });
  assert.equal(rooms.length, 2);
  const left = (188 - 44) * (200 - t - 44), right = (336 - 192) * (200 - t - 44);
  const areas = rooms.map((r) => r.areaPx).sort((a, b) => a - b);
  near(areas[0], Math.min(left, right), Math.min(left, right) * 0.03, 'room area px');
  near(areas[0] * mpp * mpp, left * mpp * mpp, 2, 'room area m2');
  for (const r of rooms) { assert.ok(r.polygon.length <= 6, `simplified polygon has ${r.polygon.length} points`); near(polygonArea(r.polygon), r.areaPx, r.areaPx * 0.03, 'polygon area'); }
});

test('door gaps under the threshold are closed; wider openings join the rooms', () => {
  const mk = (gap) => {
    const img = blank(400, 240), t = 4;
    box(img, 40, 40, 300, 160, t);
    rect(img, 188, 40, t, 60); rect(img, 188, 100 + gap, t, 100 - gap); // middle wall with an opening of `gap` px at y 100
    const { walls, residual } = detectWalls(img, { ...P, minWallLenPx: 20 });
    return detectRooms(barrierMask(walls, residual, 400, 240), 400, 240, { gapPx: 1.2 / 0.05, minAreaPx: 4 / 0.0025 });
  };
  assert.equal(mk(18).length, 2, '0.9 m door: two rooms'); // 18 px * 0.05 = 0.9 m < 1.2 m
  assert.equal(mk(40).length, 1, '2.0 m opening: one space');
});

test('rooms open to the outside are not rooms; small closets drop under the minimum area', () => {
  const img = blank(300, 200);
  box(img, 20, 20, 200, 150, 4); rect(img, 60, 20, 30, 4, 255); // 30 px gap in the top wall, wider than the door gap
  box(img, 240, 20, 30, 30, 3); // closet, about 24x24 px
  const { walls, residual } = detectWalls(img, { ...P, minComponentPx: 20, minWallLenPx: 20 });
  const barrier = barrierMask(walls, residual, 300, 200);
  assert.equal(detectRooms(barrier, 300, 200, { gapPx: 10, minAreaPx: 1000 }).length, 0);
  assert.equal(detectRooms(barrier, 300, 200, { gapPx: 10, minAreaPx: 100 }).length, 1, 'closet appears with a lower minimum');
  assert.ok(roomAtPoint(barrier, 300, 200, 255, 35, { gapPx: 10 }), 'room tool finds the closet');
  assert.equal(roomAtPoint(barrier, 300, 200, 5, 5, { gapPx: 10 }), null, 'outside is not a room');
});

test('merging two rooms gives one polygon covering both', () => {
  const a = [[10, 10], [50, 10], [50, 50], [10, 50]], b = [[54, 10], [90, 10], [90, 50], [54, 50]];
  const m = mergeRoomPolygons([a, b], [1600, 1440], 100, 60, 4);
  assert.equal(m.areaPx, 3040);
  near(polygonArea(m.polygon), 80 * 40, 40, 'merged footprint');
});

test('outer trace of a single pixel and an L shape', () => {
  const w = 5, h = 5, m = new Uint8Array(25);
  m[6] = 1;
  let { labels } = label(m, w, h, false);
  assert.deepEqual(traceOuter(labels, w, h, 1, 1, 1), [[1, 1], [2, 1], [2, 2], [1, 2]]);
  const L = new Uint8Array(25); [6, 11, 12].forEach((i) => (L[i] = 1));
  ({ labels } = label(L, w, h, false));
  const ring = traceOuter(labels, w, h, 1, 1, 1);
  assert.equal(polygonArea(ring), 3);
  assert.equal(ring.length, 6);
});

// ---------- ink modes ----------
// A two-room plan drawn with `ink` on `page` gray; `shade(x, y)` is added to every pixel (uneven light).
function plan(page, ink, shade = () => 0) {
  const img = blank(400, 300);
  rect(img, 0, 0, 400, 300, page); box(img, 50, 40, 300, 200, 4); rect(img, 198, 40, 4, 200);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) {
    const p = (y * 400 + x) * 4, v = (img.data[p] === 40 ? ink : page) + shade(x, y);
    img.data[p] = img.data[p + 1] = img.data[p + 2] = v;
  }
  return img;
}
const planRooms = (img, params) => {
  const { walls, residual, stats } = detectWalls(img, { ...P, ...params });
  return { walls: walls.length, rooms: detectRooms(barrierMask(walls, residual, 400, 300), 400, 300, { gapPx: 16, minAreaPx: 1500 }).length, ink: stats.ink };
};

test('auto reads faint, dark-page and gray-page plans that the fixed cut cannot', () => {
  for (const [name, page, ink] of [['faint', 255, 205], ['dark page', 30, 220], ['gray page', 150, 60]]) {
    assert.equal(planRooms(plan(page, ink), { inkMode: 'fixed' }).rooms, 0, `${name}: fixed`);
    assert.deepEqual(planRooms(plan(page, ink)), { walls: 5, rooms: 2, ink: 'adaptive' }, `${name}: auto`);
  }
});

test('adaptive reads a plan photographed in uneven light', () => {
  const img = plan(235, 175, (x) => -x / 4); // right side 100 levels darker than the left
  assert.notEqual(planRooms(img, { inkMode: 'fixed' }).rooms, 2);
  assert.deepEqual(planRooms(img, { inkMode: 'adaptive' }), { walls: 5, rooms: 2, ink: 'adaptive' });
});

test('auto gives an ordinary plan exactly the fixed-cut result', () => {
  const img = plan(255, 40);
  rect(img, 60, 50, 60, 40, 225); // pale room shading must not become ink
  const auto = detectWalls(img, P), fixed = detectWalls(img, { ...P, inkMode: 'fixed' });
  assert.equal(auto.stats.ink, 'fixed');
  assert.deepEqual(auto, fixed);
});

test('a blank page has no ink in any mode', () => {
  for (const v of [255, 20]) for (const inkMode of ['auto', 'adaptive']) {
    const img = blank(120, 90); rect(img, 0, 0, 120, 90, v);
    assert.ok(!inkMask(img, { inkMode }).mask.includes(1), `${inkMode} on ${v}`);
  }
});

test('the sliding local mean equals a direct one, edges included', () => {
  const w = 37, h = 23, r = 8, gray = Uint8Array.from({ length: w * h }, (_, i) => (i * 7919) % 256);
  const got = adaptiveMask(gray, w, h, { contrast: 15, radius: r });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { s += gray[j * w + i]; n++; }
    assert.equal(got[y * w + x], s / n - gray[y * w + x] > 15 ? 1 : 0, `${x},${y}`);
  }
  assert.equal(pageGray(Uint8Array.of(9, 200, 200, 200)), 200);
});
