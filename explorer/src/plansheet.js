// Clears a scanned drawing sheet down to the walls of the building, before the room search. A real sheet also holds a border, a title
// block, dimension lines, lettering, floor patterns and stairs, all drawn in thin lines; its walls are solid, hatched or double.
// Pure and DOM-free. Returns null when the picture is an ordinary plan, and floorplan.js then works on the picture as it is.
import { closeMask, dilate, erode, extractSegments, filterComponents, fillPolygon, inkMask, label, rasterizeSegment } from '../../importer/src/detect.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const openMask = (m, w, h, r) => dilate(erode(m, w, h, r), w, h, r);
const span = (s) => [s.maxX - s.minX + 1, s.maxY - s.minY + 1];

// The usual width of a drawn line: the most common run of ink along the rows and the columns.
export function penWidth(mask, w, h) {
  const seen = new Uint32Array(65);
  for (const [outer, inner, a, b] of [[h, w, w, 1], [w, h, 1, w]]) for (let i = 0; i < outer; i++) { let n = 0; for (let j = 0; j <= inner; j++) { if (j < inner && mask[i * a + j * b]) n++; else { if (n) seen[Math.min(64, n)]++; n = 0; } } }
  return seen.indexOf(Math.max(...seen));
}

// The border of a sheet: a large ring of ink, with a building standing free inside it, and either a title block (small cells along one side) or
// a second ring around it. A glass front with rooms on several sides is not one.
export function sheetBorder(mask, w, h) {
  const { labels, stats } = label(mask, w, h), big = stats.map((s, i) => ({ ...s, id: i + 1 })).filter((s) => { const [a, b] = span(s); return a >= 0.55 * w && b >= 0.55 * h; });
  const rings = big.filter((s) => {
    const [sw, sh] = span(s), e = Math.max(3, Math.round(0.012 * Math.max(sw, sh))), hug = (n, at) => { let c = 0; for (let i = 0; i < n; i++) for (let d = 0; d < e; d++) if (labels[at(i, d)] === s.id) { c++; break; } return c / n; };
    return [hug(sw, (i, d) => (s.minY + d) * w + s.minX + i), hug(sw, (i, d) => (s.maxY - d) * w + s.minX + i), hug(sh, (i, d) => (s.minY + i) * w + s.minX + d), hug(sh, (i, d) => (s.minY + i) * w + s.maxX - d)].filter((v) => v > 0.8).length >= 3;
  });
  const inner = rings.sort((p, q) => span(p)[0] * span(p)[1] - span(q)[0] * span(q)[1])[0]; if (!inner) return null;
  const [sw, sh] = span(inner), gap = 0.02 * Math.max(sw, sh);
  if (!stats.some((s, i) => i + 1 !== inner.id && s.minX > inner.minX + gap && s.maxX < inner.maxX - gap && s.minY > inner.minY + gap && s.maxY < inner.maxY - gap && Math.max(span(s)[0] / sw, span(s)[1] / sh) >= 0.25)) return null;
  const cells = new Uint8Array(sw * sh); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) cells[y * sw + x] = labels[(y + inner.minY) * w + x + inner.minX] === inner.id ? 0 : 1;
  const parts = label(cells, sw, sh, false).stats.filter((s) => s.area > 0.0005 * sw * sh).sort((p, q) => q.area - p.area), main = parts.shift(); if (!main || main.area < 0.55 * sw * sh) return null;
  const strip = parts.length >= 2 && (parts.every((s) => s.minY > 0.75 * sh) || parts.every((s) => s.minX > 0.75 * sw) || parts.every((s) => s.maxY < 0.25 * sh) || parts.every((s) => s.maxX < 0.25 * sw));
  if (!strip && rings.length < 2) return null;
  const within = { x0: inner.minX + main.minX, y0: inner.minY + main.minY, x1: inner.minX + main.maxX, y1: inner.minY + main.maxY };
  const clean = new Uint8Array(w * h); for (let y = within.y0; y <= within.y1; y++) for (let x = within.x0; x <= within.x1; x++) { const p = y * w + x; if (mask[p] && labels[p] !== inner.id) clean[p] = 1; }
  return { mask: clean, within };
}

