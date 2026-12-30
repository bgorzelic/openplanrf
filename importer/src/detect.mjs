// Wall and room detection on raster floor plans. Pure functions, no DOM: images are {width, height, data: Uint8ClampedArray RGBA}.
// Masks are Uint8Array(width*height) with 1 = set. Coordinates are image pixels; pixel (x, y) covers [x, x+1] x [y, y+1].

// Defaults were tuned on scanned school plans at 100 dpi (make_masks.py: gray < 175, components whose longest side is >= 50 px).
// Pixel lengths scale with render resolution, so callers pass dpi and get scaled defaults.
export function defaultParams(dpi = 100) {
  const f = dpi / 100;
  return {
    inkMode: 'auto', // 'fixed' (gray < threshold), 'adaptive' (contrast with the surroundings) or 'auto' (see inkMask)
    threshold: 175, // fixed mode: gray < threshold is ink
    contrast: 15, // adaptive mode: gray levels a pixel must differ from its local mean to be ink
    minComponentPx: Math.round(50 * f), // drop components whose longest bbox side is shorter (text, hatching, symbols)
    minWallLenPx: Math.round(30 * f), // shortest horizontal/vertical run kept as a vector wall
    closeRadiusPx: 0, // optional morphological close before vectorising
    mergeTolPx: Math.max(2, Math.round(2 * f)), // centre-line tolerance when merging collinear or adjacent runs
    gapTolPx: Math.max(3, Math.round(3 * f)), // largest gap bridged when merging collinear runs (well below a door)
    residualMinPx: Math.round(8 * f), // diagonal leftovers shorter than this are dropped
    vectorizeDiagonals: true, // skeletonise the non-orthogonal leftovers into segments at any angle
    simplifyPx: +(1.5 * (dpi / 150)).toFixed(2), // Douglas-Peucker tolerance for skeleton paths
    snapDeg: 3, // segments within this many degrees of 0/90 are snapped to it
    pairMaxPx: Math.round(6 * f), // parallel strokes closer than this (edge to edge) are one double-line wall
    maxWallPx: Math.round(10 * f), // merges never produce a wall thicker than this (stops stair treads fusing into blobs)
    doorGapM: 1.2, // openings narrower than this are closed for room detection (scaled plans)
    doorGapPx: Math.round(16 * f), // fallback when the plan is unscaled
    minRoomAreaM2: 4,
    minRoomAreaPx: Math.round(1500 * f * f),
  };
}

const grayAt = (data, p) => {
  const a = data[p + 3] / 255; // composite over white
  return ((299 * data[p] + 587 * data[p + 1] + 114 * data[p + 2]) / 1000) * a + 255 * (1 - a);
};

export function grayMask(img, threshold = 175) {
  const { width: w, height: h, data } = img, out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) out[i] = grayAt(data, p) < threshold ? 1 : 0;
  return out;
}

function toGray(img) {
  const { width: w, height: h, data } = img, out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = Math.round(grayAt(data, p));
  return out;
}

// Page tone: the median gray. Ink covers well under half of a plan, so this is the paper, light or dark.
export function pageGray(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  let v = 0;
  for (let n = hist[0]; n * 2 < gray.length; n += hist[++v]);
  return v;
}

// Adaptive ink: a pixel is ink when it differs from the mean of its neighbourhood by more than `contrast` gray levels, darker than
// it on a light page and lighter on a dark one. The method (local mean over a window of 3% of the longer side, 15 levels, flipped for
// dark pages) is adapted from deconflict, apps/web/src/lib/canvas/wall-detect.ts at 8d5dd0a, Copyright (c) 2026 Sean Reid, MIT
// (licence text in NOTICE). Rewritten here with sliding column sums, so it needs one row of extra memory, not a full integral image.
export function adaptiveMask(gray, w, h, { contrast = 15, dark = false, radius = Math.max(8, Math.round(Math.max(w, h) * 0.03)) } = {}) {
  const out = new Uint8Array(w * h), col = new Float64Array(w), sign = dark ? -1 : 1;
  for (let y = 0; y < Math.min(radius, h); y++) for (let x = 0; x < w; x++) col[x] += gray[y * w + x];
  for (let y = 0; y < h; y++) {
    const add = y + radius, sub = y - radius - 1;
    if (add < h) for (let x = 0, o = add * w; x < w; x++) col[x] += gray[o + x];
    if (sub >= 0) for (let x = 0, o = sub * w; x < w; x++) col[x] -= gray[o + x];
    const rows = Math.min(h - 1, add) - Math.max(0, y - radius) + 1;
    let sum = 0;
    for (let x = 0; x < Math.min(radius, w); x++) sum += col[x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) sum += col[x + radius];
      if (x - radius - 1 >= 0) sum -= col[x - radius - 1];
      const cols = Math.min(w - 1, x + radius) - Math.max(0, x - radius) + 1;
      out[y * w + x] = sign * (sum / (rows * cols) - gray[y * w + x]) > contrast ? 1 : 0;
    }
  }
  return out;
}

