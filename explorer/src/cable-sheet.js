// Cabling sheet for the crew that pulls the cable: one row per copper run, grouped by switch. Pure functions, no DOM and no clock:
// the same code runs in the browser and in node tests.
// Lengths come from cableLength in rules.js, the code the checks and the bill of materials use, so the three cannot disagree.
// A port is printed only where the design records it: the device's own port, on the primary run to its switch. Nothing is filled in.
import { cableLength, LIMITS } from './rules.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const recorded = (v) => v != null && v !== '';
// Assigned ports first, in number order (text ports after numbers), then runs with no port; the device name settles ties.
function byPort(a, b) {
  if ((a.port == null) !== (b.port == null)) return a.port == null ? 1 : -1;
  if (a.port != null && a.port !== b.port) {
    const x = Number(a.port), y = Number(b.port), nx = Number.isFinite(x), ny = Number.isFinite(y);
    if (nx && ny && x !== y) return x - y;
    if (nx !== ny) return nx ? -1 : 1;
    const c = cmp(String(a.port), String(b.port)); if (c) return c;
  }
  return cmp(a.device, b.device) || cmp(a.label, b.label);
}

// { groups: [{ switch, runs, metres }], runs, fibre, totals: { runs, metres }, limit, slack }
// A run: { label, device, room, floor, switch, port, lengthM, standby, overLimit, note }. port, room and floor are null when not recorded.
// The cable label is the device name, with "-S" added on a standby run so the two runs of a dual uplink stay apart.
export function buildCableSheet(model) {
  const dev = new Map(model.devices.map((d) => [d.id, d]));
  const runs = model.links.filter((l) => l.kind === 'cable').map((l) => {
    const d = dev.get(l.a), standby = l.role === 'standby', lengthM = cableLength(model, l), overLimit = lengthM > LIMITS.cableMax;
    const notes = [];
    if (overLimit) notes.push(`This run is over the ${LIMITS.cableMax} m design limit.`);
    if (standby) notes.push('This is a standby uplink.');
    return {
      label: standby ? `${l.a}-S` : l.a, device: l.a, room: recorded(d.room) ? d.room : null, floor: recorded(d.floor) ? d.floor : null, switch: l.b,
      // The device's port is the one on its own switch: the closet it names or, when it names none, the end of its primary cable (as topology.js
      // reads it). A standby run, or a cable that ends on another switch than the closet, has no port on record.
      port: !standby && (d.closet == null || d.closet === l.b) && recorded(d.port) ? d.port : null,
      lengthM, standby, overLimit, note: notes.join(' '),
    };
  });
  const by = new Map();
  for (const r of runs) (by.get(r.switch) ?? by.set(r.switch, []).get(r.switch)).push(r);
  const groups = [...by.entries()].sort((a, b) => cmp(a[0], b[0])).map(([sw, rs]) => ({ switch: sw, runs: rs.sort(byPort), metres: rs.reduce((x, r) => x + r.lengthM, 0) }));
  const fibre = model.links.filter((l) => l.kind === 'fiber').map((l) => ({ from: l.a, to: l.b, fromFloor: dev.get(l.a)?.floor ?? null, toFloor: dev.get(l.b)?.floor ?? null }))
    .sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));
  // Rounded once, over the unrounded runs, exactly as buildBom does.
  return { groups, runs: groups.flatMap((g) => g.runs), fibre, totals: { runs: runs.length, metres: runs.length ? Math.ceil(runs.reduce((x, r) => x + r.lengthM, 0)) : 0 }, limit: LIMITS.cableMax, slack: LIMITS.cableSlack };
}

