// Design actions the assistant may propose. The model replies in prose and may end with one fenced ```actions block holding a JSON array;
// nothing in it runs until the user clicks Apply, every action is validated against the open design first, and each applies as one undoable commit.
// Pure and DOM-free. Plan coordinates are metres, x east and z south, on the device's own floor.
import { movedModel, apById } from './apdrag.js';
import { addWired, removeWired, isWired, WIRED_TYPES } from './wired.js';
import { propose, applyProposal } from './autoplace.js';
import { addAp, fixable, needs } from './fixes.js';
import { runRules } from './rules.js';

export const MAX_ACTIONS = 12;
export const REQ_LIMITS = { primary: [-80, -55, 'dBm'], secondary: [-85, -60, 'dBm'], snr: [10, 40, 'dB'], maxCochannel: [0, 5, 'APs'] };

export const ACTIONS_HELP = `You may propose changes to the design. End your reply with ONE fenced block, only when you recommend a change, in exactly this form:
\`\`\`actions
[{"do":"move_ap","id":"N-A1-AP-03","x":12.5,"z":4},{"do":"add_wired","type":"camera","room":"Office 101"},{"do":"fix_room","room":"Office 101","floor":1},{"do":"fix_check","id":"coverage"}]
\`\`\`
Allowed: fix_room (room, and floor and building when the name repeats) and fix_check (id of a failing check): the tool works out and measures the change itself, so prefer these two for weak rooms and failing checks. Also add_ap (room, floor and building when the name repeats, optional x and z in metres), move_ap (id, x, z in metres, inside the same floor), add_wired (type camera|nvr|sensor, room name from the digest, optional x and z in metres), remove_wired (id), set_requirement (key primary|secondary|snr|maxCochannel, value), refine_placement (adds APs where coverage falls short). Use device ids and room names exactly as the digest gives them, at most ${MAX_ACTIONS} actions, and explain each in the prose above the block. The user previews and applies; never claim a change has been made.`;

// Splits a reply into its prose and the raw actions array (or null). A malformed block is dropped, never half-run.
export function parseActions(text) {
  const m = /```(?:actions|json)\s*\n([\s\S]*?)```/i.exec(String(text ?? ''));
  if (!m) return { prose: String(text ?? '').trim(), actions: null };
  const prose = String(text).replace(m[0], '').trim();
  try { const a = JSON.parse(m[1]); return { prose, actions: Array.isArray(a) ? a : null }; } catch { return { prose, actions: null }; }
}