// Ink mask by the chosen mode. 'auto' keeps the fixed cut, and so the result, for an ordinary plan. It goes adaptive only where the
// fixed cut cannot work: the page itself is darker than the cut, or the cut leaves nothing as long as a wall. Returns {mask, mode, dark}.
export function inkMask(img, { inkMode = 'auto', threshold = 175, contrast = 15, minComponentPx = 50 } = {}) {
  const { width: w, height: h } = img;
  const adaptive = (gray, page) => ({ mask: adaptiveMask(gray, w, h, { contrast, dark: page < 128 }), mode: 'adaptive', dark: page < 128 });
  if (inkMode !== 'fixed') {
    const gray = toGray(img), page = pageGray(gray);
    if (inkMode === 'adaptive' || page < threshold) return adaptive(gray, page);
    const mask = grayMask(img, threshold);
    if (filterComponents(mask, w, h, minComponentPx).includes(1)) return { mask, mode: 'fixed', dark: false };
    return adaptive(gray, page);
  }
  return { mask: grayMask(img, threshold), mode: 'fixed', dark: false };
}

// Connected components. Returns labels (0 = background, 1..count) and per-label stats (index label-1).
export function label(mask, w, h, conn8 = true) {
  const n = w * h, labels = new Int32Array(n), stack = new Int32Array(n), stats = [];
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i] || labels[i]) continue;
    count++;
    let sp = 0, minX = w, minY = h, maxX = -1, maxY = -1, area = 0, sumX = 0, sumY = 0;
    stack[sp++] = i; labels[i] = count;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p - x) / w;
      area++; sumX += x; sumY += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      const l = x > 0, r = x < w - 1, u = y > 0, d = y < h - 1;
      if (l && mask[p - 1] && !labels[p - 1]) { labels[p - 1] = count; stack[sp++] = p - 1; }
      if (r && mask[p + 1] && !labels[p + 1]) { labels[p + 1] = count; stack[sp++] = p + 1; }
      if (u && mask[p - w] && !labels[p - w]) { labels[p - w] = count; stack[sp++] = p - w; }
      if (d && mask[p + w] && !labels[p + w]) { labels[p + w] = count; stack[sp++] = p + w; }
      if (conn8) {
        if (l && u && mask[p - w - 1] && !labels[p - w - 1]) { labels[p - w - 1] = count; stack[sp++] = p - w - 1; }
        if (r && u && mask[p - w + 1] && !labels[p - w + 1]) { labels[p - w + 1] = count; stack[sp++] = p - w + 1; }
        if (l && d && mask[p + w - 1] && !labels[p + w - 1]) { labels[p + w - 1] = count; stack[sp++] = p + w - 1; }
        if (r && d && mask[p + w + 1] && !labels[p + w + 1]) { labels[p + w + 1] = count; stack[sp++] = p + w + 1; }
      }
    }
    stats.push({ minX, minY, maxX, maxY, area, sumX, sumY });
  }
  return { labels, count, stats };
}

// Keep components whose longest bounding-box side is at least minExtent px (and area >= minArea).
export function filterComponents(mask, w, h, minExtent, minArea = 0) {
  const { labels, stats } = label(mask, w, h, true), keep = new Uint8Array(stats.length + 1), out = new Uint8Array(w * h);
  stats.forEach((s, k) => { keep[k + 1] = Math.max(s.maxX - s.minX + 1, s.maxY - s.minY + 1) >= minExtent && s.area >= minArea ? 1 : 0; });
  for (let i = 0; i < out.length; i++) out[i] = keep[labels[i]];
  return out;
}

// Square-kernel dilation of radius r (Chebyshev distance <= r), separable, O(n).
export function dilate(mask, w, h, r) {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (mask[o + x]) last = x; if (x - last <= r) tmp[o + x] = 1; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (mask[o + x]) last = x; if (last - x <= r) tmp[o + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1; }
  }
  return out;
}
const invert = (m) => { const o = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) o[i] = m[i] ? 0 : 1; return o; };
export const erode = (mask, w, h, r) => (r <= 0 ? mask.slice() : invert(dilate(invert(mask), w, h, r)));
export const closeMask = (mask, w, h, r) => (r <= 0 ? mask.slice() : erode(dilate(mask, w, h, r), w, h, r));

