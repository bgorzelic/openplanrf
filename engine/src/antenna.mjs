// Antenna patterns for directional (sector/patch) APs. Parametric pattern from 3GPP TR 38.901 Table 7.3-1 (antenna element radiation
// pattern): A_V(theta) = -min(12 ((theta - 90)/theta_3dB)^2, SLA_V); A_H(phi) = -min(12 (phi/phi_3dB)^2, A_max); combined
// A(theta, phi) = -min(-(A_V + A_H), A_max). 38.901 uses 65 deg beamwidths, 30 dB; here beamwidths, front-to-back (A_max) and side-lobe
// floor are parameters per antenna, because Wi-Fi sector and patch antennas vary (typical: 60x60 deg at ~10-14 dBi, 30x30 at ~17-19 dBi).
// Values for a specific antenna must come from its datasheet; the defaults below are generic assumptions.
export const PRESETS = {
  omni: { type: 'omni' },
  // An omni on a mast or pole: even all the way round, squeezed in elevation. The beam width is what the gain requires of any omni (McDonald's
  // directivity formula, Balanis, Antenna Theory, eq. 2-33a: D = 101.5 / (B - 0.0027 B^2)); the 15 dB floor below and above is an assumption.
  'omni-mast': { type: 'omni', vBeamDeg: 33, gainDbi: 5.3, slaDb: 15 },
  'sector-60': { type: 'directional', hBeamDeg: 60, vBeamDeg: 60, gainDbi: 12, fbDb: 25, slaDb: 25 },
  'patch-30': { type: 'directional', hBeamDeg: 30, vBeamDeg: 30, gainDbi: 17, fbDb: 30, slaDb: 30 },
  'stadium-narrow-20': { type: 'directional', hBeamDeg: 20, vBeamDeg: 20, gainDbi: 20, fbDb: 30, slaDb: 30 },
};

const DEG = 180 / Math.PI, deg = (r) => (r * 180) / Math.PI, wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

// Does this antenna favour some directions? A plain omni does not, and leaves every prediction as it was.
export const hasPattern = (ant) => !!ant && (ant.type === 'directional' || ant.vBeamDeg != null || !!ant.cuts || (!!ant.byBand && Object.keys(ant.byBand).length > 0));
// An antenna is one pattern for every band, or byBand: { '5': pattern, ... } from files measured at one frequency each, aimed together. This gives the
// pattern of one band with its aim; null where byBand has no file for it, which then counts as even in every direction.
export const antennaFor = (ant, band) => (!ant?.byBand ? ant : ant.byBand[band] ? { ...ant.byBand[band], azimuthDeg: ant.azimuthDeg ?? 0, tiltDeg: ant.tiltDeg ?? 0 } : null);

// Relative gain (dB, <= 0) of an antenna aimed at azimuthDeg (0 = +x axis, toward +z, which is clockwise on the plan seen from above) and tiltDeg (positive = down),
// from the antenna position `from` [x, height, z] toward `to` [x, height, z]. Tilt turns the whole unit, as a bracket does: the direction is turned into the
// antenna's own frame first (TR 38.901 clause 7.1.3, downtilt), so a unit tilted down in front looks up behind. Electrical tilt is a different pattern, not an aim.
export function relativeGainDb(ant, from, to) {
  if (!hasPattern(ant)) return 0;
  const dx = to[0] - from[0], dz = to[2] - from[2], dy = to[1] - from[1], horiz = Math.hypot(dx, dz);
  const az = deg(Math.atan2(dz, dx)), el = deg(Math.atan2(-dy, horiz)); // el positive = below the antenna's horizon
  let phi = wrap(az - (ant.azimuthDeg ?? 0)), theta = el; const tilt = ant.tiltDeg ?? 0;
  if (tilt) { const p = phi / DEG, t = tilt / DEG, fwd = horiz * Math.cos(p), side = horiz * Math.sin(p), x = fwd * Math.cos(t) - dy * Math.sin(t), down = -fwd * Math.sin(t) - dy * Math.cos(t); phi = deg(Math.atan2(side, x)); theta = deg(Math.atan2(down, Math.hypot(x, side))); }
  if (ant.cuts) return -cutsLossDb(ant.cuts, phi, theta);
  const am = ant.fbDb ?? 25, sla = ant.slaDb ?? am, aV = -Math.min(12 * (theta / ant.vBeamDeg) ** 2, sla);
  if (ant.type !== 'directional') return aV + 0;
  const aH = -Math.min(12 * (phi / ant.hBeamDeg) ** 2, am);
  return -Math.min(-(aH + aV), am) + 0; // + 0 turns -0 into 0
}

