// Reference pane: every knob, what it does, its default and range, and how it changes the design or
// the test. Rendered from knobs.js, so the pane, the agent and docs/KNOBS.md share one catalogue.
import { KNOBS, KNOB_GROUPS, OFFSETS, knobsByGroup } from './knobs.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n[k] = v;
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v);
  }
  kids.flat().forEach((c) => c != null && c !== false && n.append(c));
  return n;
};

const KIND_LABEL = { 'what-if': 'What-if · view only', design: 'Design · saved', model: 'Model · assumption', process: 'Process · rollout or calibration' };
const TAB_LABEL = { des: 'Design', rf: 'RF', chk: 'Checks', cal: 'Calibrate', ztp: 'Push', bom: 'BOM', overview: 'Overview' };

function card(k, go) {
  const rows = [
    ['Default', k.default],
    ['Range', k.range],
    ['Effect', k.effect],
    ['Watch', k.watch],
    ['Source', k.source],
  ].filter(([, v]) => v);
  const btn = go && TAB_LABEL[k.tab]
    ? el('button', { type: 'button', class: 'act refgo', style: 'width:auto', onclick: () => go(k.tab) }, `Open ${TAB_LABEL[k.tab]}`)
    : null;
  return el('article', { class: 'knob', 'data-kind': k.kind },
    el('div', { class: 'knobhead' },
      el('h3', {}, k.label),
      el('code', { class: 'knobid' }, k.id),
      el('span', { class: 'knobkind', 'data-k': k.kind }, KIND_LABEL[k.kind] ?? k.kind),
      k.affects ? el('span', { class: 'knobaff' }, `affects ${k.affects}`) : ''),
    el('p', { class: 'knobwhere' }, k.control),
    el('dl', { class: 'knobdl' }, ...rows.flatMap(([t, v]) => [el('dt', {}, t), el('dd', {}, v)])),
    btn);
}

export function initReference({ go } = {}) {
  const pane = $('#pane-ref');
  if (!pane) return null;
  const out = $('#refout'), q = $('#refq'), sel = $('#refg'), count = $('#refcount');
  if (!out || !q || !sel) return null;

  sel.replaceChildren(el('option', { value: '' }, 'All groups'), ...KNOB_GROUPS.map((g) => el('option', { value: g.id }, g.label)));

  function render() {
    const term = q.value.trim().toLowerCase(), g = sel.value;
    const match = (k) => (!g || k.group === g) && (!term || [k.id, k.label, k.effect, k.watch, k.source, k.control, k.range].join(' ').toLowerCase().includes(term));
    const list = KNOBS.filter(match);
    if (count) count.textContent = `${list.length} of ${KNOBS.length} settings${term ? ` matching “${q.value.trim()}”` : ''}.`;
    if (!list.length) {
      out.replaceChildren(el('p', { class: 'note' }, 'No setting matches. Try an id such as noiseRise, wallDb or clientsPerAp.'));
      return;
    }
    const groups = KNOB_GROUPS.filter((x) => (!g || x.id === g) && knobsByGroup(x.id).some(match));
    out.replaceChildren(
      ...groups.map((gr) => el('section', { class: 'refgroup' },
        el('h2', {}, gr.label),
        el('p', { class: 'note' }, gr.blurb),
        ...knobsByGroup(gr.id).filter(match).map((k) => card(k, go)))),
      term || g ? '' : offsetsSection(),
    );
  }

  function offsetsSection() {
    return el('section', { class: 'refgroup' },
      el('h2', {}, 'Offsets: the seven things that move a level'),
      el('p', { class: 'note' }, 'Two of these can double-count. The rule is one offset per comparison, each with provenance: raw reading → instrument offset → reference domain → compare with the model.'),
      el('div', { class: 'tblwrap' }, el('table', { class: 'tbl reftbl' },
        el('thead', {}, el('tr', {}, ['Offset', 'Where', 'Range', 'Kind', 'Applies to', 'Why it matters'].map((h) => el('th', {}, h)))),
        el('tbody', {}, OFFSETS.map((o) => el('tr', {},
          el('td', {}, el('b', {}, o.label), el('br'), el('code', {}, o.id)),
          el('td', {}, o.where), el('td', {}, o.range), el('td', {}, o.kind), el('td', {}, o.applies), el('td', {}, o.note)))))),
      el('section', { class: 'refgroup' },
        el('h2', {}, 'How to read a predicted number'),
        el('p', { class: 'note' }, 'A dBm value in this app is a model output, not a measurement. It is either uncalibrated (a design estimate) or calibrated to a named instrument and a bounded survey area. The interface says which one, everywhere a level is shown.'),
        el('ul', { class: 'refrules' },
          el('li', {}, 'Direction and ranking are more trustworthy than the absolute dBm.'),
          el('li', {}, 'A green map with a high noise rise can still be a failing client experience: the map is downlink, noise is not drawn.'),
          el('li', {}, 'A calibration is scoped to the instrument that took the readings. Without an instrument, “calibrated” is withdrawn.'),
          el('li', {}, 'Every assumption names itself. A reference profile is typical values, never a product claim.'))));
  }

  q.addEventListener('input', render);
  sel.addEventListener('change', render);
  render();
  return { focus: () => q.focus() };
}
