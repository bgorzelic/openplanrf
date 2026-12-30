// Outdoor links: point-to-point, point-to-multipoint and mesh. Pure functions, no DOM, runs in the browser and in node.
// Honest numbers: every result is a prediction from a generic 802.11-class OFDM radio, not a product. Constants recalled from the cited
// source and not re-checked against it here are marked VERIFY and must be checked before they are quoted to anyone.
import { MCS, phyRateMbps, thermalNoiseDbm, NOISE_FIGURE_DB, mcsForSinr } from './phy.mjs';

const log10 = Math.log10;
export const EARTH_K = 4 / 3; // effective earth radius factor, standard atmosphere (ITU-R P.834 uses 4/3 as the median)

// Free-space path loss in dB for a distance in km and a frequency in GHz: 92.45 + 20 log10(d km) + 20 log10(f GHz). (Friis; ITU-R P.525.)
export const fsplDb = (distKm, freqGHz) => 92.45 + 20 * log10(Math.max(1e-6, distKm)) + 20 * log10(freqGHz);

// Radius in metres of the nth Fresnel zone at a point d1 km from one end and d2 km from the other: 17.32 sqrt(n d1 d2 / (f (d1 + d2))).
export const fresnelRadiusM = (d1Km, d2Km, freqGHz, n = 1) => 17.32 * Math.sqrt((n * d1Km * d2Km) / (freqGHz * (d1Km + d2Km)));

// Earth bulge in metres at a point d1 km and d2 km from the ends: d1 d2 / (12.75 k).
export const earthBulgeM = (d1Km, d2Km, k = EARTH_K) => (d1Km * d2Km) / (12.75 * k);

// Clearance at the middle of a path: antenna heights above ground at both ends (m) and the height of the tallest obstruction at the midpoint
// (m above the same ground, 0 for flat open ground). The line of sight sits at the mean antenna height; the bulge and the obstruction eat into it.
// Rule of thumb (ITU-R P.530 and common practice): keep 60 percent of the first Fresnel zone clear. Returns the margin in metres (negative = blocked).
export function clearance({ distKm, freqGHz, h1M, h2M, obstructionM = 0, k = EARTH_K }) {
  const half = distKm / 2, los = (h1M + h2M) / 2, f1 = fresnelRadiusM(half, half, freqGHz), bulge = earthBulgeM(half, half, k), need = 0.6 * f1;
  const clear = los - bulge - obstructionM;
  return { fresnelM: f1, need60M: need, bulgeM: bulge, clearM: clear, marginM: clear - need, ok: clear >= need, fullZoneOk: clear >= f1 };
}

// Link budget for one hop. All gains and losses in dB. rxSensDbm is the receiver's sensitivity at the rate you want (default: the MCS table's
// MCS 0 at the channel width, from phy.mjs, a generic 802.11 figure). Returns the received level, the fade margin and the loss breakdown.
export function linkBudget({ distKm, freqGHz, txDbm, txGainDbi, rxGainDbi, miscLossDb = 2, rxSensDbm, widthMHz = 20 }) {
  const fspl = fsplDb(distKm, freqGHz), rx = txDbm + txGainDbi + rxGainDbi - fspl - miscLossDb;
  const sens = rxSensDbm ?? MCS[0][3] + 3 * Math.log2(widthMHz / 20);
  return { fsplDb: fspl, rxDbm: rx, rxSensDbm: sens, fadeMarginDb: rx - sens, eirpDbm: txDbm + txGainDbi };
}

// Rate the link can run: SNR against the noise floor at the width, then the best MCS whose required SINR it meets with a margin, then the PHY rate.
// nss: spatial streams, usable: MAC efficiency (an assumption, 802.11 over a long outdoor hop is often lower; 0.65 is the figure phy.mjs uses indoors).
export function linkRate({ rxDbm, widthMHz = 20, nss = 2, margin = 0, usable = 0.65, nf = NOISE_FIGURE_DB }) {
  const snr = rxDbm - thermalNoiseDbm(widthMHz, nf), mcs = mcsForSinr(snr, { margin, widthMHz });
  const phy = mcs >= 0 ? phyRateMbps(mcs, { widthMHz, nss }) : 0;
  return { snrDb: snr, mcs, phyMbps: phy, usableMbps: phy * usable };
}

// Outage probability from multipath fading, Vigants-Barnett: Pu = 6.0e-7 a b f d^3 10^(-FM/10) with d in km and f in GHz (the original
// is 2.5e-6 with d in miles). VERIFY the constant against the source before quoting. a: terrain (4 smooth, 1 average, 0.25 mountainous);
// b: climate (0.5 hot humid or coastal inland average 0.25 dry mountain, 1 for the worst case); a * b is the product used here, an assumption set by the caller.
// This models multipath only, not rain (which matters above about 10 GHz) and not interference. Returns the fraction of time down (0 to 1) and the availability.
export function outage({ distKm, freqGHz, fadeMarginDb, a = 1, b = 0.5 }) {
  const pu = Math.min(1, 6.0e-7 * a * b * freqGHz * distKm ** 3 * 10 ** (-fadeMarginDb / 10));
  return { outage: pu, availability: 1 - pu, minutesPerYear: pu * 525960 };
}

