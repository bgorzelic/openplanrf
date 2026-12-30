// Outdoor propagation for campus Wi-Fi (2.4/5/6 GHz), from ITU-R Recommendations read 2026-10-30 (free texts at itu.int):
// - P.1411-13 (09/2025) §4.1.1 site-general model below rooftop, Eq. (1): Lb = 10 alpha log10(d) + beta + 10 gamma log10(f) dB, d = 3D m,
//   f GHz, median; shadowing N(0, sigma). Table 4 coefficients below (verified on page renders). Under the table's minimum distance we
//   use free-space loss (our choice; the table is out of range there).
// - P.2109-2 (08/2023) building entry loss, Eqs. (1)-(10), Table 1; log taken as log10 (base not stated in the text).
// - P.833-10 (09/2021) §2.1 vegetation, Eq. (1): Aev = Am [1 - exp(-d gamma / Am)]. gamma read from Fig. 2 (±10-15%); Am has no formula
//   at these frequencies: the defaults are labelled assumptions anchored on the measured 34.1 dB at 2.1 GHz (Table 1) and 46 dB at 3.6 GHz.
export const P1411_TABLE4 = {
  los: { alpha: 2.07, beta: 31.23, gamma: 2.06, sigma: 4.91, dMin: 5, dMax: 660 }, // urban high-rise, urban low-rise/suburban
  nlos: {
    highrise: { alpha: 3.73, beta: 16.02, gamma: 2.26, sigma: 7.62, dMin: 20, dMax: 715 },
    suburban: { alpha: 4.52, beta: 6.04, gamma: 2.14, sigma: 8.02, dMin: 10, dMax: 250 }, // urban low-rise / suburban: a campus of a few storeys
    residential: { alpha: 3.01, beta: 18.8, gamma: 2.07, sigma: 3.07, dMin: 30, dMax: 170 },
  },
};
export const fsplDb = (dM, fGHz) => 20 * Math.log10((4 * Math.PI * Math.max(dM, 0.1) * fGHz * 1e9) / 299792458);

export function p1411(dM, fGHz, { los = true, env = 'suburban' } = {}) {
  const c = los ? P1411_TABLE4.los : P1411_TABLE4.nlos[env] ?? P1411_TABLE4.nlos.suburban;
  if (dM < c.dMin) return { lossDb: fsplDb(dM, fGHz), sigma: c.sigma, note: `below ${c.dMin} m: free space` };
  const L = 10 * c.alpha * Math.log10(dM) + c.beta + 10 * c.gamma * Math.log10(fGHz);
  return { lossDb: Math.max(L, fsplDb(dM, fGHz)), sigma: c.sigma, note: dM > c.dMax ? `beyond ${c.dMax} m: extrapolated` : '' };
}

// Diffraction over or round one edge, ITU-R P.526-16 (11/2025) §4.1 eq. (31): J(nu) = 6.9 + 20 log10(sqrt((nu - 0.1)^2 + 1) + nu - 0.1) dB for
// nu > -0.78, else nothing. nu = h sqrt(2 (d1 + d2) / (lambda d1 d2)), eq. (26), h the height of the edge above the straight line.
export const knifeEdgeDb = (nu) => (nu <= -0.78 ? 0 : Math.max(0, 6.9 + 20 * Math.log10(Math.sqrt((nu - 0.1) ** 2 + 1) + nu - 0.1)));
export const nuAt1GHz = (hM, d1M, d2M) => hM * Math.sqrt((2 * (d1M + d2M)) / (0.299792458 * d1M * d2M)); // times sqrt(f in GHz) gives nu

// Loss when a building stands in the way: the open-air loss plus the easiest way over or round it (nu1: that edge's nu at 1 GHz), or the measured
// street-level figure (P.1411 non-line-of-sight) where that is lower, because it also counts reflections. That figure starts at 10 m, where it is no
// worse than the open air, so it is brought in gradually between 10 and 40 m. The fade is our choice, not part of either Recommendation.
export const NLOS_FADE_M = [10, 40];
export function blockedLossDb(dM, fGHz, nu1, { env = 'suburban' } = {}) {
  const open = p1411(dM, fGHz).lossDb, edge = knifeEdgeDb(nu1 * Math.sqrt(fGHz)), [a, b] = NLOS_FADE_M; if (dM <= a || edge === Infinity) return open + edge; // Infinity: straight through, no edge to go round
  const street = Math.max(0, p1411(dM, fGHz, { los: false, env }).lossDb - open); if (street >= edge) return open + edge;
  return open + edge + (street - edge) * Math.min(1, (dM - a) / (b - a));
}