// Floor boards, tiles and stair treads: five or more thin strokes side by side at one even spacing; one missing stroke is allowed for, lettering often breaks one.
function patterns(walls, mpp) {
  const out = new Set();
  for (const i of [0, 1]) {
    const list = walls.filter((s) => Math.abs(s.a[1 - i] - s.b[1 - i]) < 1 && Math.abs(s.a[i] - s.b[i]) >= 1 && s.thicknessPx * mpp < 0.16).sort((p, q) => p.a[1 - i] - q.a[1 - i]);
    const alike = (p, q) => { const lo = Math.max(p.a[i], q.a[i]), hi = Math.min(p.b[i], q.b[i]); return hi - lo >= 0.6 * Math.min(p.b[i] - p.a[i], q.b[i] - q.a[i]); };
    for (const first of list) for (const second of list) {
      const step = second.a[1 - i] - first.a[1 - i]; if (step * mpp < 0.1 || step * mpp > 0.9 || !alike(first, second)) continue;
      const run = [first, second]; for (;;) { const last = run.at(-1), next = [1, 2].map((k) => list.find((s) => Math.abs(s.a[1 - i] - last.a[1 - i] - k * step) <= Math.max(2, 0.12 * step) && alike(first, s))).find(Boolean); if (!next) break; run.push(next); }
      if (run.length >= 5) for (const s of run) out.add(s);
    }
  }
  return [...out];
}

// Breaks between two pieces of one wall line, 0.3 to 3 m wide, or 3.4 m between two long pieces.
function wallBreaks(walls, solid, w, mpp) {
  const out = [], long = (s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) * mpp >= 1.5;
  for (const i of [0, 1]) {
    const list = walls.filter((s) => s.a[1 - i] === s.b[1 - i] && s.a[i] !== s.b[i]).sort((p, q) => p.a[i] - q.a[i]);
    for (const p of list) {
      let best = null; for (const q of list) { const g = (q.a[i] - p.b[i]) * mpp; if (g < 0.3 || g > (long(p) && long(q) ? 3.4 : 3) || Math.abs(p.a[1 - i] - q.a[1 - i]) > Math.max(2, 0.4 * Math.max(p.thicknessPx, q.thicknessPx))) continue; if (!best || q.a[i] < best.a[i]) best = q; }
      if (!best) continue; const c = (p.a[1 - i] + best.a[1 - i]) / 2, lo = p.b[i], hi = best.a[i], t = Math.min(p.thicknessPx, best.thicknessPx); let inWall = 0;
      for (let u = Math.ceil(lo); u < hi; u++) if (solid[i ? u * w + Math.floor(c) : Math.floor(c) * w + u]) inWall++;
      if (inWall < 0.4 * (hi - lo)) out.push({ i, c, lo, hi, t });
    }
  }
  return out;
}
// A break is glazed, or a sill, when thin lines run along it from end to end. An open doorway has none.
function glazed(o, ink, w, h) {
  const n = Math.max(1, Math.round(o.hi - o.lo)); let lines = 0, last = -9;
  for (let d = -Math.ceil(o.t / 2) - 2; d <= Math.ceil(o.t / 2) + 2; d++) { const v = Math.floor(o.c) + d; let c = 0; for (let k = 0; k < n; k++) { const u = Math.floor(o.lo) + k, x = o.i ? v : u, y = o.i ? u : v; if (x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x]) c++; } if (c >= 0.85 * n) { if (d - last > 1) lines++; last = d; } }
  return lines >= 1;
}

const paint = (m, w, h, o) => { for (let u = Math.floor(o.lo) - 1; u <= Math.ceil(o.hi) + 1; u++) for (let v = Math.round(o.c - o.t / 2); v < Math.round(o.c + o.t / 2); v++) { const x = o.i ? v : u, y = o.i ? u : v; if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = 1; } };