// Pixels that belong to a horizontal (or vertical) run of at least minLen set pixels.
export function runMask(mask, w, h, minLen, horizontal) {
  const out = new Uint8Array(w * h), [outer, inner] = horizontal ? [h, w] : [w, h];
  for (let a = 0; a < outer; a++) {
    let start = -1;
    for (let b = 0; b <= inner; b++) {
      const i = horizontal ? a * w + b : b * w + a, on = b < inner && mask[i];
      if (on && start < 0) start = b;
      else if (!on && start >= 0) {
        if (b - start >= minLen) for (let k = start; k < b; k++) out[horizontal ? a * w + k : k * w + a] = 1;
        start = -1;
      }
    }
  }
  return out;
}

// Merge same-orientation bands: collinear pieces with a small gap, and parallel strokes that overlap side by side.
// A band is {o: 'h'|'v', c: centre-line coordinate, s0, s1: extent along the wall, t: thickness}.
export function mergeBands(bands, tol, gapTol) {
  let list = bands.map((b) => ({ ...b })), merged = true;
  while (merged) {
    merged = false;
    const maxT = list.reduce((m, b) => Math.max(m, b.t), 0);
    list.sort((p, q) => (p.o === q.o ? p.c - q.c : p.o < q.o ? -1 : 1));
    for (let i = 0; i < list.length && !merged; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const p = list[i], q = list[j];
        if (q.o !== p.o) break;
        const dc = q.c - p.c;
        if (dc > (p.t + maxT) / 2 + tol) break; // sorted by c: nothing further can touch p
        if (dc > (p.t + q.t) / 2 + tol) continue;
        const gap = Math.max(p.s0, q.s0) - Math.min(p.s1, q.s1), shorter = Math.min(p.s1 - p.s0, q.s1 - q.s0);
        const collinear = dc <= Math.max(p.t, q.t) / 2 + tol && gap <= gapTol;
        const sideBySide = -gap >= 0.5 * shorter;
        if (!collinear && !sideBySide) continue;
        const lo = Math.min(p.c - p.t / 2, q.c - q.t / 2), hi = Math.max(p.c + p.t / 2, q.c + q.t / 2);
        // Collinear joins keep the length-weighted centre and thickness; side-by-side joins take the union band.
        let c, t;
        if (sideBySide) { c = (lo + hi) / 2; t = hi - lo; }
        else { const lp = p.s1 - p.s0, lq = q.s1 - q.s0; c = (p.c * lp + q.c * lq) / (lp + lq); t = (p.t * lp + q.t * lq) / (lp + lq); }
        list[i] = { o: p.o, c, t, s0: Math.min(p.s0, q.s0), s1: Math.max(p.s1, q.s1) };
        list.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return list;
}

const r1 = (v) => Math.round(v * 10) / 10;
export function bandToWall(b) {
  return b.o === 'h'
    ? { a: [r1(b.s0), r1(b.c)], b: [r1(b.s1), r1(b.c)], thicknessPx: r1(b.t) }
    : { a: [r1(b.c), r1(b.s0)], b: [r1(b.c), r1(b.s1)], thicknessPx: r1(b.t) };
}

// Horizontal and vertical wall segments from a wall mask. Returns {walls, hv: mask of pixels explained by them}.
export function extractSegments(mask, w, h, { minWallLenPx = 30, mergeTolPx = 2, gapTolPx = 3 } = {}) {
  const bands = [], hv = new Uint8Array(w * h);
  for (const horizontal of [true, false]) {
    const runs = runMask(mask, w, h, minWallLenPx, horizontal), { stats } = label(runs, w, h, true);
    for (let i = 0; i < hv.length; i++) if (runs[i]) hv[i] = 1;
    for (const s of stats) {
      if (horizontal) { const s0 = s.minX, s1 = s.maxX + 1; bands.push({ o: 'h', c: s.sumY / s.area + 0.5, s0, s1, t: Math.max(1, s.area / (s1 - s0)) }); }
      else { const s0 = s.minY, s1 = s.maxY + 1; bands.push({ o: 'v', c: s.sumX / s.area + 0.5, s0, s1, t: Math.max(1, s.area / (s1 - s0)) }); }
    }
  }
  const walls = mergeBands(bands, mergeTolPx, gapTolPx).filter((b) => b.s1 - b.s0 >= minWallLenPx).map(bandToWall);
  return { walls, hv };
}

// ---------- Any-angle vectorisation (skeleton) ----------

const NB = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]]; // 4-neighbours first
const at = (m, w, h, x, y) => (x >= 0 && y >= 0 && x < w && y < h ? m[y * w + x] : 0);

