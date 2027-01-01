// Coverage and interference grids for one floor, on the RF engine's own propagation (src/rf.js): log-distance loss
// (FSPL at 1 m + 30 log10 d), wall loss per room-box wall crossed, floor loss per floor, each AP's own Tx and the reference AP gain. Channels and duty come
// from rfReport rows (5 GHz; 6 GHz when the fleet is on). 2.4 GHz and fleet-off 6 GHz use plans made here (see ASSUMPTIONS). Pure: runs in Node.
// Signal offsets mirror rfReport: the 'client signal' offset moves the signals a client hears; interferers and carrier sense use the raw model.
import { clientPoint, rfReport, OUTDOOR_ARCHETYPES, idleArea, DEFAULT_RF, CCA, EXT_CHANNELS, POOLS, FLEET_CLASSES, apLevels, pathGeometry, apart, pathLossDb, AP_GAIN, LINK_MARGIN_DB, CLIENT_HEIGHT_M, channelRelation, rejectionDb, apTxDbm, attachWalls, pointInRoom } from '../../engine/src/rf.mjs';
import { thermalNoiseDbm, mcsForSinr, phyRateMbps } from '../../engine/src/phy.mjs';
import { planChannels, channelsFor } from '../../engine/src/channels.mjs';
import { hasPattern } from '../../engine/src/antenna.mjs';
import { activeSources, onChannel, deferChance, clash } from '../../engine/src/interferers.mjs';
import { isWired } from './wired.js';
import { cutOpenings, roomMarks } from './building.js';
import { LOOKS, STEP_DB, lookOf, rampAt, channelTint, smoothClass, smoothField, paintRequirement, paintRamp } from './looks.js';

export const BANDS = ['2.4', '5', '6'];
export const GAIN_DBI = { '2.4': AP_GAIN['2.4'] ?? 4.7, '5': AP_GAIN['5'] ?? 5.3, '6': AP_GAIN['6'] ?? 5.3 }; // reference AP per-band peak gain (typical values, an assumption)
export const DEFAULT_REQ = { primary: -67, secondary: -70, snr: 25, maxCochannel: 2 };
// IoT client class for the SSID view (ASSUMPTIONS, shown on screen): one band, a client transmit power and a link requirement. Uplink is the client
// heard at the best AP by reciprocal path loss (client Tx + AP gain - loss, client antenna 0 dBi), so an IoT cell passes only if both directions meet reqDbm. None of the three values is a measurement.
export const DEFAULT_IOT = { band: '2.4', txDbm: 14, reqDbm: -70 }; // 14 dBm = the laptop figure already used for FLEET_TX; -70 dBm is a placeholder requirement, set it from the device datasheet
// SSID view: the bands an SSID is offered on, and which APs carry it (an AP's own `ztp.ssids` list; an AP without one carries nothing). null when the model has no SSID data.
export const ssidChoices = (model) => ((model.ssids?.length && model.devices.some((d) => d.type === 'ap' && Array.isArray(d.ztp?.ssids))) ? model.ssids.map((x) => ({ name: x.name, bands: x.bands.filter((b) => BANDS.includes(b)) })) : null);
// Asset tracking: a tag can be placed where access points on its own floor hear it from around it. Published rule (a location design guide, read 2026-12-26,
// https://www3-realm.cisco.com/en/US/docs/solutions/Enterprise/Mobility/wifich5.html): heard at -75 dBm or better by three or more, with one within
// 70 ft in at least three of the four quadrants around the point. The tag's transmit power (tagTxDbm) is an ASSUMPTION; take it from its datasheet.
// It is a view option like the IoT class, not in DEFAULT_HM: nothing in the report uses it, so it must not move the design fingerprint.
export const LOCATE = { heardDbm: -75, rangeM: 21.3, directions: 3 };
// Cell size of a floor's map when the caller names none: 1 m, or 2 m where floor area x access points would keep a person waiting (a 245-AP stadium: 20 s at 1 m).
const VIEW_LIMIT = 5e6;
export function viewCell(model, f) {
  const on = (x) => x.campus === f.campus && x.building === f.building && x.floor === f.floor, area = (model.rooms || []).filter(on).reduce((n, r) => n + r.box[3] * r.box[5], 0);
  return area * model.devices.filter((d) => d.type === 'ap').length > VIEW_LIMIT ? 2 : 1;
}
const cellsText = (o, m) => { if (o.cell || !m) return `${o.cell ?? 1} m`; const c = [...new Set(floorsOf(m).map((f) => viewCell(m, f)))].sort(); return `${c.join(' or ') || 1} m`; };
export const DEFAULT_HM = { cell: 1, clientH: CLIENT_HEIGHT_M, heardDbm: -75, coDbm: CCA, req: DEFAULT_REQ };
// m (optional): the model, so the text names what this model actually uses (drawn walls, outdoor areas, foliage, directional antennas)
import { calibrationLabel } from './calibration.js';
export const ASSUMPTIONS = (s = DEFAULT_RF, o = DEFAULT_HM, m = null) => {
  const nw = m?.walls?.length ?? 0, out = (m?.rooms ?? []).some((r) => OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase())), nf = m?.foliage?.length ?? 0;
  const own = (m?.devices ?? []).filter((d) => d.type === 'ap' && d.gains && !hasPattern(d.antenna)).length, dir = (m?.devices ?? []).some((d) => hasPattern(d.antenna)), src = m ? activeSources(m) : [];
  return [
  ...(s.calInfo ? [calibrationLabel(s)] : []),
  `Indoor path model: FSPL at 1 m + 30 log10(d), ${nw ? `${nw} drawn wall segments with per-material, per-band loss (ITU-R P.2040 scaling)` : `${s.wallDb} dB per room-box wall crossed`}, ${s.floorDb} dB per floor; ${s.paths === '3d' ? 'between floors the straight 3D path is split at each slab and every floor counts the walls it crosses (3D paths)' : 'between floors the plan path is split at its midpoint (plan paths)'}; ${dir ? 'APs with an antenna pattern use it (3GPP TR 38.901 parametric, or the cuts from a pattern file), the rest omni' : 'omni antennas'}, reference AP gain 4.7 / 5.3 / 5.3 dBi (2.4 / 5 / 6 GHz, typical values)${own ? `; ${own} access ${own === 1 ? "point uses its model's" : "points use their model's"} published peak gain instead, the same in every direction` : ''}.`,
  ...(out ? [`Outdoor areas: ITU-R P.1411 site-general (${s.outdoorEnv ?? 'suburban'}), past a building the easier of the way over or round it (P.526 knife edge) and P.1411's own blocked-path figure; outdoor to indoor adds P.2109 building entry loss (${s.buildingType ?? 'traditional'}, median), or the walls crossed inside when they add up to more${nf ? `; ${nf} foliage areas add ITU-R P.833 vegetation loss` : ''}.`] : []),
  ...(src.length ? [`Interference sources switched on: ${src.map((x) => x.name).join(', ')}. Each adds its power times its share of the time on the channel; levels and activity are assumptions, not measurements.`] : []),
  `Client at ${o.clientH ?? 1} m above the floor, ${cellsText(o, m)} cells; only cells inside a ${out ? 'room or outdoor area' : 'room outline'} are modelled.`,
  'Noise: thermal at the channel width, NF 7 dB plus the noise-rise knob. SINR: same- and adjacent-channel APs other than the best server, weighted by their modelled duty; adjacent channels after 802.11 rejection.',
  '5 GHz channels and duty from the RF engine. 6 GHz: the engine\'s plan (fleet on) or the same planner run here. 2.4 GHz: a 1/6/11 plan made here; 2.4 and fleet-off 6 GHz reuse each AP\'s 5 GHz duty as a proxy.',
  ...(m?.import?.notes?.map((n) => `Imported plan: ${n}`) ?? []),
  ];
};
const mw = (d) => 10 ** (d / 10), dbm = (x) => 10 * Math.log10(x);
const WIDTH = (band, s) => (band === '5' ? s.width : band === '6' ? 40 : 20);

