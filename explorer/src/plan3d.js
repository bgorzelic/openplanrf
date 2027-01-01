// What turns a detected floor plan into a building: which walls are outside walls, where the doors are, what each room is for, and how many storeys.
// Pure and DOM-free. projects.js calls planBuilding() when an imported project is made; app.js calls drawnRooms() to draw rooms that are not plain boxes.
// Drawn walls stay where they were detected. What is assumed is said in the notes: brick outside walls, the entrance when none is drawn, the switch position.
import { pointInRoom } from '../../engine/src/rf.mjs';
import { EXTERIOR, fixtureFor, isOutdoorRoom } from './building.js';
import { ROOM_TYPES, farCabinet, typeOf } from './program.js';

const STEP = 0.25, r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const len = (w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);

// ---------- what a room is for ----------
export const PLAN_TYPES = [...ROOM_TYPES.filter((t) => !t.outside), { id: 'corridor', one: 'Corridor', arch: 'corridor' }, { id: 'it', one: 'IT room', arch: 'mechanical' }, { id: 'other', one: 'Other', arch: 'other' }];
const planType = (id) => PLAN_TYPES.find((t) => t.id === id) ?? null;
// A first guess from size and shape only, for the person to correct.
export function guessType(room) {
  const [, , , w, , d] = room.box, a = room.areaM2 ?? w * d, long = Math.max(w, d), short = Math.min(w, d);
  if (short <= 4 && long >= 4 * short) return 'corridor'; if (a < 7) return 'storage'; return a < 45 ? 'office' : 'open-office';
}
// "Office 1", "Office 2"; on several floors "Office 101", "Office 201". A type used once keeps its bare name.
function nameRooms(rooms, floors) {
  const total = new Map(), used = new Map(); for (const r of rooms) if (r.type) total.set(r.type, (total.get(r.type) ?? 0) + 1);
  return (f) => { used.clear(); return rooms.map((r) => {
    const t = planType(r.type), tail = floors > 1 ? ` ${f}` : ''; if (!t) return floors > 1 ? `${r.name}, floor ${f}` : r.name;
    if (total.get(r.type) === 1) return t.one + tail; const n = (used.get(r.type) ?? 0) + 1; used.set(r.type, n); return floors > 1 ? `${t.one} ${f}${String(n).padStart(2, '0')}` : `${t.one} ${n}`;
  }); };
}