// Two measured cuts (loss below peak in dB, one value per degree from the front) to any direction: the horizontal cut, corrected by how far
// the vertical cut has fallen in front and behind, each weighted by how far round the direction lies. Both cuts come back exactly on their own planes.
const cutAt = (c, a) => { const x = ((a % 360) + 360) % 360, i = Math.floor(x), t = x - i; return c[i] * (1 - t) + c[(i + 1) % 360] * t; };
function cutsLossDb({ h, v }, phi, theta) {
  const w = Math.abs(phi) / 180; return Math.max(0, cutAt(h, phi) + (1 - w) * (cutAt(v, theta) - v[0]) + w * (cutAt(v, 180 - theta) - v[180]));
}

// A maker's pattern file in the Planet/MSI text format (NAME, GAIN in dBd or dBi, then HORIZONTAL 360 and VERTICAL 360 blocks of angle and loss).
// The gain unit defaults to dBd, as the format does. Vertical angles count downward from the horizon; a file that counts upward needs flipVertical.
export function parseMsi(text, { flipVertical = false } = {}) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean), head = {}, cuts = {};
  for (let i = 0; i < lines.length; i++) {
    const [key, ...rest] = lines[i].split(/\s+/), k = key.toUpperCase();
    if (k !== 'HORIZONTAL' && k !== 'VERTICAL') { head[k] ??= rest.join(' '); continue; }
    const rows = lines.slice(i + 1, i + 361).map((l) => l.split(/[\s,]+/).map(Number)); if (+rest[0] !== 360 || rows.length < 360) throw new Error(`pattern file: ${k} needs 360 rows`);
    const c = new Array(360).fill(null); for (const [a, d] of rows) { if (!Number.isFinite(a) || !Number.isFinite(d)) throw new Error(`pattern file: ${k} has a row that is not two numbers`); c[((Math.round(a) % 360) + 360) % 360] = Math.abs(d); }
    if (c.includes(null)) throw new Error(`pattern file: ${k} does not cover every degree`); cuts[k === 'HORIZONTAL' ? 'h' : 'v'] = c; i += 360;
  }
  for (const [k, n] of [['h', 'HORIZONTAL'], ['v', 'VERTICAL']]) if (!cuts[k]) throw new Error(`pattern file: no ${n} block`);
  const g = /^(-?[\d.]+)\s*(dBi|dBd)?/i.exec(head.GAIN ?? ''); if (!g) throw new Error('pattern file: no GAIN line');
  if (flipVertical) cuts.v = upsideDown(cuts.v);
  return shape(head.NAME ?? '', +(+g[1] + (/dbi/i.test(g[2] ?? '') ? 0 : 2.15)).toFixed(2), cuts);
}
// Two cuts as an antenna. One that stays within EVEN_DB all the way round is an omni: it has no front to aim.
const EVEN_DB = 6; // assumption
function shape(name, gainDbi, cuts) {
  const beam = (c) => { let r = 0, l = 0; while (r < 180 && c[r] - c[0] < 3) r++; while (l < 180 && c[(360 - l) % 360] - c[0] < 3) l++; return r + l; };
  let p = 0, n = 0, m = 0; for (let i = 1; i < 360; i++) if (cuts.v[i] < cuts.v[p] - 1e-9) p = i;
  while (n < 180 && cuts.v[(p + n + 1) % 360] === cuts.v[p]) n++; while (m < 180 && cuts.v[(p - m + 359) % 360] === cuts.v[p]) m++; // files round, so the peak is a few degrees wide: take its middle
  const mid = p + (n - m) / 2, down = mid > 180 ? mid - 360 : mid; // where the vertical cut is strongest, degrees below the horizon
  return { type: Math.max(...cuts.h) - Math.min(...cuts.h) <= EVEN_DB ? 'omni' : 'directional', name, gainDbi, hBeamDeg: beam(cuts.h), vBeamDeg: beam(cuts.v), fbDb: cuts.h[180], peakDownDeg: Math.abs(down) > 90 ? Math.sign(down) * 180 - down : down, cuts };
}

