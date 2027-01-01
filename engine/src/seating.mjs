// Stands: sloped seating as a room of its own. The room keeps its box and polygon in plan; `seating` says how it climbs:
//   seating = { front: [[x, z], [x, z]], firstM, rowM, riseM, seats, online }
//   front    the front edge in plan metres; rows run along it and climb away from it, so a stand at an angle needs no other field
//   firstM   height of the front row above the floor the room is on;  rowM  depth of one row;  riseM  step up per row
//   aisleM   a walk along the front, before the first row, at firstM; the rows then start one step up (left out: none)
//   rows     how many rows there are, when the stand is deeper than its seats: what is behind them is a deck one step over the last row
//   mountM   how far over the last row its access points hang, where the site fixes that (a roof); left out, placement uses its own figure
//   seats    how many there are;  online  the share of them with a device on the Wi-Fi
// model.crowd (0 empty to 1 full, full when absent) is how much of the seating is taken.
// Everything that puts a client, an antenna's aim or a picture in a stand asks groundY(), so they cannot disagree about a seat's height.

// Extra loss of a full stand against an empty one, to a phone among the people: median 7.2 dB at 5 GHz, measured in the Japan National Stadium in
// December 2019 (Sasaki et al., NTT, "Human Blockage Loss Characteristics of 5 GHz Wi-Fi Band in a Crowded Stadium", IEICE 2020,
// https://ken.ieice.org/ken/paper/20201127OC02/eng/, accessed 2026-12-26). They found it
// to vary with the place (5.5 dB standard deviation) and not with the distance. ASSUMPTIONS: the same figure on 2.4 and 6 GHz, where no
// measurement was found, and a loss in proportion to the share of seats taken.
export const CROWD_DB = 7.2;
// FIFA's stadium guidelines: rows at least 0.8 m deep, seats at least 0.5 m apart. AISLES: share of a row's length left for seats, an assumption.
export const ROW_M = 0.8, SEAT_M = 0.5, AISLES = 0.92;

export const roomPolygon = (r) => r.polygon ?? (r.box ? [[r.box[0], r.box[2]], [r.box[0] + r.box[3], r.box[2]], [r.box[0] + r.box[3], r.box[2] + r.box[5]], [r.box[0], r.box[2] + r.box[5]]] : null);
const off = ([[ax, az], [bx, bz]], x, z) => ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / (Math.hypot(bx - ax, bz - az) || 1); // signed distance from the front edge
// Steps up from firstM at `d` metres behind the front edge.
const stepAt = (s, d) => { const a = s.aisleM ?? 0; return d < a ? 0 : Math.min(s.rows ?? Infinity, Math.floor((d - a) / s.rowM + 1e-9)) + (a ? 1 : 0); };

// Height of what a person stands on at a plan point of a room.
export function groundY(room, x, z) { const y = room.box?.[1] ?? 0, s = room.seating; return s ? y + s.firstM + stepAt(s, Math.abs(off(s.front, x, z))) * s.riseM : y; }
export const roomClients = (room) => (room?.seating ? Math.round(room.seating.seats * room.seating.online) : room?.clients);
export const crowdShare = (model, room) => (room?.seating ? Math.min(1, Math.max(0, model?.crowd ?? 1)) : 0);
export const hasSeating = (model) => (model.rooms ?? []).some((r) => r.seating);

