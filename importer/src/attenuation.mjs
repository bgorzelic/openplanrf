// Wall attenuation: ITU-R P.2040 idealised slabs (single and multi-layer) and the measured-style alternative. Pure.
// Materials come read-only from ../../src/materials.mjs (owned elsewhere; not modified here).
import { P2040, EMPIRICAL_5GHZ, permittivity, slabLossDb } from '../../engine/src/materials.mjs';

export const BANDS = [2.4, 5, 6];

// Complex helpers (re, im)
const cx = (re, im = 0) => ({ re, im });
const add = (a, b) => cx(a.re + b.re, a.im + b.im);
const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const sqrtc = (z) => { const r = Math.hypot(z.re, z.im), re = Math.sqrt((r + z.re) / 2), im = Math.sign(z.im || 1) * Math.sqrt(Math.max(0, (r - z.re) / 2)); return cx(re, z.im === 0 && z.re >= 0 ? 0 : im); };
const cosc = (z) => cx(Math.cos(z.re) * Math.cosh(z.im), -Math.sin(z.re) * Math.sinh(z.im));
const sinc = (z) => cx(Math.sin(z.re) * Math.cosh(z.im), Math.cos(z.re) * Math.sinh(z.im));
const J = cx(0, 1);

// Multi-layer slab transmission loss (dB) with air on both sides, by the characteristic (ABCD) matrix method: each layer m
// contributes [[cos d_m, j sin d_m / Y_m], [j Y_m sin d_m, cos d_m]], d_m = (2 pi t_m / lambda) sqrt(eta_m - sin^2 theta),
// Y_m = sqrt(eta_m - sin^2 theta) (TE) or eta_m / sqrt(eta_m - sin^2 theta) (TM); T = 2 Y0 / (Y0 A + Y0^2 B + C + Y0 D).
// This is the multi-layer formulation of ITU-R P.2040-4 section 3 (the coordinator cites eqs 60-62; equation numbers not checked
// here against the Recommendation text). It is validated against slabLossDb (P.2040 eqs 37/43/44) for one layer in the tests.
// layers: [{material: P2040 key | 'air', thicknessM}]
export function multiLayerLossDb(layers, fGHz, thetaDeg = 0, pol = 'TE') {
  const th = (thetaDeg * Math.PI) / 180, s2 = Math.sin(th) ** 2, lambda = 0.299792458 / fGHz;
  const Y0 = pol === 'TE' ? cx(Math.cos(th)) : cx(1 / Math.cos(th));
  let A = cx(1), B = cx(0), C = cx(0), D = cx(1);
  for (const { material, thicknessM } of layers) {
    if (!(thicknessM > 0)) continue;
    const eta = material === 'air' ? cx(1) : permittivity(material, fGHz), root = sqrtc(cx(eta.re - s2, eta.im));
    const Y = pol === 'TE' ? root : div(eta, root), d = mul(cx((2 * Math.PI * thicknessM) / lambda), root);
    const c = cosc(d), s = sinc(d), m12 = div(mul(J, s), Y), m21 = mul(mul(J, Y), s);
    [A, B, C, D] = [add(mul(A, c), mul(B, m21)), add(mul(A, m12), mul(B, c)), add(mul(C, c), mul(D, m21)), add(mul(C, m12), mul(D, c))];
  }
  const den = add(add(mul(Y0, A), mul(mul(Y0, Y0), B)), add(C, mul(Y0, D))), T = div(mul(cx(2), Y0), den);
  return -20 * Math.log10(Math.hypot(T.re, T.im));
}

// Closest P.2040 slab for each measured-style partition (for the idealised comparison only).
export const EMPIRICAL_ANALOG = { drywallPartition: 'plasterboard', limeBrick: 'brick', heavyConcrete: 'concrete', chipBoard: 'chipboard' };

// Material name keywords (IFC material layers, CAD layer names) -> P.2040 key; 'air' for insulation and cavities.
const NAME_TO_P2040 = [
  [/insulat|mineral ?wool|rock ?wool|glass ?wool|\bair\b|cavity|\bgap\b|foam|eps\b|xps\b/i, 'air'],
  [/curtain|glass|glaz/i, 'glass'],
  [/gypsum|plasterboard|drywall|sheetrock|plaster/i, 'plasterboard'],
  [/plywood/i, 'plywood'],
  [/chipboard|particle ?board|\bosb\b/i, 'chipboard'],
  [/wood|timber|lumber|stud.*wood/i, 'wood'],
  [/steel|metal|alumin|iron|stud/i, 'metal'],
  [/brick|masonry|clay/i, 'brick'],
  [/concrete|cement|\bcmu\b|block|precast/i, 'concrete'],
  [/marble|stone|granite/i, 'marble'],
  [/ceiling ?board|acoustic tile/i, 'ceilingBoard'],
];
export const p2040FromName = (name) => NAME_TO_P2040.find(([re]) => re.test(name || ''))?.[1] ?? null;

const round1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

// Losses for one wall. wall: {material, thicknessM, layers?: [{material, thicknessM, name?}], lossModel?}
// Returns {p2040: {2.4, 5, 6} | null, p2040Note, measured: {5: dB} | null, measuredNote, model: 'measured'|'p2040', chosen: {...}}
export function wallLoss(wall) {
  let p2040 = null, p2040Note = '';
  if (wall.layers?.length) {
    const known = wall.layers.filter((l) => l.material);
    if (known.length === wall.layers.length) { p2040 = Object.fromEntries(BANDS.map((f) => [f, round1(multiLayerLossDb(known, f))])); p2040Note = `multi-layer (${wall.layers.length} layers), normal incidence`; }
    else p2040Note = `${wall.layers.length - known.length} layer material(s) not recognised`;
  } else {
    const slab = P2040[wall.material] ? wall.material : EMPIRICAL_ANALOG[wall.material];
    if (!slab) p2040Note = 'no P.2040 material';
    else if (!(wall.thicknessM > 0)) p2040Note = 'needs a scale (thickness in metres)';
    else {
      p2040 = Object.fromEntries(BANDS.map((f) => [f, round1(slabLossDb(slab, wall.thicknessM, f))]));
      p2040Note = `${slab} slab ${wall.thicknessM.toFixed(2)} m, normal incidence${slab !== wall.material ? ' (closest P.2040 material)' : ''}`;
    }
  }
  const m = EMPIRICAL_5GHZ[wall.material];
  const measured = m === undefined ? null : { 5: m };
  const model = wall.lossModel ?? (measured ? 'measured' : 'p2040');
  const chosen = model === 'measured' && measured ? { 2.4: null, 5: m, 6: null } : p2040;
  return { p2040, p2040Note, measured, measuredNote: measured ? 'iBwave 2018 (one vendor source), 5 GHz only, thickness not stated' : '', model, chosen };
}