// A pattern file in the .ant text format: 720 lines of one number, dB. Lines 1 to 360 go clockwise round the horizon from the front; 361 to 720 go from
// straight up, down over the front (line 451), straight down (541) and the back (631). The file has no peak gain, so it has to be given.
// The levels are taken relative to the strongest line. A file measured the other way up needs flipVertical.
export function parseAnt(text, { gainDbi, name = '', flipVertical = false } = {}) {
  const rows = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean); if (rows.length !== 720) throw new Error(`pattern file: an .ant file has 720 lines, this one has ${rows.length}`);
  const x = rows.map((l, i) => { const n = Number(l); if (!Number.isFinite(n)) throw new Error(`pattern file: line ${i + 1} is not a number`); return n; });
  if (!Number.isFinite(gainDbi) || Math.abs(gainDbi) > 40) throw new Error('pattern file: an .ant file needs its peak gain in dBi, which the file does not hold');
  if (Math.abs(x[0] - x[450]) > MEET_DB || Math.abs(x[180] - x[630]) > MEET_DB) throw new Error('pattern file: the horizontal and vertical halves do not meet at the front and the back, so the angles are not in the usual .ant order');
  const top = Math.max(...x), loss = x.map((v) => +(top - v).toFixed(1)), h = loss.slice(0, 360), v = Array.from({ length: 360 }, (_, i) => loss[360 + ((i + 90) % 360)]);
  return shape(name, gainDbi, { h, v: flipVertical ? upsideDown(v) : v });
}
const MEET_DB = 1; // rounding and measurement spread allowed between the two halves, an assumption
const upsideDown = (v) => v.map((_, i) => v[(360 - i) % 360]);
// Either format, told apart by the text. An MSI file carries its own gain.
export const parsePattern = (text, { gainDbi, name, flipVertical } = {}) => (/^\s*HORIZONTAL\b/im.test(text) ? parseMsi(text, { flipVertical }) : parseAnt(text, { gainDbi, name, flipVertical }));

// The pattern as a grid of directions for drawing: nEl rows from straight down to straight up, nAz columns round the compass (the first column is
// not repeated). dir holds unit vectors [x, height, z] in plan axes, already turned to the antenna's azimuth and tilt; db is the gain below peak.
export function samplePattern(ant, { stepDeg = 5 } = {}) {
  const nAz = Math.round(360 / stepDeg), nEl = Math.round(180 / stepDeg) + 1, db = new Float32Array(nAz * nEl), dir = new Float32Array(nAz * nEl * 3), rad = Math.PI / 180;
  for (let e = 0, i = 0; e < nEl; e++) for (let a = 0; a < nAz; a++, i++) {
    const el = (-90 + (e * 180) / (nEl - 1)) * rad, az = ((a * 360) / nAz) * rad, d = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
    dir.set(d, 3 * i); db[i] = relativeGainDb(ant, [0, 0, 0], d);
  }
  return { nAz, nEl, dir, db, gainDbi: ant?.gainDbi ?? null, azimuthDeg: ant?.azimuthDeg ?? 0, tiltDeg: ant?.tiltDeg ?? 0 };
}

// Absolute gain toward a point: peak gain of the antenna (or the omni peak passed in) plus the relative pattern
export const gainToward = (ant, from, to, omniPeakDbi) => (hasPattern(ant) ? (ant.gainDbi ?? omniPeakDbi) + relativeGainDb(ant, from, to) : omniPeakDbi);

// Aim helper: azimuth from `from` to `target` (x, z) and a down-tilt that points the beam at `aimDistM` along the ground from a client height
export function aim(from, target, { clientHeightM = 1, aimDistM = null } = {}) {
  const dx = target[0] - from[0], dz = target[1] - from[2], d = aimDistM ?? Math.hypot(dx, dz) / 2;
  return { azimuthDeg: +deg(Math.atan2(dz, dx)).toFixed(1), tiltDeg: +deg(Math.atan2(from[1] - clientHeightM, Math.max(1, d))).toFixed(1) };
}