// ---------- a coarse picture of one floor ----------
// 0 free, 1 wall, 2 + i room i, -1 outside: free ground that can be reached from beyond the building.
function survey(rooms, walls) {
  const xs = [...rooms.flatMap((r) => [r.box[0], r.box[0] + r.box[3]]), ...walls.flatMap((w) => [w.a[0], w.b[0]])], zs = [...rooms.flatMap((r) => [r.box[2], r.box[2] + r.box[5]]), ...walls.flatMap((w) => [w.a[1], w.b[1]])];
  const low = (v) => v.reduce((a, b) => Math.min(a, b)), high = (v) => v.reduce((a, b) => Math.max(a, b)), x0 = low(xs) - 1.5, z0 = low(zs) - 1.5, nx = Math.ceil((high(xs) + 1.5 - x0) / STEP), nz = Math.ceil((high(zs) + 1.5 - z0) / STEP), g = new Int32Array(nx * nz);
  const mid = (i, k) => [x0 + (i + 0.5) * STEP, z0 + (k + 0.5) * STEP], cell = (x, z) => { const i = Math.floor((x - x0) / STEP), k = Math.floor((z - z0) / STEP); return i < 0 || k < 0 || i >= nx || k >= nz ? -1 : k * nx + i; };
  for (const w of walls) { const L = len(w), n = Math.max(1, Math.ceil(L / (STEP / 2))); for (let j = 0; j <= n; j++) { const c = cell(w.a[0] + ((w.b[0] - w.a[0]) * j) / n, w.a[1] + ((w.b[1] - w.a[1]) * j) / n); if (c >= 0) g[c] = 1; } }
  rooms.forEach((r, n) => { const [x, , z, w, , d] = r.box; for (let k = Math.max(0, Math.floor((z - z0) / STEP)); k <= Math.min(nz - 1, Math.floor((z + d - z0) / STEP)); k++) for (let i = Math.max(0, Math.floor((x - x0) / STEP)); i <= Math.min(nx - 1, Math.floor((x + w - x0) / STEP)); i++) if (pointInRoom(r, ...mid(i, k))) g[k * nx + i] = 2 + n; });
  const todo = [0]; g[0] = -1; while (todo.length) { const c = todo.pop(), i = c % nx; for (const q of [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, c - nx, c + nx]) if (q >= 0 && q < g.length && g[q] === 0) { g[q] = -1; todo.push(q); } }
  return { g, nx, nz, x0, z0, mid, at: (x, z) => { const c = cell(x, z); return c < 0 ? -1 : g[c]; } };
}
// The largest rectangles that fill the cells `on` picks, biggest first, as [x, z, w, d]. Leftovers narrower than 0.6 m are dropped.
function rectangles(s, on, most = 12) {
  const { g, nx, nz, x0, z0 } = s, free = Uint8Array.from(g, (v) => (on(v) ? 1 : 0)), out = [];
  while (out.length < most) {
    let best = null; const up = new Int32Array(nx);
    for (let k = 0; k < nz; k++) { const st = []; for (let i = 0; i <= nx; i++) { const h = i < nx ? (up[i] = free[k * nx + i] ? up[i] + 1 : 0) : 0; let from = i; while (st.length && st.at(-1)[1] >= h) { const [j, q] = st.pop(), a = q * (i - j); if (Math.min(q, i - j) * STEP >= 0.6 && a > (best?.a ?? 0)) best = { a, i: j, k: k - q + 1, w: i - j, d: q }; from = j; } st.push([from, h]); } }
    if (!best) break; for (let k = best.k; k < best.k + best.d; k++) free.fill(0, k * nx + best.i, k * nx + best.i + best.w); out.push([x0 + best.i * STEP, z0 + best.k * STEP, best.w * STEP, best.d * STEP]);
  }
  return out;
}

// ---------- walls and doors ----------
const axis = (w) => (Math.abs(w.a[0] - w.b[0]) < 0.01 ? 1 : Math.abs(w.a[1] - w.b[1]) < 0.01 ? 0 : -1); // 1 runs along z, 0 along x, -1 slanted
const span = (w, i) => [Math.min(w.a[i], w.b[i]), Math.max(w.a[i], w.b[i])];
const point = (i, c, u) => (i ? [c, u] : [u, c]);
// Cuts a wall where it stops being an outside wall: a wing's partition often runs on as its outside wall.
function sides(w, s) {
  const L = len(w), n = Math.max(1, Math.round(L / STEP)), dx = (w.b[0] - w.a[0]) / (L || 1), dz = (w.b[1] - w.a[1]) / (L || 1), off = (w.thicknessM ?? 0.12) / 2 + 0.3, kinds = [];
  for (let j = 0; j < n; j++) { const u = ((j + 0.5) * L) / n, x = w.a[0] + dx * u, z = w.a[1] + dz * u, p = s.at(x - dz * off, z + dx * off), q = s.at(x + dz * off, z - dx * off); kinds.push((p === -1) !== (q === -1)); }
  const runs = []; for (const k of kinds) if (runs.at(-1)?.k === k) runs.at(-1).n++; else runs.push({ k, n: 1 });
  for (let i = 0; i < runs.length; i++) if (runs.length > 1 && (runs[i].n * L) / n < 0.7) { const to = runs[i - 1] ?? runs[i + 1]; to.n += runs[i].n; runs.splice(i, 1); if (runs[i] && runs[i - 1]?.k === runs[i].k) { runs[i - 1].n += runs[i].n; runs.splice(i, 1); } i = -1; }
  let at = 0; return runs.map(({ k, n: m }, part) => { const p = [(at * L) / n, ((at += m) * L) / n]; return { ...w, ...(part && w.id ? { id: `${w.id}${'abcdefgh'[part - 1] ?? `p${part}`}` } : {}), a: [r3(w.a[0] + dx * p[0]), r3(w.a[1] + dz * p[0])], b: [r3(w.a[0] + dx * p[1]), r3(w.a[1] + dz * p[1])], ext: k }; });
}
// Breaks of door or window width between two pieces of one wall line.
function breaks(walls) {
  const out = [], lines = []; for (const w of walls) { const i = axis(w); if (i < 0) continue; const c = w.a[1 - i], l = lines.find((q) => q.i === i && Math.abs(q.c - c) < 0.15); if (l) l.list.push(w); else lines.push({ i, c, list: [w] }); }
  for (const { i, list } of lines) { list.sort((p, q) => span(p, i)[0] - span(q, i)[0]); let last = list[0];
    for (const w of list.slice(1)) { const lo = span(last, i)[1], hi = span(w, i)[0]; if (hi - lo >= 0.6 && hi - lo <= 3) out.push({ i, c: last.a[1 - i], lo, hi }); if (span(w, i)[1] >= span(last, i)[1]) last = w; } }
  return out;
}
const across = (o) => ({ a: point(o.i, o.c, o.lo), b: point(o.i, o.c, o.hi) });
// The breaks with a different place on each side. The swing of a door is often cut out of its room, so the look goes a little further in.
function openings(list, s) {
  const look = (o, k) => { for (const d of [0.45, 0.9, 1.4]) { const v = s.at(...point(o.i, o.c + k * d, (o.lo + o.hi) / 2)); if (v !== 0 && v !== 1) return v; } return 0; };
  return list.map((o) => { const p = look(o, -1), q = look(o, 1); return { ...o, p, q, ext: p === -1 || q === -1, into: p === -1 ? 1 : q === -1 ? -1 : 0 }; }).filter((o) => o.p !== o.q && o.p !== 0 && o.q !== 0);
}
// A door leaf drawn open is a short thin line standing at one end of its opening, as long as the opening is wide.
const leafOf = (w, o) => { const i = axis(w), L = len(w); if (i < 0 || i === o.i || (w.thicknessM ?? 1) > 0.09 || Math.abs(L - (o.hi - o.lo)) > 0.35) return false; const [lo, hi] = span(w, i), u = w.a[1 - i]; return Math.min(Math.abs(u - o.lo), Math.abs(u - o.hi)) < 0.2 && Math.min(Math.abs(lo - o.c), Math.abs(hi - o.c)) < 0.25; };