// Zhang-Suen thinning, then removal of staircase pixels whose neighbours stay 8-connected without them.
export function thin(mask, w, h) {
  const m = Uint8Array.from(mask);
  let pts = [];
  for (let i = 0; i < m.length; i++) if (m[i]) pts.push(i);
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      const del = [];
      for (const p of pts) {
        if (!m[p]) continue;
        const x = p % w, y = (p - x) / w;
        const P2 = at(m, w, h, x, y - 1), P3 = at(m, w, h, x + 1, y - 1), P4 = at(m, w, h, x + 1, y), P5 = at(m, w, h, x + 1, y + 1);
        const P6 = at(m, w, h, x, y + 1), P7 = at(m, w, h, x - 1, y + 1), P8 = at(m, w, h, x - 1, y), P9 = at(m, w, h, x - 1, y - 1);
        const B = P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9;
        if (B < 2 || B > 6) continue;
        const ring = [P2, P3, P4, P5, P6, P7, P8, P9, P2];
        let A = 0;
        for (let k = 0; k < 8; k++) if (!ring[k] && ring[k + 1]) A++;
        if (A !== 1) continue;
        if (step === 0 ? P2 * P4 * P6 === 0 && P4 * P6 * P8 === 0 : P2 * P4 * P8 === 0 && P2 * P6 * P8 === 0) del.push(p);
      }
      for (const p of del) m[p] = 0;
      if (del.length) changed = true;
    }
    pts = pts.filter((p) => m[p]);
  }
  for (const p of pts) {
    const x = p % w, y = (p - x) / w, on = NB.filter(([dx, dy]) => at(m, w, h, x + dx, y + dy));
    if (on.length < 2) continue;
    // Count 8-connected groups among the set neighbours.
    const parent = on.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) if (Math.max(Math.abs(on[i][0] - on[j][0]), Math.abs(on[i][1] - on[j][1])) <= 1) parent[find(i)] = find(j);
    if (new Set(on.map((_, i) => find(i))).size === 1) m[p] = 0;
  }
  return m;
}

// Chamfer (3-4) distance to the nearest background pixel, in px.
export function distanceTransform(mask, w, h) {
  const d = new Float32Array(w * h), INF = 1e9;
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const relax = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!d[i]) continue;
    if (x === 0 || y === 0) d[i] = Math.min(d[i], 3);
    if (x > 0) relax(i, i - 1, 3); if (y > 0) { relax(i, i - w, 3); if (x > 0) relax(i, i - w - 1, 4); if (x < w - 1) relax(i, i - w + 1, 4); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; if (!d[i]) continue;
    if (x === w - 1 || y === h - 1) d[i] = Math.min(d[i], 3);
    if (x < w - 1) relax(i, i + 1, 3); if (y < h - 1) { relax(i, i + w, 3); if (x < w - 1) relax(i, i + w + 1, 4); if (x > 0) relax(i, i + w - 1, 4); }
  }
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

// Split a skeleton into pixel paths between endpoints and junctions; closed loops come back with closed = true.
export function traceSkeleton(sk, w, h) {
  const deg = new Uint8Array(w * h), list = [];
  for (let i = 0; i < sk.length; i++) if (sk[i]) {
    list.push(i);
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of NB) deg[i] += at(sk, w, h, x + dx, y + dy);
  }
  const node = (p) => deg[p] !== 2, seen = new Uint8Array(w * h), paths = [];
  const nbrs = (p) => { const x = p % w, y = (p - x) / w, out = []; for (const [dx, dy] of NB) if (at(sk, w, h, x + dx, y + dy)) out.push((y + dy) * w + x + dx); return out; };
  const walk = (start, first) => {
    const path = [start, first];
    let prev = start, cur = first;
    while (!node(cur)) {
      seen[cur] = 1;
      const next = nbrs(cur).find((n) => n !== prev && (node(n) ? n !== start || path.length > 2 : !seen[n]));
      if (next === undefined) break;
      path.push(next); prev = cur; cur = next;
    }
    return path;
  };
  const pairs = new Set();
  for (const p of list) if (node(p) && deg[p] > 0) for (const q of nbrs(p)) {
    if (node(q)) { const k = p < q ? `${p},${q}` : `${q},${p}`; if (!pairs.has(k)) { pairs.add(k); paths.push({ px: [p, q], closed: false }); } continue; }
    if (!seen[q]) paths.push({ px: walk(p, q), closed: false });
  }
  for (const p of list) if (!node(p) && !seen[p]) { // loops with no junction
    const px = [p]; seen[p] = 1;
    let cur = p;
    for (;;) { const n = nbrs(cur).find((q) => !seen[q]); if (n === undefined) break; seen[n] = 1; px.push(n); cur = n; }
    paths.push({ px, closed: true });
  }
  return paths.map(({ px, closed }) => ({ closed, pts: px.map((i) => [(i % w) + 0.5, Math.floor(i / w) + 0.5]) }));
}

