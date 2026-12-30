// Which 3D model stands where. Reads roomMarks(), the same marks the plan draws, so the plan and the 3D view cannot disagree about a room.
// Pure and DOM-free. The 3D view (scene3d.js) and the Blender renders (kit/hero.py) both place models from this list.
// An item: { model, x, z, y, sx, sy, sz, turn }  metres above the room's floor; sx.. scale the model's own size; turn is radians about Y, front is +z.
import { roomMarks, isOutdoorRoom } from './building.js';

// Natural size of each model in metres (width, height, depth), as built by kit/kit.py. tile: repeat along the long side instead of stretching.
export const SIZE = {
  hospbed: [2.1, 1.0, 1.0], bedside: [0.5, 0.7, 0.5], pod: [1.6, 2.2, 1.4], armchair: [0.8, 0.9, 0.8], doublebed: [2.0, 0.9, 1.8], dresser: [1.6, 0.8, 0.5], sofa: [2.2, 0.75, 0.9],
  examtable: [1.8, 0.85, 0.7], cabinet: [0.6, 0.9, 0.4], stool: [0.45, 0.5, 0.45], chair: [0.5, 0.85, 0.5], officechair: [0.6, 0.95, 0.6], desk: [1.4, 1.15, 0.7], schooldesk: [1.05, 0.95, 0.9], board: [2, 1.9, 0.12],
  meeting: [2.4, 0.75, 1.1], cafetable: [2.6, 0.75, 1.5], roundtable: [1.4, 0.75, 1.4], reception: [2, 1.1, 0.7], bench: [1.6, 1.25, 0.7], kitchen: [1.2, 0.95, 0.7], bookshelf: [1, 1.8, 0.5], shelving: [1, 1.8, 0.45],
  seats: [0.8, 0.85, 0.6], netrack: [0.6, 2, 0.8], racking: [2.8, 7, 1.2], pallet: [1.2, 1.3, 1], conveyor: [2, 0.9, 0.9], toilet: [0.42, 0.75, 0.6], partition: [0.05, 1.9, 1.5], sinks: [0.8, 0.95, 0.45],
  scanner: [2.2, 1.9, 1.9], console: [1.4, 1.9, 0.4], car: [4.3, 1.45, 1.8], van: [5.8, 2.6, 2.1], truck: [12, 3.8, 2.6], tree: [3, 4.6, 3], shrub: [1.2, 0.9, 1.2], parkbench: [1.8, 0.8, 0.55], goal: [2.4, 2.4, 1.2], stage: [4, 1, 3], bleacher: [2, 1, 0.5], step: [1, 1, 1], lift: [1.9, 2.2, 1.9],
};
const TILE = new Set(['reception', 'bench', 'kitchen', 'bookshelf', 'shelving', 'seats', 'netrack', 'racking', 'conveyor', 'sinks', 'bleacher', 'board']);
const NATURAL = new Set(['chair', 'officechair', 'stool', 'armchair', 'roundtable']); // never stretched
// Marks to models, by the room's fixture. i counts the boxes in the order roomMarks() draws them.
const BOXES = {
  court: () => 'bleacher', pitch: () => 'goal', seats: () => 'stage', desks: (i) => ['board', 'desk'][i] ?? 'schooldesk', shelves: (i, L, B) => (B > 1.2 ? 'roundtable' : 'bookshelf'), shelving: () => 'shelving', tables: () => 'cafetable',
  exam: (i) => ['examtable', 'desk', 'cabinet'][i], imaging: (i) => ['scanner', 'console'][i], bed: (i) => ['hospbed', 'bedside', 'pod'][i], guest: (i) => ['doublebed', 'pod', 'dresser'][i], flat: (i) => ['doublebed', 'kitchen', 'sofa'][i],
  office: () => 'desk', meeting: () => 'meeting', counter: () => 'reception', bench: () => 'bench', kitchen: () => 'kitchen', seating: () => 'seats', servers: () => 'netrack', racks: () => 'racking', pallets: () => 'pallet', packing: (i) => (i ? 'desk' : 'conveyor'),
  stalls: (i, L, B, h) => (h > 0.8 ? 'sinks' : 'toilet'), 'stalls-cars': () => 'car', trailers: () => 'truck', 'dock-yard': (i, L, B, h) => (h < 3 ? 'van' : 'truck'), benches: () => 'parkbench',
  parlour: (i) => ['roundtable', 'sofa', 'sofa', 'armchair', 'armchair'][i % 5], banquet: () => 'roundtable', throne: (i) => (i ? 'armchair' : 'stage'), assembly: (i) => (i ? 'meeting' : 'stage'),
};
const CIRCLES = { exam: 'stool', bed: 'armchair', office: 'officechair', meeting: 'chair', counter: 'officechair', garden: 'tree', benches: 'tree', banquet: 'chair', ballroom: 'chair', throne: 'chair', assembly: 'chair' };
const CEILING_FREE = 0.25; // m: nothing tall touches the ceiling

