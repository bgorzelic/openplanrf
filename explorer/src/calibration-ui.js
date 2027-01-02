// The Calibrate pane: markup as a pure string (testable in node) plus per-project storage for the applied calibration.
// Events are wired by delegation in app.js from the data-cal-* attributes.
import { calibrationLabel, POINT_FLOOR } from './calibration.js';
import { validCalibration } from './sidecar.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KEY = 'openplan.calibration.';
export const CAL_KEYS = ['pathN', 'levelOff', 'wallScale', 'calInfo'];
export const CSV_TEMPLATE = 'x_m,y_m,floor,band,rssi,ap\n# x_m,y_m: metres on the floor plan. band: 2.4, 5 or 6. rssi: dBm as the survey tool reports it. ap: the AP id in this design.\n';

// The applied calibration (fitted values plus the label's facts) is kept per project, apart from the design.
export function readCalibration(ls, projectId) {
  try { const v = JSON.parse(ls.getItem(KEY + projectId) ?? 'null'); return validCalibration(v) && v.calInfo ? Object.fromEntries(CAL_KEYS.filter((k) => k in v).map((k) => [k, v[k]])) : null; } catch { return null; }
}
export function writeCalibration(ls, projectId, patch) { try { ls.setItem(KEY + projectId, JSON.stringify(patch)); } catch { /* storage denied: lasts for the session */ } }
export const calPatch = (s) => Object.fromEntries(CAL_KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));

const f1 = (x) => (Number.isFinite(x) ? (Math.abs(x) < 0.05 ? 0 : x).toFixed(1) : '–'); // never "-0.0"
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : '–');
const row = (name, m) => `<tr><th scope="row">${esc(name)}</th><td>${f1(m.rmse)}</td><td>${f1(m.bias)}</td><td>${pct(m.within5)}</td></tr>`;
const list = (o, unit) => Object.entries(o).sort().map(([k, v]) => `${esc(k)}${unit}: ${v}`).join(' · ');

export function calibrationPaneHtml(s, view = {}) {
  const { res, error, fileName } = view, label = calibrationLabel(s);
  const head = `<p class="note">Bring readings from any survey tool as one CSV and see how far the model is from them. Everything stays on this computer. Columns: <code>x_m, y_m, floor, band, rssi, ap</code>. A row with no floor counts as on the access point's floor.</p>
<div class="dl"><button type="button" class="act" style="width:auto" data-cal-act="choose">Choose CSV</button><input type="file" accept=".csv,text/csv,text/plain" data-cal-file hidden aria-label="Survey readings CSV"><button type="button" class="act" style="width:auto" data-cal-act="template">Download template</button></div>
<p class="calstate" data-cal-state><b>Now:</b> ${esc(label)}</p>${s.calInfo ? '<button type="button" class="act" style="width:auto" data-cal-act="reset">Remove calibration</button>' : ''}`;
  if (error) return `${head}<p class="bw" role="alert">${esc(error)}</p>`;
  if (!res) return head;
  const rej = (view.rejected ?? []).concat(res.skipped ?? []);
  const cov = `${res.n} readings used · ${res.coverage.blocks} ten-metre block${res.coverage.blocks === 1 ? '' : 's'} · ${list(res.coverage.perBand, ' GHz')} · ${list(res.coverage.perFloor, '')}`.replace(/(\d+): /g, 'floor $1: ');
  return `${head}
<h3>${esc(fileName || 'Readings')}</h3>
<p class="bsum">${esc(cov)}</p>
${res.notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
${rej.length ? `<details><summary>${rej.length} ${rej.length === 1 ? 'row' : 'rows'} left out</summary><ul class="bw">${rej.slice(0, 20).map((r) => `<li>Row ${r.row}: ${esc(r.why)}</li>`).join('')}${rej.length > 20 ? `<li>and ${rej.length - 20} more</li>` : ''}</ul></details>` : ''}
<table class="bomt"><thead><tr><th scope="col">Error (dB)</th><th scope="col">RMSE</th><th scope="col">Bias</th><th scope="col">Within 5 dB</th></tr></thead><tbody>
${row('Typical values', res.before)}${row('Fitted, same readings', res.after)}${row('Fitted, held-out blocks', res.heldOut.calibrated)}${row('Typical values, held-out blocks', res.heldOut.uncalibrated)}</tbody></table>
<p class="${res.calibrated ? 'bsum' : 'bw'}" data-cal-verdict>${res.calibrated ? `Enough to call this calibrated: ${res.n} readings, and the fit beats the typical values on blocks it never saw.` : `Not enough to call this calibrated. ${esc(res.reasons.join(' '))}`}</p>
<p class="note">Fitted: ${esc(res.bands.map((b) => `${b} GHz exponent ${res.params.n[b].toFixed(2)}, offset ${res.params.offset[b].toFixed(1)} dB`).join('; '))}; wall loss × ${res.params.wallScale.toFixed(2)}. Exponent and offset trade off against each other, so trust their combined effect (the error above), not each alone. The floor is ${POINT_FLOOR} readings.</p>
<button type="button" class="act primary" style="width:auto" data-cal-act="apply"${view.fieldWalk && !res.calibrated ? ' disabled' : ''}>${view.fieldWalk && !res.calibrated ? 'Preview only · more evidence needed' : 'Apply to this design'}</button>`;
}
