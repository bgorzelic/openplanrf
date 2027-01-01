// Printable design report: one self-contained HTML document built from the design model, the rule engine, the RF what-if engine and
// the rollout planner. Runs in the browser (Export button) and in Node (report.mjs). Print to PDF from the browser, or headless Chrome.
import { runRules, apsOn, poeDraw, w1 } from './rules.js';
import { rfReport, usesDfs, DEFAULT_RF, FLEET_CLASSES, AP_GAIN, peakGain } from '../../engine/src/rf.mjs';
import { planRollout, DEFAULT_ROLLOUT } from './rollout.js';
import { buildBom, applyBomEdits } from './bom.js';
import { designFingerprint, evidenceDigest } from './fingerprint.js';
import { calibrationLabel, scatterNote, effectiveCalibration } from './calibration.js';
import { heatmap, floorsOf, legend, legendHtml, ASSUMPTIONS, DEFAULT_HM, DEFAULT_REQ, fmtPct } from './heatmap.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : 'no link');
const fmtT = (s) => (s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

const STATUS = { pass: ['#1E7A46', 'Pass'], info: ['#5B5F6B', 'Info'], ok: ['#1E7A46', 'OK'], warn: ['#8A5A00', 'Watch'], fail: ['#B3261E', 'Fail'], down: ['#5B5F6B', 'Down'] };
const ON = { ok: '#fff', warn: '#fff', fail: '#fff', down: '#fff' };

function stackedBars(rows) { // rows: [{label, ok, warn, fail, down}]
  const W = 640, L = 190, H = 26, G = 14, top = 26, w = W - L - 10, h = top + rows.length * (H + G);
  const legend = ['ok', 'warn', 'fail', 'down'].map((k) => [k, STATUS[k]]).map(([k, [c, t]], i) => `<g transform="translate(${L + i * 92},4)"><rect width="12" height="12" rx="0" fill="${c}"/><text x="18" y="10.5">${t}</text></g>`).join('');
  const bars = rows.map((r, i) => {
    const y = top + i * (H + G), tot = r.ok + r.warn + r.fail + r.down || 1; let x = L, segs = '';
    for (const k of ['ok', 'warn', 'fail', 'down']) { const sw = (r[k] / tot) * w; if (r[k] > 0) segs += `<g><title>${esc(r.label)}: ${r[k]} ${STATUS[k][1]}</title><rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(0, sw - 2).toFixed(1)}" height="${H}" rx="0" fill="${STATUS[k][0]}"/>${sw > 34 ? `<text x="${(x + sw / 2 - 1).toFixed(1)}" y="${y + H / 2 + 4}" text-anchor="middle" fill="${ON[k]}" font-weight="600">${r[k]}</text>` : ''}</g>`; x += sw; }
    return `<text x="${L - 10}" y="${y + H / 2 + 4}" text-anchor="end">${esc(r.label)}</text>${segs}`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="Access points by verdict per scenario">${legend}${bars}</svg>`;
}

function budgetBars(rows) { // rows: [{label, used, cap, unit}]
  const W = 640, L = 120, H = 16, G = 12, w = W - L - 120, h = rows.length * (H + G);
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="PoE budget used per closet">${rows.map((r, i) => {
    const y = i * (H + G), share = r.cap > 0 ? r.used / r.cap : r.used > 0 ? 1 : 0, f = Math.min(1, share), c = share > 0.9 ? STATUS.fail[0] : f > 0.75 ? STATUS.warn[0] : '#0F6E8C';
    return `<text x="${L - 10}" y="${y + 12}" text-anchor="end">${esc(r.label)}</text><rect x="${L}" y="${y}" width="${w}" height="${H}" rx="0" fill="#eceef5"/><rect x="${L}" y="${y}" width="${(f * w).toFixed(1)}" height="${H}" rx="0" fill="${c}"><title>${esc(r.label)}: ${esc(r.used)} of ${esc(r.cap)} ${r.unit}</title></rect><text x="${L + w + 10}" y="${y + 12}">${esc(r.used)} / ${esc(r.cap)} ${r.unit}${r.cap > 0 ? ` (${Math.round(share * 100)}%)` : ''}</text>`;
  }).join('')}</svg>`;
}

function outdoorComparisonPlot(samples) {
  const usable = (samples || []).filter((s) => Number.isFinite(s.predictedDbm) && Number.isFinite(s.rssi));
  if (!usable.length) return '<p class="note">No usable measured/modelled pairs are available for the comparison plot.</p>';
  const lo = -110, hi = 0, W = 620, H = 310, L = 54, T = 18, S = 238;
  const xy = (v) => L + ((v - lo) / (hi - lo)) * S;
  const y = (v) => T + S - ((v - lo) / (hi - lo)) * S;
  const grid = [-100, -80, -60, -40, -20, 0];
  const colors = { '2.4': '#8B919B', '5': '#0F6078', '6': '#1C1E26' };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Outdoor survey measured versus modelled RSSI scatter plot. The diagonal is exact agreement.">
<line x1="${L}" y1="${T}" x2="${L}" y2="${T + S}" stroke="#5B5F6B"/><line x1="${L}" y1="${T + S}" x2="${L + S}" y2="${T + S}" stroke="#5B5F6B"/>
${grid.map((v) => `<g><line x1="${L}" y1="${y(v)}" x2="${L + S}" y2="${y(v)}" stroke="#D9D8D0" stroke-dasharray="3 4"/><line x1="${xy(v)}" y1="${T}" x2="${xy(v)}" y2="${T + S}" stroke="#D9D8D0" stroke-dasharray="3 4"/><text x="${L - 7}" y="${y(v) + 3}" text-anchor="end">${v}</text><text x="${xy(v)}" y="${T + S + 15}" text-anchor="middle">${v}</text></g>`).join('')}
<line x1="${xy(lo)}" y1="${y(lo)}" x2="${xy(hi)}" y2="${y(hi)}" stroke="#1C1E26" stroke-width="1.5"/>
${usable.map((s) => `<circle cx="${xy(s.rssi).toFixed(1)}" cy="${y(s.predictedDbm).toFixed(1)}" r="3.2" fill="${colors[s.band] || '#5B5F6B'}" fill-opacity=".68"><title>${esc(s.band)} GHz · ${esc(s.zone)} · measured ${s.rssi.toFixed(1)} dBm · model ${s.predictedDbm.toFixed(1)} dBm</title></circle>`).join('')}
<text x="${L + S / 2}" y="${H - 5}" text-anchor="middle">Measured RSSI (dBm)</text><text transform="translate(13 ${T + S / 2}) rotate(-90)" text-anchor="middle">Modelled RSSI (dBm)</text>
<g transform="translate(${L + S + 20},${T + 16})">${['2.4', '5', '6'].map((b, i) => `<g transform="translate(0,${i * 20})"><circle cx="4" cy="0" r="4" fill="${colors[b]}"/><text x="13" y="4">${b} GHz</text></g>`).join('')}</g></svg>`;
}

function outdoorPointMap(samples, devices) {
  const aps = (devices || []).filter((d) => d.type === 'ap' && d.pos?.length >= 3), points = (samples || []).filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y));
  if (!points.length) return '<p class="note">No local-coordinate survey points are available for the point map.</p>';
  const allX = [...points.map((p) => p.x), ...aps.map((a) => a.pos[0])], allY = [...points.map((p) => p.y), ...aps.map((a) => a.pos[2])];
  const x0 = Math.min(...allX), x1 = Math.max(...allX), y0 = Math.min(...allY), y1 = Math.max(...allY), W = 640, H = 360, M = 42, iw = W - 2 * M, ih = H - 2 * M;
  const sx = iw / Math.max(20, x1 - x0), sy = ih / Math.max(20, y1 - y0), k = Math.min(sx, sy), ww = Math.max(20, x1 - x0) * k, hh = Math.max(20, y1 - y0) * k, ox = M + (iw - ww) / 2, oy = M + (ih - hh) / 2;
  const px = (x) => ox + (x - x0) * k, py = (y) => oy + hh - (y - y0) * k, colors = { '2.4': '#8B919B', '5': '#0F6078', '6': '#1C1E26' }, scaleM = Math.max(5, Math.floor(Math.min(20, ww / k) / 5) * 5);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Outdoor survey points in local plan coordinates, colored by measured frequency band, with planned access points shown as squares.">
<rect x="${M}" y="${M}" width="${iw}" height="${ih}" fill="#F5F4EF" stroke="#D9D8D0"/>
${[0,1,2,3,4].map((i) => { const x = M + i * iw / 4, y = M + i * ih / 4; return `<g><line x1="${x}" y1="${M}" x2="${x}" y2="${M + ih}" stroke="#D9D8D0" stroke-dasharray="2 4"/><line x1="${M}" y1="${y}" x2="${M + iw}" y2="${y}" stroke="#D9D8D0" stroke-dasharray="2 4"/></g>`; }).join('')}
${aps.map((a) => `<g><rect x="${(px(a.pos[0]) - 4).toFixed(1)}" y="${(py(a.pos[2]) - 4).toFixed(1)}" width="8" height="8" fill="#1C1E26"><title>Planned AP ${esc(a.id)}</title></rect><text x="${(px(a.pos[0]) + 6).toFixed(1)}" y="${(py(a.pos[2]) - 5).toFixed(1)}">${esc(a.id)}</text></g>`).join('')}
${points.map((p) => `<circle cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="3.2" fill="${colors[p.band] || '#5B5F6B'}" fill-opacity=".68" stroke="#fff" stroke-width=".7"><title>Row ${p.row} · ${esc(p.band)} GHz · ${p.rssi.toFixed(1)} dBm measured · ${esc(p.zone)}</title></circle>`).join('')}
<line x1="${M + 10}" y1="${H - 20}" x2="${M + 10 + scaleM * k}" y2="${H - 20}" stroke="#1C1E26" stroke-width="2"/><line x1="${M + 10}" y1="${H - 24}" x2="${M + 10}" y2="${H - 16}" stroke="#1C1E26"/><line x1="${M + 10 + scaleM * k}" y1="${H - 24}" x2="${M + 10 + scaleM * k}" y2="${H - 16}" stroke="#1C1E26"/><text x="${M + 16 + scaleM * k}" y="${H - 16}">${scaleM} m</text>
<g transform="translate(${W - 128},${H - 94})">${['2.4','5','6'].map((b,i)=>`<g transform="translate(0,${i*18})"><circle cx="4" cy="0" r="3.5" fill="${colors[b]}"/><text x="13" y="4">${b} GHz measured</text></g>`).join('')}<g transform="translate(0,54)"><rect x=".5" y="-3.5" width="7" height="7" fill="#1C1E26"/><text x="13" y="4">Planned AP</text></g></g><text x="${W/2}" y="${H-3}" text-anchor="middle">Local plan x coordinate (m) · y coordinate increases upward</text></svg>`;
}

const table = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const badge = (v) => `<span class="st st-${v}">${esc(STATUS[v]?.[1] ?? v)}</span>`;

export function buildReport(model, o = {}) {
  const rf = { ...DEFAULT_RF, ...(o.rf || {}) }, ro = { ...DEFAULT_ROLLOUT, ...(o.rollout || {}) };
  if (rf.calInfo) {
    const calibrationKeys = ['pathN', 'levelOff', 'wallScale', 'calInfo'];
    const patch = Object.fromEntries(calibrationKeys.filter((key) => key in rf).map((key) => [key, rf[key]]));
    const effective = effectiveCalibration(patch, model, rf);
    for (const key of calibrationKeys) delete rf[key];
    Object.assign(rf, effective);
  }
  const when = o.generatedAt || new Date().toISOString().slice(0, 10), author = o.author || '', hash = designFingerprint(model, { ...o, rf });
  const site = Object.values(model.campuses)[0]?.name || 'Site', title = o.title || (model.meta?.title || 'Wireless design').replace(/\s*(design )?explorer$/i, ' wireless design');
  const aps = model.devices.filter((d) => d.type === 'ap'), sws = model.devices.filter((d) => d.type === 'access-switch');
  const rules = runRules(model, { rf: o.rf ? rf : undefined, primary: o.heatmap?.req?.primary, clientH: o.heatmap?.clientH, scenario: rf.preset }), rc = (s) => rules.filter((r) => r.status === s).length, nChecked = rules.filter((r) => r.status !== 'info').length;
  const scen = [
    [`Baseline: 20 MHz, ${model.dfs ? 'with DFS' : 'non-DFS'}`, {}], ['40 MHz with DFS', { width: 40, dfs: true }], ['Cell edge (-67 dBm)', { rssi: -67 }],
    ['One-stream clients', { nss: 1 }], ['Outside Wi-Fi at -70 dBm', { ext: -70, extSet: 'most' }], ['Radar on DFS (40 MHz)', { width: 40, dfs: true, radar: true }],
  ].map(([label, s]) => ({ label, r: rfReport(model, { ...DEFAULT_RF, ...s, fleet: rf.fleet }) }));
  const cur = rfReport(model, rf), plan = planRollout(model, ro), best = scen.slice().sort((a, b) => a.r.summary.fail - b.r.summary.fail)[0];
  const worst = cur.rows.filter((r) => !r.down).sort((a, b) => b.load - a.load).slice(0, 10);
  const groups = new Set(aps.map((a) => a.group)).size, clash = rules.find((r) => r.id === 'reuse');
  const reuse = !aps.length ? 'The design has no access points yet.' : clash.status === 'pass' ? `The design uses ${groups} reuse group${groups === 1 ? '' : 's'}, and no two APs in one group are predicted to hear each other above -82 dBm.` : `The reuse check fails: ${clash.detail}.`;
  // What the path-loss rows of the assumptions table say: the fitted values when a fit is in use, else the typical ones.
  const n5 = rf.pathN?.['5'] ?? 3, off5 = rf.levelOff?.['5'] ?? 0, wallX = rf.wallScale ?? 1, fitted = rf.calInfo && rf.pathN ? `Fitted to ${rf.calInfo.n} survey readings` : '', fitted5 = rf.calInfo?.bands?.includes('5') ? fitted : '';
  const gain5 = (a) => { const p = peakGain(a); return (typeof p === 'object' ? p?.['5'] : p) ?? AP_GAIN['5']; }, kinds = new Map();
  for (const a of aps) { const k = `${a.model}|${gain5(a)}`; kinds.set(k, { model: a.model, gain: gain5(a), n: (kinds.get(k)?.n ?? 0) + 1, sourced: a.gains?.['5'] != null || !!a.antenna?.byBand?.['5'] }); }
  const hardware = [...kinds.values()].map((k) => `${k.model} (${k.n}): ${k.gain} dBi peak at 5 GHz`).join('; ') || 'No access points', sourced = [...kinds.values()].filter((k) => k.sourced).length;
  const r20 = rfReport(model, { ...DEFAULT_RF }), r40 = rfReport(model, { ...DEFAULT_RF, width: 40, dfs: true }), ch20 = r20.rows, ch40 = r40.rows;
  const closets = sws.map((s) => { const cables = apsOn(model, s.id), n = aps.filter((a) => a.closet === s.id).length, held = s.extra_poe_ports || 0; return { id: s.id, aps: n, other: Math.max(0, cables - n), held, w: w1(poeDraw(model, s)), cap: s.watts_budget || 0, ports: cables + held, portsCap: s.ports || 0 }; });
  const fl = cur.summary.fleet;
  const w = aps.map((a) => a.watts ?? 30), lo = Math.min(...w, w.length ? Infinity : 30), hi = Math.max(...w, lo), draw = aps.some((a) => a.gains) ? `AP draw ${lo === hi ? `taken as ${lo}` : `from ${lo} to ${hi}`} W each: the maker's highest figure where it is published, else 30 W.` : `AP draw assumed at ${lo} W each (PoE+ class).`;
  const bom = applyBomEdits(buildBom(model), o.bomEdits || []);
  const outdoor = o.outdoorSurvey || null;
  const outdoorSection = outdoor ? (() => {
    const sm = outdoor.summary || {}, samples = outdoor.samples || [], rejected = outdoor.rejected || [], skipped = outdoor.skipped || [];
    const nfmt = (v) => Number.isFinite(v) ? v.toFixed(1) : '–', p100 = (v) => Number.isFinite(v) ? `${Math.round(v * 100)}%` : '–';
    const byBand = Object.entries(sm.byBand || {}).sort(([a], [b]) => Number(a) - Number(b)).map(([band, v]) => [
      `${esc(band)} GHz`, String(v.samples), `${v.measuredAtOrAbove} / ${v.samples} (${p100(v.measuredPassRate)})`, `${v.predictedAtOrAbove} / ${v.samples} (${p100(v.predictedPassRate)})`,
    ]);
    const byZone = Object.entries(sm.byZone || {}).sort(([a], [b]) => a.localeCompare(b)).map(([zone, v]) => [esc(zone), String(v.n), `${nfmt(v.rmse)} dB`, `${nfmt(v.bias)} dB`, p100(v.within5)]);
    const bySurvey = Object.entries(sm.bySurvey || {}).sort(([a], [b]) => a.localeCompare(b)).map(([run, v]) => [esc(run), String(v.n), `${nfmt(v.rmse)} dB`, `${nfmt(v.bias)} dB`, p100(v.within5)]);
    const errors = samples.slice().sort((a, b) => Math.abs(b.errorDb) - Math.abs(a.errorDb)).slice(0, 20);
    const appendix = samples.slice(0, 1000);
    const src = outdoor.context?.sources || [];
    const sourceRows = src.map((x) => [esc(x.name || x.id || 'Map data source'), esc(x.attribution || ''), esc(x.retrievedAt || 'retrieval time not recorded')]);
    const rejectedRows = [...rejected, ...skipped].slice(0, 100).map((x) => [String(x.row ?? '–'), esc(x.why || 'Excluded')]);
    const prov = outdoor.provenance || {};
    return `<section class="pb"><h2><span class="n">07</span>Outdoor survey results</h2>
<p><span class="draft">MEASURED POINTS · MODEL COMPARISON</span></p>
<p>Results below summarize locally imported survey readings. Model comparisons use the current project’s outdoor RF settings at the recorded coordinates. This is not an outdoor calibration and does not establish accuracy outside the surveyed points.</p>
<div class="stats"><div><b>${sm.n ?? samples.length}</b><span>usable readings</span></div><div><b>${nfmt(sm.rmse)} dB</b><span>measured-versus-model RMSE</span></div><div><b>${p100(sm.within5)}</b><span>within 5 dB of model</span></div><div><b>${p100(sm.n ? sm.measuredAtOrAbove / sm.n : null)}</b><span>measured points at or above ${sm.thresholdDbm ?? -67} dBm</span></div></div>
<h3>Reading distribution</h3>${outdoorComparisonPlot(samples)}
<p class="note">Scatter plot: each point is one reading; diagonal means exact agreement. Color identifies the measured band. Model error is predicted minus measured RSSI; positive bias means the model predicts a stronger signal.</p>
<h3>Survey point map</h3>${outdoorPointMap(samples, aps)}<p class="note">Points are plotted in local plan metres; this plate does not imply geographic alignment or a building footprint. Squares show planned APs. The interactive map context and its source attribution are listed separately.</p>
<h3>Coverage by band</h3>${table(['Band', 'Readings', `Measured ≥ ${sm.thresholdDbm ?? -67} dBm`, `Modelled ≥ ${sm.thresholdDbm ?? -67} dBm`], byBand)}
<h3>Comparison by outdoor zone</h3>${table(['Zone', 'Readings', 'RMSE', 'Bias', 'Within 5 dB'], byZone)}
${bySurvey.length > 1 ? `<h3>Comparison by survey run</h3>${table(['Survey run', 'Readings', 'RMSE', 'Bias', 'Within 5 dB'], bySurvey)}<p class="note">Each run is compared with the current project model. Verify network settings and site conditions remained comparable before interpreting the combined totals.</p>` : ''}
<p>Overall error: RMSE ${nfmt(sm.rmse)} dB · MAE ${nfmt(sm.mae)} dB · bias ${nfmt(sm.bias)} dB · 90th percentile absolute error ${nfmt(sm.p90)} dB. Measured/modelled requirement agreement: ${p100(sm.passRateAgreement)}.</p>
<h3>Largest model discrepancies</h3>${table(['Row', 'Band', 'Zone', 'Measured', 'Modelled', 'Error'], errors.map((x) => [String(x.row), `${esc(x.band)} GHz`, esc(x.zone), `${nfmt(x.rssi)} dBm`, `${nfmt(x.predictedDbm)} dBm`, `${x.errorDb > 0 ? '+' : ''}${nfmt(x.errorDb)} dB`]))}
<h3>Survey method and data quality</h3>${table(['Item', 'Recorded value'], [
      ['Imported file', esc(outdoor.fileName || 'not recorded')], ['Accepted readings', esc(prov.acceptedRows ?? samples.length)], ['Rejected or skipped', String(rejected.length + skipped.length)],
      ['Client devices', esc((prov.clients || []).join(', ') || 'not recorded')], ['Survey runs', esc((prov.surveys || []).join(', ') || 'not recorded')], ['Model environment', esc(rf.outdoorEnv)],
      ['AP gain', aps.some((a) => a.antenna?.byBand) ? 'An antenna pattern file where one was opened, for its own band; else the published peak gain of the model, or a reference assumption' : aps.some((a) => a.gains) ? "The model's published peak gain where one is chosen, else a reference assumption" : 'Reference antenna gain assumption; choose a sourced AP model for device-specific results'], ['Data handling', 'Readings and floor-plan geometry remained in the browser; enrichment requests contain only the explicitly selected site coordinate or visible map tile coordinates'],
    ])}
${rejectedRows.length ? `<h3>Excluded rows</h3>${table(['CSV row', 'Reason'], rejectedRows)}${rejected.length + skipped.length > rejectedRows.length ? `<p class="note">${rejected.length + skipped.length - rejectedRows.length} additional exclusions are available in the in-app review.</p>` : ''}` : ''}
<h3>API-derived map context</h3>${sourceRows.length ? table(['Source', 'Attribution', 'Retrieved'], sourceRows) : '<p class="note">No external context layer was loaded for this survey.</p>'}${outdoor.context?.elevation ? `<p>USGS 3DEP point elevation at the confirmed site origin: ${nfmt(outdoor.context.elevation.elevationM)} m; retrieved ${esc(outdoor.context.elevation.retrievedAt)}. Point elevation is context, not a terrain surface.</p>` : ''}
<p class="note">US 6 GHz operation depends on the authorized AP device class and applicable coordination requirements. This report does not validate AFC status or regulatory authorization. Survey radio capability and 6 GHz reading method must be confirmed from the supplied survey metadata.</p>
<h3>Reading appendix</h3>${table(['Row', 'Band', 'Zone', 'AP', 'Distance', 'Measured', 'Modelled', 'Error', 'Method', 'Timestamp'], appendix.map((x) => [String(x.row), `${esc(x.band)} GHz`, esc(x.zone), esc(x.ap), `${nfmt(x.distanceM)} m`, `${nfmt(x.rssi)} dBm`, `${nfmt(x.predictedDbm)} dBm`, `${x.errorDb > 0 ? '+' : ''}${nfmt(x.errorDb)} dB`, esc(x.method || 'not recorded'), esc(x.timestamp || 'not recorded')]))}
${samples.length > appendix.length ? `<p class="note">Showing ${appendix.length} of ${samples.length} accepted readings here. Export the complete point appendix as CSV from the survey workspace.</p>` : ''}
${(outdoor.warnings || []).map((w) => `<p class="note">${esc(w)}</p>`).join('')}</section>`;
  })() : '';
  const bomSections = bom.sections.filter((s) => s.rows.length).map((s) => `<h3>${esc(s.title)}</h3>${table(['Item', 'Qty', 'Unit', 'Description', 'Source'], s.rows.map((r) => [
    `${esc(r.title)}${r.edited ? ' (edited)' : ''}`, `<span class="num">${esc(r.qty)}</span>`, esc(r.unit),
    esc(`${r.description}${r.note ? ` Note: ${r.note}` : ''}`.trim()), `${esc(r.source)}${r.assumed && !/assumption/i.test(r.source) ? ' (assumption)' : ''}`]))}`).join('\n');
  // Coverage and interference, 5 GHz, per floor. Images only when the caller can paint (o.heatmapImage, the browser export); Node gets the table.
  const hmo = { ...DEFAULT_HM, ...(o.heatmap || {}), req: { ...DEFAULT_REQ, ...(o.heatmap?.req || {}) } }, R = hmo.req;
  const cov = floorsOf(model).map((f) => ({ f, res: heatmap(model, rf, f, { ...hmo, report: cur, bands: ['5'] }) }));
  const HL = [['primary', 'Primary signal'], ['sinr', 'SINR'], ['cochannel', 'Co-channel overlap'], ['channel', 'Channel plan']];
  const covFigs = o.heatmapImage ? cov.map(({ f, res }) => `<div><h3>${esc(f.label)}</h3><div class="hmg${cov.length > 4 ? ' hm4' : ''}">${HL.map(([id, name]) => `<figure><img src="${esc(o.heatmapImage(res, '5', id))}" alt="${esc(`${name}, ${f.label}, 5 GHz`)}">${legendHtml(legend(res, '5', id))}</figure>`).join('')}</div></div>`).join('')
    : '<p class="note">Floor images are drawn by the browser export (Export design report); this build has no canvas, so the table carries the numbers.</p>';
  const findings = [
    `${aps.length} access points on ${sws.length} access switches; ${rc('pass')} of ${nChecked} design rules pass${rc('info') ? ` (${rc('info')} informational)` : ''}${rc('fail') ? `, ${rc('fail')} fail` : ''}${rc('warn') ? `, ${rc('warn')} need review` : ''}.`,
    `RF: under the settings below, ${cur.summary.ok} cells are OK, ${cur.summary.warn} need watching and ${cur.summary.fail} fail. The strongest scenario tested is "${esc(best.label)}" with ${best.r.summary.fail} failing cells.`,
    worst[0] ? `Busiest cell: ${esc(worst[0].id)} (${esc(worst[0].room)}), airtime load ${pct(worst[0].load)} at MCS ${worst[0].mcs}.` : '',
    fl ? `Client fleet: about ${Math.round(fl.onSix * 100)}% of devices use 6 GHz; ${Math.round(fl.unassisted * 100)}% have no documented 802.11k/v/r and will roam late.` : '',
    outdoor ? `Outdoor survey: ${outdoor.summary?.n ?? outdoor.samples?.length ?? 0} usable measured points; measured/modelled error RMSE ${Number.isFinite(outdoor.summary?.rmse) ? outdoor.summary.rmse.toFixed(1) + ' dB' : 'not available'}.` : '',
    `First push scenario: ${plan.waves.length} waves in about ${fmtT(plan.totalSeconds)}, every link held under ${Math.round(ro.headroom * 100)}%; finishing all ${plan.devices} assumed downloads within ${plan.params.comparisonSeconds} seconds would require ${plan.targetCircuitRatio.toFixed(1)}x the circuit.`,
  ].filter(Boolean);
  const logo = o.logoDataUrl ? `<img class="logo" src="${esc(o.logoDataUrl)}" alt="">` : '';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${esc(title)} · ${esc(site)} · ${when}</title><style>
@page{size:Letter;margin:0.6in 0.65in 0.7in}
:root{--ink:#1C1E26;--mute:#565A66;--line:#D5DADF;--acc:#0F6078;--acc2:#0B4A5D;--bg:#EEF4F6}
*{box-sizing:border-box}body{margin:0;color:var(--ink);font:12pt/1.5 "IBM Plex Sans",-apple-system,"Helvetica Neue",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{max-width:7.2in;margin:0 auto;padding:0.3in 0}section{break-inside:auto;margin:0 0 22pt}section.pb{break-before:page}.keep{break-inside:avoid}h2{break-after:avoid}
.cover{min-height:9.2in;display:flex;flex-direction:column;justify-content:space-between;break-after:page;border-top:6pt solid var(--acc);padding-top:28pt}
.cover h1{font-family:Archivo,"IBM Plex Sans",-apple-system,"Helvetica Neue",Arial,sans-serif;font-stretch:90%;font-size:30pt;line-height:1.05;letter-spacing:-.02em;font-weight:700;margin:10pt 0 6pt}.cover h1 .kind{display:block;font-size:13pt;font-weight:600;color:var(--mute);letter-spacing:0;margin-bottom:6pt}.cover .site{font-size:15pt;color:var(--mute)}
.meta{display:grid;grid-template-columns:auto 1fr;gap:4pt 16pt;font-size:9.5pt}.meta dt{color:var(--mute)}.meta dd{margin:0;font-family:"IBM Plex Mono","SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
.draft{display:inline-block;border:1.5pt solid var(--acc);color:var(--acc);font:500 8.5pt "IBM Plex Mono","SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;padding:3pt 8pt;border-radius:0}
.logo{height:26pt}
h2{font-size:15pt;font-weight:600;margin:0 0 4pt;padding-top:6pt;border-top:1pt solid var(--line)}h2 .n{color:var(--acc);font-family:"IBM Plex Mono","SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10pt;margin-right:8pt}
h3{font-size:10.5pt;margin:12pt 0 4pt}p{margin:4pt 0}.note{color:var(--mute);font-size:9pt}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8pt;margin:10pt 0}.stats div{border:1pt solid var(--line);border-radius:0;padding:8pt 10pt}.stats b{display:block;font:500 20pt "IBM Plex Mono","SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--acc2)}.stats span{font-size:8.5pt;color:var(--mute)}
ul.f{padding-left:14pt;margin:6pt 0}ul.f li{margin:3pt 0}
table{width:100%;border-collapse:collapse;font-size:9pt;margin:6pt 0 10pt;break-inside:auto}th{text-align:left;font-weight:600;color:var(--mute);border-bottom:1pt solid var(--ink);padding:3pt 5pt}td{padding:3pt 5pt;border-bottom:.5pt solid var(--line);vertical-align:top}tr{break-inside:avoid}
td.num,th.num{text-align:right;font-family:"IBM Plex Mono","SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
.st{display:inline-block;font:500 7.5pt "IBM Plex Mono","SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace;padding:1pt 5pt;border-radius:0;border:1pt solid}.st-ok,.st-pass{color:#1E7A46;border-color:#1E7A46}.st-warn{color:#8A5A00;border-color:#8A5A00;border-style:dashed}.st-fail{background:#B3261E;color:#fff;border-color:#B3261E}.st-down,.st-info{color:var(--mute);border-color:var(--mute);border-style:dotted}
.chart{width:100%;height:auto;font:9pt "IBM Plex Sans",-apple-system,"Helvetica Neue",Arial,sans-serif;fill:var(--ink)}
.hmg{display:grid;grid-template-columns:1fr 1fr;gap:6pt 12pt;margin:4pt 0 8pt}.hmg.hm4{grid-template-columns:repeat(4,1fr)}.hmg figure{margin:0;break-inside:avoid}h3{break-after:avoid}.hmg img{width:100%;height:auto;display:block;border:.5pt solid var(--line);border-radius:0;margin-bottom:3pt}.hmlg{font-size:8pt}
.box{border:1pt solid var(--line);border-radius:0;padding:8pt 10pt;background:var(--bg);font-size:9pt}
.sign{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16pt;margin-top:18pt}.sign div{border-top:1pt solid var(--ink);padding-top:4pt;font-size:8.5pt;color:var(--mute)}
footer.f{margin-top:18pt;padding-top:6pt;border-top:1pt solid var(--line);font-size:7.5pt;color:var(--mute);display:flex;justify-content:space-between;gap:12pt}
@media screen{body{background:var(--bg)}.page{background:#fff;padding:0.6in 0.65in;margin:20px auto;box-shadow:0 1px 3px #0002}}
</style></head><body><div class="page">
<div class="cover"><div>${logo}<h1><span class="kind">Wireless design report</span>${esc(title)}</h1><div class="site">${esc(site)}${model.meta?.subtitle ? ` · ${esc(model.meta.subtitle)}` : ''}</div></div>
<div><p><span class="draft">DRAFT FOR REVIEW</span></p><dl class="meta"><dt>Prepared by</dt><dd>${esc(author)}</dd><dt>Date</dt><dd>${esc(when)}</dd><dt>Design fingerprint</dt><dd style="word-break:break-all">${hash}</dd><dt>Evidence digest</dt><dd style="word-break:break-all">${evidenceDigest(model, { ...o, rf }) ?? 'none, no survey in this report'}</dd><dt>Access points</dt><dd>${aps.length}</dd><dt>Access switches</dt><dd>${sws.length}</dd><dt>SSIDs</dt><dd>${model.ssids.map((s) => esc(s.name)).join(', ')}</dd></dl>
<p class="note" style="margin-top:14pt">The fingerprint identifies the design and its settings. The evidence digest covers that fingerprint and the survey results in this report. Author, title and date are in neither, and neither is a signature.</p>
<p class="note">Independent design study. ${rf.calInfo ? esc(calibrationLabel(rf)) : 'RF results come from an uncalibrated model; read them as direction and ranking until a pilot-room survey calibrates them (section ' + (outdoor ? 10 : '09') + '). ' + scatterNote()}</p></div></div>

<section><h2><span class="n">01</span>Summary</h2>
<div class="stats"><div><b>${aps.length}</b><span>access points</span></div><div><b>${sws.length}</b><span>access switches</span></div><div><b>${rc('pass')}/${nChecked}</b><span>design rules pass</span></div><div><b>${cur.summary.fail}</b><span>failing cells, current settings</span></div></div>
<ul class="f">${findings.map((f) => `<li>${f}</li>`).join('')}</ul></section>

<section><h2><span class="n">02</span>Network design</h2>
<h3>SSIDs</h3>${table(['SSID', 'Authentication', 'Bands (GHz)', 'VLAN', 'Client isolation'], model.ssids.map((s) => [esc(s.name), esc(s.auth), esc(s.bands.join(', ')), s.vlan_by_group ? Object.entries(s.vlan_by_group).map(([g, v]) => `${esc(g)} ${esc(v)}`).join(', ') : esc(s.vlan), esc(s.isolation)]))}
<h3>VLANs</h3>${table(['ID', 'Name'], model.vlans.map((v) => [`<span class="num">${esc(v.id)}</span>`, esc(v.name)]))}
<h3>Channel plan (5 GHz)</h3>${table(['Plan', 'Channels used', 'APs per channel (most loaded)', 'Same-channel pairs heard above -82 dBm'], [[`20 MHz, ${model.dfs ? 'with DFS' : 'non-DFS'}`, ch20], ['40 MHz, with DFS', ch40]].map(([l, rows]) => { const c = {}; rows.forEach((x) => (c[x.channel] = (c[x.channel] || 0) + 1)); const top = Object.entries(c).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(', '); return [l, String(Object.keys(c).length), top, String((l.startsWith('20') ? r20 : r40).conflicts ?? 0)]; }))}
<p class="note">${esc(reuse)} Radios per room type: ${Object.entries(model.radio).map(([k, b]) => `${esc(k.replace('_', ' '))} ${['2.4', '5', '6'].filter((band) => b[band]).map((band) => `${band} GHz ${esc(b[band].width)} MHz at ${esc(b[band].tx)} dBm`).join(', ')}${b.aimed ? ' (aimed antennas)' : ''}`).join('; ')}.</p></section>

<section class="keep"><h2><span class="n">03</span>Closets and power</h2>
${budgetBars(closets.map((c) => ({ label: c.id.replace(/^[A-Z]+-/, ''), used: c.w, cap: c.cap, unit: 'W' })))}
${table(['Closet switch', 'APs', 'Other cables', 'Ports held', 'PoE used', 'PoE budget', 'Ports used'], closets.map((c) => [esc(c.id), `<span class="num">${c.aps}</span>`, `<span class="num">${c.other}</span>`, `<span class="num">${esc(c.held)}</span>`, `${c.w} W`, `${esc(c.cap)} W`, `${esc(c.ports)} of ${esc(c.portsCap)}`]))}
<p class="note">${draw} PoE used is the worst case for every powered device on the switch, with 30 W for each port held for later. Other cables are cameras, recorders, sensors and standby runs. Ports used counts copper ports, held ones included; fibre uplinks have their own.</p></section>

<section><h2><span class="n">04</span>Bill of materials</h2>
${bomSections}
<p class="note">Quantities are derived from the design model and change with it; rows marked (edited) are overrides entered by the reviewer. Reference profiles carry typical values, not products, and are labelled assumptions. Prices are not included.</p></section>

<section class="pb"><div class="keep"><h2><span class="n">05</span>RF scenarios</h2>
<p>Each bar is the same ${aps.length}-AP design under a different condition. A cell fails when its airtime load passes 100% or no MCS holds; it needs watching above 50% load or below MCS 4.${fitted ? ' These scenarios use typical values, not the fitted ones, because a fit holds only for the settings it was made with.' : ''}</p>
${stackedBars(scen.map((s) => ({ label: s.label, ...s.r.summary })))}</div>
${table(['Scenario', 'OK', 'Watch', 'Fail', 'Down', 'Median SINR', 'Channels'], scen.map((s) => [esc(s.label), String(s.r.summary.ok), String(s.r.summary.warn), String(s.r.summary.fail), String(s.r.summary.down), s.r.summary.medianSinr == null ? '-' : `${s.r.summary.medianSinr.toFixed(1)} dB`, String(s.r.channels)]))}
<div class="keep"><h3>Busiest cells at the report settings</h3>
${table(['AP', 'Room', 'Channel', 'SINR', 'MCS', 'Airtime load', 'Verdict'], worst.map((w) => [esc(w.id), esc(w.room), String(w.channel), `${w.sinr.toFixed(1)} dB`, String(w.mcs), pct(w.load), badge(w.verdict)]))}
<div class="box">Report settings: ${rf.preset ? `scenario "${esc(rf.preset)}", ` : ''}client signal offset ${rf.rssi + 62 >= 0 ? '+' : ''}${rf.rssi + 62} dB vs the path model, 5 GHz width ${rf.width} MHz, ${usesDfs(rf, model) ? 'DFS allowed' : 'no DFS'}, client streams ${rf.nss}, wall ${rf.wallDb} dB per ~8 m, floor ${rf.floorDb} dB, AP power change ${rf.power} dB, noise rise ${rf.noiseRise} dB, client Tx ${rf.clientTx} dBm${rf.fleet ? ', client fleet mix on' : ''}. Link balance: uplink ${cur.balanceDb >= 0 ? 'stronger' : 'weaker'} than downlink by ${Math.abs(cur.balanceDb)} dB.</div></div>
${fl ? `<h3>Client fleet</h3>${table(['Radio class', 'Share', 'Streams', 'Max width', '6 GHz', '11k/v/r', 'Median 5 GHz airtime', 'Source'], fl.classes.map((c) => { const k = FLEET_CLASSES.find((x) => x.id === c.id); return [esc(k?.name ?? c.id), pct(c.share), String(k?.streams ?? '-'), `${k?.maxWidth ?? '-'} MHz`, k?.sixGhz ? 'yes' : 'no', k?.roam11kvr === true ? 'documented' : 'not found', pct(c.medianAir5), k?.src === 'V' ? 'read on page' : 'search snippet']; }))}<p class="note">Fleet shares are an assumption, not an inventory. Replace with the district's device export.</p>` : ''}</section>

<section><h2><span class="n">06</span>Coverage and interference</h2>
<p><span class="draft">${rf.calInfo?.calibrated ? 'MODELLED, CALIBRATED' : 'MODELLED, UNCALIBRATED'}</span></p>${rf.calInfo ? `<p class="note">${esc(calibrationLabel(rf))}</p>` : ''}
<p>Share of each floor's modelled area meeting the requirement profile at 5 GHz (${rf.width} MHz), at the report settings: primary signal ${R.primary} dBm or better, secondary ${R.secondary} dBm or better, SNR ${R.snr} dB or better, and ${R.maxCochannel} or fewer same-channel APs (other than the best) heard at ${hmo.coDbm} dBm or better.</p>
${table(['Floor', 'Area', `Primary ≥ ${R.primary}`, `Secondary ≥ ${R.secondary}`, `SNR ≥ ${R.snr}`, `Co-channel ≤ ${R.maxCochannel}`, 'All four', 'Median SINR'], cov.map(({ f, res }) => { const S = res.bands['5'].stats, P = S.pct; return [esc(f.label), `${S.areaM2} m²`, ...[P.primary, P.secondary, P.snr, P.cochannel, P.all].map((v) => `<span class="num">${fmtPct(v)}</span>`), S.median.sinr == null ? '-' : `${S.median.sinr.toFixed(1)} dB`]; }))}
<ul class="f note">${ASSUMPTIONS(rf, hmo, model).map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
${covFigs}</section>
${outdoorSection}

<section><h2><span class="n">${outdoor ? '08' : '07'}</span>Design rule checks</h2>
${table(['Status', 'Rule', 'Result'], rules.map((r) => [badge(r.status), esc(r.title), esc(r.detail) + (r.offenders.length ? ` (${esc(r.offenders.slice(0, 4).join(', '))}${r.offenders.length > 4 ? ` +${r.offenders.length - 4}` : ''})` : '')]))}</section>

<section class="keep"><h2><span class="n">${outdoor ? '09' : '08'}</span>Rollout plan</h2>
<p>Devices take their configuration in dependency order, in waves sized so no link carries more than ${Math.round(ro.headroom * 100)}% of its capacity. Finishing all ${plan.devices} assumed image downloads within ${plan.params.comparisonSeconds} seconds would require about ${Math.round(plan.targetMbps)} Mbps, ${plan.targetCircuitRatio.toFixed(1)} times the ${ro.wanMbps} Mbps circuit. This is a comparison target, not measured demand.</p>
${table(['Wave', 'Devices', 'Time', 'Limited by'], plan.waves.map((w, i) => [`${i + 1}. ${esc(w.label)}`, String(w.devices.length), fmtT(w.seconds), esc(w.limit)]))}
<p class="note">Total about ${fmtT(plan.totalSeconds)}. Assumed: ${ro.imageMB} MB image per device, ${ro.wanMbps} Mbps circuit, ${ro.uplinkMbps} Mbps closet uplinks. Org settings are about ${plan.mutations} API changes, inside the documented 60 per minute per key.</p></section>

<section><h2><span class="n">${outdoor ? '10' : '09'}</span>Assumptions and sources</h2>
${table(['Item', 'Value', 'Basis'], [
    ['Path loss at 5 GHz', `47.3 dB at 1 m, exponent ${n5.toFixed(1)}${off5 ? `, level ${off5 > 0 ? '+' : ''}${off5.toFixed(1)} dB` : ''}`, fitted5 || 'Free space at 5.5 GHz; ITU-R P.1238 office exponent 3.1 at 5.2 GHz (secondary summary)'],
    ['Wall and floor loss', `${rf.wallDb} dB per ~8 m, ${rf.floorDb} dB per floor${wallX !== 1 ? `, wall loss times ${wallX.toFixed(2)}` : ''}`, `${fitted ? `Wall multiplier: ${fitted.toLowerCase()}. The rest is an assumption` : 'Assumption'}. Published 5 GHz figures are higher (drywall about 10 dB, iBwave 2018; ITU floor 16 dB); see the sensitivity notes`],
    ['Carrier sense', '-82 dBm', 'IEEE 802.11 OFDM preamble detect'],
    ['Noise', '-174 dBm/Hz + 10log10(BW) + 7 dB noise figure', 'Thermal noise; noise figure assumed'],
    ['Usable throughput', '0.65 x PHY rate', 'Assumption; no published ratio'],
    ['Demand', '28 clients x 2 Mbps per classroom; 70 x 1 Mbps auditorium', 'Assumption'],
    ['Client transmit power', `${rf.clientTx} dBm`, 'Hejnar, HPE, Wi-Fi Trek 2016 (10 to 17 dBm by device class)'],
    ['AP hardware', hardware, !sourced ? 'Reference profile, typical values; replace with the vendor datasheet' : sourced === kinds.size ? 'From the published model or the antenna file chosen' : 'From the published model or antenna file where one is chosen, else typical values'],
  ].map((r) => r.map(esc)))}
<h3>What would calibrate this</h3><p>One pilot classroom and its two neighbours, surveyed at 150 to 300 points on 5 GHz with the real client fleet in the room. Fit wall, floor and exponent to the readings, report error on held-back points, then re-run this report.</p></section>

<section class="keep"><h2><span class="n">${outdoor ? '11' : '10'}</span>Review and approval</h2><div class="sign"><div>Designed by<br>${esc(author)}</div><div>Reviewed by</div><div>Approved by</div></div>
<footer class="f"><span>${esc(title)} · ${esc(site)} · fingerprint ${hash.slice(0, 15)}… · ${esc(when)}</span><span>Independent design study</span></footer></section>
</div></body></html>`;
}