// ---------- floors and grid geometry ----------
export const floorKey = (f) => `${f.campus}-${f.building}-${f.floor}`;
export function floorsOf(model) {
  const seen = new Map();
  for (const r of model.rooms || []) { const k = floorKey(r); if (!seen.has(k)) seen.set(k, { campus: r.campus, building: r.building, floor: r.floor, key: k }); }
  return [...seen.values()].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })).map((f) => ({ ...f, label: `${model.campuses?.[f.campus]?.buildings?.[f.building]?.name ?? 'Building'} (${f.building}), floor ${f.floor}${Object.keys(model.campuses || {}).length > 1 ? ` · ${model.campuses[f.campus]?.name ?? f.campus}` : ''}` }));
}
// Per (cell, AP) geometry is independent of every RF knob except the path model (plan or 3d), so it is cached per building (its rooms and walls), floor and
// path model, one column of cells per AP: moving an AP recomputes its own column only. Interference sources are columns too.
// siteGround (metres, ground floor only): also predict the ground outside every room, between the buildings and this far around them. Those cells
// belong to one extra entry in rooms, { ground: true }, and count in no figure.
const GEO = new WeakMap(), KEEP_COLUMNS = 8; // moved APs leave old columns behind; keep a few so that an undo is quick
function floorGeometry(model, f, aps, cell, clientH, paths = 'plan', siteGround = 0) {
  attachWalls(model); // index wall segments and foliage before any geometry is cached
  const rooms = model.rooms || [], margin = siteGround > 0 && f.floor === 1 ? Math.ceil(siteGround / cell) * cell : 0;
  const sig = `${cell}|${clientH}|${paths}|${margin}|${rooms.length}|${(model.walls || []).length}|${(model.foliage || []).length}|${model.crowd ?? 1}`;
  let byFloor = GEO.get(rooms); if (!byFloor) GEO.set(rooms, (byFloor = new Map())); // by the rooms, not the model: an edit that keeps the building keeps the columns
  const key = `${floorKey(f)}|${margin}`; let G = byFloor.get(key);
  if (G?.sig !== sig || G.walls !== model.walls || G.foliage !== model.foliage) {
    const mine = rooms.filter((r) => r.campus === f.campus && r.building === f.building && r.floor === f.floor), y0 = Math.min(...mine.map((r) => r.box[1]));
    const x0 = Math.min(...mine.map((r) => r.box[0])) - margin, z0 = Math.min(...mine.map((r) => r.box[2])) - margin, x1 = Math.max(...mine.map((r) => r.box[0] + r.box[3])) + margin, z1 = Math.max(...mine.map((r) => r.box[2] + r.box[5])) + margin;
    const nx = Math.max(1, Math.ceil((x1 - x0) / cell - 1e-9)), nz = Math.max(1, Math.ceil((z1 - z0) / cell - 1e-9)), nc = nx * nz, room = new Int16Array(nc).fill(-1), pts = new Array(nc).fill(null);
    const ground = margin ? mine.push({ campus: f.campus, building: f.building, floor: f.floor, name: 'Open ground', archetype: 'outdoor', ground: true, box: [x0, y0, z0, x1 - x0, 2.5, z1 - z0] }) - 1 : -1, other = margin ? rooms.filter((r) => r.floor === f.floor && r.campus === f.campus && r.building !== f.building) : [];
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = k * nx + i, x = x0 + (i + 0.5) * cell, z = z0 + (k + 0.5) * cell; let ri = mine.findIndex((r) => !r.ground && pointInRoom(r, x, z)); if (ri < 0 && ground >= 0 && !other.some((r) => pointInRoom(r, x, z))) ri = ground;
      room[c] = ri; if (ri < 0) continue;
      pts[c] = { ...clientPoint(model, mine[ri], x, z, clientH), ...(ri === ground ? { outdoor: true } : {}) };
    }
    G = { sig, walls: model.walls, foliage: model.foliage, x0, z0, x1, z1, nx, nz, nc, cell, y: y0, rooms: mine, room, pts, columns: new Map() }; byFloor.set(key, G);
  }
  const column = (a) => { const k = `${a.id}:${a.pos}:${a.floor}:${a.campus}:${a.room}:${a.outdoor}:${a.antenna || a.gains ? JSON.stringify([a.antenna, a.gains]) : ''}`; let g = G.columns.get(k); if (g) G.columns.delete(k); else { g = new Array(G.nc); for (let c = 0; c < G.nc; c++) if (G.pts[c]) g[c] = pathGeometry(G.pts[c], a, rooms, paths); } G.columns.set(k, g); return g; };
  const sources = activeSources(model).filter((x) => x.pos && x.kind !== 'radar' && !apart(x, f)), geo = aps.map(column), srcGeo = sources.map(column);
  for (const k of G.columns.keys()) { if (G.columns.size <= aps.length + sources.length + KEEP_COLUMNS) break; G.columns.delete(k); }
  const { columns, pts, walls, foliage, ...out } = G; return { ...out, geo, sources, srcGeo };
}

