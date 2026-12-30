// The network diagram behind the Logical view: internet at the top, then firewalls, core, and one card per access switch
// holding its APs. layoutTopology is pure (sizes in px, no DOM) so tests can hold it to the design; createTopology draws it.
import { faceplate, FACE_H, glyph, powerOf } from './equipment.js';
export const NODE_W = 172, ISP_W = 148, NODE_H = 50, GAP = 38, CARD_MIN = 184, CARD_MAX = 264, CARD_GAP = 16;
const PAD = 20, GUTTER = 92, INSET = 22, ROW_GAP = 50, HEAD = 34, CHIP_W = 34, CHIP_H = 24, CHIP_GAP = 4, CARD_HEAD = 60, FACE_BLOCK = FACE_H + 26; // a card's title, then the front of the switch and its power line
const TIER = { cloud: 0, isp: 1, firewall: 2, gateway: 2, 'core-switch': 3, pdu: 3, 'access-switch': 4 };
const TIER_NAME = { cloud: 'Management', isp: 'Internet', 2: 'Firewall', 3: 'Core', 4: 'Access' };
const SECONDARY = new Set(['gateway', 'pdu']); // drawn beside the devices that carry traffic, never between them
export const tierOf = (d) => TIER[d.type] ?? 5;
const TYPE_NAME = { cloud: 'Cloud management', isp: 'Internet circuit', firewall: 'Firewall', gateway: 'Gateway', 'core-switch': 'Core switch', pdu: 'Power unit' };
const EDGE_PREFIX = { camera: 'C', nvr: 'R', sensor: 'S' };
export const chipLabel = (d) => `${EDGE_PREFIX[d.type] ?? ''}${/(\d+)\D*$/.exec(d.id)?.[1] ?? d.id.slice(-3)}`;

const adjacency = (model) => {
  const ids = new Map(model.devices.map((d) => [d.id, d])), adj = new Map(model.devices.map((d) => [d.id, []]));
  for (const l of model.links) if (ids.has(l.a) && ids.has(l.b)) { adj.get(l.a).push(l.b); adj.get(l.b).push(l.a); }
  return { ids, adj };
};

// The switch an AP, camera or sensor hangs off: the closet it was assigned to, else the end of its cable. (A standby cable goes to a second switch.)
const headOf = (d) => CARD_HEAD + (d?.ports ? FACE_BLOCK : 0);
const homeOf = (d, ids, adj) => (ids.get(d.closet)?.type === 'access-switch' ? d.closet : adj.get(d.id).find((id) => ids.get(id).type === 'access-switch') ?? null);

// Every device between this one and the internet. Each step goes to a higher tier, so a VPN or an HA pair does not pull in the other side.
export function uplinkPath(model, id) {
  const { ids, adj } = adjacency(model), seen = new Set(ids.has(id) ? [id] : []);
  for (const at of seen) {
    const d = ids.get(at), up = tierOf(d) === 5 ? [homeOf(d, ids, adj)].filter(Boolean) : adj.get(at).filter((n) => tierOf(ids.get(n)) < tierOf(d) && ids.get(n).type !== 'cloud' && !SECONDARY.has(ids.get(n).type));
    up.forEach((n) => seen.add(n));
  }
  return seen;
}

