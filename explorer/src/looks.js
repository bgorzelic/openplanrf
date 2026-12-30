// The two looks a predicted map can be drawn in, and the smooth field both are drawn from. Pure and DOM-free; heatmap.js paints with it.
// One reading in both: red is short of the requirement, orange and yellow are close to it, green has room to spare.
// light ("contour sheet", also every printed report): flat 5 dB steps with the dBm written on the lines, hatched where it is short.
// dark ("night"): a continuous scale that also gets brighter with signal, a dark line where the requirement is met and faint lines every 5 dB.
// Stops are dB relative to the requirement, so the picture follows the requirement slider.
export const STEP_DB = 5;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const withRgb = (stops) => stops.map(([at, color]) => ({ at, color, rgb: hex(color) }));
// Layers with no requirement (rate, SINR, counts): brighter as well as greener, so the ends differ without colour vision. The good end is the
// quiet one: on paper it fades to a pale green, on the dark look it stays below full brightness.
const RAMP = ['#8E2A24', '#B9503C', '#D27F58', '#E2AD7C', '#E8CE9C', '#DBE2B4', '#DCEBD2'], RAMP_DARK = ['#4A1618', '#83302A', '#AE5A3A', '#BE8A48', '#BCA556', '#9DB868', '#9CCB94'];
export const LOOKS = {
  light: { id: 'light', bg: '#FFFFFF', ink: '#1C1E26', contents: '#1C1E26', halo: 'rgba(255,255,255,.92)', dim: '#565A66', dash: '#8B8F99', select: '#0F6078', dot: '#1C1E26', dotRing: '#FFFFFF',
    stepped: true, stops: withRgb([[-60, '#C4513F'], [-10, '#DE9070'], [-5, '#F0C8AC'], [0, '#F6EFC8'], [5, '#DCE4B2'], [10, '#B5CF99'], [15, '#86B07C'], [20, '#5A9063'], [25, '#386F4A']]),
    line: '#8E1B12', span: [-20, 30], ramp: RAMP,
    volume: ['#C4513F', '#DE9070', '#F0C8AC', '#DCE4B2', '#86B07C', '#386F4A'],
    pass: '#DCE8D0', fail: '#F0C8AC', hatch: '#8E1B12', tint: ['#F6F8F8', '#BCC5CA'] },
  dark: { id: 'dark', bg: '#101412', ink: '#F3F5F0', contents: '#101412', halo: 'rgba(16,20,18,.82)', dim: '#AEB9B1', dash: '#87948B', select: '#FFFFFF', dot: '#101412', dotRing: '#FFFFFF',
    stepped: false, stops: withRgb([[-20, '#3A1214'], [-11, '#7C2A24'], [-5, '#B4523A'], [-1, '#C2824A'], [1, '#C0994F'], [6, '#A3AC5C'], [14, '#7DB877'], [26, '#A2CD9A'], [36, '#CDE5C6']]),
    line: '#101412', span: [-20, 36], ramp: RAMP_DARK,
    volume: ['#7C2A24', '#B4523A', '#C2824A', '#A3AC5C', '#7DB877', '#A2CD9A'],
    pass: '#36543D', fail: '#55241F', hatch: '#FF9466', tint: ['#252D29', '#57645D'] },
};
for (const L of Object.values(LOOKS)) { L.rampRgb = L.ramp.map(hex); L.lineRgb = hex(L.line); L.bgRgb = hex(L.bg); L.inkRgb = hex(L.ink); }
export const lookOf = (l) => LOOKS[l] ?? LOOKS.light;

const mix = (a, b, u) => a.map((v, k) => v + (b[k] - v) * u);
// The plain 0..1 ramp, for layers with no requirement (SINR, rate, margin) and for counts. The high end is always the better end.
export function rampAt(look, t) {
  const R = lookOf(look).rampRgb, x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (R.length - 1), i = Math.min(R.length - 2, Math.floor(x));
  return mix(R[i], R[i + 1], x - i).map(Math.round);
}
// Colour of a value x dB above the requirement (below it when negative), before hatching and lines.
export function reqColor(look, x) {
  const L = lookOf(look), S = L.stops;
  if (L.stepped) return (S.findLast((q) => x >= q.at) ?? S[0]).rgb;
  if (x <= S[0].at) return S[0].rgb;
  for (let i = 1; i < S.length; i++) if (x <= S[i].at) return mix(S[i - 1].rgb, S[i].rgb, (x - S[i - 1].at) / (S[i].at - S[i - 1].at));
  return S.at(-1).rgb;
}

