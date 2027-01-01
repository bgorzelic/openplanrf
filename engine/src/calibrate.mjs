// Calibration and validation engine for indoor RSSI prediction. Pure functions, no DOM, runs in the browser and in node.
// Model: RSSI = Tx + antenna gain - (FSPL at 1 m + 10 n log10(d) + sum(wall losses)) + per-band offset.
export const FSPL1 = { '2.4': 40.2, '5': 47.3, '6': 48.2 }; // dB at 1 m, band-centre frequencies
export const MATERIALS = ['drywall', 'block', 'glass', 'door', 'metal'];
export const DEFAULTS = {
  n: { '2.4': 3, '5': 3, '6': 3 },
  wall: { drywall: 3, block: 9, glass: 2, door: 3, metal: 12 },
  offset: { '2.4': 0, '5': 0, '6': 0 },
  wallScale: 1, // multiplies o.wallDb, wall loss the caller already modelled (the explorer owns its geometry)
};
const BOUNDS = { n: [1.8, 5], wall: [0, 18], offset: [-12, 12], wallScale: [0.2, 3] };

export function predict(o, p) {
  const d = Math.max(1, o.dist_m);
  const wl = Object.entries(o.walls || {}).reduce((s, [m, c]) => s + c * (p.wall[m] ?? 0), 0);
  return o.tx + (o.gain ?? 0) - (FSPL1[o.band] + 10 * p.n[o.band] * Math.log10(d) + wl + (o.wallDb ?? 0) * (p.wallScale ?? 1) + (o.fixedDb ?? 0)) + (p.offset?.[o.band] ?? 0);
}

export function metrics(pred, meas) {
  const n = pred.length; if (!n) return { n: 0 };
  const e = pred.map((v, i) => v - meas[i]);
  const rmse = Math.sqrt(e.reduce((s, x) => s + x * x, 0) / n), mae = e.reduce((s, x) => s + Math.abs(x), 0) / n;
  const bias = e.reduce((s, x) => s + x, 0) / n, w5 = e.filter((x) => Math.abs(x) <= 5).length / n;
  const sorted = e.map(Math.abs).sort((a, b) => a - b);
  return { n, rmse, mae, bias, within5: w5, p90: sorted[Math.min(n - 1, Math.floor(0.9 * n))] };
}

export function evaluate(obs, p) { return metrics(obs.map((o) => predict(o, p)), obs.map((o) => o.rssi)); }
const clone = (p) => JSON.parse(JSON.stringify(p));

