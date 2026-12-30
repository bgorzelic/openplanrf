// The interference sources in the RF what-if pane: add one to a room, switch it on or off, take it out. The edits are pure and return a new model
// that shares its building with the old one, so undo works and the heatmap keeps its geometry. The radio rules are in engine/src/interferers.mjs.
import { KINDS, addSource } from '../../engine/src/interferers.mjs';

export function placeSource(model, kind, room, report = null) { // a quarter of the way into the room, clear of an access point in the middle
  const o = {}; if (kind !== 'radar') { if (!room) throw new Error('choose a room for the source'); const [x, y, z, w, , d] = room.box; Object.assign(o, { pos: [x + w / 4, y + 1, z + d / 4], floor: room.floor, campus: room.campus, building: room.building }); }
  if (kind === 'wifi' && report) { // the channel of the nearest access point: a neighbour on an unused channel would show nothing
    const far = (a) => Math.hypot(a.pos[0] - o.pos[0], 3 * (a.pos[1] - o.pos[1]), a.pos[2] - o.pos[2]), near = model.devices.filter((d) => d.type === 'ap').sort((a, b) => far(a) - far(b))[0], ch = report.rows.find((r) => r.id === near?.id)?.channel; if (ch != null) o.channel = ch;
  }
  return { ...model, interferers: [...(model.interferers ?? []), addSource(model, kind, o)] };
}
export const setSource = (model, id, patch) => ({ ...model, interferers: (model.interferers ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)) });
export function removeSource(model, id) { const { interferers = [], ...rest } = model, left = interferers.filter((s) => s.id !== id); return left.length ? { ...rest, interferers: left } : rest; } // none left: the design is as it was, fingerprint included

export function sourceLine(s) {
  const where = s.wifi ? `${s.band} GHz channel ${s.channel}, ${s.widthMHz} MHz` : `${s.lowMHz} to ${s.highMHz} MHz`;
  return s.kind === 'radar' ? `${where}, heard at ${s.levelDbm} dBm` : `${where}, ${s.eirpDbm} dBm, on ${Math.round(s.duty * 100)}% of the time${s.room ? `, in ${s.room}` : ''}`;
}

// host: { box, el, model(), rooms(), report(), dfs(), commit(model, what), avoid: { get(), set(v) } }
export function interferencePane(host) {
  const { el, box } = host, model = host.model(), list = model.interferers ?? [], rooms = host.rooms();
  const kind = el('select', { id: 'int-kind', 'aria-label': 'Kind of source' }, Object.entries(KINDS).map(([k, v]) => el('option', { value: k }, v.name)));
  const room = el('select', { id: 'int-room', 'aria-label': 'Room for the source' }, rooms.map((r, i) => el('option', { value: i }, r.name)));
  const about = el('p', { class: 'note', id: 'int-about' }), show = () => { const k = KINDS[kind.value]; about.textContent = k.assumption ?? k.source; room.disabled = kind.value === 'radar'; }; kind.addEventListener('change', show);
  const add = el('button', { type: 'button', class: 'act', id: 'int-add', onclick: () => host.commit(placeSource(host.model(), kind.value, rooms[+room.value], host.report()), 'interference source') }, 'Add this source');
  const rows = list.map((s) => {
    const on = el('input', { type: 'checkbox', id: `int-on-${s.id}`, onchange: (e) => host.commit(setSource(host.model(), s.id, { on: e.target.checked }), 'interference switch') }); on.checked = s.on !== false;
    return el('div', { class: 'introw' }, el('label', { for: `int-on-${s.id}` }, on, el('b', {}, s.name)), el('button', { type: 'button', class: 'lnk', 'aria-label': `Remove ${s.name} ${s.id}`, onclick: () => host.commit(removeSource(host.model(), s.id), 'interference source removal') }, 'Remove'), el('small', {}, sourceLine(s)));
  });
  const avoid = el('input', { type: 'checkbox', id: 'int-avoid', onchange: (e) => host.avoid.set(e.target.checked) }); avoid.checked = !!host.avoid.get();
  box.replaceChildren(el('h4', {}, 'Interference sources'), el('p', { class: 'note' }, 'Put a source in a room. A source that never listens (oven, video sender) lowers SINR on the Coverage map. Wi-Fi that an access point can hear takes airtime instead: see the load above. Uncalibrated.'), ...rows, kind, room, add, about,
    ...(list.length ? [el('label', { class: 'intavoid', for: 'int-avoid' }, avoid, 'Move 5 GHz access points off the affected channels')] : []),
    ...(list.some((s) => s.kind === 'radar' && s.on !== false) && !host.dfs() ? [el('p', { class: 'note' }, 'This plan uses no DFS channels, so radar changes nothing. Turn DFS channels on to see it.')] : []));
  show();
}