const fin = (x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 10000;
const roomsNamed = (model, name) => (model.rooms ?? []).filter((r) => r.name === name);
// The one room an action names, by name and, when the name repeats, floor and building. Returns the room or the reason it is not clear.
function theRoom(model, a) {
  const rs = roomsNamed(model, a.room).filter((r) => (a.floor == null || String(r.floor) === String(a.floor)) && (a.building == null || r.building === a.building));
  return rs.length === 1 ? { r: rs[0] } : { why: rs.length ? `room name "${a.room}" is not unique, so it needs a floor and building` : `no room named "${a.room}"${a.floor != null ? ` on floor ${a.floor}` : ''}` };
}
// Returns { ok, action } with a normalised action, or { ok: false, why }.
export function validateAction(model, a, results) {
  if (!a || typeof a !== 'object') return { ok: false, why: 'not an object' };
  switch (a.do) {
    case 'move_ap': {
      const d = model.devices.find((x) => x.id === a.id);
      if (!d || d.type !== 'ap') return { ok: false, why: `${a.id} is not an access point in this design` };
      if (!fin(a.x) || !fin(a.z)) return { ok: false, why: 'x and z must be numbers in metres' };
      return { ok: true, action: { do: 'move_ap', id: d.id, x: a.x, z: a.z } };
    }
    case 'fix_room': { const { r, why } = theRoom(model, a); return r ? { ok: true, action: { do: 'fix_room', name: r.name, campus: r.campus, building: r.building, floor: r.floor } } : { ok: false, why }; }
    case 'fix_check': {
      const r = (results ?? runRules(model)).find((x) => x.id === a.id);
      if (!r) return { ok: false, why: `there is no check called "${a.id}"` };
      if (r.status !== 'fail' && r.status !== 'warn') return { ok: false, why: `${r.title} already passes` };
      return fixable(r.id) ? { ok: true, action: { do: 'fix_check', id: r.id, title: r.title } } : { ok: false, why: `${r.title}: ${needs(r.id)}` };
    }
    case 'add_ap': {
      const { r, why } = theRoom(model, a); if (!r) return { ok: false, why };
      const x = a.x ?? r.box[0] + r.box[3] / 2, z = a.z ?? r.box[2] + r.box[5] / 2;
      return fin(x) && fin(z) ? { ok: true, action: { do: 'add_ap', room: r.name, campus: r.campus, building: r.building, floor: r.floor, x, z } } : { ok: false, why: 'x and z must be numbers in metres' };
    }
    case 'add_wired': {
      if (!WIRED_TYPES.has(a.type)) return { ok: false, why: `unknown device type "${a.type}"` };
      const rs = roomsNamed(model, a.room);
      if (rs.length !== 1) return { ok: false, why: rs.length ? `room name "${a.room}" is not unique` : `no room named "${a.room}"` };
      const r = rs[0], [x0, , z0, w, , d] = r.box, x = a.x ?? x0 + w / 2, z = a.z ?? z0 + d / 2;
      if (!fin(x) || !fin(z)) return { ok: false, why: 'x and z must be numbers in metres' };
      return { ok: true, action: { do: 'add_wired', type: a.type, room: r.name, campus: r.campus, building: r.building, floor: r.floor, x, z } };
    }
    case 'remove_wired': {
      const d = model.devices.find((x) => x.id === a.id);
      return d && isWired(d) ? { ok: true, action: { do: 'remove_wired', id: d.id } } : { ok: false, why: `${a.id} is not a camera, NVR or sensor in this design` };
    }
    case 'set_requirement': {
      const lim = REQ_LIMITS[a.key];
      if (!lim) return { ok: false, why: `unknown requirement "${a.key}"` };
      if (!fin(a.value) || a.value < lim[0] || a.value > lim[1]) return { ok: false, why: `${a.key} must be between ${lim[0]} and ${lim[1]} ${lim[2]}` };
      return { ok: true, action: { do: 'set_requirement', key: a.key, value: a.value } };
    }
    case 'refine_placement': return { ok: true, action: { do: 'refine_placement' } };
    default: return { ok: false, why: `unknown action "${a.do}"` };
  }
}
export function validateActions(model, raw, results) {
  const list = (Array.isArray(raw) ? raw : []).slice(0, MAX_ACTIONS).map((a) => validateAction(model, a, results));
  return { items: list, extra: Math.max(0, (Array.isArray(raw) ? raw.length : 0) - MAX_ACTIONS) };
}

export function describe(a) {
  switch (a.do) {
    case 'move_ap': return `Move ${a.id} to x ${a.x.toFixed(1)} m, z ${a.z.toFixed(1)} m`;
    case 'add_ap': return `Add an access point in ${a.room}, floor ${a.floor}`;
    case 'fix_room': return `Fix ${a.name}`;
    case 'fix_check': return `Fix check: ${a.title}`;
    case 'add_wired': return `Add a ${a.type} in ${a.room}`;
    case 'remove_wired': return `Remove ${a.id}`;
    case 'set_requirement': return `Set the ${a.key} requirement to ${a.value} ${REQ_LIMITS[a.key][2]} (a view setting, not a design change)`;
    case 'refine_placement': return 'Refine AP placement against the coverage grid (adds APs where the requirement is not met)';
    default: return a.do;
  }
}

// Applies one validated action to the model. View-level actions return { view: {...} } and leave the model alone. Throws with a plain message on failure.
export function applyAction(model, a) {
  switch (a.do) {
    case 'move_ap': { const r = movedModel(model, a.id, a.x, a.z); return { model: r.model, note: `moved ${a.id} to ${r.place.room}${r.place.clamped ? ' (held inside the outline)' : ''}` }; }
    case 'add_ap': { const r = addAp(model, a); return { model: r.model, note: `added ${r.device.id}` }; }
    case 'add_wired': { const r = addWired(model, { type: a.type, campus: a.campus, building: a.building, floor: a.floor, x: a.x, z: a.z }); return { model: r.model, note: `added ${r.device.id} on ${r.device.closet} port ${r.device.port}` }; }
    case 'remove_wired': return { model: removeWired(model, a.id), note: `removed ${a.id}` };
    case 'set_requirement': return { view: { req: { [a.key]: a.value } }, note: `${a.key} requirement ${a.value}` };
    case 'refine_placement': { const before = model.devices.filter((d) => d.type === 'ap').length, m = applyProposal(model, propose(model, { refine: true })); return { model: m, note: `refined placement: ${before} to ${m.devices.filter((d) => d.type === 'ap').length} APs` }; }
    default: throw new Error(`unknown action ${a.do}`);
  }
}

// Applies a list in order, stopping at the first failure; returns { model, view, notes, failed } where failed is null or { index, why }.
export function applyAll(model, actions) {
  let m = model, view = {}, notes = [];
  for (let i = 0; i < actions.length; i++) {
    try { const r = applyAction(m, actions[i]); if (r.model) m = r.model; if (r.view) view = { ...view, req: { ...view.req, ...r.view.req } }; notes.push(r.note); }
    catch (e) { return { model: m, view, notes, failed: { index: i, why: e.message } }; }
  }
  return { model: m, view, notes, failed: null };
}