// The grid as a smooth field at w x h pixels: a quadratic B-spline over the cells of ONE room, so curves are smooth and nothing blends through a
// wall. Cells outside every room borrow a neighbour's room (the painter clips to the outline), which keeps the colour full up to the wall.
// F: the value per pixel (NaN where nothing is modelled). R: the room index the pixel was read from.
export function smoothField(res, V, w, h) {
  const { nx, nz, room } = res, F = new Float32Array(w * h).fill(NaN), R = new Int16Array(w * h).fill(-1);
  const axis = (n, cells) => { const c = new Int32Array(n), k = new Float64Array(n * 3); for (let i = 0; i < n; i++) { const f = ((i + 0.5) * cells) / n - 0.5, m = Math.min(cells - 1, Math.max(0, Math.round(f))), t = f - m; c[i] = m; k[i * 3] = 0.5 * (0.5 - t) ** 2; k[i * 3 + 1] = 0.75 - t * t; k[i * 3 + 2] = 0.5 * (0.5 + t) ** 2; } return { c, k }; };
  const ax = axis(w, nx), az = axis(h, nz);
  const own = new Int16Array(nx * nz), whole = new Uint8Array(nx * nz); // whole: all nine cells are modelled and in one room, so no test is needed per pixel
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const c = z * nx + x; let r = room[c]; if (r < 0) for (let b = -1; b < 2 && r < 0; b++) for (let a = -1; a < 2 && r < 0; a++) { const p = x + a, q = z + b; if (p >= 0 && q >= 0 && p < nx && q < nz) r = room[q * nx + p]; }
    own[c] = r; let all = r >= 0 && x > 0 && z > 0 && x < nx - 1 && z < nz - 1; for (let b = -1; b < 2 && all; b++) for (let a = -1; a < 2; a++) { const q = c + b * nx + a; if (room[q] !== r || !Number.isFinite(V[q])) { all = false; break; } } whole[c] = all ? 1 : 0;
  }
  for (let j = 0; j < h; j++) {
    const z = az.c[j], k0 = az.k[j * 3], k1 = az.k[j * 3 + 1], k2 = az.k[j * 3 + 2];
    for (let i = 0; i < w; i++) {
      const x = ax.c[i], c = z * nx + x, r = own[c], p = j * w + i; if (r < 0) continue;
      const a0 = ax.k[i * 3], a1 = ax.k[i * 3 + 1], a2 = ax.k[i * 3 + 2];
      if (whole[c]) { const u = c - nx, d = c + nx; F[p] = k0 * (a0 * V[u - 1] + a1 * V[u] + a2 * V[u + 1]) + k1 * (a0 * V[c - 1] + a1 * V[c] + a2 * V[c + 1]) + k2 * (a0 * V[d - 1] + a1 * V[d] + a2 * V[d + 1]); R[p] = r; continue; }
      let s = 0, wt = 0; for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) { const X = x + a - 1, Z = z + b - 1; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue; const q = Z * nx + X; if (room[q] !== r || !Number.isFinite(V[q])) continue; const g = ax.k[i * 3 + a] * az.k[j * 3 + b]; s += V[q] * g; wt += g; }
      if (wt > 0) { F[p] = s / wt; R[p] = r; }
    }
  }
  return { F, R };
}

