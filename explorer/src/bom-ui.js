// The bill-of-materials pane: markup as a pure string (testable in node) plus per-project storage for the reviewer's edits.
// Events are wired by delegation in app.js from the data-bom-* attributes.
import { buildBom, applyBomEdits } from './bom.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KEY = 'openplan.bomEdits.';
const n = (x) => (Number.isFinite(x) ? x.toLocaleString('en-US') : '0');

// Edits live in their own entry per project: the workspace has no save-back path for the design, and an edit must never touch it.
export function readBomEdits(ls, projectId) {
  try {
    const v = JSON.parse(ls.getItem(KEY + projectId) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.key === 'string') : [];
  } catch { return []; }
}
export function writeBomEdits(ls, projectId, edits) { try { ls.setItem(KEY + projectId, JSON.stringify(edits)); } catch { /* storage denied: edits last for the session */ } }

function rowHtml(r) {
  const t = esc(r.title), k = esc(r.key);
  const flag = r.edited ? `<span class="bt">edited${r.derivedQty != null ? `, derived ${n(r.derivedQty)}` : ''}</span>` : '';
  return `<tr${r.edited ? ' class="bed"' : ''}><td>${t}${flag}</td>`
    + `<td><input class="bq" type="number" min="0" step="1" data-bom-key="${k}" aria-label="Quantity for ${t}" value="${esc(r.qty)}"> <span class="bu">${esc(r.unit)}</span></td>`
    + `<td>${esc(r.description)}<small>${esc(r.source)}${r.assumed && !/assumption/i.test(r.source) ? ' (assumption)' : ''}</small>`
    + `<input class="bn" type="text" maxlength="200" placeholder="Note" data-bom-note="${k}" aria-label="Note for ${t}" value="${esc(r.note ?? '')}"></td>`
    + `<td><button type="button" class="bh" data-bom-hide="${k}" aria-label="Hide ${t} from the bill of materials">Hide</button></td></tr>`;
}

export function bomPaneHtml(model, edits = []) {
  const derived = buildBom(model), bom = applyBomEdits(derived, edits), T = bom.totals;
  const allRows = derived.sections.flatMap((s) => s.rows);
  const hidden = edits.filter((e) => e.hidden && allRows.some((r) => r.key === e.key));
  const summary = `${n(T.devices.ap ?? 0)} access points · ${n((T.devices['access-switch'] ?? 0) + (T.devices['core-switch'] ?? 0))} switches · ${n(T.cableMetres)} m copper · PoE ${n(T.poeDrawW)} W of ${n(T.poeBudgetW)} W`;
  const tables = bom.sections.filter((s) => s.rows.length).map((s) => `<h3>${esc(s.title)}</h3>
<table class="bomt"><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Details</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>${s.rows.map(rowHtml).join('')}</tbody></table>`).join('\n');
  return `<p class="note">Quantities follow the design; edits are overrides. Reference profiles carry typical values, not products. No prices.</p>
<p class="bsum">${esc(summary)}</p>
<div class="dl"><button type="button" class="act" style="width:auto" data-bom-act="copy">Copy</button><button type="button" class="act" style="width:auto" data-bom-act="csv">Download CSV</button><button type="button" class="act" style="width:auto" data-bom-act="sheet" title="Open a printable list of every cable run, for the crew that pulls the cable.">Cabling sheet</button><button type="button" class="act" style="width:auto" data-bom-act="reset"${edits.length ? '' : ' disabled'}>Reset edits</button></div>
${derived.warnings.length ? `<ul class="bw">${derived.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
${hidden.length ? `<p class="note">Hidden: ${hidden.map((e) => `<button type="button" class="lnk" data-bom-show="${esc(e.key)}">Show ${esc(allRows.find((r) => r.key === e.key).title)}</button>`).join(' ')}</p>` : ''}
${bom.orphanEdits.length ? `<ul class="bw">${bom.orphanEdits.map((e) => `<li>${esc(e.key)}: edit no longer in the design <button type="button" class="lnk" data-bom-drop="${esc(e.key)}">Remove edit</button></li>`).join('')}</ul>` : ''}
${tables}`;
}
