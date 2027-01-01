#!/usr/bin/env node
// Builds site.json for the accuracy bench from the Coverage@CS-KAU dataset (CC BY 4.0, see README.md). Not part of any test or app: run it only to rebuild.
// Usage: python3 extract.py Measurement_Map.pdf > plan.json && node build.mjs plan.json <folder with the unzipped Measurements> > site.json
import fs from 'node:fs';
import path from 'node:path';
import { cadWalls } from '../../../importer/src/cad.mjs';

// Scale of the plan PDF. 25.0 pt is the pitch of the small offices; read as 2.4 m it gives the room areas printed on the plan (59 m2 rooms come out at
// 10.38 to 10.43 pt/m) and the responder coordinates of the dataset. The metre grid on WiFi_AP_Locations.pdf is about 6% off from this and is not used.
export const PT_PER_M = 25 / 2.4;
const m = ([x, y]) => [x / PT_PER_M, y / PT_PER_M], r2 = (v) => Math.round(v * 100) / 100;

// Swedish BSAB layer codes, told apart by what they draw. Doors are left out: the drawing does not say which were open.
const LAYERS = [['A-27B-----N', 'wall'], ['A-27B--M--N', 'wall'], ['A-27C-----N', 'wall'], ['A-43CB----N', 'wall'], ['A-42D--B--N', 'window'], ['A-42D--BE-N', 'window']]
  .map(([name, role]) => ({ name, role, include: true, material: role === 'window' ? 'glass' : null }));

// Access points of floor 4, read off WiFi_AP_Locations.pdf page 2: pixel centre of each symbol in the page's 1682 x 1036 image, which lies on the plan
// PDF at 1.24 px per point, offset (102, 30). dual5: the symbol reads "a L a", so both radios are on 5 GHz.
const APS = [['70:b3:17:d6:f9:6', 820, 86], ['70:b3:17:f5:33:6', 1020, 94, true], ['70:b3:17:ec:32:4', 1350, 94, true], ['70:b3:17:f5:35:e', 695, 224], ['70:b3:17:ec:95:8', 1037, 229],
  ['70:b3:17:ec:49:0', 1376, 227], ['70:b3:17:e8:69:c', 964, 324], ['70:b3:17:f5:40:8', 706, 458], ['70:b3:17:e8:66:c', 1046, 456], ['70:b3:17:d6:df:2', 1385, 487],
  ['f4:db:e6:99:6c:6', 617, 613, true], ['6c:b2:ae:e3:e2:0', 955, 612], ['6c:b2:ae:fb:ed:8', 1191, 599, true]]
  .map(([mac, px, py, dual5], i) => ({ mac, id: `AP${i + 1}`, dual5: !!dual5, pos: m([(px - 102) / 1.24, (py - 30) / 1.24]).map(r2) }));

// Measured points. Offices: centre of the dot on Measurement_Map.pdf, in points. Lab and open space: the coordinates in the file name, metres from the room's own origin.
const ROW_F = { 410: 671.2, 411: 695.5, 412: 720.2, 413: 745.2, 414: 768.5, 415: 795.5, 416: 819.8, 417: 844.8, 418: 870.5, 419: 896.2, 420: 921, 421: 945.2, 422: 971.2, 423: 995.8, 424: 1021.2, 425: 1046, 426: 1069.8 };
const OFFICE = { ...Object.fromEntries(Object.entries(ROW_F).map(([k, x]) => [`21f${k}`, [x, 26.2]])), '21f438': [821.8, 81], '21f437c': [871, 81.5], '21f437b': [895, 81.2], '21f437a': [919.2, 81],
  '21c405_1': [456.5, 106.5], '21c405_2': [454.8, 160], '21c406': [454.5, 183.2], '21d406_1': [731.2, 107], '21d406_2': [728.5, 159.8], '21d407': [728, 182], '21d403_3': [698.5, 307],
  '21e410': [948.5, 108], '21e409': [948.2, 132], '21e408': [947.8, 158.5], '21e407': [948.2, 182.5], '21e411': [1070.5, 107.8], '21e412': [1070.2, 132.5], '21e413': [1070.5, 159], '21e414': [1071.8, 184.2],
  '21e406': [1002, 182.5], '21e404_5': [977.2, 231], '21e403_4': [978.5, 306.2], '21e402_4': [977.8, 382] };
