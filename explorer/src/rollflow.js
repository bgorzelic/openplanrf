// The zero-touch rollout as a flowchart, shown in the Deliver step: what happens before anything ships, what each device does on site, and
// the order the waves go in. flowLayout is pure (px, no DOM) so tests can hold it to the design; createRollflow draws it and shows a rehearsal.
import { glyph } from './equipment.js';
const PAD = 24, GAP = 34, STEP_H = 58, TEST_H = 84, WIDE = 700;
const MANAGED = new Set(['firewall', 'gateway', 'core-switch', 'pdu', 'access-switch', 'ap']);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Devices the platform would set up, and the ones it could not because the design gives them no serial.
export function rollReadiness(model) { const all = model.devices.filter((d) => MANAGED.has(d.type)); return { total: all.length, serial: all.filter((d) => d.serial).length, configs: all.filter((d) => d.ztp).length, missing: all.filter((d) => !d.serial).map((d) => d.id) }; }

const PRE = [['design', 'step', 'Design passes its checks'], ['config', 'step', 'One config per device'], ['bind', 'step', 'Serial bound to its config'], ['ship', 'step', 'Labelled and shipped']];
const SITE = [['power', 'step', 'Mounted and powered on'], ['net', 'test', 'Reaches the internet?'], ['known', 'test', 'Serial recognised?'], ['apply', 'step', 'Config applied'], ['check', 'test', 'Passes its tests?'], ['live', 'end', 'In service']];
const FIX = { net: ['fixnet', 'Check uplink, DHCP and DNS', 'power'], known: ['fixserial', 'Claim the serial', 'power'], check: ['fixcheck', 'Fix it and test again', 'apply'] };

export function flowLayout(width) {
  const wide = width >= WIDE, inner = Math.max(330, width - PAD * 2), nodes = [], edges = [], at = {}, put = (id, kind, text, x, y, w, h) => { const n = { id, kind, text, x, y, w, h, cx: x + w / 2, cy: y + h / 2 }; nodes.push(n); at[id] = n; return n; };
  const lane = 16, preW = wide ? Math.min(230, inner * 0.27) : inner - lane, siteW = wide ? Math.min(260, inner * 0.31) : inner * 0.56, fixW = wide ? Math.min(200, inner * 0.24) : inner * 0.33;
  const free = wide ? Math.min(180, inner - preW - siteW - fixW - lane) : 0;
  const x0 = wide ? PAD + (inner - (preW + siteW + fixW + lane + free)) / 2 : PAD, heads = [];
  let y = PAD; heads.push({ text: 'Before anything ships', x: x0, y }); y += 32;
  for (const [id, kind, text] of PRE) { put(id, kind, text, x0, y, preW, STEP_H); y += STEP_H + GAP; }
  const preEnd = y - GAP, sx = wide ? x0 + preW + free * 0.58 : x0;
  y = wide ? PAD : preEnd + GAP + 10; heads.push({ text: 'Each device, on site', x: sx, y }); y += wide ? 32 : 48; // room for the line arriving from the left column
 
  for (const [id, kind, text] of SITE) {
    const h = kind === 'test' ? TEST_H : STEP_H, n = put(id, kind, text, sx, y, siteW, h);
    if (FIX[id]) { const [f, t] = FIX[id]; put(f, 'fix', t, wide ? sx + siteW + free * 0.42 : x0 + inner - lane - fixW, n.cy - 27, fixW, 54); }
    y += h + GAP;
  }
  const chain = (list) => list.slice(1).forEach(([id], i) => { const a = at[list[i][0]], b = at[id]; edges.push({ a: a.id, b: b.id, pts: [[a.cx, a.y + a.h], [b.cx, b.y]], label: a.kind === 'test' ? { text: 'Yes', x: a.cx + 8, y: a.y + a.h + 14 } : null }); });
  chain(PRE); chain(SITE);
  const s = at.ship, p = at.power;
  if (wide) { const mx = (s.x + s.w + p.x) / 2; edges.push({ a: 'ship', b: 'power', pts: [[s.x + s.w, s.cy], [mx, s.cy], [mx, p.cy], [p.x, p.cy]], label: null }); }
  else { const my = p.y - 14, hx = x0 + inner - lane; edges.push({ a: 'ship', b: 'power', pts: [[s.cx, s.y + s.h], [s.cx, s.y + s.h + 14], [hx, s.y + s.h + 14], [hx, my], [p.cx, my], [p.cx, p.y]], label: null }); }
  const out = x0 + (wide ? preW + free + siteW + fixW + lane : inner);
  for (const [id, [f, , back]] of Object.entries(FIX)) {
    const a = at[id], b = at[f], t = at[back]; edges.push({ a: id, b: f, no: true, pts: [[a.x + a.w, a.cy], [b.x, b.cy]], label: { text: 'No', x: a.x + a.w + 3, y: a.cy - 7 } });
    const side = f === 'fixserial'; edges.push({ a: f, b: back, no: true, pts: side ? [[b.x + b.w, b.cy], [out, b.cy], [out, t.cy], [t.x + t.w, t.cy]] : [[b.cx, b.y], [b.cx, t.cy], [t.x + t.w, t.cy]], label: null });
  }
  return { w: Math.max(width, inner + PAD * 2), h: Math.max(preEnd, y - GAP) + PAD, nodes, edges, heads };
}