// The part of a stand `d` metres back from its front edge, as [from, to] in plan, or null past its back.
function lineAt(room, d) {
  const f = room.seating.front, p = roomPolygon(room), side = p.reduce((t, q) => t + off(f, ...q), 0) < 0 ? -1 : 1, at = p.map((q) => side * off(f, ...q) - d), ux = f[1][0] - f[0][0], uz = f[1][1] - f[0][1], hits = [];
  p.forEach((a, i) => { const j = (i + 1) % p.length, b = p[j]; if (at[i] < 0 !== at[j] < 0) { const t = at[i] / (at[i] - at[j]); hits.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); } });
  if (hits.length < 2) return null; hits.sort((a, b) => (a[0] - b[0]) * ux + (a[1] - b[1]) * uz); return [hits[0], hits.at(-1)];
}
export const standDepth = (room) => Math.max(...roomPolygon(room).map((q) => Math.abs(off(room.seating.front, ...q))));
// Where the seats begin and end, in metres behind the front edge.
const seatSpan = (room) => { const s = room.seating, a = s.aisleM ?? 0, D = standDepth(room); return [a, s.rows ? Math.min(D, a + s.rows * s.rowM) : D]; };
// Every row from the front: its line through the middle of the row in plan, and the height of its floor.
export function seatRows(room) {
  const s = room.seating, [a, b] = seatSpan(room), n = Math.floor((b - a) / s.rowM + 1e-6), out = [];
  for (let k = 0; k < n; k++) { const l = lineAt(room, a + (k + 0.5) * s.rowM); if (l) out.push({ row: k + 1, from: l[0], to: l[1], y: (room.box?.[1] ?? 0) + s.firstM + (k + (a ? 1 : 0)) * s.riseM }); }
  return out;
}
// Everything there is to stand on, for drawing: the walk in front, the rows and the deck behind them, as strips no deeper than about a row: { from, to, depth, y }.
export function standSteps(room) {
  const s = room.seating, [a, b] = seatSpan(room), D = standDepth(room), out = [], flat = (d0, d1) => { const n = Math.ceil((d1 - d0) / s.rowM - 1e-6); for (let k = 0; k < n; k++) { const depth = (d1 - d0) / n, d = d0 + (k + 0.5) * depth, l = lineAt(room, d); if (l) out.push({ from: l[0], to: l[1], depth, y: (room.box?.[1] ?? 0) + s.firstM + stepAt(s, d) * s.riseM }); } };
  flat(0, a); for (const { from, to, y } of seatRows(room)) out.push({ from, to, depth: s.rowM, y }); if (s.rows) flat(b, D); return out;
}
// How many seats fit: every row's length, less the aisles, at the seat width.
export const seatsIn = (room) => seatRows(room).reduce((n, { from, to }) => n + Math.floor((Math.hypot(to[0] - from[0], to[1] - from[1]) * AISLES) / SEAT_M + 1e-9), 0);
// n access points for one stand: fixed `aboveM` over the back row (a rear wall, a canopy edge or a light tower), each aimed at its own patch of
// seats. The patches are as near square as n allows. throwM: distance to the aim; patchM: length of row it covers.
export function standMounts(room, n, { aboveM = 4, clientM = 1 } = {}) {
  const [A, E] = seatSpan(room), D = E - A, back = lineAt(room, E - 0.1), mid = lineAt(room, A + D / 2), wide = Math.hypot(mid[1][0] - mid[0][0], mid[1][1] - mid[0][1]), tiers = Math.min(n, Math.max(1, Math.round(Math.sqrt((n * D) / wide)))), out = [];
  const on = ([a, b], t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], top = groundY(room, ...on(back, 0.5)) + aboveM;
  // Seen from above the back row the near seats are steeply below and the far ones shallow, so the middle of the patch by distance is not the middle of the
  // beam. The aim is the seat half way between the two by angle.
  const aimAt = (from, at, d0, d1) => {
    const down = (q) => Math.atan2(top - groundY(room, ...q) - clientM, Math.hypot(q[0] - from[0], q[1] - from[1])), pts = []; for (let d = d0 + 0.1; d < d1; d += 0.1) pts.push(at(d));
    const mean = (down(pts[0]) + down(pts.at(-1))) / 2; return pts.reduce((b, q) => (Math.abs(down(q) - mean) < Math.abs(down(b) - mean) ? q : b));
  };
  for (let k = 0, left = n; k < tiers; k++) { const m = Math.ceil(left / (tiers - k)), d0 = A + (D * k) / tiers, d1 = A + (D * (k + 1)) / tiers; left -= m;
    for (let i = 0; i < m; i++) { const t = (i + 0.5) / m, b = on(back, (i + (k + 0.5) / tiers) / m), q = aimAt(b, (d) => on(lineAt(room, d), t), d0, d1); const y = groundY(room, ...q) + clientM, l = lineAt(room, (d0 + d1) / 2);
      out.push({ pos: [b[0], top, b[1]], target: [q[0], y, q[1]], throwM: Math.hypot(q[0] - b[0], y - top, q[1] - b[1]), patchM: Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]) / m }); } }
  return out;
}