// ---------- channels and duty per band ----------
// From the rfReport rows: 5 GHz channel and duty; 6 GHz channel and duty (duty = airtime need, load x share) when the fleet is on.
function bandPlan(model, s, aps, report, band, rooms) {
  const rows = new Map(report.rows.map((r) => [r.id, r])), d5 = aps.map((a) => rows.get(a.id)?.duty ?? 0);
  if (band === '5') return { ch: aps.map((a) => rows.get(a.id)?.channel ?? null), duty: d5, source: 'engine' };
  if (band === '6') {
    if (aps.every((a) => rows.get(a.id)?.six)) return { ch: aps.map((a) => rows.get(a.id).six.channel), duty: aps.map((a) => { const x = rows.get(a.id).six; return Math.min(1, x.load * x.share); }), source: 'engine' };
    const L6 = apLevels(aps, s, model, '6'), plan = planChannels(aps.map((a) => a.id), (i, j) => mw(L6[i][j]) + mw(L6[j][i]), channelsFor('6', 40), { band: '6', width: 40, rejectDb: rejectionDb }); // as rf.js does with the fleet on
    return { ch: aps.map((a) => plan.channels.get(a.id)), duty: d5, source: 'heatmap plan, 5 GHz duty as proxy' };
  }
  const e = aps.map((a) => apTxDbm(a, model, '2.4') + (s.power || 0) + GAIN_DBI['2.4']), L = aps.map((a, i) => aps.map((b, j) => (i === j ? -Infinity : e[j] - pathLossDb(pathGeometry(a, b, rooms, s.paths), '2.4', s))));
  const plan = planChannels(aps.map((a) => a.id), (i, j) => mw(L[i][j]) + mw(L[j][i]), [1, 6, 11], { band: '2.4', width: 20, rejectDb: rejectionDb });
  return { ch: aps.map((a) => plan.channels.get(a.id)), duty: d5, source: 'heatmap 1/6/11 plan, 5 GHz duty as proxy' };
}
// Rate class: the fleet's largest class (6 GHz: largest 6 GHz-capable class), else 802.11ax at the client-streams setting.
function rateClass(s, band, width) {
  if (!s.fleet) return { std: 'ax', nss: s.nss, w: width, label: `${s.nss}SS 802.11ax` };
  const sum = Object.values(s.fleet.shares).reduce((x, y) => x + y, 0) || 1, cand = FLEET_CLASSES.filter((k) => (band !== '6' || k.sixGhz) && (s.fleet.shares[k.id] || 0) > 0);
  const k = cand.sort((a, b) => (s.fleet.shares[b.id] || 0) - (s.fleet.shares[a.id] || 0))[0];
  if (!k) return { std: 'ax', nss: s.nss, w: width, label: `${s.nss}SS 802.11ax` };
  const nss = Math.min(s.nss, k.streams); return { std: k.std, nss, w: Math.min(width, k.maxWidth), label: `${k.name}, ${nss}SS (${Math.round(((s.fleet.shares[k.id] || 0) / sum) * 100)}% of fleet)` };
}