const NONE = 'Not recorded', m1 = (x) => x.toFixed(1);
const CSS = `:root{color-scheme:light}
@page{margin:14mm}
*{box-sizing:border-box}
body{margin:24px;background:#fff;color:#1C1E26;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
h1{font-size:20px;margin:0 0 4px}
h2{font-size:14px;margin:22px 0 2px}
p{margin:4px 0}
.meta,.sub{color:#5B5F6B}
.fp{font-family:ui-monospace,Menlo,monospace;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;margin-top:6px}
th,td{border:1px solid #5B5F6B;padding:5px 6px;text-align:left;vertical-align:top}
th{background:#eceef5;font-weight:600}
tr{break-inside:avoid}
h2,.sub{break-after:avoid}
td.num{text-align:right;white-space:nowrap}
td.blank{width:64px}
tr.over td.note{color:#8E2A24;font-weight:600}
button{font:inherit;padding:6px 14px;margin:0 0 14px}
@media print{body{margin:0}button{display:none}}`;

// The printable page, always in the light look. o: { projectName, date, fingerprint }, all passed in so the page is the same for the same input.
export function cableSheetHtml(model, { projectName = '', date = '', fingerprint = '' } = {}) {
  const s = buildCableSheet(model), name = projectName || 'Untitled project';
  const head = ['Cable', 'Device', 'Room', 'Floor', 'Port', 'Length', 'Note', 'Tested', 'Initials'].map((h) => `<th scope="col">${h}</th>`).join('');
  const row = (r) => `<tr${r.overLimit ? ' class="over"' : ''}><td>${esc(r.label)}</td><td>${esc(r.device)}</td><td>${esc(r.room ?? NONE)}</td><td>${esc(r.floor ?? NONE)}</td>`
    + `<td>${r.port == null ? 'Not assigned' : esc(r.port)}</td><td class="num">${m1(r.lengthM)} m</td><td class="note">${esc(r.note)}</td><td class="blank"></td><td class="blank"></td></tr>`;
  const groups = s.groups.map((g) => `<h2>Switch ${esc(g.switch)}</h2>
<p class="sub">${g.runs.length === 1 ? `This switch has 1 copper run, ${m1(g.metres)} m long.` : `This switch has ${g.runs.length} copper runs, ${m1(g.metres)} m in all.`}</p>
<table><thead><tr>${head}</tr></thead><tbody>${g.runs.map(row).join('')}</tbody></table>`).join('\n');
  const fibre = s.fibre.length ? `<h2>Fibre uplinks</h2>
<p class="sub">Fibre is listed apart from the copper runs. The design does not record fibre lengths, link type or optics, so confirm them before pulling.</p>
<table><thead><tr><th scope="col">From</th><th scope="col">From floor</th><th scope="col">To</th><th scope="col">To floor</th><th scope="col">Tested</th><th scope="col">Initials</th></tr></thead><tbody>${s.fibre.map((f) => `<tr><td>${esc(f.from)}</td><td>${esc(f.fromFloor ?? NONE)}</td><td>${esc(f.to)}</td><td>${esc(f.toFloor ?? NONE)}</td><td class="blank"></td><td class="blank"></td></tr>`).join('')}</tbody></table>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><title>Cabling sheet · ${esc(name)} · ${esc(date)}</title><style>${CSS}</style></head><body>
<button type="button" onclick="print()">Print</button>
<h1>Cabling sheet</h1>
<p class="meta">Project: ${esc(name)}</p>
<p class="meta">Date: ${esc(date || NONE)}</p>
<p class="meta">Design fingerprint: <span class="fp">${esc(fingerprint || NONE)}</span></p>
<p>${s.totals.runs === 0 ? 'The design has no copper runs.' : s.totals.runs === 1 ? `The design has 1 copper run, ${s.totals.metres} m of Cat6A.` : `The design has ${s.totals.runs} copper runs, ${s.totals.metres} m of Cat6A in all.`}</p>
<p>Lengths are estimates from the device positions in the design: the horizontal plus the vertical distance of each run, plus ${s.slack} m of slack per run, which is an assumption. They are not measured routes. The design limit for a run is ${s.limit} m.</p>
<p>A port is printed only where the design records it. A run marked Not assigned has no port in the design.</p>
${groups}
${fibre}
</body></html>`;
}