// Least squares inside BOUNDS. Every fitted value enters predict() linearly, so the best fit is one exact solve, not a search. Only fits parameters the data can
// constrain; where readings cannot tell two of them apart (all at one distance, say), the answer nearest to `init` is taken. Deterministic.
export function fit(obs, init = DEFAULTS, { freeOffsets = false } = {}) {
  const p = clone(init), bands = [...new Set(obs.map((o) => o.band))];
  const mats = MATERIALS.filter((m) => obs.some((o) => (o.walls?.[m] ?? 0) > 0));
  const scaled = obs.some((o) => (o.wallDb ?? 0) > 0);
  const slots = [...bands.map((b) => ['n', b, BOUNDS.n]), ...mats.map((m) => ['wall', m, BOUNDS.wall]), ...(scaled ? [['wallScale', null, BOUNDS.wallScale]] : []), ...(freeOffsets ? bands.map((b) => ['offset', b, BOUNDS.offset]) : [])];
  if (!slots.length) return p;
  const slope = (o, grp, key) => (grp === 'n' ? (o.band === key ? -10 * Math.log10(Math.max(1, o.dist_m)) : 0) : grp === 'wall' ? -(o.walls?.[key] ?? 0) : grp === 'wallScale' ? -(o.wallDb ?? 0) : o.band === key ? 1 : 0);
  // Solve for the change from init, each value measured in widths of its own range, so that "nearest to init" weighs them alike.
  const at = slots.map(([grp, key]) => (key == null ? p[grp] ?? 1 : p[grp]?.[key] ?? 0)), width = slots.map(([, , [lo, hi]]) => hi - lo), k = slots.length;
  const A = slots.map(() => new Array(k).fill(0)), y = new Array(k).fill(0);
  for (const o of obs) { const r = o.rssi - predict(o, p), x = slots.map(([grp, key], i) => slope(o, grp, key) * width[i]); for (let i = 0; i < k; i++) { y[i] += x[i] * r; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; } }
  for (let i = 0; i < k; i++) A[i][i] += 1e-7 * obs.length; // what picks the nearest answer; far too small to move a value the readings do constrain
  const x = solveInBox(A, y, slots.map(([, , [lo]], i) => (lo - at[i]) / width[i]), slots.map(([, , [, hi]], i) => (hi - at[i]) / width[i]));
  slots.forEach(([grp, key, [lo, hi]], i) => { const v = Math.min(hi, Math.max(lo, at[i] + x[i] * width[i])); if (key == null) p[grp] = v; else (p[grp] ??= {})[key] = v; });
  return p;
}
// Smallest x'Ax/2 - y'x with lo <= x <= hi, A positive definite: an active-set method. Each round solves for the free values; one that would leave its range is
// stopped at the edge, and one held at an edge is let go when that lowers the error.
function solveInBox(A, y, lo, hi) {
  const k = y.length, x = lo.map((l, i) => Math.min(hi[i], Math.max(l, 0))), held = new Array(k).fill(false), tol = 1e-9 * Math.max(1, ...y.map(Math.abs));
  for (let round = 0; round < 50 * k; round++) {
    const free = held.flatMap((h, i) => (h ? [] : [i])), z = solve(free.map((i) => free.map((j) => A[i][j])), free.map((i) => y[i] - held.reduce((s, h, j) => (h ? s + A[i][j] * x[j] : s), 0)));
    let step = 1, stop = -1, edge = 0;
    free.forEach((i, n) => { const d = z[n] - x[i], to = z[n] < lo[i] ? lo[i] : z[n] > hi[i] ? hi[i] : null; if (to != null && (to - x[i]) / d < step) { step = Math.max(0, (to - x[i]) / d); stop = i; edge = to; } });
    free.forEach((i, n) => { x[i] += step * (z[n] - x[i]); });
    if (stop >= 0) { x[stop] = edge; held[stop] = true; continue; }
    let worst = tol, go = -1; // the gradient at an edge has to push outward
    for (let i = 0; i < k; i++) if (held[i]) { const g = y[i] - A[i].reduce((s, a, j) => s + a * x[j], 0), inward = x[i] <= lo[i] ? g : -g; if (inward > worst) { worst = inward; go = i; } }
    if (go < 0) break; held[go] = false;
  }
  return x;
}
function solve(M, b) { // Gaussian elimination, largest pivot first
  const n = b.length, m = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let q = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[q][c])) q = r; [m[c], m[q]] = [m[q], m[c]]; for (let r = c + 1; r < n; r++) { const f = m[r][c] / m[c][c]; for (let j = c; j <= n; j++) m[r][j] -= f * m[c][j]; } }
  for (let i = n - 1; i >= 0; i--) { for (let j = i + 1; j < n; j++) m[i][n] -= m[i][j] * m[j][n]; m[i][n] /= m[i][i]; } return m.map((r) => r[n]);
}

// Spatial cross-validation: observations carry a block id (a floor-plan cell), whole blocks are held out, so nearby points never leak.
export function crossValidate(obs, k = 5, opts = {}) {
  const blocks = [...new Set(obs.map((o) => o.block))].sort(); const folds = blocks.map((_, i) => i % k);
  const byBlock = Object.fromEntries(blocks.map((b, i) => [b, folds[i]]));
  const pred = [], meas = [], base = [];
  for (let f = 0; f < Math.min(k, blocks.length); f++) {
    const train = obs.filter((o) => byBlock[o.block] !== f), test = obs.filter((o) => byBlock[o.block] === f);
    if (!train.length || !test.length) continue;
    const p = fit(train, opts.init || DEFAULTS, opts);
    test.forEach((o) => { pred.push(predict(o, p)); meas.push(o.rssi); base.push(predict(o, opts.init || DEFAULTS)); });
  }
  return { calibrated: metrics(pred, meas), uncalibrated: metrics(base, meas) };
}

// Survey CSV: header row, columns x_m,y_m,floor,band,rssi,block (extra columns ignored). Lines starting with # are comments.
export function parseSurveyCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')); const head = lines.shift().split(',').map((s) => s.trim());
  const need = ['band', 'rssi']; for (const k of need) if (!head.includes(k)) throw new Error(`survey CSV needs a "${k}" column`);
  return lines.map((l, i) => { const c = l.split(',').map((s) => s.trim()); const o = Object.fromEntries(head.map((h, j) => [h, c[j]]));
    const rssi = Number(o.rssi); if (!Number.isFinite(rssi) || rssi > 0 || rssi < -110) throw new Error(`row ${i + 2}: rssi "${o.rssi}" is not a plausible dBm value`);
    if (!FSPL1[o.band]) throw new Error(`row ${i + 2}: band "${o.band}" must be 2.4, 5 or 6`);
    return { ...o, rssi, band: o.band, x_m: Number(o.x_m), y_m: Number(o.y_m), floor: Number(o.floor || 1), block: o.block || `${Math.floor(Number(o.x_m) / 10)}_${Math.floor(Number(o.y_m) / 10)}` }; });
}