const NS = 'http://www.w3.org/2000/svg';
export function createRollflow({ host, el }) {
  const cv = host.querySelector('.rfcv'), waves = host.querySelector('.rfwaves'), now = host.querySelector('.rfnow'); let els = {}, paths = [], info = null;
  const sub = (id, t) => { els[id].querySelector('span').textContent = t; };
  function render(model, plan, { failing = 0, fmt = String } = {}) {
    const L = flowLayout(host.querySelector('.rfscroll').clientWidth), svg = document.createElementNS(NS, 'svg'), r = rollReadiness(model); info = { model, plan, r }; els = {}; paths = [];
    svg.setAttribute('width', L.w); svg.setAttribute('height', L.h); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<defs><marker id="rfa" viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="8" markerHeight="8" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 .5 8 4 0 7.5z"/></marker><marker id="rfb" viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="10" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 .5 8 4 0 7.5z"/></marker></defs>';
    for (const e of L.edges) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', e.pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('')); p.setAttribute('class', e.no ? 'ln no' : 'ln'); p.setAttribute('marker-end', 'url(#rfa)'); svg.append(p); paths.push([e, p]); }
    for (const n of L.nodes) if (n.kind === 'test') { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${n.x} ${n.cy}L${n.cx} ${n.y}L${n.x + n.w} ${n.cy}L${n.cx} ${n.y + n.h}Z`); p.setAttribute('class', 'dia'); svg.append(p); n.shape = p; }
    const kids = [svg, ...L.heads.map((h) => el('h3', { style: `left:${h.x}px;top:${h.y}px` }, h.text)), ...L.edges.filter((e) => e.label).map((e) => el('i', { class: 'rflab', style: `left:${e.label.x}px;top:${e.label.y}px` }, e.label.text))];
    for (const n of L.nodes) { const b = el('div', { class: `rfn rfn-${n.kind}`, style: `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px` }, el('b', {}, n.text), el('span', {}, '')); b.shape = n.shape; els[n.id] = b; kids.push(b); }
    cv.style.width = `${L.w}px`; cv.style.height = `${L.h}px`; cv.replaceChildren(...kids);
    sub('design', failing ? `${plural(failing, 'check')} failing` : 'No check fails'); sub('config', `${r.configs} of ${r.total} written`); sub('bind', `${r.serial} of ${r.total} have a serial`); sub('ship', 'Name, room and port on the box');
    mark('design', failing ? 'bad' : 'ok'); mark('config', r.configs < r.total ? 'bad' : 'ok'); mark('bind', r.missing.length ? 'bad' : 'ok'); els.bind.title = r.missing.length ? `No serial: ${r.missing.slice(0, 12).join(', ')}${r.missing.length > 12 ? '…' : ''}` : '';
    const D = new Map(model.devices.map((d) => [d.id, d]));
    waves.replaceChildren(...plan.waves.map((w, i) => el('li', { 'data-w': i }, glyph(D.get(w.devices[0])?.type, 22), el('b', {}, w.label), el('span', {}, `${plural(w.devices.length, 'device')}, ${fmt(w.seconds)}`))));
    if (!plan.waves.length) waves.replaceChildren(el('li', { class: 'none' }, 'No device in this design has a serial yet, so there is nothing to roll out.'));
  }
  const mark = (id, s) => { const n = els[id]; if (s) n.dataset.s = s; else delete n.dataset.s; if (n.shape) { if (s) n.shape.dataset.s = s; else delete n.shape.dataset.s; } };
  // states: device id to draft, adopting, configured or validated, or null when no rehearsal has run
  function paint(states, wave = -1) {
    if (!info) return; const v = states ? Object.values(states) : [], c = (s) => v.filter((x) => x === s).length, total = v.length, done = c('validated'), busy = c('adopting') + c('configured'), id = states && Object.keys(states).find((k) => states[k] === 'adopting');
    sub('power', states ? `${c('draft')} waiting` : `${plural(info.r.serial, 'device')} to install`); sub('apply', states ? `${busy} in progress` : 'Name, addresses, ports, radios'); sub('live', states ? `${done} of ${total}` : 'Next wave can start');
    for (const n of ['power', 'net', 'known', 'apply', 'check']) mark(n, states && done < total ? 'on' : null); mark('live', states && done === total && total ? 'ok' : null);
    for (const [e, p] of paths) p.classList.toggle('on', !!states && done < total && !e.no && ['power', 'net', 'known', 'apply', 'check'].includes(e.a));
    now.textContent = !states ? 'Rehearsal not started. Nothing is ever sent to a device.' : done === total ? `Rehearsal finished: ${total} devices in ${plural(info.plan.waves.length, 'wave')}.` : `Wave ${wave + 1} of ${info.plan.waves.length}${id ? `, ${id} is starting up` : ''}`;
    waves.querySelectorAll('li[data-w]').forEach((li) => { const w = +li.dataset.w, all = !!states && done === total; li.dataset.s = !states ? '' : all || w < wave ? 'ok' : w === wave ? 'on' : ''; if (li.dataset.s === 'on') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  }
  return { render, paint };
}