// Douglas-Peucker returning kept indices of an open polyline.
function dpIdx(pts, eps, i0 = 0, i1 = pts.length - 1, out = [i0]) {
  const [ax, ay] = pts[i0], [bx, by] = pts[i1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
  let best = -1, k = -1;
  for (let i = i0 + 1; i < i1; i++) {
    const d = L ? Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
    if (d > best) { best = d; k = i; }
  }
  if (k > 0 && best > eps) { dpIdx(pts, eps, i0, k, out); dpIdx(pts, eps, k, i1, out); } else out.push(i1);
  return out;
}

const segAngle = (s) => ((Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180) / Math.PI + 180) % 180;
const segLen = (s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
export { segAngle, segLen };

// Snap a segment to horizontal or vertical when it is within tolDeg of it (about its midpoint).
export function snapOrthogonal(s, tolDeg) {
  const t = segAngle(s), mx = (s.a[0] + s.b[0]) / 2, my = (s.a[1] + s.b[1]) / 2;
  if (Math.min(t, 180 - t) <= tolDeg) return { ...s, a: [Math.min(s.a[0], s.b[0]), my], b: [Math.max(s.a[0], s.b[0]), my] };
  if (Math.abs(t - 90) <= tolDeg) return { ...s, a: [mx, Math.min(s.a[1], s.b[1])], b: [mx, Math.max(s.a[1], s.b[1])] };
  return s;
}

// Merge segments at any angle that are collinear and overlap or nearly touch. The angle gate is loose (short skeleton pieces jitter
// by several degrees); the real test is that both end points of the shorter piece lie within thickness/2 + tol of the longer one.
// With pairMaxPx > 0, parallel strokes whose facing edges are at most pairMaxPx apart and that overlap by half the shorter one
// are paired into one wall (double-line walls): the result spans both strokes and its thickness covers both.
export function mergeCollinear(segs, { angTol = 8, tol = 2, gapTol = 3, pairMaxPx = 0, maxThickPx = Infinity } = {}) {
  const list = segs.map((s) => ({ ...s, a: s.a.slice(), b: s.b.slice() }));
  const reach = (s) => s.thicknessPx / 2 + tol + Math.max(gapTol, pairMaxPx);
  const box = (s) => { const r = reach(s); return [Math.min(s.a[0], s.b[0]) - r, Math.min(s.a[1], s.b[1]) - r, Math.max(s.a[0], s.b[0]) + r, Math.max(s.a[1], s.b[1]) + r]; };
  const boxes = list.map(box), angs = list.map(segAngle);
  // Returns the merged segment or null.
  const tryMerge = (p, q) => {
    const [L, Lq] = [segLen(p), segLen(q)], base = L >= Lq ? p : q, other = base === p ? q : p, Lb = Math.max(L, Lq);
    if (Lb < 1e-6) return null;
    const ux = (base.b[0] - base.a[0]) / Lb, uy = (base.b[1] - base.a[1]) / Lb;
    const proj = (pt) => (pt[0] - base.a[0]) * ux + (pt[1] - base.a[1]) * uy, off = (pt) => -(pt[0] - base.a[0]) * uy + (pt[1] - base.a[1]) * ux;
    const lim = Math.max(p.thicknessPx, q.thicknessPx) / 2 + tol, oa = off(other.a), ob = off(other.b), oo = (oa + ob) / 2;
    const s0 = Math.min(proj(other.a), proj(other.b)), s1 = Math.max(proj(other.a), proj(other.b));
    const place = (lo, hi, c, t) => (t > maxThickPx ? null : { ...base, a: [base.a[0] + ux * lo - uy * c, base.a[1] + uy * lo + ux * c], b: [base.a[0] + ux * hi - uy * c, base.a[1] + uy * hi + ux * c], thicknessPx: t });
    const blo = Math.min(-base.thicknessPx / 2, oo - other.thicknessPx / 2), bhi = Math.max(base.thicknessPx / 2, oo + other.thicknessPx / 2);
    if (Math.abs(oa) > lim || Math.abs(ob) > lim) {
      // Side-by-side pairing of double-line walls.
      const overlap = Math.min(s1, Lb) - Math.max(s0, 0), edgeGap = Math.abs(oo) - (base.thicknessPx + other.thicknessPx) / 2;
      if (!(pairMaxPx > 0 && edgeGap <= pairMaxPx && Math.abs(oa - ob) <= tol + 1 && overlap >= 0.5 * Math.min(L, Lq))) return null;
      return place(Math.min(0, s0), Math.max(Lb, s1), (blo + bhi) / 2, bhi - blo);
    }
    if (Math.max(s0, 0) - Math.min(s1, Lb) > gapTol) return null;
    // Collinear join: union of the two bands when it stays close to the thicker one (a solid band plus outlined windows);
    // otherwise the length-weighted centre and thickness.
    const union = bhi - blo <= Math.max(base.thicknessPx, other.thicknessPx) + tol;
    return union ? place(Math.min(0, s0), Math.max(Lb, s1), (blo + bhi) / 2, bhi - blo)
      : place(Math.min(0, s0), Math.max(Lb, s1), oo * (segLen(other) / (L + Lq)), (p.thicknessPx * L + q.thicknessPx * Lq) / (L + Lq));
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue;
        const bi = boxes[i], bj = boxes[j];
        if (bi[0] > bj[2] || bj[0] > bi[2] || bi[1] > bj[3] || bj[1] > bi[3]) continue;
        const da = Math.abs(angs[i] - angs[j]);
        if (Math.min(da, 180 - da) > angTol) continue;
        const m = tryMerge(list[i], list[j]);
        if (!m) continue;
        list[i] = m; boxes[i] = box(m); angs[i] = segAngle(m);
        list.splice(j, 1); boxes.splice(j, 1); angs.splice(j, 1);
        if (j < i) i--;
        j = -1; changed = true; // re-scan everything against the grown segment
      }
    }
  }
  return list;
}