// ---------- the grid ----------
// f: { campus, building, floor }. o: DEFAULT_HM keys plus bands, report (an rfReport result for s; computed if absent), channels ({ band: Map id->ch }) to override.
const onFloor = (x, f) => x.campus === f.campus && x.building === f.building && x.floor === f.floor;
export function heatmap(model, s = DEFAULT_RF, f, o = {}) {
  s = { ...DEFAULT_RF, ...s }; o = { tagTxDbm: DEFAULT_IOT.txDbm, ...DEFAULT_HM, ...o, cell: o.cell ?? viewCell(model, f), req: { ...DEFAULT_REQ, ...(o.req || {}) } };
  const aps = model.devices.filter((d) => d.type === 'ap'), rooms = model.rooms || [], G = floorGeometry(model, f, aps, o.cell, o.clientH, s.paths, o.siteGround), report = o.report || rfReport(model, s);
  const off = s.rssi - DEFAULT_RF.rssi, n = aps.length, nc = G.nc, bands = {};
  const sel = o.ssid ? (model.ssids || []).find((x) => x.name === o.ssid) : null; if (o.ssid && !sel) throw new Error(`unknown SSID "${o.ssid}"`);
  const serves = aps.map((a) => !sel || (Array.isArray(a.ztp?.ssids) && a.ztp.ssids.includes(sel.name)));
  if (o.iot) { o.iot = { ...DEFAULT_IOT, ...o.iot }; o.req = { ...o.req, iot: o.iot.reqDbm }; }
  for (const band of (o.bands || BANDS).filter((b) => !sel || sel.bands.includes(b))) {
    const iotHere = !!o.iot && o.iot.band === band;
    const width = WIDTH(band, s), plan = bandPlan(model, s, aps, report, band, rooms), ov = o.channels?.[band];
    const ch = ov ? aps.map((a, j) => (ov.has(a.id) ? ov.get(a.id) : plan.ch[j])) : plan.ch, duty = plan.duty;
    const eirp = aps.map((a) => apTxDbm(a, model, band) + (s.power || 0) + GAIN_DBI[band]), near = aps.map((a) => onFloor(a, f)), on = aps.map((_, j) => ch[j] != null);
    const noise = thermalNoiseDbm(width, 7 + (s.noiseRise || 0)), noiseMw = mw(noise), rc = rateClass(s, band, width);
    const ext = band === '5' && s.ext > -95 ? EXT_CHANNELS[s.extSet].map((c) => ({ ch: c, w: POOLS[40].std.includes(c) || POOLS[40].dfs.includes(c) ? 40 : 20, dbm: s.ext })) : [];
    const rej = new Map(), relOf = (a, b) => { const k = `${a}|${b}`; let v = rej.get(k); if (v == null) rej.set(k, (v = channelRelation(band, a, width, b, width))); return v; };
    const extI = new Map(); const extAt = (c) => { let v = extI.get(c); if (v == null) extI.set(c, (v = ext.reduce((x, e) => x + s.duty * mw(e.dbm - rejectionDb(channelRelation(band, c, width, e.ch, e.w))), 0))); return v; };
    const srcOn = new Map(), srcAt = (c) => { let v = srcOn.get(c); if (!v) srcOn.set(c, (v = G.sources.map((x, q) => ({ q, h: onChannel(x, band, c, width) })).filter((e) => e.h))); return v; }; // the sources that reach a channel
    const waits = aps.map((a, j) => new Map(ch[j] == null ? [] : srcAt(ch[j]).map(({ q, h }) => [q, h.co ? deferChance(G.sources[q], G.sources[q].eirpDbm - pathLossDb(pathGeometry(a, G.sources[q], rooms, s.paths), band, s) + h.offsetDb, s.shadowDb) : 0]))); // the chance that each AP hears each source and waits
    const levels = new Float32Array(n * nc).fill(NaN), L = {
      interference: new Float32Array(nc).fill(NaN),
      primary: new Float32Array(nc).fill(NaN), secondary: new Float32Array(nc).fill(NaN), best: new Int16Array(nc).fill(-1), second: new Int16Array(nc).fill(-1), heard: new Uint8Array(nc), locate: new Uint8Array(nc),
      ...(iotHere ? { iotUp: new Float32Array(nc).fill(NaN), iotLink: new Float32Array(nc).fill(NaN) } : {}), snr: new Float32Array(nc).fill(NaN), sinr: new Float32Array(nc).fill(NaN), cochannel: new Uint8Array(nc), channel: new Int16Array(nc).fill(-1), rate: new Float32Array(nc).fill(NaN), margin: new Float32Array(nc).fill(NaN), pass: new Uint8Array(nc) };
    for (let c = 0; c < nc; c++) {
      if (G.room[c] < 0) continue;
      let b1 = -1, b2 = -1, v1 = -Infinity, v2 = -Infinity, heard = 0, around = 0; const ax = G.x0 + ((c % G.nx) + 0.5) * G.cell, az = G.z0 + (Math.floor(c / G.nx) + 0.5) * G.cell;
      for (let j = 0; j < n; j++) {
        const v = eirp[j] - pathLossDb(G.geo[j][c], band, s); levels[j * nc + c] = v;
        if (on[j] && near[j]) { // the tag as this AP hears it: tag Tx + AP receive gain - path loss, as for the IoT uplink. Any SSID: a tag need not join to be heard
          const dx = aps[j].pos[0] - ax, dz = aps[j].pos[2] - az;
          if (dx * dx + dz * dz <= LOCATE.rangeM ** 2 && v - eirp[j] + GAIN_DBI[band] + o.tagTxDbm >= LOCATE.heardDbm) around |= 1 << ((dx >= 0 ? 1 : 0) + (dz >= 0 ? 2 : 0));
        }
        if (!on[j] || !serves[j]) continue; // APs not carrying the SSID still interfere below
        if (v + off >= o.heardDbm) heard++;
        if (v > v1) { v2 = v1; b2 = b1; v1 = v; b1 = j; } else if (v > v2) { v2 = v; b2 = j; }
      }
      L.heard[c] = heard; L.locate[c] = (around & 1) + ((around >> 1) & 1) + ((around >> 2) & 1) + (around >> 3); if (b1 < 0) continue;
      let I = 0, co = 0; const cb = ch[b1];
      for (let j = 0; j < n; j++) { if (j === b1 || !on[j]) continue; const v = levels[j * nc + c], k = relOf(cb, ch[j]); I += duty[j] * mw(v - rejectionDb(k)); if (k === 0 && v >= o.coDbm) co++; }
      I += extAt(cb); for (const { q, h } of srcAt(cb)) I += h.duty * clash(G.sources[q], waits[b1].get(q)) * mw(G.sources[q].eirpDbm - pathLossDb(G.srcGeo[q][c], band, s) + h.offsetDb);
      const p = v1 + off, q = b2 >= 0 ? v2 + off : NaN, snr = p - noise, sinr = p - dbm(noiseMw + I), mcs = mcsForSinr(sinr, { margin: LINK_MARGIN_DB, std: rc.std, widthMHz: rc.w });
      L.interference[c] = I > 0 ? dbm(I) : NaN; L.primary[c] = p; L.secondary[c] = q; L.best[c] = b1; L.second[c] = b2; L.snr[c] = snr; L.sinr[c] = sinr; L.cochannel[c] = co; L.channel[c] = cb; L.margin[c] = b2 >= 0 ? v1 - v2 : NaN;
      if (iotHere) { L.iotUp[c] = v1 - apTxDbm(aps[b1], model, band) - (s.power || 0) + o.iot.txDbm; L.iotLink[c] = Math.min(p, L.iotUp[c]); } // uplink: client Tx + AP receive gain (the same GAIN_DBI as its downlink) - path loss; client antenna taken as 0 dBi
      L.rate[c] = mcs >= 0 ? phyRateMbps(mcs, { widthMHz: rc.w, nss: rc.nss, std: rc.std }) : 0;
      L.pass[c] = (p >= o.req.primary ? 1 : 0) | (q >= o.req.secondary ? 2 : 0) | (snr >= o.req.snr ? 4 : 0) | (co <= o.req.maxCochannel ? 8 : 0);
    }
    const inside = []; for (let c = 0; c < nc; c++) if (G.room[c] >= 0 && !G.rooms[G.room[c]].ground && !idleArea(G.rooms[G.room[c]])) inside.push(c);
    const pct = (bit) => (inside.length ? (100 * inside.filter((c) => (L.pass[c] & bit) === bit).length) / inside.length : 0), med = (arr) => { const v = inside.map((c) => arr[c]).filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const pctOf = (f) => (inside.length ? (100 * inside.filter(f).length) / inside.length : 0);
    const sourceAirtime = aps.map((a, j) => (ch[j] == null ? 0 : Math.min(1, srcAt(ch[j]).reduce((x, { q, h }) => x + h.duty * waits[j].get(q), 0)))); // the share of time each AP waits for them
    const inUse = [...new Set(ch.filter((x) => x != null))].sort((x, y) => x - y);
    const iotPct = iotHere ? { reqDbm: o.iot.reqDbm, txDbm: o.iot.txDbm, down: pctOf((c) => L.primary[c] >= o.iot.reqDbm), up: pctOf((c) => L.iotUp[c] >= o.iot.reqDbm), link: pctOf((c) => L.iotLink[c] >= o.iot.reqDbm) } : null;
    bands[band] = { band, width, noise, rateClass: rc, plan: plan.source, ch, duty, inUse, levels, ssid: sel?.name ?? null, serves, sourceAirtime, ...L,
      maxRate: phyRateMbps(11, { widthMHz: rc.w, nss: rc.nss, std: rc.std === 'ac' ? 'ax' : rc.std }),
      stats: { ...(iotPct ? { iot: iotPct } : {}), cells: inside.length, areaM2: inside.length * o.cell * o.cell, pct: { primary: pct(1), secondary: pct(2), snr: pct(4), cochannel: pct(8), all: pct(15), locate: pctOf((c) => L.locate[c] >= LOCATE.directions) }, median: { primary: med(L.primary), sinr: med(L.sinr), cochannel: med(L.cochannel) } } };
  }
  return { floor: { campus: f.campus, building: f.building, floor: f.floor, key: floorKey(f) }, settings: s, opts: o, ...G, geo: undefined, srcGeo: undefined, sources: G.sources.map((q) => ({ id: q.id, kind: q.kind, name: q.name, x: q.pos[0], z: q.pos[2], here: onFloor({ campus: q.campus, building: q.building ?? f.building, floor: q.floor }, f) })), walls: (model.walls || []).filter((w) => w.boundary && onFloor(w, f)), doors: (model.doors || []).filter((d) => onFloor(d, f)), wired: model.devices.filter(isWired).map((d) => ({ id: d.id, type: d.type, x: d.pos[0], z: d.pos[2], here: d.campus === f.campus && d.building === f.building && d.floor === f.floor })), aps: aps.map((a, j) => ({ id: a.id, j, x: a.pos[0], z: a.pos[2], group: a.group ?? 'A', here: a.campus === f.campus && a.building === f.building && a.floor === f.floor })), bands };
}
// Cell at a plan point (metres), or -1 outside the grid or outside every room.
export function cellAt(res, x, z) { const i = Math.floor((x - res.x0) / res.cell), k = Math.floor((z - res.z0) / res.cell); if (i < 0 || k < 0 || i >= res.nx || k >= res.nz) return -1; const c = k * res.nx + i; return res.room[c] >= 0 ? c : -1; }

// ---------- layers and colour ----------
// Colours, steps and lines come from looks.js: 'light' (contour sheet, also printed reports) or 'dark' (night thermal). Both ramps are monotone in
// luminance, so they survive grayscale. Channels have no hue: a neutral tint each, the number written at the AP. Pass is solid, fail is hatched, with the words
// in the legend.
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const LAYERS = [
  { id: 'primary', name: 'Primary signal (best AP)', unit: 'dBm', kind: 'seq', domain: [-85, -45], req: 'primary' },
  { id: 'secondary', name: 'Secondary signal (2nd best AP)', unit: 'dBm', kind: 'seq', domain: [-85, -45], req: 'secondary' },
  { id: 'heard', name: 'APs heard above threshold', unit: 'APs', kind: 'count', max: 6, knob: 'heardDbm' },
  { id: 'locate', name: 'Asset tracking (directions with an AP that hears a tag)', unit: 'of 4', kind: 'count', max: 4, req: 'locate' },
  { id: 'snr', name: 'SNR', unit: 'dB', kind: 'seq', domain: [0, 50], req: 'snr' },
  { id: 'sinr', name: 'SINR', unit: 'dB', kind: 'seq', domain: [0, 50] },
  { id: 'cochannel', name: 'Co-channel overlap', unit: 'APs', kind: 'count', max: 5, reverse: true, knob: 'coDbm', req: 'maxCochannel' },
  { id: 'channel', name: 'Channel plan (best AP)', unit: '', kind: 'cat' },
  { id: 'rate', name: 'Data rate (PHY, from SINR)', unit: 'Mbps', kind: 'seq' },
  { id: 'margin', name: 'Ownership margin (best minus 2nd)', unit: 'dB', kind: 'seq', domain: [0, 20] },
  { id: 'req', name: 'Requirement pass/fail', unit: '', kind: 'pass' },
];
// Only present on a band result when the SSID view has an IoT class on that band (heatmap option `iot`); not in LAYERS, so existing views are unchanged.
export const IOT_LAYER = { id: 'iotLink', name: 'IoT link (weaker direction)', unit: 'dBm', kind: 'seq', domain: [-85, -45], req: 'iot' };
export const layerOf = (id) => [...LAYERS, IOT_LAYER].find((l) => l.id === id) || LAYERS[0];
// The requirement a layer is judged against, or null. Such a layer is coloured by distance from it, so the picture moves with the slider.
export const requirementOf = (l, req) => (l.kind === 'seq' && l.req && Number.isFinite(req?.[l.req]) ? req[l.req] : null);
// The floor worth looking at first: the lowest share of area meeting the primary requirement (the first floor on a tie).
export function weakestFloor(results, band) {
  let best = 0; results.forEach((r, i) => { if (r.bands[band].stats.pct.primary < results[best].bands[band].stats.pct.primary) best = i; }); return best;
}
// Percent of area: whole numbers, except that anything short of 100 (or above 0) never rounds to it
export const fmtPct = (v) => (v === 100 || v === 0 ? `${v}%` : v > 99.5 ? `${Math.min(99.9, v).toFixed(1)}%` : v < 0.5 ? `${Math.max(0.1, v).toFixed(1)}%` : `${Math.round(v)}%`);
// Signal ramps span -85 to -45 dBm: wide enough for edges and holes, narrow enough that a floor sitting between -50 and -65 uses most of the
// ramp instead of one band of it; the -67 dBm requirement lands mid-ramp. Values outside clamp to the ends (the legend says so).
const domainOf = (l, B) => (l.id === 'rate' ? [0, Math.round(B.maxRate)] : l.domain);
export const channelColor = (B, chn, look = 'light') => { const i = B.inUse.indexOf(chn); return i < 0 ? null : { color: `#${channelTint(look, i, B.inUse.length).map((v) => v.toString(16).padStart(2, '0')).join('')}` }; };
// RGBA per cell (one pixel per cell, row-major from the grid origin) and a hatch mask for cells that need texture.
export function colorize(res, band, layerId, look = 'light') {
  const B = res.bands[band], l = layerOf(layerId), px = new Uint8ClampedArray(res.nc * 4), hatch = new Uint8Array(res.nc), [d0, d1] = l.kind === 'seq' ? domainOf(l, B) : [0, 1];
  const K = lookOf(look), pf = hex(K.pass), ff = hex(K.fail), cc = new Map(B.inUse.map((x) => [x, hex(channelColor(B, x, look).color)]));
  for (let c = 0; c < res.nc; c++) {
    if (res.room[c] < 0) continue; let rgb = null;
    if (l.kind === 'seq') { const v = B[l.id][c]; if (Number.isFinite(v)) rgb = rampAt(look, (v - d0) / (d1 - d0)); }
    else if (l.kind === 'count') { const v = Math.min(l.max, B[l.id][c]) / l.max; rgb = rampAt(look, l.reverse ? 1 - v : v); }
    else if (l.kind === 'cat') { const k = B.channel[c]; if (k >= 0) rgb = cc.get(k); }
    else { const ok = B.pass[c] === 15; rgb = ok ? pf : ff; hatch[c] = ok ? 0 : 1; }
    if (!rgb) continue; px.set([rgb[0], rgb[1], rgb[2], 255], c * 4);
  }
  return { px, hatch };
}
// Legend description shared by the plan view, the 3D drape and the report: title with unit, ramp or swatches, threshold and requirement words.
export function legend(res, band, layerId, look = 'light') {
  const B = res.bands[band], l = layerOf(layerId), o = res.opts, R = o.req, K = lookOf(look), title = `${l.name}${l.unit ? ` (${l.unit})` : ''} · ${band} GHz, ${B.width} MHz`;
  const P = B.stats.pct, reqTxt = { primary: `Requirement ${R.primary} dBm or better: ${fmtPct(P.primary)} of area`, secondary: `Requirement ${R.secondary} dBm or better: ${fmtPct(P.secondary)} of area`, snr: `Requirement ${R.snr} dB or better: ${fmtPct(P.snr)} of area`, maxCochannel: `Requirement ${R.maxCochannel} or fewer: ${fmtPct(P.cochannel)} of area` }[l.req] || '';
  const req = requirementOf(l, R);
  if (req != null) {
    const [lo, hi] = K.span, at = (x) => (x - lo) / (hi - lo), pc = (x) => `${+(100 * at(x)).toFixed(1)}%`;
    const css = K.stepped ? `linear-gradient(90deg,${K.stops.map((q, i) => `${q.color} ${pc(q.at)} ${i + 1 < K.stops.length ? pc(K.stops[i + 1].at) : '100%'}`).join(',')})` : `linear-gradient(90deg,${K.stops.map((q) => `${q.color} ${pc(q.at)}`).join(',')})`;
    const ticks = [lo, hi].map((x) => ({ t: at(x), label: `${req + x}${x === hi ? ` ${l.unit}` : ''}` }));
    const how = K.stepped ? `Each step is ${STEP_DB} dB; lines carry their value. Red hatching is short of the requirement.` : `Greener is stronger. The heavy line is where the requirement is met; thin lines are ${STEP_DB} dB apart.`;
    return { title, kind: 'scale', css, hatch: K.stepped ? { to: at(0), color: K.hatch } : null, mark: { t: at(0), color: K.line, label: `${req} required` }, ticks, note: `${how} ${reqTxt}`.trim() };
  }
  if (l.kind === 'seq') { const [d0, d1] = domainOf(l, B); return { title, kind: 'ramp', stops: K.ramp, ticks: [0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, label: String(Math.round(d0 + (d1 - d0) * t)) })), note: [l.id === 'rate' ? `Client: ${B.rateClass.label}. Values clamp at the ends.` : `Greener is better. Values clamp at the ends.`, reqTxt].filter(Boolean).join(' ') }; }
  if (l.id === 'locate') return { title, kind: 'swatch', items: Array.from({ length: 5 }, (_, i) => ({ color: `rgb(${rampAt(look, i / 4)})`, label: String(i) })), note: `Counts the directions (four quarters around each point) with an access point on this floor within ${Math.round(LOCATE.rangeM)} m that hears a ${o.tagTxDbm} dBm tag at ${LOCATE.heardDbm} dBm or better. Requirement ${LOCATE.directions} or more: ${fmtPct(P.locate)} of area. The tag power is an assumption.` };
  if (l.kind === 'count') { const k = l.knob === 'heardDbm' ? `APs at ${o.heardDbm} dBm or better` : `same-channel APs other than the best, heard at ${o.coDbm} dBm or better`; return { title, kind: 'swatch', items: Array.from({ length: l.max + 1 }, (_, i) => ({ color: `rgb(${rampAt(look, l.reverse ? 1 - i / l.max : i / l.max)})`, label: i === l.max ? `${i}+` : String(i) })), note: [`Counts ${k}.`, reqTxt].filter(Boolean).join(' ') }; }
  if (l.kind === 'cat') return { title, kind: 'swatch', items: [...B.inUse.map((x) => ({ ...channelColor(B, x, look), label: `ch ${x}` })), { color: K.hatch, line: true, label: 'same channel meets' }], note: `The number at each AP is its channel; each outlined area is served by one AP. Plan: ${B.plan === 'engine' ? 'from the RF engine' : B.plan}.` };
  return { title, kind: 'swatch', items: [{ color: K.pass, label: 'PASS (solid)' }, { color: K.fail, hatch: K.hatch, label: 'FAIL (hatched)' }], note: `PASS needs all of: primary ${R.primary} dBm, secondary ${R.secondary} dBm, SNR ${R.snr} dB, ${R.maxCochannel} or fewer co-channel APs. ${fmtPct(P.all)} of area passes.` };
}
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hatchCss = (c) => `repeating-linear-gradient(135deg,transparent 0 3px,${c} 3px 4.3px)`;
// Legend as an HTML string with inline styles (no stylesheet needed), for the plan view and the report. Text follows the page's own ink and mute.
export function legendHtml(lg) {
  const mute = 'var(--mute,#565A66)', box = `display:inline-block;width:14px;height:11px;border:1px solid ${mute};vertical-align:-1px;margin-right:4px`, num = 'font-variant-numeric:tabular-nums';
  const tick = (t, s, x = '') => `<span style="position:absolute;white-space:nowrap;left:${+(100 * t).toFixed(1)}%;transform:translateX(${t <= 0 ? 0 : t >= 1 ? -100 : -50}%);${x}">${esc(s)}</span>`;
  const body = lg.kind === 'scale'
    ? `<div style="position:relative;height:18px;font-size:12px;${num}">${tick(lg.mark.t, lg.mark.label, 'font-weight:600')}</div><div style="position:relative;height:13px;margin-top:4px;border:1px solid ${mute};background:${lg.css}">${lg.hatch ? `<i style="position:absolute;inset:0 auto 0 0;width:${+(100 * lg.hatch.to).toFixed(1)}%;background:${hatchCss(lg.hatch.color)}"></i>` : ''}<i style="position:absolute;left:${+(100 * lg.mark.t).toFixed(1)}%;top:-5px;width:3px;height:21px;margin-left:-1px;background:${lg.mark.color}"></i></div><div style="position:relative;height:18px;margin-top:6px;font-size:12px;color:${mute};${num}">${lg.ticks.map((t) => tick(t.t, t.label)).join('')}</div>`
    : lg.kind === 'ramp'
      ? `<div style="height:13px;border:1px solid ${mute};background:linear-gradient(90deg,${lg.stops.join(',')})"></div><div style="display:flex;justify-content:space-between;margin-top:4px;font-size:12px;color:${mute};${num}">${lg.ticks.map((t) => `<span>${esc(t.label)}</span>`).join('')}</div>`
      : `<div style="display:flex;flex-wrap:wrap;gap:3px 10px;font-size:12px">${lg.items.map((i) => `<span><i style="${i.line ? 'display:inline-block;width:16px;height:3px;vertical-align:3px;margin-right:4px' : box};background:${i.hatch ? `${hatchCss(typeof i.hatch === 'string' ? i.hatch : '#1C1E26')},` : ''}${i.color}"></i>${esc(i.label)}</span>`).join('')}</div>`;
  return `<div class="hmlg"><b style="display:block;font-size:12.5px;margin-bottom:3px">${esc(lg.title)}</b>${body}<div style="font-size:12px;color:${mute};margin-top:3px">${esc(lg.note)}</div></div>`;
}