// The detected walls that are really open door leaves. In a narrow corridor one would cut the corridor in two, so the room search leaves them out.
const wide = (walls) => breaks(walls.filter((w) => (w.thicknessM ?? 1) > 0.09 || len(w) > 1.6));
export const doorLeaves = (walls) => { const cuts = wide(walls); return walls.filter((w) => cuts.some((o) => leafOf(w, o))); };

// ---------- the whole building ----------
// design: what detectFloorPlan() returns, each room with an optional `type`; `leaves` are its open door leaves. Returns the parts of a buildModel() plan. `solid` is false, and the walls
// are left as they were, when the detected outside walls do not go most of the way round: a plan like that keeps the plain view.
export function planBuilding(design, { floors = 1 } = {}) {
  const n = Math.max(1, Math.min(8, Math.round(+floors) || 1)), fh = design.floorHeightM ?? 4, base = design.rooms.map((r) => { const t = planType(r.type); return { ...r, archetype: t ? t.arch : r.archetype, ...(t?.clients != null ? { clients: t.clients } : {}) }; }), names = nameRooms(design.rooms, n), notes = [];
  const found = [...(design.walls ?? []), ...(design.leaves ?? [])], cuts = wide(found), shutAt = cuts.map(across); let s = survey(base, [...found, ...shutAt]); const gaps = openings(cuts, s), leaves = new Map(); for (const w of found) { const o = gaps.find((g) => leafOf(w, g)); if (o) { leaves.set(w, o); if (!o.into) { const [lo, hi] = span(w, axis(w)); o.into = (lo + hi) / 2 > o.c ? 1 : -1; } } }
  const kept = found.filter((w) => !leaves.has(w)); s = survey(base, [...kept, ...shutAt]); let walls = kept.flatMap((w) => sides(w, s)), doors = [];
  const B = base.map((r) => r.box), W = Math.max(...B.map((b) => b[0] + b[3])) - Math.min(...B.map((b) => b[0])), D = Math.max(...B.map((b) => b[2] + b[5])) - Math.min(...B.map((b) => b[2])), solid = walls.filter((w) => w.ext).reduce((t, w) => t + len(w), 0) >= 0.6 * 2 * (W + D);
  if (!solid) walls = design.walls ?? [];
  else {
    // Outside walls on one line are set exactly in line, and joined across windows and doors, so the front is one front.
    const out = [], lines = []; for (const w of walls.filter((q) => q.ext)) { const i = axis(w); if (i < 0) { out.push(w); continue; } const l = lines.find((q) => q.i === i && Math.abs(q.c - w.a[1 - i]) < 0.15); if (l) l.list.push(w); else lines.push({ i, c: w.a[1 - i], list: [w] }); }
    for (const l of lines) { const { i, list } = l, c = list.reduce((p, q) => (len(q) > len(p) ? q : p)).a[1 - i]; l.c = c; list.sort((p, q) => span(p, i)[0] - span(q, i)[0]); let run = null;
      for (const w of list) { const [lo, hi] = span(w, i), m = run ? (run.hi + lo) / 2 : 0, joined = run && lo - run.hi <= 3.5 && (lo - run.hi < 0.3 || (s.at(...point(i, c - 0.6, m)) === -1) !== (s.at(...point(i, c + 0.6, m)) === -1)); if (joined) run.hi = Math.max(run.hi, hi); else { if (run) out.push(run); run = { ...w, i, c, lo, hi }; } }
      out.push(run); }
    const shut = out.map(({ i, c, lo, hi, ...w }) => (lo === undefined ? w : { ...w, a: point(i, c, r3(lo)), b: point(i, c, r3(hi)) }));
    walls = [...shut, ...walls.filter((w) => !w.ext)].map(({ ext, thicknessM, ...w }) => { if (!ext) return { ...w, thicknessM, t: Math.min(0.3, Math.max(0.1, thicknessM ?? 0.12)), boundary: true }; const { lossDb, lossModel, ...rest } = w; return { ...rest, thicknessM, ...EXTERIOR, t: Math.min(0.5, Math.max(0.2, thicknessM ?? 0.3)), ext: true, boundary: true }; });
    // Doors: the drawn openings. Outside, a break with a door leaf is a way in, or else one that leads into a corridor or lobby; the others are windows.
    const door = (o, c) => ({ a: point(o.i, c, r3(o.lo)), b: point(o.i, c, r3(o.hi)), kind: o.hi - o.lo > 1.25 ? 'double' : 'door', into: o.i ? [o.into || 1, 0] : [0, o.into || 1] });
    const outer = gaps.filter((g) => g.ext && lines.some((l) => l.i === g.i && Math.abs(l.c - g.c) < 0.15)), withLeaf = new Set(leaves.values()), hall = (v) => { const r = base[v - 2]; return r && (r.type ? ['corridor', 'lobby'].includes(r.type) : guessType(r) === 'corridor'); }, drawn = outer.filter((g) => withLeaf.has(g)), ways = drawn.length ? drawn : outer.filter((g) => hall(g.p) || hall(g.q)).slice(0, 1);
    doors = gaps.filter((g) => !g.ext).map((g) => door(g, g.c));
    for (const g of ways) doors.push(door(g, lines.find((l) => l.i === g.i && Math.abs(l.c - g.c) < 0.15).c));
    if (!ways.length) { // no door drawn in an outside wall: one in the middle of the lowest front, where a road would be
      const w = shut.filter((q) => axis(q) === 0 && len(q) >= 3).sort((p, q) => q.a[1] - p.a[1] || len(q) - len(p))[0] ?? shut.filter((q) => axis(q) >= 0).sort((p, q) => len(q) - len(p))[0];
      if (w) { const i = axis(w), [lo, hi] = span(w, i), c = w.a[1 - i], m = (lo + hi) / 2, h = Math.min(0.9, (hi - lo) / 2 - 0.1), into = s.at(...point(i, c + 0.6, m)) === -1 ? -1 : 1; doors.push({ a: point(i, c, r3(m - h)), b: point(i, c, r3(m + h)), kind: 'double', into: i ? [into, 0] : [0, into] }); notes.push('No entrance was found on the plan, so one is assumed in the front wall.'); }
    }
    notes.push('Outside walls are taken as brick, an assumption; the inside walls keep the drywall assumption.');
  }
  const flat = (r) => ({ x: r.box[0], z: r.box[2], w: r.box[3], d: r.box[5] }), it = base.find((r) => r.type === 'it') ?? base.find((r) => r.type === 'server') ?? base.filter((r) => r.type === 'storage').sort((p, q) => p.areaM2 - q.areaM2)[0], closets = [];
  let main = null; if (it) { const b = rectOf(it); main = [r2(b[0] + b[2] / 2), r2(b[1] + b[3] / 2)]; } else if (solid) { const b = rectOf(base.filter((r) => r.type !== 'corridor').sort((p, q) => (p.areaM2 ?? 0) - (q.areaM2 ?? 0))[0] ?? base[0]); main = [r2(b[0] + 0.8), r2(b[1] + 0.8)]; }
  if (main) { notes.push(`The switches stand in ${it ? `the ${planType(it.type).one.toLowerCase()}` : 'a corner of the smallest room'}, an assumed position.`); for (let f = 1; f <= n; f++) closets.push([...main, f], ...farCabinet(base.map((r) => flat(r)), [...main, f])); }
  if (n > 1) notes.push(`${n} floors were asked for; every floor repeats this one plan.`);
  const each = (fn) => Array.from({ length: n }, (_, k) => fn(k + 1)).flat();
  return {
    solid, floors: n, notes, ...(main ? { it: main, closets } : {}), doors: each((f) => doors.map((d) => ({ ...d, floor: f }))).filter((d) => d.floor === 1 || !outside(d, walls)),
    walls: each((f) => walls.map((w) => ({ ...w, ...(f > 1 && w.id ? { id: `${w.id}-${f}` } : {}), floor: f }))),
    rooms: each((f) => { const label = names(f); return base.map(({ type, ...r }, k) => { const room = { ...r, name: label[k], floor: f, box: [r.box[0], r2((f - 1) * fh), ...r.box.slice(2)] }, fixture = solid ? fixtureFor(room) : 'none'; return fixture === 'none' ? room : { ...room, fixture }; }); }),
  };
}
const outside = (d, walls) => { const i = Math.abs(d.a[0] - d.b[0]) < 0.01 ? 1 : 0, m = (d.a[i] + d.b[i]) / 2; return walls.some((w) => w.ext && axis(w) === i && Math.abs(w.a[1 - i] - d.a[1 - i]) < 0.02 && span(w, i)[0] < m && span(w, i)[1] > m); };