export function layoutTopology(model, width) {
  const { ids, adj } = adjacency(model), names = Object.keys(model.campuses ?? {}), campusOf = (d) => (names.includes(d.campus) ? d.campus : names[0]);
  const clouds = model.devices.filter((d) => d.type === 'cloud'), groups = names.map((key) => ({ key, name: model.campuses[key].name, rows: { 1: [], 2: [], 3: [] }, cards: [], loose: [] }));
  const byKey = new Map(groups.map((g) => [g.key, g])), cards = new Map();
  for (const d of model.devices) {
    const g = byKey.get(campusOf(d)), t = tierOf(d); if (!g || t === 0) continue;
    if (t < 4) g.rows[t].push(d); else if (t === 4) { const c = { id: d.id, d, edge: [] }; cards.set(d.id, c); g.cards.push(c); }
  }
  for (const d of model.devices) if (tierOf(d) === 5) { const h = homeOf(d, ids, adj); if (h) cards.get(h).edge.push(d); else byKey.get(campusOf(d))?.loose.push(d); }
  const used = groups.filter((g) => g.cards.length || g.loose.length || g.rows[1].length || g.rows[2].length || g.rows[3].length);
  for (const g of used) {
    if (g.loose.length) g.cards.push({ id: null, d: null, edge: g.loose });
    g.cards.sort((a, b) => (!a.d) - (!b.d) || String(a.d?.building ?? '').localeCompare(String(b.d?.building ?? '')) || (a.d?.floor ?? 0) - (b.d?.floor ?? 0) || String(a.id).localeCompare(String(b.id)));
    for (const t of [1, 2, 3]) g.rows[t].sort((a, b) => SECONDARY.has(a.type) - SECONDARY.has(b.type));
    g.left = 0; g.right = 0; // how far the rows reach either side of the campus's axis
    for (const t of [1, 2, 3]) { const p = g.rows[t].filter((d) => !SECONDARY.has(d.type)).length || g.rows[t].length, half = p ? (p * NODE_W + (p - 1) * GAP) / 2 : 0; g.left = Math.max(g.left, half); g.right = Math.max(g.right, half + (g.rows[t].length - p) * (NODE_W + GAP)); }
    const need = g.left + g.right;
    g.min = Math.max(1, Math.ceil((need + CARD_GAP) / (CARD_MIN + CARD_GAP))); g.cols = Math.max(g.min, g.cards.length);
  }
  // Columns: give every campus what it wants, then narrow the widest until the page fits; below the minimum the diagram scrolls instead.
  const avail = width - PAD * 2 - GUTTER, over = (cw) => used.reduce((s, g) => s + g.cols * (cw + CARD_GAP) - CARD_GAP + INSET * 2, 0) + Math.max(0, used.length - 1) * CARD_GAP;
  while (over(CARD_MIN) > avail) { const g = used.filter((x) => x.cols > x.min).sort((a, b) => b.cols - a.cols)[0]; if (!g) break; g.cols--; }
  const cols = used.reduce((s, g) => s + g.cols, 0) || 1, cw = Math.max(CARD_MIN, Math.min(CARD_MAX, Math.floor(CARD_MIN + (avail - over(CARD_MIN)) / cols)));

  const nodes = [], links = [], tiers = [], at = new Map(), put = (d, x, y, w, h, kind) => { const n = { id: d.id, d, x, y, w, h, kind, cx: x + w / 2 }; nodes.push(n); at.set(d.id, n); return n; };
  let y = PAD; const x0 = PAD + GUTTER, total = over(cw), W = Math.max(width, x0 + total + PAD), start = x0 + Math.max(0, (W - PAD - x0 - total) / 2);
  if (clouds.length) { clouds.forEach((d, i) => put(d, start + total / 2 - (clouds.length * (NODE_W + 30 + GAP) - GAP) / 2 + i * (NODE_W + 30 + GAP), y, NODE_W + 30, NODE_H, 'node')); tiers.push({ name: TIER_NAME.cloud, y, h: NODE_H }); y += NODE_H + 32; }
  const top = y; let x = start;
  for (const g of used) { g.x = x; g.w = g.cols * (cw + CARD_GAP) - CARD_GAP + INSET * 2; x += g.w + CARD_GAP; }
  y += HEAD;
  for (const g of used) g.axis = g.x + INSET + Math.max(g.left, Math.min((g.w - INSET * 2) / 2, g.w - INSET * 2 - g.right)); // centred, moved left only as far as the side devices need
  for (const t of [1, 2, 3]) {
    if (!used.some((g) => g.rows[t].length)) continue;
    for (const g of used) {
      const p = g.rows[t].filter((d) => !SECONDARY.has(d.type)).length || g.rows[t].length, first = g.axis - (p * NODE_W + (p - 1) * GAP) / 2;
      g.rows[t].forEach((d, i) => { const w = d.type === 'isp' ? ISP_W : NODE_W; put(d, first + i * (NODE_W + GAP) + (NODE_W - w) / 2, y, w, NODE_H, 'node'); });
    }
    tiers.push({ name: TIER_NAME[t === 1 ? 'isp' : t], y, h: NODE_H }); y += NODE_H + ROW_GAP;
  }
  const cardTop = y, perRow = Math.max(1, Math.floor((cw - 20 + CHIP_GAP) / (CHIP_W + CHIP_GAP))); let bottom = y;
  for (const g of used) {
    let cy = cardTop;
    for (let i = 0; i < g.cards.length; i += g.cols) {
      const row = g.cards.slice(i, i + g.cols), h = Math.max(...row.map((c) => headOf(c.d) + Math.ceil(c.edge.length / perRow) * (CHIP_H + CHIP_GAP) + (c.edge.length ? 8 : 0)));
      row.forEach((c, k) => {
        const cx = g.x + INSET + k * (cw + CARD_GAP) + (Math.max(0, g.cols - g.cards.length) * (cw + CARD_GAP)) / 2;
        const n = { id: c.id, d: c.d, x: cx, y: cy, w: cw, h, cx: cx + cw / 2, kind: c.d ? 'card' : 'loose', row: i / g.cols, edge: c.edge.length, devices: c.edge, aps: c.edge.filter((e) => e.type === 'ap').length, group: g.key }; nodes.push(n); if (c.id) at.set(c.id, n);
        c.edge.forEach((d, j) => put(d, cx + 10 + (j % perRow) * (CHIP_W + CHIP_GAP), cy + headOf(c.d) + Math.floor(j / perRow) * (CHIP_H + CHIP_GAP), CHIP_W, CHIP_H, 'chip'));
      });
      cy += h + 34;
    }
    if (g.cards.length) bottom = Math.max(bottom, cy - 34);
  }
  if (used.some((g) => g.cards.length)) tiers.push({ name: TIER_NAME[4], y: cardTop, h: NODE_H }); else bottom = y - ROW_GAP;

  const seen = new Set();
  for (const l of model.links) {
    let a = at.get(l.a), b = at.get(l.b); const key = [l.a, l.b].sort().join('|') + l.kind; if (!a || !b || seen.has(key)) continue; seen.add(key);
    if (a.kind === 'chip' || b.kind === 'chip') continue; // an AP sits inside its switch's card, which says the same thing
    if (tierOf(a.d) > tierOf(b.d) || (tierOf(a.d) === tierOf(b.d) && a.x > b.x)) [a, b] = [b, a];
    const out = { a: a.id, b: b.id, kind: l.kind }, ab = a.y + a.h;
    if (b.kind === 'card' && a.kind === 'node') { // a run along the row above the cards; later rows are reached down the campus's left edge
      const bus = cardTop - 18, g = byKey.get(b.group), lane = g.x + INSET / 2, own = b.y - 16;
      out.pts = b.row === 0 ? [[a.cx, ab], [a.cx, bus], [b.cx, bus], [b.cx, b.y]] : [[a.cx, ab], [a.cx, bus], [lane, bus], [lane, own], [b.cx, own], [b.cx, b.y]];
    } else if (a.y === b.y) {
      const between = nodes.some((n) => n.kind === 'node' && n.y === a.y && n.x > a.x && n.x < b.x), far = byKey.get(campusOf(a.d)) !== byKey.get(campusOf(b.d));
      if (!between && !far) { out.pts = [[a.x + a.w, a.y + a.h / 2], [b.x, b.y + b.h / 2]]; out.label = l.kind === 'ha' ? [(a.x + a.w + b.x) / 2, a.y + a.h / 2] : null; }
      else { const cy = ab + 13, ax = a.cx + 34, bx = b.cx - 34; out.pts = [[ax, ab], [ax, cy], [bx, cy], [bx, ab]]; out.label = l.kind === 'vpn' ? [(ax + bx) / 2, cy] : null; }
    } else if (tierOf(a.d) === 0) { const lane = b.cx + (b.d.type === 'isp' ? 0 : NODE_W / 2 - 8), cy = top - 16; out.pts = [[a.cx, ab], [a.cx, cy], [lane, cy], [lane, b.y]]; } // clear of the narrower internet circuit above a firewall
    else { const cy = b.y - 21; out.pts = [[a.cx, ab], [a.cx, cy], [b.cx, cy], [b.cx, b.y]]; }
    links.push(out);
  }
  const H = bottom + 20;
  return { w: W, h: H + PAD, nodes, links, tiers, groups: used.map((g) => ({ key: g.key, name: g.name, x: g.x, y: top, w: g.w, h: H - top })) };
}

