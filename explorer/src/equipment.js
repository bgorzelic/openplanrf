// How each kind of network equipment is drawn: one line glyph per type (24 px grid, stroked in the current colour) and the front of a
// switch with every port on it. Generic shapes only, no maker's artwork.
import { poeDraw } from './rules.js';
const NS = 'http://www.w3.org/2000/svg';
const GLYPH = {
  ap: 'M4 14.5h16v3H4zM12 11.5v3M8.8 9.6a4.6 4.6 0 0 1 6.4 0M6.2 6.8a8.4 8.4 0 0 1 11.6 0',
  'access-switch': 'M2.5 8h19v8h-19zM6 11v2.5M9 11v2.5M12 11v2.5M15 11v2.5M18 11v2.5',
  'core-switch': 'M2.5 4.5h19v6.5h-19zM2.5 13h19v6.5h-19zM6 7v1.6M9 7v1.6M12 7v1.6M15 7v1.6M18 7v1.6M6 15.5v1.6M9 15.5v1.6M12 15.5v1.6M15 15.5v1.6M18 15.5v1.6',
  firewall: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M12 9.7v4.6M9 14.3V19M15 14.3V19',
  gateway: 'M3 13h18v6H3zM7 16h.01M10.5 16h.01M8 13V5M16 13V5',
  isp: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.2-3.6-8.5s1-6.1 3.6-8.5z',
  cloud: 'M7.2 18.5a4.2 4.2 0 0 1-.5-8.37 5.8 5.8 0 0 1 11.1 1.3 3.6 3.6 0 0 1-.6 7.07z',
  pdu: 'M8 2.5h8v19H8zM11 6.5h2M11 10.5h2M11 14.5h2M11 18.5h2',
  camera: 'M3 8h12v8H3zM15 11l6-3v8l-6-3M8 16v4',
  nvr: 'M3 7h18v10H3zM7 12h.01M11 12h7',
  sensor: 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM5 12a7 7 0 0 1 14 0',
};
export const EQUIPMENT = Object.keys(GLYPH);

// Which ports carry a device, which are held for other powered devices, and which are free. A device with no recorded port takes the next free one.
export function portMap(d, edge) {
  const ports = Array.from({ length: d.ports || 0 }, () => ({ state: 'free', id: null })), later = [];
  for (const e of edge) { const p = ports[(e.port ?? 0) - 1]; if (p && p.state === 'free') Object.assign(p, { state: 'used', id: e.id }); else later.push(e); }
  for (const e of later) { const p = ports.find((x) => x.state === 'free'); if (p) Object.assign(p, { state: 'used', id: e.id }); }
  for (let i = 0; i < (d.extra_poe_ports || 0); i++) { const p = ports.findLast((x) => x.state === 'free'); if (p) p.state = 'held'; }
  return ports;
}
export const powerOf = (model, d) => (d.watts_budget ? { watts: Math.round(poeDraw(model, d)), budget: d.watts_budget, share: poeDraw(model, d) / d.watts_budget } : null);

const svg = (w, h, cls) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('width', w); s.setAttribute('height', h); s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); return s; };
export function glyph(type, size = 24) { const s = svg(24, 24, 'eq'), p = document.createElementNS(NS, 'path'); s.setAttribute('width', size); s.setAttribute('height', size); p.setAttribute('d', GLYPH[type] ?? GLYPH.nvr); s.append(p); return s; }

// The front of a switch: two rows of ports, odd above even as on real hardware, then the uplinks.
export const FACE_H = 30;
export function faceplate(d, edge, width) {
  const s = svg(width, FACE_H, 'face'), ports = portMap(d, edge), cols = Math.ceil(ports.length / 2), up = d.uplinks || 0, room = width - 12 - (up ? 18 : 0), step = Math.min(12, room / Math.max(1, cols)), size = Math.max(3, step - 2);
  const box = (x, y, w, h, cls) => { const r = document.createElementNS(NS, 'rect'); for (const [k, v] of Object.entries({ x, y, width: w, height: h, class: cls })) r.setAttribute(k, v); s.append(r); };
  box(0.5, 0.5, width - 1, FACE_H - 1, 'chassis');
  ports.forEach((p, i) => box(6 + Math.floor(i / 2) * step, i % 2 ? 16 : 5, size, 9, p.state));
  for (let i = 0; i < Math.min(2, up); i++) box(width - 17, i ? 16 : 5, 11, 9, 'uplink');
  return s;
}
