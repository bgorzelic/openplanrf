// Wired PoE devices on the plan: cameras, NVRs and sensors. Pure helpers, no DOM.
// A wired device is a plain design device ({ type, model, pos, closet, port, watts }) plus one copper `cable` link to an access switch, so the
// PoE rule, the port rule, cable length and the bill of materials already count it with no parallel path (rules.js poeDraw, apsOn, bom.js).
// It has no radio model and no ZTP block (cameras and NVRs sit outside zero-touch provisioning).
// An NVR is a wired load like the others unless its profile later lists PoE output; `watts` is what its switch port must supply.
import { pointInRoom } from '../../engine/src/rf.mjs';
import { LIMITS } from './rules.js';

export const WIRED_TYPES = new Set(['camera', 'nvr', 'sensor']);
export const WIRED_LABEL = { camera: 'Camera', nvr: 'NVR', sensor: 'Sensor' };
const CODE = { camera: 'CAM', nvr: 'NVR', sensor: 'SEN' };
// Draw used when a design places a device without a profile: the 802.3af class limit at the port (15.4 W), an assumption shown in the BOM.
export const DEFAULT_WIRED_WATTS = { camera: 15.4, nvr: 15.4, sensor: 5 };
const cm = (v) => Math.round(v * 100) / 100;
const sameFloor = (a, b) => a.campus === b.campus && a.building === b.building && a.floor === b.floor;
const primary = (l) => l.kind === 'cable' && l.role !== 'standby';

export const isWired = (d) => WIRED_TYPES.has(d.type);
export const wiredOnFloor = (model, f) => model.devices.filter((d) => isWired(d) && d.campus === f.campus && d.building === f.building && d.floor === f.floor);

// Ports used on a switch: every cable link into it (a standby link occupies a port too); the next free number is the lowest unused one.
const usedPorts = (model, swId) => new Set(model.devices.filter((d) => d.closet === swId && Number.isInteger(d.port)).map((d) => d.port));
export const sparePorts = (model, sw) => sw.ports - model.links.filter((l) => l.kind === 'cable' && l.b === sw.id).length - (sw.extra_poe_ports || 0);

// The access switch a new device should hang off: same campus and building, with at least spareMin + 1 free ports so the spare-port rule still
// passes, nearest by floor distance. Falls back to the nearest with any free port; null when the building has none.
export function chooseSwitch(model, d) {
  const sws = model.devices.filter((x) => x.type === 'access-switch' && x.campus === d.campus && x.building === d.building);
  const dist = (s) => Math.abs(s.pos[0] - d.pos[0]) + Math.abs(s.pos[2] - d.pos[2]) + 4 * Math.abs((s.floor ?? 0) - d.floor);
  const byDist = (a, b) => dist(a) - dist(b);
  return sws.filter((s) => sparePorts(model, s) > LIMITS.spareMin).sort(byDist)[0] ?? sws.filter((s) => sparePorts(model, s) > 0).sort(byDist)[0] ?? null;
}

// <campus>-<building><floor>-<CAM|NVR|SEN>-<nn>, matching the naming rule; nn is the next free number for that prefix.
export function nextId(model, d) {
  const prefix = `${d.campus}-${d.building}${d.floor}-${CODE[d.type]}-`, used = model.devices.filter((x) => x.id.startsWith(prefix)).map((x) => +x.id.slice(prefix.length));
  return prefix + String(Math.max(0, ...used) + 1).padStart(2, '0');
}

// The design with one wired device added. x, z: plan point in metres on `floor` of `building` of `campus`; it must lie inside a room of that floor.
// Only the device and link lists are copied. Throws when the point is outside every room or no switch in the building has a free port.
export function addWired(model, { type, deviceModel, campus, building, floor, x, z, watts }) {
  if (!WIRED_TYPES.has(type)) throw new Error(`unknown wired device type "${type}"`);
  if (![x, z].every(Number.isFinite)) throw new Error('position must be finite numbers');
  const room = model.rooms.find((r) => sameFloor(r, { campus, building, floor }) && pointInRoom(r, x, z));
  if (!room) throw new Error('position is outside every room on that floor');
  const d = { id: '', type, model: deviceModel || `REF-${CODE[type]}`, campus, building, floor, room: room.name, archetype: room.archetype, pos: [cm(x), cm(room.box[1] + room.box[4] - 0.3), cm(z)], watts: watts ?? DEFAULT_WIRED_WATTS[type] };
  const sw = chooseSwitch(model, d); if (!sw) throw new Error(`no access switch in building ${building} has a free port`);
  const free = usedPorts(model, sw.id); let port = 1; while (free.has(port)) port++;
  d.id = nextId(model, d); d.closet = sw.id; d.port = port;
  return { model: { ...model, devices: [...model.devices, d], links: [...model.links, { a: d.id, b: sw.id, kind: 'cable' }] }, device: d };
}

export function removeWired(model, id) {
  const d = model.devices.find((x) => x.id === id);
  if (!d || !isWired(d)) throw new Error(`${id} is not a wired device in this design`);
  return { ...model, devices: model.devices.filter((x) => x !== d), links: model.links.filter((l) => l.a !== id && l.b !== id) };
}

// Dual uplink: a standby copper run from a device (an AP whose profile lists two Ethernet ports, or any wired device) to a different access switch.
// The standby link carries no PoE in normal operation (rules.js poeDraw skips it) but occupies a port on that switch.
export function addStandby(model, id, swId) {
  const d = model.devices.find((x) => x.id === id), sw = model.devices.find((x) => x.id === swId && x.type === 'access-switch');
  if (!d || !sw) throw new Error('standby needs an existing device and an access switch');
  const main = model.links.find((l) => l.a === id && primary(l)); if (!main) throw new Error(`${id} has no primary uplink`);
  if (main.b === swId) throw new Error('the standby uplink must go to a different switch than the primary');
  if (model.links.some((l) => l.a === id && l.role === 'standby')) throw new Error(`${id} already has a standby uplink`);
  if (sparePorts(model, sw) < 1) throw new Error(`${swId} has no free port`);
  return { ...model, links: [...model.links, { a: id, b: swId, kind: 'cable', role: 'standby' }] };
}
