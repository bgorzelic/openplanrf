// Stands (rooms with `seating`) as things to draw. Heights come from engine/src/seating.mjs, the same rows the prediction puts people on.
import { groundY, standSteps } from '../../engine/src/seating.mjs';
import { pointInRoom } from '../../engine/src/rf.mjs';

// One solid block per row (and per strip of a walk or a deck), from the floor up to that row's floor: [x, z, length, depth, y, height, turn], the shape scene3d.js's boxes() takes.
export const standBlocks = (room) => standSteps(room).map(({ from: [ax, az], to: [bx, bz], depth, y }) => [(ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az), depth, room.box[1], y - room.box[1], Math.atan2(bz - az, bx - ax)]);

// How far a picture drawn flat on a floor must rise at a plan point to lie on the seats there: 0 off the stands, null for a floor with none.
export function groundLift(rooms) {
  const s = rooms.filter((r) => r.seating); if (!s.length) return null;
  return (x, z) => { const r = s.find((q) => pointInRoom(q, x, z)); return r ? groundY(r, x, z) - r.box[1] : 0; };
}