// Inverse standard normal (Acklam's rational approximation, |error| < 1.2e-9)
export function ninv(p) {
  if (p <= 0 || p >= 1) throw new Error('probability must be in (0, 1)');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
    c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416], pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q; return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export const P2109_TABLE1 = { traditional: { r: 12.64, s: 3.72, t: 0.96, u: 9.6, v: 2.0, w: 9.1, x: -3.0, y: 4.5, z: -2.0 }, thermal: { r: 28.19, s: -3.0, t: 8.48, u: 13.5, v: 3.8, w: 27.8, x: -2.9, y: 9.4, z: -2.1 } };
// Building entry loss not exceeded with probability p (0.5 = median; validated 0.01-0.99), elevation angle in degrees
export function p2109(fGHz, { type = 'traditional', p = 0.5, thetaDeg = 0 } = {}) {
  const k = P2109_TABLE1[type] ?? P2109_TABLE1.traditional, lf = Math.log10(fGHz), n = ninv(p);
  const Lh = k.r + k.s * lf + k.t * lf * lf, Le = 0.212 * Math.abs(thetaDeg), m1 = Lh + Le, m2 = k.w + k.x * lf, s1 = k.u + k.v * lf, s2 = k.y + k.z * lf;
  const A = n * s1 + m1, B = n * s2 + m2, C = -3.0;
  return 10 * Math.log10(10 ** (0.1 * A) + 10 ** (0.1 * B) + 10 ** (0.1 * C));
}

// Vegetation: gamma read from P.833-10 Fig. 2 (log-interpolated between the read points); Am is an assumption (see header)
const GAMMA_FIG2 = [[1, 0.2], [2.44, 0.49], [5.5, 1.1], [6.5, 1.27], [30, 6]];
export function foliageGammaDbPerM(fGHz) { for (let i = 1; i < GAMMA_FIG2.length; i++) { const [f0, g0] = GAMMA_FIG2[i - 1], [f1, g1] = GAMMA_FIG2[i]; if (fGHz <= f1) { const t = Math.log(fGHz / f0) / Math.log(f1 / f0); return Math.exp(Math.log(g0) + t * Math.log(g1 / g0)); } } return 6; }
export const FOLIAGE_AM_DB = { '2.4': 34, '5': 46, '6': 46 }; // ASSUMPTION: anchored on P.833 measured 34.1 dB @2.1 GHz and 46 dB @3.6 GHz
export const foliageDb = (dM, fGHz, amDb) => (dM <= 0 ? 0 : amDb * (1 - Math.exp((-dM * foliageGammaDbPerM(fGHz)) / amDb)));

// Outdoor coverage radius: the distance where the LoS P.1411 loss uses up the link budget, uplink-limited by default (a client transmits
// less than an outdoor AP), minus a shadowing margin (1.2816 sigma: 90% of locations).
export function outdoorRangeM({ clientTxDbm = 14, apTxDbm = 25, apGainDbi = 5, targetDbm = -67, fGHz = 5.5, los = true, env = 'suburban', locations = 0.9 } = {}) {
  const c = los ? P1411_TABLE4.los : P1411_TABLE4.nlos[env], margin = ninv(locations) * c.sigma;
  const budget = Math.min(clientTxDbm + apGainDbi, apTxDbm + apGainDbi) - targetDbm - margin;
  let lo = 1, hi = 5000; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (p1411(m, fGHz, { los, env }).lossDb > budget) hi = m; else lo = m; }
  return { rangeM: +lo.toFixed(1), budgetDb: +budget.toFixed(1), marginDb: +margin.toFixed(1), limitedBy: clientTxDbm < apTxDbm ? 'uplink' : 'downlink' };
}
