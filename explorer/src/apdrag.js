// Pure helpers for dragging an AP (or a wired device: camera, NVR, sensor) on the plan: where it may stand, and the design with that one AP moved. No DOM.
// A position is a plan point (x, z) in metres on the AP's own floor. It must lie inside a room of that floor; a point outside every room
// is clamped to the nearest room box (never rejected mid-drag, so the marker follows the pointer). Nothing else about the AP changes:
// closet, port, group and channel stay, so rules such as cable length report the new run instead of the move rewiring anything.
import { pointInRoom } from '../../engine/src/rf.mjs';
import { WIRED_TYPES } from './wired.js';

const sameFloor = (a, b) => a.campus === b.campus && a.building === b.building && a.floor === b.floor;
const cm = (v) => Math.round(v * 100) / 100;

export function apById(model, id) {
  const d = model.devices.find((x) => x.id === id);
  if (!d || (d.type !== 'ap' && !WIRED_TYPES.has(d.type))) throw new Error(`${id} is not an access point or wired device in this design`);
  return d;
}

// Nearest legal spot to (x, z): the point itself when it is inside a room, else the closest point of the closest room box.
export function placeAp(model, id, x, z) {
  const d = apById(model, id);
  if (![x, z].every(Number.isFinite)) throw new Error('position must be finite numbers');
  const rooms = model.rooms.filter((r) => sameFloor(r, d));
  const hit = rooms.find((r) => pointInRoom(r, x, z));
  if (hit) return { x: cm(x), z: cm(z), room: hit.name, clamped: false, changedRoom: hit.name !== d.room };
  let best = null;
  for (const r of rooms) {
    const [x0, , z0, w, , dd] = r.box, cx = Math.min(Math.max(x, x0), x0 + w - 0.01), cz = Math.min(Math.max(z, z0), z0 + dd - 0.01);
    if (!pointInRoom(r, cx, cz)) continue; // polygon rooms: the box corner can lie outside the polygon, skip rather than guess
    const dist = Math.hypot(cx - x, cz - z); if (!best || dist < best.dist) best = { dist, x: cx, z: cz, room: r.name };
  }
  if (!best) return { x: d.pos[0], z: d.pos[2], room: d.room, clamped: true, changedRoom: false };
  return { x: cm(best.x), z: cm(best.z), room: best.room, clamped: true, changedRoom: best.room !== d.room };
}

// The design with one AP moved. Only that device is copied; everything else is shared with the input, which is not modified.
export function movedModel(model, id, x, z) {
  const d = apById(model, id), p = placeAp(model, id, x, z), pos = [p.x, d.pos[1], p.z];
  const moved = { ...d, pos, room: p.room, ...(d.ztp ? { ztp: { ...d.ztp, location: { ...d.ztp.location, room: p.room, xyz_m: pos } } } : {}) };
  return { model: { ...model, devices: model.devices.map((e) => (e === d ? moved : e)) }, place: p };
}

// Share of the floor meeting the whole requirement, from a heatmap result (heatmap.js), for the before/after line.
export const pctAll = (res, band) => res.bands[band].stats.pct.all;
