// Radio channels, in the Reference pane: every radio and 5G band in engine/src/spectrum.mjs, with the Wi-Fi channels that share its spectrum.
// Looking something up here changes nothing in the design.
import { RADIOS, NR_BANDS, SOURCES, WIFI_EIRP, wifiEirpDbm, wifiOverlaps } from '../../engine/src/spectrum.mjs';

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids.flat().filter((c) => c != null && c !== '')); return n;
};
const mhz = (x) => String(Math.round(x * 1000) / 1000);
export const rangeText = (r) => (r ? `${mhz(r[0])} to ${mhz(r[1])}` : 'none');

// "2.4 GHz: 1, 6; 6 GHz: 41 channels". Long lists become a count.
export function overlapText(spans) {
  const hit = { 2.4: new Set(), 5: new Set(), 6: new Set() };
  for (const s of spans) for (const [b, chs] of Object.entries(wifiOverlaps(s))) chs.forEach((c) => hit[b].add(c));
  return ['2.4', '5', '6'].filter((b) => hit[b].size).map((b) => `${b} GHz: ${hit[b].size > 6 ? `${hit[b].size} channels` : [...hit[b]].join(', ')}`).join('; ') || 'none';
}
const asSpan = ([lowMHz, highMHz]) => ({ lowMHz, highMHz });

export function radioView(id) { // plain data for one choice: { intro, head, rows, sources }
  if (id === 'nr') return { intro: ['Band edges only. Which carrier holds which part of a band, and where, is not in this table.'],
    head: ['Band', 'Uplink MHz', 'Downlink MHz', 'Type', 'Shares spectrum with Wi-Fi'],
    rows: NR_BANDS.map((b) => [b.name, rangeText(b.ul), rangeText(b.dl), b.unlicensed ? `${b.duplex}, unlicensed` : b.duplex, overlapText([b.ul, b.dl].filter(Boolean).map(asSpan))]), sources: [...new Set(NR_BANDS.map((b) => b.source))] };
  if (id === 'power') { const w = [20, 40, 80, 160, 320];
    return { intro: ['The most a US device may radiate (e.i.r.p., dBm) at each channel width. The planner does not enforce these limits.'], head: ['Device', 'MHz', ...w.map((x) => `${x} MHz wide`)],
      rows: Object.entries(WIFI_EIRP).map(([k, c]) => [c.note ? `${c.label}, ${c.note}` : c.label, c.ranges.map(rangeText).join(', '), ...w.map((x) => (c.ranges.some(([a, b]) => b - a >= x) ? String(Math.round(wifiEirpDbm(k, x) * 10) / 10) : 'n/a'))]), sources: ['fcc-15.407', 'fcc-gvp'] }; }
  const r = RADIOS.find((x) => x.id === id);
  return { intro: [r.note, `Power: ${r.power}.`, r.sensitivityDbm != null ? `The standard asks a receiver to work at ${r.sensitivityDbm} dBm.` : null, r.gap ? `Not covered: ${r.gap}` : null].filter(Boolean),
    head: [r.channels.length ? 'Channel' : 'Part', 'MHz', 'Width MHz', 'Shares spectrum with Wi-Fi'],
    rows: r.channels.length ? r.channels.map((c) => [c.role && c.role !== 'hopping' ? `${c.ch} ${c.role}` : String(c.ch), mhz(c.mhz), c.widthMHz == null ? 'not known' : String(c.widthMHz), overlapText([c])]) : r.ranges.map((x) => ['whole band', rangeText(x), mhz(x[1] - x[0]), overlapText([asSpan(x)])]), sources: r.sources };
}

export function initRadio(root = document) {
  const sel = root.querySelector('#radiosel'), out = root.querySelector('#radioout'); if (!sel || !out) return;
  const groups = [...new Set(RADIOS.map((r) => r.group))];
  sel.replaceChildren(...groups.map((g) => { const o = el('optgroup', { label: g }, RADIOS.filter((r) => r.group === g).map((r) => el('option', { value: r.id }, r.name))); if (g === 'Cellular') o.append(el('option', { value: 'nr' }, '5G bands')); return o; }),
    el('optgroup', { label: 'Wi-Fi' }, el('option', { value: 'power' }, 'Power limits, 6 GHz and U-NII-4')));
  const render = () => { const v = radioView(sel.value);
    out.replaceChildren(...v.intro.map((t) => el('p', { class: 'note' }, t)),
      el('div', { class: 'tblwrap' }, el('table', { class: 'tbl reftbl', 'aria-label': sel.selectedOptions[0]?.textContent ?? '' }, el('thead', {}, el('tr', {}, v.head.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, v.rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c))))))),
      el('p', { class: 'note' }, 'Sources: ', v.sources.flatMap((s, i) => [i ? '; ' : '', el('a', { href: SOURCES[s].url, target: '_blank', rel: 'noopener' }, SOURCES[s].title)]), '.')); };
  sel.value = 'zigbee'; sel.addEventListener('change', render); render();
}