// One call for a PtP design: budget, clearance, rate and outage together, with the verdicts a reader needs.
export function pointToPoint(o) {
  const b = linkBudget(o), c = clearance({ distKm: o.distKm, freqGHz: o.freqGHz, h1M: o.h1M, h2M: o.h2M, obstructionM: o.obstructionM, k: o.k }),
    r = linkRate({ rxDbm: b.rxDbm, widthMHz: o.widthMHz, nss: o.nss, margin: o.rateMarginDb ?? 6 }), p = outage({ distKm: o.distKm, freqGHz: o.freqGHz, fadeMarginDb: b.fadeMarginDb, a: o.a, b: o.b });
  const notes = [];
  if (b.fadeMarginDb < 0) notes.push('Received level is below receiver sensitivity: the link will not come up.');
  else if (b.fadeMarginDb < 10) notes.push('Fade margin under 10 dB: expect frequent drops in fading.');
  if (!c.ok) notes.push('Less than 60 percent of the first Fresnel zone is clear: expect loss beyond free space.');
  if (o.freqGHz > 10) notes.push('Above about 10 GHz rain fading matters and is not modelled here.');
  return { budget: b, clearance: c, rate: r, outage: p, notes };
}

// Point-to-multipoint: one sector serving subscribers at various distances. Each subscriber gets its own link budget and rate; the sector's
// airtime is shared, so the capacity a subscriber sees is its own link rate times its share of airtime (equal airtime per active subscriber,
// the simplest fair-time model), scaled by the share of subscribers active at once. activeShare is an assumption (often 0.1 to 0.3).
export function pointToMultipoint({ subscribers, freqGHz, txDbm, apGainDbi, cpeGainDbi, widthMHz = 20, nss = 2, miscLossDb = 2, activeShare = 0.2, rateMarginDb = 6 }) {
  const rows = subscribers.map((s) => { const b = linkBudget({ distKm: s.distKm, freqGHz, txDbm, txGainDbi: apGainDbi, rxGainDbi: cpeGainDbi, miscLossDb, widthMHz }), r = linkRate({ rxDbm: b.rxDbm, widthMHz, nss, margin: rateMarginDb }); return { ...s, rxDbm: b.rxDbm, fadeMarginDb: b.fadeMarginDb, mcs: r.mcs, linkMbps: r.usableMbps, up: b.fadeMarginDb >= 0 && r.mcs >= 0 }; });
  const up = rows.filter((r) => r.up), active = Math.max(1, Math.ceil(up.length * activeShare));
  const sectorMbps = up.length ? up.reduce((s, r) => s + r.linkMbps, 0) / up.length : 0; // mean link rate of the subscribers that connect
  return { rows: rows.map((r) => ({ ...r, typicalMbps: r.up ? r.linkMbps / active : 0 })), connected: up.length, total: rows.length, activeSubscribers: active, sectorMeanLinkMbps: sectorMbps, perActiveMbps: up.length ? sectorMbps / active : 0 };
}

// Mesh: end-to-end throughput along a chain of hops, each with its own link rate in Mbps. Single radio (all hops share one channel within earshot of
// each other): 1 / sum(1 / R_i), time-sharing along the path. Dual radio with separate backhaul channels per hop: the slowest hop (an optimistic
// ceiling, the usual reading when adjacent hops sit on different channels). The model assumes no other traffic on the mesh.
export function meshThroughput(hopMbps, { radios = 'single' } = {}) {
  if (!hopMbps.length || hopMbps.some((r) => !(r > 0))) return { mbps: 0, hops: hopMbps.length, bottleneck: hopMbps.length ? hopMbps.indexOf(Math.min(...hopMbps)) : -1 };
  const slowest = Math.min(...hopMbps), mbps = radios === 'dual' ? slowest : 1 / hopMbps.reduce((s, r) => s + 1 / r, 0);
  return { mbps, hops: hopMbps.length, bottleneck: hopMbps.indexOf(slowest), radios };
}

// A mesh chain from distances: each hop's budget and rate, then the end-to-end figure. hops: [{ distKm }], shared radio settings.
export function meshChain({ hops, freqGHz, txDbm, gainDbi, widthMHz = 40, nss = 2, miscLossDb = 2, radios = 'single', rateMarginDb = 6 }) {
  const rows = hops.map((h) => { const b = linkBudget({ distKm: h.distKm, freqGHz, txDbm, txGainDbi: gainDbi, rxGainDbi: gainDbi, miscLossDb, widthMHz }), r = linkRate({ rxDbm: b.rxDbm, widthMHz, nss, margin: rateMarginDb }); return { ...h, rxDbm: b.rxDbm, fadeMarginDb: b.fadeMarginDb, mcs: r.mcs, mbps: b.fadeMarginDb >= 0 ? r.usableMbps : 0 }; });
  return { rows, ...meshThroughput(rows.map((r) => r.mbps), { radios }) };
}