// ---------- painter (needs a 2D context; browser only) ----------
// The one access point symbol: a ceiling unit seen from below. White body, dark outline, a thin ring and a centre point.
export function apSymbol(ctx, x, y, r, K = LOOKS.light) {
  const ink = K.contents, disc = (q) => { ctx.beginPath(); ctx.arc(x, y, q, 0, 7); }; ctx.save(); ctx.setLineDash([]);
  disc(r + 1.4); ctx.fillStyle = K.halo; ctx.fill(); disc(r); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = Math.max(1, r * 0.2); ctx.strokeStyle = ink; ctx.stroke();
  if (r >= 5) { disc(r * 0.58); ctx.lineWidth = Math.max(0.6, r * 0.09); ctx.globalAlpha = 0.6; ctx.stroke(); ctx.globalAlpha = 1; }
  disc(r * (r >= 5 ? 0.2 : 0.62)); ctx.fillStyle = ink; ctx.fill(); ctx.restore();
}
function roomPath(ctx, r, X, Z, ppm) {
  if (r.polygon?.length >= 3) {
    ctx.moveTo(X(r.polygon[0][0]), Z(r.polygon[0][1]));
    for (let i = 1; i < r.polygon.length; i++) ctx.lineTo(X(r.polygon[i][0]), Z(r.polygon[i][1]));
    ctx.closePath();
  } else ctx.rect(X(r.box[0]), Z(r.box[2]), r.box[3] * ppm, r.box[5] * ppm);
}
const SANS = '"IBM Plex Sans",-apple-system,"Helvetica Neue",Arial,sans-serif', MONO = '"IBM Plex Mono","SF Mono",ui-monospace,Menlo,monospace';
const outdoors = (r) => OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase());
// Room contents, walls and doors of a generated site (building.js), in the ink of the look so they sit over any field colour. Contents are drawn only.
function paintBuilding(ctx, res, X, Z, ppm, K, stroke) {
  const path = (pts) => { ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); };
  ctx.save(); ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = K.contents; ctx.lineWidth = Math.min(1.8, Math.max(0.6, ppm * 0.09)) * stroke; // contents are dark in both looks: white does not show on the bright greens
  for (const r of res.rooms) for (const m of roomMarks(r)) {
    if (m.line) { ctx.globalAlpha = 0.38; path(m.line); ctx.stroke(); continue; }
    const [x, z, w, d] = m.box; if (Math.min(w, d) * ppm < 1.6) continue; // too small to read at this scale
    ctx.globalAlpha = 0.07; ctx.fillRect(X(x), Z(z), w * ppm, d * ppm); ctx.globalAlpha = 0.34; ctx.strokeRect(X(x), Z(z), w * ppm, d * ppm);
  }
  ctx.globalAlpha = 1; ctx.lineCap = 'square'; const walls = cutOpenings(res.walls, res.doors), wide = (w) => Math.max(w.ext || w.shield ? 2.4 * stroke : 1.2 * stroke, w.t * ppm);
  ctx.strokeStyle = K.halo; for (const w of walls) { ctx.lineWidth = wide(w) + 2 * stroke; path([w.a, w.b]); ctx.stroke(); }
  ctx.strokeStyle = K.ink; for (const w of walls) { ctx.lineWidth = wide(w); path([w.a, w.b]); ctx.stroke(); }
  ctx.lineCap = 'butt'; ctx.lineWidth = Math.max(0.7, ppm * 0.06) * stroke;
  if (ppm >= 5) for (const d of res.doors) {
    const [ax, az] = d.a, [bx, bz] = d.b, [ix, iz] = d.into, L = Math.hypot(bx - ax, bz - az); if (d.kind === 'open') continue;
    if (d.kind === 'roll') { ctx.setLineDash([3, 2]); path([d.a, d.b]); ctx.stroke(); ctx.setLineDash([]); continue; }
    const leaf = (hx, hz, tx, tz, r) => { path([[hx, hz], [hx + ix * r, hz + iz * r]]); ctx.stroke(); const a0 = Math.atan2(iz, ix), a1 = Math.atan2(tz - hz, tx - hx); let t = a1 - a0; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.arc(X(hx), Z(hz), r * ppm, a0, a0 + t, t < 0); ctx.stroke(); ctx.globalAlpha = 1; };
    if (d.kind === 'double') { leaf(ax, az, bx, bz, L / 2); leaf(bx, bz, ax, az, L / 2); } else leaf(ax, az, bx, bz, L);
  }
  ctx.restore();
}
// The layers without a smooth field: serving areas by channel, counts, and pass or fail.
function paintClasses(res, B, l, look, w, h, dpr) {
  const K = lookOf(look), cat = l.kind === 'cat', V = cat ? B.best : l.kind === 'count' ? B[l.id].map((v) => Math.min(l.max, v)) : B.pass.map((v) => (v === 15 ? 1 : 0));
  const C = smoothClass(res, V, w, h), out = new Uint8ClampedArray(w * h * 4), red = hex(K.hatch), line = hex(K.dim), s1 = Math.max(1, Math.round(dpr)), s2 = 2 * s1;
  const paint = (k) => (cat ? channelTint(look, Math.max(0, B.inUse.indexOf(B.ch[k])), B.inUse.length) : l.kind === 'count' ? rampAt(look, l.reverse ? 1 - k / l.max : k / l.max) : hex(k ? K.pass : K.fail));
  const fill = Array.from({ length: Math.max(0, ...V) + 1 }, (_, k) => paint(k)), thin = cat ? fill.map((c) => c.map((v, n) => (v + line[n]) / 2)) : null, ch = B.ch;
  for (let j = 0, p = 0; j < h; j++) for (let i = 0; i < w; i++, p++) {
    const k = C[p]; if (k < 0) continue; let c = fill[k];
    if (l.kind === 'pass' && !k && ((i + j) / dpr) % 7 < 1.3) c = red;
    if (cat) { // the edge between two serving areas: thin, or a heavier red where both are on one channel
      const L = i >= s2 ? C[p - s2] : k, R = i + s2 < w ? C[p + s2] : k, U = j >= s2 ? C[p - s2 * w] : k, D = j + s2 < h ? C[p + s2 * w] : k;
      if (L !== k || R !== k || U !== k || D !== k) {
        const same = (q) => q !== k && q >= 0 && ch[q] === ch[k], other = (q) => q !== k && q >= 0;
        if (same(L) || same(R) || same(U) || same(D)) c = red;
        else if ((i >= s1 && other(C[p - s1])) || (i + s1 < w && other(C[p + s1])) || (j >= s1 && other(C[p - s1 * w])) || (j + s1 < h && other(C[p + s1 * w]))) c = thin[k];
      }
    }
    const o = p * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
  }
  return out;
}
// Draws one floor: the predicted field, lines with their dBm, room outlines (outdoor areas dashed) and names, APs and wired devices, a scale bar.
// An AP is the same symbol on every layer. On the channel layer its label is its channel; the serving areas are neutral, and a red line marks where two APs on
// one channel meet.
// o: { ppm (px per metre), pad, canvas: (w, h) => canvas, look: 'light' | 'dark', dpr (default: the context's own scale), bg, labels, markers,
// channels }. Returns { w, h, toPlan(px, py) -> [x, z] }.
export function paintFloor(ctx, res, band, layerId, o = {}) {
  const ppm = o.ppm ?? 12, pad = o.pad ?? 18, W = res.nx * res.cell * ppm, H = res.nz * res.cell * ppm, B = res.bands[band], l = layerOf(layerId), look = o.look ?? 'light', K = lookOf(look), dpr = o.dpr ?? ctx.getTransform?.().a ?? 1;
  const X = (x) => pad + (x - res.x0) * ppm, Z = (z) => pad + (z - res.z0) * ppm, req = requirementOf(l, res.opts?.req);
  const w = Math.max(1, Math.round(W * dpr)), h = Math.max(1, Math.round(H * dpr)), seq = l.kind === 'seq'; let field = null, lines = [], px;
  ctx.save(); if (o.bg !== false) { ctx.fillStyle = K.bg; ctx.fillRect(0, 0, W + 2 * pad, H + 2 * pad); }
  if (seq) { field = smoothField(res, B[l.id], w, h); if (req != null) ({ px, lines } = paintRequirement(look, field, w, h, req, dpr)); else px = paintRamp(look, field, ...domainOf(l, B)); }
  else px = paintClasses(res, B, l, look, w, h, dpr);
  const tmp = o.canvas(w, h), tc = tmp.getContext('2d'), img = tc.createImageData(w, h); img.data.set(px); tc.putImageData(img, 0, 0);
  ctx.save(); ctx.beginPath(); for (const r of res.rooms) roomPath(ctx, r, X, Z, ppm); ctx.clip(); ctx.imageSmoothingEnabled = false; ctx.drawImage(tmp, pad, pad, W, H);
  ctx.restore();
  const many = res.rooms.length > 12;
  const built = res.walls?.length > 0;
  for (const r of res.rooms) { const out = outdoors(r); if (built && !out) continue; ctx.beginPath(); roomPath(ctx, r, X, Z, ppm); ctx.strokeStyle = out ? K.dash : K.ink; ctx.lineWidth = (out ? 1.25 : many ? 1.4 : 2.6) * (o.stroke ?? 1); ctx.setLineDash(out ? [6, 4] : []); ctx.stroke(); } ctx.setLineDash([]);
  if (built || res.rooms.some((r) => r.fixture)) paintBuilding(ctx, res, X, Z, ppm, K, o.stroke ?? 1);
  const taken = [], hit = (b) => taken.some((t) => b[0] < t[0] + t[2] && t[0] < b[0] + b[2] && b[1] < t[1] + t[3] && t[1] < b[1] + b[3]); // label boxes placed so far
  const say = (t, x, y, font, color = K.ink) => { ctx.font = font; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = K.halo; ctx.strokeText(t, x, y); ctx.fillStyle = color; ctx.fillText(t, x, y); }; // a halo, not a box: the map stays visible behind the words
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const here = res.aps.filter((x) => x.here), badge = l.kind === 'cat', rr = o.labels === false ? 3 : Math.min(9, Math.max(6.5, ppm * 0.42));
  if (o.markers !== false) for (const a of here) taken.push([X(a.x) - rr - 3, Z(a.z) - rr - 3, 2 * rr + 6, 2 * rr + 6]);
  const fs = Math.min(14, Math.max(11, Math.round(ppm * 0.6)));
  if (o.labels !== false) for (const r of res.rooms) { // a name that does not fit its room is left out (hover names the room)
    const font = `600 ${fs}px ${SANS}`; ctx.font = font; const tw = ctx.measureText(r.name).width, inset = many ? 5 : 8, x = X(r.box[0]) + inset, y = Z(r.box[2]) + inset + fs / 2, b = [x, y - fs / 2, tw, fs + 2];
    if (tw > r.box[3] * ppm - inset || hit(b)) continue; taken.push(b); say(r.name, x, y, font);
  }
  if (o.markers !== false) {
    for (const d of (res.wired || []).filter((x) => x.here)) { // wired PoE devices (camera, NVR, sensor): a square badge with the type letter, never colour alone
      const x = X(d.x), y = Z(d.z), q = Math.min(8, Math.max(5, ppm * 0.32)); ctx.fillStyle = K.bg; ctx.fillRect(x - q, y - q, 2 * q, 2 * q); ctx.lineWidth = 2; ctx.strokeStyle = K.ink; ctx.strokeRect(x - q, y - q, 2 * q, 2 * q);
      ctx.font = `700 ${Math.round(q * 1.3)}px ${SANS}`; ctx.textAlign = 'center'; ctx.fillStyle = K.ink; ctx.fillText(d.type === 'camera' ? 'C' : d.type === 'nvr' ? 'N' : 'S', x, y + 0.5); ctx.textAlign = 'left';
    }
    for (const q of (res.sources || []).filter((v) => v.here)) { // an interference source: an outlined triangle and its name
      const x = X(q.x), y = Z(q.z), t = rr + 2; ctx.beginPath(); ctx.moveTo(x, y - t); ctx.lineTo(x + t, y + t * 0.8); ctx.lineTo(x - t, y + t * 0.8); ctx.closePath(); ctx.lineJoin = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = K.halo; ctx.stroke(); ctx.fillStyle = K.bg; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = K.ink; ctx.stroke();
      ctx.font = `700 ${Math.round(t)}px ${SANS}`; ctx.textAlign = 'center'; ctx.fillStyle = K.ink; ctx.fillText('!', x, y + t * 0.2); ctx.textAlign = 'left';
      if (o.labels !== false) { const font = `600 12px ${SANS}`; ctx.font = font; const w0 = ctx.measureText(q.name).width; taken.push([x - t, y - t, 2 * t + 6 + w0, 2 * t]); say(q.name, x + t + 5, y, font); }
    }
    for (const a of here) {
      const x = X(a.x), y = Z(a.z); apSymbol(ctx, x, y, rr, K);
      if (o.labels === false) continue;
      const t = badge ? String(B.ch[a.j] ?? 'off') : `${a.id.replace(/^.*-AP-/, 'AP-')}${o.channels ? ` · ${B.ch[a.j] ?? 'off'}` : ''}`, font = badge ? `600 13px ${SANS}` : `500 12px ${MONO}`; ctx.font = font; const tw = ctx.measureText(t).width, g = rr + 5;
      // Greedy placement: right, left, below, above the marker; a label that fits nowhere is left off (the marker and hover stay)
      const b = [[x + g, y - 7], [x - g - tw, y - 7], [x - tw / 2, y + g], [x - tw / 2, y - g - 14]].map(([p, q]) => [p, q, tw, 14]).find((q) => !hit([q[0] - 4, q[1], q[2] + 8, q[3]]) && q[0] > 2 && q[0] + tw < W + 2 * pad - 2);
      if (b) { taken.push(b); say(t, b[0], b[1] + 7, font); }
    }
  }
  if (o.labels !== false && lines.length) lineLabels(ctx, { lines, field, w, h, dpr, pad, res, K, req, taken, hit, X, Z });
  if (o.labels !== false && res.room[res.nc - 1] < 0 && W > 12 * ppm) { // scale bar, when the bottom right corner is empty
    const y = pad + H, x1 = pad + W, x0 = x1 - 5 * ppm; ctx.strokeStyle = K.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x0, y - 4); ctx.lineTo(x0, y); ctx.lineTo(x1, y); ctx.lineTo(x1, y - 4); ctx.stroke(); ctx.textAlign = 'center'; say('5 m', (x0 + x1) / 2, y - 12, `500 12px ${MONO}`, K.dim);
  }
  ctx.restore();
  return { w: W + 2 * pad, h: H + 2 * pad, toPlan: (x, y) => [res.x0 + (x - pad) / ppm, res.z0 + (y - pad) / ppm] };
}
// The value written along its own line, as on a topographic map: one label per level per room, clear of walls and of the other labels.
function lineLabels(ctx, { lines, field: { F, R }, w, h, dpr, pad, res, K, req, taken, hit, X, Z }) {
  const done = new Set(), order = lines.map((q) => [(q[0] * 7919 + q[1] * 104729) % 1009, q]).sort((a, b) => a[0] - b[0]); // spread out, and the same on every repaint
  ctx.font = `500 11px ${MONO}`; ctx.textAlign = 'center';
  for (const [, [i, j, e]] of order) {
    const ri = R[j * w + i], key = `${ri}|${e}`; if (done.has(key)) continue; const r = res.rooms[ri], x = pad + i / dpr, y = pad + j / dpr, m = 20;
    if (x < X(r.box[0]) + m || x > X(r.box[0] + r.box[3]) - m || y < Z(r.box[2]) + m || y > Z(r.box[2] + r.box[5]) - m) continue; const b = [x - 15, y - 15, 30, 30]; if (hit(b)) continue;
    const p = j * w + i, q = Math.max(2, Math.round(2 * dpr)); let an = Math.atan2(F[p + q] - F[p - q], F[p - q * w] - F[p + q * w]); if (!Number.isFinite(an)) continue; if (an > Math.PI / 2) an -= Math.PI; if (an < -Math.PI / 2) an += Math.PI;
    done.add(key); taken.push(b); const s = String(e + req), tw = ctx.measureText(s).width;
    ctx.save(); ctx.translate(x, y); ctx.rotate(an); ctx.fillStyle = K.bg; ctx.fillRect(-tw / 2 - 3, -7, tw + 6, 14); ctx.fillStyle = e > 0 || !K.stepped ? K.ink : K.line; ctx.fillText(s, 0, 0.5); ctx.restore();
  }
}