// Skeleton vectoriser: segments at any angle with thickness from the distance transform.
export function vectorizeMask(mask, w, h, { simplifyPx = 1.5, snapDeg = 3, minLenPx = 30, mergeTolPx = 2, gapTolPx = 3, pairMaxPx = 0, maxThickPx = Infinity } = {}) {
  const dt = distanceTransform(mask, w, h), sk = thin(mask, w, h), segs = [];
  for (const path of traceSkeleton(sk, w, h)) {
    let pts = path.pts;
    if (pts.length < 2) continue;
    if (path.closed) pts = pts.concat([pts[0]]);
    const idx = dpIdx(pts, simplifyPx);
    for (let k = 0; k + 1 < idx.length; k++) {
      const i0 = idx[k], i1 = idx[k + 1], ds = [];
      for (let i = i0; i <= i1; i++) ds.push(dt[Math.floor(pts[i][1]) * w + Math.floor(pts[i][0])]);
      ds.sort((x, y) => x - y);
      const t = Math.max(1, 2 * ds[ds.length >> 1] - 0.5);
      let a = pts[i0].slice(), b = pts[i1].slice();
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1) continue;
      // Thinning shortens strokes by about half their thickness at path ends: extend open path ends back.
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      if (!path.closed && k === 0) a = [a[0] - (ux * t) / 2, a[1] - (uy * t) / 2];
      if (!path.closed && k + 2 === idx.length) b = [b[0] + (ux * t) / 2, b[1] + (uy * t) / 2];
      segs.push(snapOrthogonal({ a, b, thicknessPx: t }, snapDeg));
    }
  }
  return mergeCollinear(segs, { tol: mergeTolPx, gapTol: gapTolPx, pairMaxPx, maxThickPx }).filter((s) => segLen(s) >= minLenPx);
}

const roundWall = (s) => ({ a: s.a.map((v) => Math.round(v * 10) / 10), b: s.b.map((v) => Math.round(v * 10) / 10), thicknessPx: Math.round(s.thicknessPx * 10) / 10 });