const NS = 'http://www.w3.org/2000/svg';
const pathOf = (pts) => pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
const STATE_NAME = { draft: 'waiting', adopting: 'adopting', configured: 'configured', validated: 'done' };

export function createTopology({ host, el, onSelect }) {
  const canvas = host.querySelector('.topocv'), summary = host.querySelector('.toposum'); let els = new Map(), paths = [];
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  function render(model, { selected = null, states = null, flagged = new Map() } = {}) {
    const L = layoutTopology(model, Math.max(320, host.clientWidth)), svg = document.createElementNS(NS, 'svg'); els = new Map(); paths = [];
    svg.setAttribute('width', L.w); svg.setAttribute('height', L.h); svg.setAttribute('aria-hidden', 'true');
    for (const l of L.links) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', pathOf(l.pts)); p.dataset.kind = l.kind; svg.append(p); paths.push([l, p]); }
    const kids = [...L.groups.map((g) => el('div', { class: 'tpgroup', style: `left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px` }, el('h3', {}, g.name))), svg, ...L.tiers.map((t) => el('div', { class: 'tptier', style: `top:${t.y}px;height:${t.h}px` }, t.name)),
      ...L.links.filter((l) => l.label).map((l) => el('span', { class: 'tplab', 'data-kind': l.kind, style: `left:${l.label[0]}px;top:${l.label[1]}px` }, l.kind === 'ha' ? 'HA' : 'VPN'))];
    const order = { card: 0, loose: 0, node: 1, chip: 2 };
    for (const n of [...L.nodes].sort((a, b) => order[a.kind] - order[b.kind])) {
      const box = `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px`, d = n.d;
      if (n.kind === 'loose') { kids.push(el('div', { class: 'tpnode tploose', style: box }, el('b', {}, 'No switch assigned'), el('span', {}, `${plural(n.edge, 'device')} without an uplink`))); continue; }
      const finding = flagged.get(d.id), b = el('button', { type: 'button', class: `tpnode tp${n.kind}`, 'data-type': d.type, style: box, title: finding ? `${d.id}: ${finding.title}` : d.id, onclick: () => onSelect(d.id) });
      if (finding) b.dataset.finding = finding.status;
      if (n.kind === 'chip') { b.append(chipLabel(d)); b.setAttribute('aria-label', d.id); }
      else {
        const card = n.kind === 'card', where = [d.building && `Building ${d.building}`, d.floor && `floor ${d.floor}`].filter(Boolean).join(', ');
        const lines = card ? [el('b', {}, d.id), el('span', {}, where || 'Access switch')] : d.type === 'cloud' ? [el('b', {}, TYPE_NAME.cloud), el('span', {}, 'Hosted controller')] : [el('b', {}, d.id), el('span', {}, `${TYPE_NAME[d.type]}${d.ports ? `, ${d.ports} ports` : ''}`)];
        b.append(el('span', { class: 'tphead' }, glyph(d.type), el('span', { class: 'tpname' }, ...lines)));
        if (card && d.ports) { const pw = powerOf(model, d); b.append(faceplate(d, n.devices, n.w - 22), el('span', { class: 'tppower' }, `${n.edge} of ${d.ports} ports`, ...(pw ? [el('span', { 'data-high': pw.share > 0.9 ? '1' : '0' }, `${pw.watts} of ${pw.budget} W`)] : []))); }
        else if (card) b.append(el('span', {}, plural(n.aps, 'AP')));
      }
      els.set(d.id, b); kids.push(b);
    }
    if (!L.nodes.length) kids.push(el('p', { class: 'tpempty' }, 'This design has no network devices yet. Add access points in the Plan view and they appear here.'));
    canvas.style.width = `${L.w}px`; canvas.style.height = `${L.h}px`; canvas.replaceChildren(...kids);
    trace(model, selected); paint(states);
  }
  function trace(model, id) { // the way to the internet from the selected device
    const on = id && els.has(id) ? uplinkPath(model, id) : null; canvas.dataset.trace = on ? '1' : '0';
    for (const [k, b] of els) { b.classList.toggle('on', !!on?.has(k)); if (k === id) b.setAttribute('aria-pressed', 'true'); else b.removeAttribute('aria-pressed'); }
    for (const [l, p] of paths) { const hit = !!on && on.has(l.a) && on.has(l.b) && !['ha', 'vpn', 'mgmt'].includes(l.kind); p.classList.toggle('on', hit); if (hit) p.parentNode.append(p); }
    const top = on && model.devices.some((d) => d.type === 'isp' && on.has(d.id));
    summary.textContent = !on ? 'Select a device to trace its path to the internet.' : ['cloud', 'isp', 'pdu'].includes(model.devices.find((d) => d.id === id).type) ? id : top ? `${id}: path to the internet` : `${id} has no path to the internet in this design.`;
  }
  function paint(states) { host.dataset.push = states ? '1' : '0'; for (const [id, b] of els) { const s = states?.[id]; if (s) { b.dataset.state = s; b.setAttribute('aria-description', STATE_NAME[s] ?? s); } else { delete b.dataset.state; b.removeAttribute('aria-description'); } } }
  return { render, trace, paint };
}
