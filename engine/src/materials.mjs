// Building materials from Recommendation ITU-R P.2040-4 (09/2025, in force), Table 3, rows valid across 1-100 GHz (brick 1-40 GHz).
// https://www.itu.int/rec/R-REC-P.2040 (accessed 2026-10-30). eps' = a f^b, sigma = c f^d (f in GHz, sigma in S/m), eps'' = 17.98 sigma / f (eq. 59).
// slabLossDb implements the single-layer slab with multiple internal reflections, eqs. (37a/b), (43b), (44), air on both sides.
// P.2040 models idealised homogeneous slabs: no studs, cavities, rebar or moisture. Real partitions measure much higher (see EMPIRICAL_5GHZ).
export const P2040 = {
  concrete: { a: 5.24, b: 0, c: 0.0462, d: 0.7822, range: [1, 100] },
  brick: { a: 3.91, b: 0, c: 0.0238, d: 0.16, range: [1, 40] },
  plasterboard: { a: 2.73, b: 0, c: 0.0085, d: 0.9395, range: [1, 100] },
  wood: { a: 1.99, b: 0, c: 0.0047, d: 1.0718, range: [0.001, 100] },
  glass: { a: 6.31, b: 0, c: 0.0036, d: 1.3394, range: [0.1, 100] },
  ceilingBoard: { a: 1.48, b: 0, c: 0.0011, d: 1.075, range: [1, 100] },
  chipboard: { a: 2.58, b: 0, c: 0.0217, d: 0.78, range: [1, 100] },
  plywood: { a: 2.71, b: 0, c: 0.33, d: 0, range: [1, 40] },
  marble: { a: 7.074, b: 0, c: 0.0055, d: 0.9262, range: [1, 60] },
  vinylTile: { a: 3.62, b: 0, c: 0.0051, d: 0.8422, range: [1, 40] },
  carpetTile: { a: 2.08, b: 0, c: 0.0009, d: 0.82, range: [1, 40] },
  metal: { a: 1, b: 0, c: 1e7, d: 0, range: [1, 100] },
};
// Measured-style figures for whole partitions at 5 GHz (iBwave blog, K. Burroughs, 2018-08-15; one vendor source, thickness not stated)
export const EMPIRICAL_5GHZ = { drywallPartition: 10.1, limeBrick: 7.8, heavyConcrete: 44.8, chipBoard: 0.84 };
// Closest P.2040 material for each measured partition: how its loss changes with frequency, where only the 5 GHz figure was measured.
export const EMPIRICAL_ANALOG = { drywallPartition: 'plasterboard', limeBrick: 'brick', heavyConcrete: 'concrete', chipBoard: 'chipboard' };

const cx = (re, im = 0) => ({ re, im });
const add = (x, y) => cx(x.re + y.re, x.im + y.im), sub = (x, y) => cx(x.re - y.re, x.im - y.im);
const mul = (x, y) => cx(x.re * y.re - x.im * y.im, x.re * y.im + x.im * y.re);
const div = (x, y) => { const d = y.re * y.re + y.im * y.im; return cx((x.re * y.re + x.im * y.im) / d, (x.im * y.re - x.re * y.im) / d); };
const sqrtc = (z) => { const r = Math.hypot(z.re, z.im), re = Math.sqrt((r + z.re) / 2), im = Math.sign(z.im || 1) * Math.sqrt(Math.max(0, (r - z.re) / 2)); return cx(re, z.im === 0 && z.re >= 0 ? 0 : im); };
const expj = (z) => { const m = Math.exp(z.re); return cx(m * Math.cos(z.im), m * Math.sin(z.im)); }; // exp(z) for complex z
const abs = (z) => Math.hypot(z.re, z.im);

export function permittivity(mat, fGHz) { const m = typeof mat === 'string' ? P2040[mat] : mat; const er = m.a * fGHz ** m.b, sigma = m.c * fGHz ** m.d; return cx(er, -(17.98 * sigma) / fGHz); }

// Transmission loss in dB through one slab of thickness dM metres, incidence angle thetaDeg, polarisation 'TE' or 'TM'
export function slabLossDb(mat, dM, fGHz, thetaDeg = 0, pol = 'TE') {
  const e = permittivity(mat, fGHz), th = (thetaDeg * Math.PI) / 180, c = cx(Math.cos(th)), s2 = cx(Math.sin(th) ** 2);
  const root = sqrtc(sub(e, s2));
  const R = pol === 'TE' ? div(sub(c, root), add(c, root)) : div(sub(mul(e, c), root), add(mul(e, c), root));
  const lambda = 0.299792458 / fGHz, q = mul(cx((2 * Math.PI * dM) / lambda), root);
  const e1 = expj(mul(cx(0, -1), q)), e2 = expj(mul(cx(0, -2), q)), R2 = mul(R, R);
  const T = div(mul(sub(cx(1), R2), e1), sub(cx(1), mul(R2, e2)));
  return -20 * Math.log10(abs(T));
}