// Channel tints: neutral, evenly spaced from the lowest channel to the highest. Colour is kept for signal and state; the channel is written as a number.
export function channelTint(look, i, n) { const [a, b] = lookOf(look).tint.map(hex); return mix(a, b, n > 1 ? i / (n - 1) : 0).map(Math.round); }
// The same for whole-number cells (which AP serves, how many overlap, pass or fail): each pixel takes the class with the most weight among the nearest
// nine cells of its own room, so edges are curves instead of steps. cls: a whole number per cell, below 0 where there is none.
export function smoothClass(res, cls, w, h) {
  const { nx, nz, room } = res, C = new Int16Array(w * h).fill(-1), id = new Int16Array(9), wt = new Float64Array(9);
  const own = new Int16Array(nx * nz); for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { let r = room[z * nx + x]; for (let b = -1; b < 2 && r < 0; b++) for (let a = -1; a < 2 && r < 0; a++) if (x + a >= 0 && x + a < nx && z + b >= 0 && z + b < nz) r = room[(z + b) * nx + x + a]; own[z * nx + x] = r; }
  const kern = (t) => [0.5 * (0.5 - t) ** 2, 0.75 - t * t, 0.5 * (0.5 + t) ** 2];
  const cols = Array.from({ length: w }, (_, i) => { const f = ((i + 0.5) * nx) / w - 0.5, m = Math.min(nx - 1, Math.max(0, Math.round(f))); return [m, kern(f - m)]; });
  for (let j = 0; j < h; j++) {
    const f = ((j + 0.5) * nz) / h - 0.5, z = Math.min(nz - 1, Math.max(0, Math.round(f))), kz = kern(f - z);
    for (let i = 0; i < w; i++) {
      const [x, kx] = cols[i], r = own[z * nx + x]; if (r < 0) continue; let n = 0;
      for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
        const X = x + a, Z = z + b; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue; const q = Z * nx + X, v = cls[q]; if (room[q] !== r || v < 0) continue;
        let k = 0; while (k < n && id[k] !== v) k++; if (k === n) { id[n] = v; wt[n++] = 0; } wt[k] += kx[a + 1] * kz[b + 1];
      }
      let m = 0; for (let k = 1; k < n; k++) if (wt[k] > wt[m]) m = k; if (n) C[j * w + i] = id[m];
    }
  }
  return C;
}
// RGBA for a layer with a requirement. px: per output pixel per CSS pixel (line widths and hatching keep their size on a dense screen).
// lines: where a dBm label may sit, as [pixel x, pixel y, dB above the requirement].
export function paintRequirement(look, field, w, h, req, px = 1) {
  const L = lookOf(look), { F, R } = field, out = new Uint8ClampedArray(w * h * 4), lines = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = j * w + i, v = F[p]; if (!Number.isFinite(v)) continue; const x = v - req, r = R[p];
    // slope in dB per pixel, from pixels of the same room only: the jump at a wall is not a contour
    const e = i + 1 < w && R[p + 1] === r ? F[p + 1] : v, o = i && R[p - 1] === r ? F[p - 1] : v, s = j + 1 < h && R[p + w] === r ? F[p + w] : v, n = j && R[p - w] === r ? F[p - w] : v, slope = Math.max(1e-4, Math.hypot((e - o) / 2, (s - n) / 2));
    const cover = (half, at) => Math.min(1, Math.max(0, half + 0.5 - Math.abs(x - at) / slope));
    let c = reqColor(look, x);
    if (L.stepped && x < 0 && ((i + j) / px) % 7 < 1.3) c = mix(c, L.lineRgb, 0.6);
    const at = Math.round(x / STEP_DB) * STEP_DB; if (at && at >= -20 && at <= 25) { const a = cover(0.4 * px, at); if (a > 0) c = mix(c, at < 0 ? L.lineRgb : L.stepped ? L.inkRgb : L.bgRgb, a * (L.stepped ? 0.55 : 0.4)); if (a > 0.3 && (i + j) % 3 === 0) lines.push([i, j, at]); }
    const casing = cover(1.9 * px, 0); if (casing > 0) { c = mix(mix(c, L.bgRgb, casing * 0.9), L.lineRgb, cover(0.95 * px, 0)); if (casing > 0.9 && (i + j) % 3 === 0) lines.push([i, j, 0]); }
    const q = p * 4; out[q] = c[0]; out[q + 1] = c[1]; out[q + 2] = c[2]; out[q + 3] = 255;
  }
  return { px: out, lines };
}
export function paintRamp(look, field, lo, hi) {
  const { F } = field, out = new Uint8ClampedArray(F.length * 4);
  for (let p = 0; p < F.length; p++) if (Number.isFinite(F[p])) { const c = rampAt(look, (F[p] - lo) / (hi - lo)); out.set(c, p * 4); out[p * 4 + 3] = 255; }
  return out;
}