const ORIGIN = { '21d404': { at: [745.6, 268.6], x: -1, y: -1 }, '21a442': { at: [433, 509.2], x: 1, y: 1 }, '21a443': { at: [433, 509.2], x: 1, y: 1 } };
function pointOf(file) {
  const [, room, n, x, y] = /^(21[a-f]\d+[a-d]?)(?:_[a-z-]+)?(?:_point_(\d+))?(?:_\((-?\d+),(-?\d+)\))?_WiFi\.txt$/i.exec(file) || [], o = ORIGIN[room];
  if (o) { const [ox, oy] = m(o.at); return { id: `${room}-${n}`, area: room === '21d404' ? 'lab' : 'open space', pos: [ox + o.x * x, oy + o.y * y].map(r2) }; }
  const at = OFFICE[n ? `${room}_${n}` : room]; if (!at) throw new Error(`no position for ${file}`);
  return { id: n ? `${room}-${n}` : room, area: 'offices', pos: m(at).map(r2) };
}

// One level per radio: the mean over its network names, each heard in at least 8 of the 10 scans. These APs give 2.4 GHz names a last MAC digit of 0 to 7 and
// 5 GHz names 8 to f; the levels bear it out. On a dual-5 GHz AP the low digits are a second, much weaker 5 GHz radio, so they are skipped.
const MIN_SCANS = 8, mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
function levels(text) {
  const names = new Map(); let cur = null;
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) { const mac = /((?:[0-9a-f]{2}:){5}[0-9a-f]{2})/.exec(line)?.[1]; if (mac) names.set(mac, (cur = [])); else if (/^-\d+$/.test(line)) cur.push(Number(line)); }
  const out = [];
  for (const ap of APS) for (const band of ap.dual5 ? ['5'] : ['2.4', '5']) {
    const heard = [...names].filter(([mac, v]) => mac.startsWith(ap.mac) && (mac.at(-1) > '7') === (band === '5') && v.length >= MIN_SCANS).map(([, v]) => mean(v));
    if (heard.length) out.push([ap.id, band, Math.round(mean(heard) * 10) / 10]);
  }
  return out;
}

// CAD draws a window as several parallel lines; keep one wall per opening. Two walls of a role are one when they run side by side within 0.5 m.
function single(walls) {
  const out = [], len = (w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
  for (const w of [...walls].sort((p, q) => len(q) - len(p))) {
    const mid = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], L = len(w), ux = (w.b[0] - w.a[0]) / L, uy = (w.b[1] - w.a[1]) / L;
    if (!out.some((k) => { const K = len(k), vx = (k.b[0] - k.a[0]) / K, vy = (k.b[1] - k.a[1]) / K, dx = mid[0] - k.a[0], dy = mid[1] - k.a[1], t = dx * vx + dy * vy; return k.role === w.role && Math.abs(ux * vx + uy * vy) > 0.99 && t > 0 && t < K && Math.abs(dx * vy - dy * vx) < 0.5; })) out.push(w);
  }
  return out;
}

const [planFile, folder] = process.argv.slice(2), plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const prims = LAYERS.flatMap(({ name }) => plan[name].map(([x0, y0, x1, y1]) => ({ kind: 'line', layer: name, pts: [m([x0, y0]), m([x1, y1])] })));
const walls = single(cadWalls(prims, LAYERS)).map((w) => [...w.a, ...w.b].map(r2).concat(w.role === 'window' ? 'glass' : []));
const files = fs.readdirSync(folder, { recursive: true }).filter((f) => f.endsWith('_WiFi.txt') && !f.includes('__MACOSX')).sort();
const points = files.map((f) => ({ ...pointOf(path.basename(f)), levels: levels(fs.readFileSync(path.join(folder, f), 'utf8')) })).sort((a, b) => (a.id < b.id ? -1 : 1));
const lines = (a) => `[\n${a.map((v) => `    ${JSON.stringify(v)}`).join(',\n')}\n  ]`;
console.log(`{
  "name": "Coverage@CS-KAU, floor 4",
  "source": "https://doi.org/10.5281/zenodo.22681162",
  "licence": "CC-BY-4.0",
  "assumptions": { "eirpDbm": 20, "apHeightM": 2.8, "clientHeightM": 1 },
  "aps": ${lines(APS.map(({ id, pos }) => ({ id, pos })))},
  "points": ${lines(points)},
  "walls": ${lines(walls)}
}`);