export function furnish(room) {
  const kind = room.fixture, marks = roomMarks(room); if (!marks.length) return [];
  const [X, , Z, W, H, D] = room.box, wide = W >= D, out = [], boxes = marks.filter((m) => m.box), mids = boxes.map(({ box: [x, z, w, d] }) => [x + w / 2, z + d / 2, w, d]);
  const away = (x, z) => { const g = [[x - X, Math.PI / 2], [X + W - x, -Math.PI / 2], [z - Z, 0], [Z + D - z, Math.PI]].sort((a, b) => a[0] - b[0]); return g[0][1]; }; // facing into the room from the nearest wall
  const put = (model, x, z, L, B, h, turn, y = 0) => { const s = SIZE[model]; out.push({ model, x, z, y, turn, sx: L / s[0], sy: h ? Math.min(h, isOutdoorRoom(room) ? Infinity : H - CEILING_FREE) / s[1] : 1, sz: B / s[2] }); };
  boxes.forEach(({ box: [x, z, w, d], h }, i) => {
    const L = Math.max(w, d), B = Math.min(w, d), model = kind === 'dock-yard' && /ambulance/i.test(room.name) ? 'van' : BOXES[kind]?.(i, L, B, h); if (!model) return; const s = SIZE[model], cx = x + w / 2, cz = z + d / 2, alongX = w >= d;
    let turn = alongX ? 0 : Math.PI / 2; const wall = away(cx, cz);
    if (alongX ? wall === Math.PI : wall === -Math.PI / 2) turn += Math.PI; // the back goes to the nearer wall
    if (kind === 'desks' && i > 1) turn = wide ? -Math.PI / 2 : Math.PI; // pupils face the board at the low end
    if (kind === 'office' && boxes.length > 3 && i % 2 === 0) turn = wide ? Math.PI : -Math.PI / 2; else if (kind === 'office' && boxes.length > 3) turn = wide ? 0 : Math.PI / 2;
    if (kind === 'office' && boxes.length <= 3) turn = wide ? 0 : Math.PI / 2;
    if (kind === 'seating') turn = (wide ? 0 : Math.PI / 2) + (i % 2 ? 0 : Math.PI);
    if (kind === 'bed' && i === 0) turn = wide ? 0 : -Math.PI / 2; if ((kind === 'guest' || kind === 'flat') && i === 0) turn = kind === 'flat' ? (wide ? 0 : -Math.PI / 2) : (wide ? 0 : -Math.PI / 2);
    if (kind === 'stalls') turn = wide ? (model === 'sinks' ? Math.PI : 0) : (model === 'sinks' ? -Math.PI / 2 : Math.PI / 2);
    if (kind === 'parlour' && i % 5) { const c = mids[i - (i % 5)]; turn = Math.atan2(c[0] - cx, c[1] - cz); }
    if (kind === 'throne' && i) { put(model, cx, cz, s[0], s[2], 0, wide ? Math.PI / 2 : 0, 0.35); return; }
    if (model === 'stage' && kind !== 'seats') { put(model, cx, cz, w, d, h, 0); return; } // a low platform
    if (NATURAL.has(model)) { put(model, cx, cz, s[0], s[2], 0, turn); return; }
    if (kind === 'desks' && i > 1) { put(model, cx, cz, s[0], s[2], 0, turn); return; }
    if (kind === 'stalls' && model === 'toilet') { put(model, cx, cz, s[0], s[2], 0, turn); const u = wide ? [0.525, 0] : [0, 0.525], v = wide ? [0, 0.2] : [0.2, 0]; put('partition', cx - u[0] + v[0], cz - u[1] + v[1], s[0] * 0 + 0.05, 1.5, 0, turn); return; }
    if (model === 'netrack' && L < 1.5 * B) { put(model, cx, cz, 0.62, 0.9, 0, wide ? 0 : Math.PI / 2); return; } // one cabinet per mark, its back to the wall
    if (TILE.has(model)) { const n = Math.max(1, Math.round(L / s[0])), l = L / n; for (let k = 0; k < n; k++) { const o = (k + 0.5) * l - L / 2; put(model, cx + (alongX ? o : 0), cz + (alongX ? 0 : o), l, model === 'board' ? s[2] : B, h > 1.2 ? h : 0, turn); } return; }
    put(model, cx, cz, L, B, 0, turn);
    if (model === 'desk' && (kind === 'desks' || kind === 'exam' || (kind === 'office' && boxes.length > 3))) { const r = 0.62, back = kind === 'exam' ? turn : turn; if (kind !== 'exam') put('officechair', cx + Math.sin(back) * r, cz + Math.cos(back) * r, 0.6, 0.6, 0, back + Math.PI); }
  });
  for (const m of marks) if (m.line && m.line.length > 6) {
    const p = m.line, a = p[0], b = p[p.length >> 1]; if (Math.hypot(a[0] - p.at(-1)[0], a[1] - p.at(-1)[1]) > 0.05) continue; // closed circles only
    const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, r = Math.hypot(a[0] - b[0], a[1] - b[1]) / 2, model = CIRCLES[kind]; if (!model) continue;
    if (model === 'tree') { const mid = Math.hypot(cx - X - W / 2, cz - Z - D / 2) < 0.1; if (r < 0.4 || mid) continue; const s = Math.max(0.55, Math.min(1.1, r / 1.4)); out.push({ model, x: cx, z: cz, y: 0, sx: s, sy: s * (0.9 + ((Math.round(cx * 7 + cz * 13) % 5) * 0.06)), sz: s, turn: (cx * 3.7 + cz) % 6.28 }); continue; }
    if (r > 0.5) continue; const near = mids.map((q) => [Math.hypot(Math.max(0, Math.abs(q[0] - cx) - q[2] / 2), Math.max(0, Math.abs(q[1] - cz) - q[3] / 2)), q]).sort((p1, q1) => p1[0] - q1[0])[0]?.[1];
    let turn = 0; if (kind === 'throne' || kind === 'ballroom') turn = away(cx, cz); else if (near) { const dx = Math.max(-near[2] / 2, Math.min(near[2] / 2, cx - near[0])) + near[0] - cx, dz = Math.max(-near[3] / 2, Math.min(near[3] / 2, cz - near[1])) + near[1] - cz; turn = Math.atan2(dx, dz); }
    if (kind === 'bed') turn = away(cx, cz); out.push({ model, x: cx, z: cz, y: 0, sx: 1, sy: 1, sz: 1, turn });
  }
  if (kind === 'seats') for (const m of marks) if (m.line) { // auditorium rows: a chair every 0.56 m along each row
    let carry = 0.28; for (let i = 0; i + 1 < m.line.length; i++) { const [a, b] = [m.line[i], m.line[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (; carry < l; carry += 0.56) { const x = a[0] + ((b[0] - a[0]) * carry) / l, z = a[1] + ((b[1] - a[1]) * carry) / l; put('chair', x, z, 0.5, 0.5, 0, wide ? -Math.PI / 2 : Math.PI); } carry -= l; }
  }
  if (kind === 'stairs') { const L = wide ? W : D, B = (wide ? D : W) - 0.4, n = 12, run = (L * 0.7) / n; for (let k = 0; k < n; k++) { const u = L * 0.22 + (k + 0.5) * run, h = ((k + 1) * Math.min(H, 4) * 0.5) / n; for (const s of [0, 1]) { const v = 0.2 + (s + 0.5) * (B / 2), hh = s ? Math.min(H, 4) - h : h; if (hh > (s ? 3.4 : 9)) continue; put('step', X + (wide ? u : v), Z + (wide ? v : u), wide ? run : B / 2 - 0.06, wide ? B / 2 - 0.06 : run, 0, 0); out.at(-1).sy = Math.min(hh, 2); } } }
  if (kind === 'lift') { const L = wide ? W : D, n = Math.max(1, Math.round(L / 2.4)); for (let i = 0; i < n; i++) { const u = ((i + 0.5) * L) / n, v = (wide ? D : W) / 2; put('lift', X + (wide ? u : v), Z + (wide ? v : u), Math.min(1.9, L / n - 0.4), Math.min(1.9, (wide ? D : W) - 0.4), 0, wide ? 0 : Math.PI / 2); } }
  return out;
}