// Full wall pipeline: ink mask, drop small components, optional close, vectorise orthogonal runs (fast path),
// then skeletonise what is left into segments at any angle; pixels no segment explains stay raster.
export function detectWalls(img, params = {}) {
  const p = { ...defaultParams(100), ...params }, { width: w, height: h } = img;
  const ink = inkMask(img, p);
  let mask = filterComponents(ink.mask, w, h, p.minComponentPx);
  if (p.closeRadiusPx > 0) mask = closeMask(mask, w, h, p.closeRadiusPx);
  let walls, residual0;
  if (p.orthoFastPath === false) { walls = []; residual0 = mask; }
  else {
    const ex = extractSegments(mask, w, h, p);
    walls = ex.walls;
    const covered = dilate(ex.hv, w, h, 1), left = new Uint8Array(w * h);
    for (let i = 0; i < left.length; i++) left[i] = mask[i] && !covered[i] ? 1 : 0;
    residual0 = filterComponents(left, w, h, p.residualMinPx);
  }
  let residual = residual0, diagonal = 0;
  if (p.vectorizeDiagonals) {
    const diag = vectorizeMask(residual0, w, h, { simplifyPx: p.simplifyPx, snapDeg: p.snapDeg, minLenPx: p.minWallLenPx, mergeTolPx: p.mergeTolPx, gapTolPx: p.gapTolPx, pairMaxPx: p.pairMaxPx, maxThickPx: p.maxWallPx });
    const all = mergeCollinear([...walls, ...diag], { tol: p.mergeTolPx, gapTol: p.gapTolPx, pairMaxPx: p.pairMaxPx, maxThickPx: p.maxWallPx });
    walls = all.map(roundWall);
    diagonal = walls.filter((s) => { const t = segAngle(s); return Math.min(t, 180 - t) > 0.01 && Math.abs(t - 90) > 0.01; }).length;
    const cov = new Uint8Array(w * h), left = new Uint8Array(w * h);
    for (const s of all) rasterizeSegment(cov, w, h, s.a, s.b, s.thicknessPx + 3);
    for (let i = 0; i < left.length; i++) left[i] = residual0[i] && !cov[i] ? 1 : 0;
    residual = filterComponents(left, w, h, p.residualMinPx);
  }
  let maskPx = 0, residualPx = 0, nonOrthoPx = 0;
  for (let i = 0; i < mask.length; i++) { maskPx += mask[i]; residualPx += residual[i]; nonOrthoPx += residual0[i]; }
  return { mask, walls, residual, stats: { maskPx, residualPx, nonOrthoPx, walls: walls.length, diagonal, ink: ink.mode, darkPage: ink.dark } };
}

// ---------- Rooms ----------

// Draw a wall (centre line a-b, thickness t) into a mask: every pixel whose centre is within t/2 of the segment.
export function rasterizeSegment(mask, w, h, a, b, t) {
  const hw = Math.max(t / 2, 0.75), x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - hw)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + hw));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - hw)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + hw));
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5, py = y + 0.5, u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L2));
    const ex = a[0] + u * dx - px, ey = a[1] + u * dy - py;
    if (ex * ex + ey * ey <= hw * hw) mask[y * w + x] = 1;
  }
}

// Barrier mask for room detection: vector walls plus the raster wall layer.
export function barrierMask(walls, raster, w, h) {
  const m = raster ? Uint8Array.from(raster) : new Uint8Array(w * h);
  for (const wall of walls) rasterizeSegment(m, w, h, wall.a, wall.b, wall.thicknessPx);
  return m;
}

// Outer boundary of label `id` by crack following on the pixel-corner lattice, starting at its first pixel in raster order.
export function traceOuter(labels, w, h, id, sx, sy) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === id;
  let x = sx, y = sy, dx = 1, dy = 0, guard = 4 * w * h + 8;
  const pts = [[x, y]];
  do {
    x += dx; y += dy;
    const lx = dy, ly = -dx; // left of heading, y down
    let nx, ny;
    if (inside(Math.floor(x + 0.5 * dx + 0.5 * lx), Math.floor(y + 0.5 * dy + 0.5 * ly))) { nx = lx; ny = ly; }
    else if (inside(Math.floor(x + 0.5 * dx - 0.5 * lx), Math.floor(y + 0.5 * dy - 0.5 * ly))) { nx = dx; ny = dy; }
    else { nx = -lx; ny = -ly; }
    if (nx !== dx || ny !== dy) pts.push([x, y]);
    dx = nx; dy = ny;
  } while (!(x === sx && y === sy && dx === 1 && dy === 0) && --guard > 0);
  const last = pts[pts.length - 1];
  if (pts.length > 1 && last[0] === sx && last[1] === sy) pts.pop();
  return pts;
}

function dpOpen(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
  let best = -1, k = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = L ? Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
    if (d > best) { best = d; k = i; }
  }
  if (best <= eps) return [pts[0], pts[pts.length - 1]];
  const left = dpOpen(pts.slice(0, k + 1), eps), right = dpOpen(pts.slice(k), eps);
  return left.slice(0, -1).concat(right);
}
// Douglas-Peucker for a closed ring (no repeated closing point).
export function simplifyClosed(pts, eps = 1.5) {
  if (pts.length <= 4) return pts.slice();
  let k = 0, best = -1;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > best) { best = d; k = i; } }
  const a = dpOpen(pts.slice(0, k + 1), eps), b = dpOpen(pts.slice(k).concat([pts[0]]), eps);
  const ring = a.slice(0, -1).concat(b.slice(0, -1));
  return ring.length >= 3 ? ring : pts.slice();
}