// ---------- drawing ----------
const boxy = (r) => !r.polygon || r.rectangular || (r.areaM2 ?? 0) >= 0.85 * r.box[3] * r.box[5];
function rectOf(r) { if (boxy(r)) return [r.box[0], r.box[2], r.box[3], r.box[5]]; const s = survey([r], []); return rectangles(s, (v) => v === 2, 1)[0] ?? [r.box[0], r.box[2], r.box[3], r.box[5]]; }
// One floor's rooms as boxes that meet under the walls. Furniture stands in a room's largest rectangle, `stand`. Enclosed space the
// detection gave no room, such as a shaft, gets a nameless floor and ceiling, so the roof has no hole. Generated rooms pass through unchanged.
export function drawnRooms(rooms, walls) {
  if (!rooms.some((r) => r.polygon && !isOutdoorRoom(r)) || !walls.some((w) => w.ext)) return rooms;
  const s = survey(rooms, walls), g = 0.15, grow = ([x, z, w, d], r) => [x - g, r.box[1], z - g, w + 2 * g, r.box[4], d + 2 * g], out = [];
  rooms.forEach((r, i) => {
    if (r.polygon && isOutdoorRoom(r)) { out.push(r); return; } // scene3d.js draws these in their own shape
    const parts = boxy(r) ? [rectOf(r)] : rectangles(s, (v) => v === 2 + i); if (!parts.length) parts.push(rectOf({ ...r, polygon: null }));
    parts.forEach((p, k) => { const { fixture, ...rest } = r; out.push({ ...rest, box: grow(p, r), ...(k ? { part: true } : fixture ? { fixture, stand: [p[0], r.box[1], p[1], p[2], r.box[4], p[3]] } : {}) }); });
  });
  for (const p of rectangles(s, (v) => v === 0)) out.push({ ...rooms[0], name: '', archetype: 'other', fixture: undefined, part: true, box: grow(p, rooms[0]) });
  return out;
}