// image: {width, height, data}. Returns { image, closed, params, notes }: a picture of the walls only, the same size; `closed`, a mask that shuts the
// doorways for the room search; and the detector settings that suit it.
export function clearSheet(image, mpp, base) {
  const { width: w, height: h } = image, ink = inkMask(image, base).mask, border = sheetBorder(ink, w, h), drawn = border?.mask ?? ink, m = (v) => v / mpp;
  const pen = penWidth(drawn, w, h); if (!(pen > 0)) return null;
  // Lettering goes first, or closing the hatching would turn it into blobs.
  const lines = filterComponents(drawn, w, h, Math.max(4 * pen, m(0.6))), fill = clamp(Math.round(m(0.07)), 2, 6);
  let solid = filterComponents(openMask(closeMask(lines, w, h, fill), w, h, Math.ceil(pen / 2)), w, h, m(0.5)); if (!solid.includes(1)) return null;
  const thick = openMask(solid, w, h, Math.max(1, Math.round(m(0.09)))), segments = (minM) => extractSegments(solid, w, h, { minWallLenPx: Math.max(8, Math.round(m(minM))), mergeTolPx: 1, gapTolPx: 2 }).walls;
  const strokes = segments(0.8), fat = strokes.filter((s) => s.thicknessPx < 0.5 * Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) && s.thicknessPx * mpp < 1.3).sort((p, q) => p.thicknessPx - q.thicknessPx), top = fat.length ? fat[Math.floor(0.95 * (fat.length - 1))].thicknessPx : 0;
  if (!border && top <= 1.2 * base.maxWallPx) return null;
  const drop = new Uint8Array(w * h); for (const s of patterns(strokes, mpp)) rasterizeSegment(drop, w, h, s.a, s.b, s.thicknessPx + 3);
  for (let i = 0; i < solid.length; i++) if (drop[i] && !thick[i]) solid[i] = 0;
  solid = filterComponents(solid, w, h, m(0.5));
  // One building: pieces within reach of each other. A detail drawn beside the plan is left out.
  const near = label(dilate(solid, w, h, Math.round(m(0.9))), w, h), weight = new Float64Array(near.count + 1); for (let i = 0; i < solid.length; i++) if (solid[i]) weight[near.labels[i]]++;
  const size = (k) => { const [a, b] = span(near.stats[k - 1]); return a * b * Math.sqrt(weight[k]); }; let main = 1; for (let k = 2; k <= near.count; k++) if (size(k) > size(main)) main = k;
  for (let i = 0; i < solid.length; i++) if (solid[i] && near.labels[i] !== main) solid[i] = 0;
  const minWallLenPx = Math.max(8, Math.round(Math.max(m(0.55), 1.25 * top))), params = { minWallLenPx, minComponentPx: Math.round(m(0.4)), maxWallPx: Math.ceil(1.3 * top), pairMaxPx: 0, residualMinPx: Math.round(m(0.4)) };
  const pieces = extractSegments(solid, w, h, { minWallLenPx: Math.round(m(0.55)), mergeTolPx: 1, gapTolPx: 2 }).walls.concat(extractSegments(solid, w, h, { minWallLenPx, mergeTolPx: 1, gapTolPx: 2 }).walls).filter((s) => s.thicknessPx <= 1.3 * top), closed = new Uint8Array(w * h);
  for (const o of wallBreaks(pieces, solid, w, mpp)) { if (glazed(o, drawn, w, h)) paint(solid, w, h, o); paint(closed, w, h, { ...o, t: Math.max(2, o.t) }); }
  const data = new Uint8ClampedArray(w * h * 4).fill(255); for (let i = 0; i < solid.length; i++) if (solid[i]) data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = 0;
  return { image: { width: w, height: h, data }, closed, params, notes: [`${border ? 'The sheet border and title block, and thin lines' : 'Thin lines'} such as dimensions, stairs and floor patterns were left out, so a wall drawn as one thin line is missing too.`] };
}

// The ends of a thick wall also read as short walls across it. Those lie inside the thick wall, or stick out of it by less than half its thickness.
export function crossStubs(walls) {
  const axis = (s) => (s.a[1] === s.b[1] ? 0 : s.a[0] === s.b[0] ? 1 : -1), len = (s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  return walls.filter((s) => { const i = axis(s); return i >= 0 && walls.some((o) => o !== s && axis(o) === 1 - i && len(o) > len(s) && len(s) <= 2 * o.thicknessPx && s.a[1 - i] > o.a[1 - i] - o.thicknessPx && s.a[1 - i] < o.b[1 - i] + o.thicknessPx && Math.max(s.a[i], o.a[i] - o.thicknessPx / 2) < Math.min(s.b[i], o.a[i] + o.thicknessPx / 2) && Math.max(o.a[i] - s.a[i], s.b[i] - o.a[i]) <= 1.5 * o.thicknessPx); });
}

// Walls that run along no room: the sides of outdoor steps, a neighbour's wall at the edge of the sheet.
export function looseWalls(walls, rooms, w, h, mpp) {
  const m = new Uint8Array(w * h); for (const r of rooms) fillPolygon(m, w, h, r.polygon);
  const near = dilate(m, w, h, Math.round(1.2 / mpp));
  return walls.filter((s) => { const n = Math.max(1, Math.round(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / 4)); let on = 0; for (let k = 0; k <= n; k++) { const x = Math.floor(s.a[0] + ((s.b[0] - s.a[0]) * k) / n), y = Math.floor(s.a[1] + ((s.b[1] - s.a[1]) * k) / n); if (x >= 0 && y >= 0 && x < w && y < h && near[y * w + x]) on++; } return on < 0.4 * (n + 1); });
}