export function polygonArea(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(s) / 2;
}
export function polygonBBox(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Scanline fill of a polygon at pixel centres (even-odd).
export function fillPolygon(mask, w, h, poly) {
  const [, by0, , by1] = polygonBBox(poly);
  for (let y = Math.max(0, Math.floor(by0)); y <= Math.min(h - 1, Math.ceil(by1)); y++) {
    const yc = y + 0.5, xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > yc !== yj > yc) xs.push(xi + ((yc - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) mask[y * w + x] = 1;
  }
}

// Label enclosed free space. Openings narrower than gapPx are closed by dilating the barrier by gapPx/2; each region is then
// grown back up to the barrier (competing with its neighbours and with the exterior), so areas are not shrunk by the closing.
export function labelRooms(barrier, w, h, gapPx) {
  const r = Math.max(0, Math.ceil(gapPx / 2)), closed = dilate(barrier, w, h, r), free = invert(closed);
  const { labels, count, stats } = label(free, w, h, false);
  const exterior = new Uint8Array(count + 1);
  stats.forEach((s, k) => { if (s.minX === 0 || s.minY === 0 || s.maxX === w - 1 || s.maxY === h - 1) exterior[k + 1] = 1; });
  let frontier = [];
  for (let i = 0; i < labels.length; i++) if (labels[i]) frontier.push(i);
  for (let step = 0; step < r && frontier.length; step++) {
    const next = [];
    for (const p of frontier) {
      const x = p % w, y = (p - x) / w, id = labels[p];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h) {
          const q = ny * w + nx;
          if (!labels[q] && !barrier[q]) { labels[q] = id; next.push(q); }
        }
      }
    }
    frontier = next;
  }
  // Recount after regrowth; the first pixel in raster order is the trace start.
  const area = new Float64Array(count + 1), first = new Int32Array(count + 1).fill(-1);
  for (let i = 0; i < labels.length; i++) { const id = labels[i]; if (id) { area[id]++; if (first[id] < 0) first[id] = i; } }
  return { labels, count, exterior, area, first };
}

function regionToRoom(L, w, h, id, eps) {
  const f = L.first[id], sx = f % w, sy = (f - sx) / w;
  const polygon = simplifyClosed(traceOuter(L.labels, w, h, id, sx, sy), eps);
  return { polygon, areaPx: L.area[id], bbox: polygonBBox(polygon) };
}

// Rooms: enclosed regions (not reaching the image border) of at least minAreaPx, largest first.
export function detectRooms(barrier, w, h, { gapPx = 16, minAreaPx = 1500, simplifyPx = 1.5 } = {}) {
  const L = labelRooms(barrier, w, h, gapPx), rooms = [];
  for (let id = 1; id <= L.count; id++) if (!L.exterior[id] && L.area[id] >= minAreaPx) rooms.push(regionToRoom(L, w, h, id, simplifyPx));
  return rooms.sort((p, q) => q.areaPx - p.areaPx);
}

// The enclosed region containing (x, y), ignoring the minimum area. Null on a wall or outside the building.
export function roomAtPoint(barrier, w, h, x, y, { gapPx = 16, simplifyPx = 1.5 } = {}) {
  const L = labelRooms(barrier, w, h, gapPx), ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= w || iy >= h) return null;
  const id = L.labels[iy * w + ix];
  if (!id || L.exterior[id]) return null;
  return regionToRoom(L, w, h, id, simplifyPx);
}

// Merge rooms: union of their polygons, closed across the wall between them (closeR px); area is the sum of the inputs.
export function mergeRoomPolygons(polys, areas, w, h, closeR = 10, simplifyPx = 1.5) {
  const m = new Uint8Array(w * h);
  for (const p of polys) fillPolygon(m, w, h, p);
  const closed = closeMask(m, w, h, closeR), { labels, stats } = label(closed, w, h, false);
  let best = 0;
  stats.forEach((s, k) => { if (!best || s.area > stats[best - 1].area) best = k + 1; });
  if (!best) return null;
  let f = -1;
  for (let i = 0; i < labels.length && f < 0; i++) if (labels[i] === best) f = i;
  const sx = f % w, sy = (f - sx) / w, polygon = simplifyClosed(traceOuter(labels, w, h, best, sx, sy), simplifyPx);
  return { polygon, areaPx: areas.reduce((s, a) => s + a, 0), bbox: polygonBBox(polygon), pieces: stats.length };
}
