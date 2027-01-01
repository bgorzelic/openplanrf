// Presentation-only renderer for the outdoor survey workspace. All survey data stays
// local; the host app owns file handling, explicit API calls, map rendering and exports.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const finite = (v) => Number.isFinite(v);
const num = (v, places = 1) => finite(v) ? (Object.is(v, -0) || Math.abs(v) < 0.05 ? 0 : v).toFixed(places) : '—';
const pct = (v) => finite(v) ? `${Math.round(v * 100)}%` : '—';
const dbm = (v) => finite(v) ? `${num(v)} dBm` : '—';
const metric = (value, label, detail = '') => `<article class="os-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</article>`;

function table(headers, rows, cls = '') {
  return `<div class="os-table-wrap"><table class="os-table ${esc(cls)}"><thead><tr>${headers.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="os-empty-cell">No data yet</td></tr>`}</tbody></table></div>`;
}

function rateBar(value, label) {
  if (!finite(value)) return '<span class="os-muted">—</span>';
  const n = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return `<span class="os-rate"><span class="os-rate-track"><span style="width:${n}%"></span></span><b>${n}%</b><span class="os-sr">${esc(label)}</span></span>`;
}

function summaryCards(a) {
  if (!a) return `<div class="os-empty-state"><h2>Import an outdoor survey</h2><p>Choose a CSV of point readings to review measured coverage and compare it with the current outdoor RF model. Survey points, the floor plan and AP configuration stay in this project.</p></div>`;
  const s = a.summary || {}, n = s.n || 0;
  const measured = n ? s.measuredAtOrAbove / n : null;
  const countDetail = `${a.rejected?.length || 0} excluded · ${a.skipped?.length || 0} not compared`;
  return `<div class="os-metrics" aria-label="Outdoor survey overview">
    ${metric(String(n), 'Compared readings', countDetail)}
    ${metric(pct(measured), 'Measured above threshold', `${s.measuredAtOrAbove ?? 0} of ${n} at ${num(s.thresholdDbm, 0)} dBm or better`)}
    ${metric(`${num(s.rmse)} dB`, 'Model RMSE', 'Modelled minus measured RSSI')}
    ${metric(`${num(s.p90)} dB`, '90th percentile error', 'Absolute model error at surveyed points')}
  </div>
  <p class="os-honesty"><b>Measured vs modelled</b><span>These readings compare the current model with this survey. They do not fit or apply an outdoor calibration.</span></p>`;
}

function byBandTable(a) {
  const bands = Object.entries(a?.summary?.byBand || {}).sort(([x], [y]) => Number(x) - Number(y));
  return table(['Band', 'Points', 'Measured ≥ threshold', 'Model ≥ threshold', 'Pass-rate agreement'], bands.map(([b, v]) => [
    `<b>${esc(b)} GHz</b>`, String(v.samples), rateBar(v.measuredPassRate, 'Measured pass rate'), rateBar(v.predictedPassRate, 'Modelled pass rate'),
    pct(v.agreementRate),
  ]));
}

function byZoneTable(a) {
  const zones = Object.entries(a?.summary?.byZone || {}).sort(([x], [y]) => x.localeCompare(y));
  return table(['Outdoor area', 'Points', 'RMSE', 'Mean bias', 'Within 5 dB'], zones.map(([name, s]) => [
    esc(name), String(s.n), finite(s.rmse) ? `${num(s.rmse)} dB` : '—', finite(s.bias) ? `${num(s.bias)} dB` : '—', pct(s.within5),
  ]));
}

function bySurveyTable(a) {
  const runs = Object.entries(a?.summary?.bySurvey || {}).sort(([x], [y]) => x.localeCompare(y));
  if (runs.length < 2) return '';
  return `<h3>Compare survey runs</h3><p>Run labels help keep different collection sessions visible. The combined metrics still use the current project model for every reading.</p>${table(['Survey run', 'Points', 'RMSE', 'Mean bias', 'Within 5 dB'], runs.map(([name, s]) => [esc(name), String(s.n), finite(s.rmse) ? `${num(s.rmse)} dB` : '—', finite(s.bias) ? `${num(s.bias)} dB` : '—', pct(s.within5)]))}`;
}

function outlierRows(a) {
  return (a?.samples || []).filter((s) => Math.abs(s.errorDb) > 5).sort((x, y) => Math.abs(y.errorDb) - Math.abs(x.errorDb)).slice(0, 10).map((s) => [
    String(s.row), esc(s.zone), `${esc(s.band)} GHz`, dbm(s.rssi), dbm(s.predictedDbm), `${num(s.errorDb)} dB`, `${num(s.distanceM)} m`, esc(s.verdict.replaceAll('-', ' ')),
  ]);
}

function acceptedRows(a) {
  return (a?.samples || []).slice(0, 500).map((s) => [
    String(s.row), esc(s.zone), `${esc(s.band)} GHz`, esc(s.ap), dbm(s.rssi), dbm(s.predictedDbm), `${num(s.errorDb)} dB`, `${num(s.distanceM)} m`,
    s.lineOfSightModelled ? 'Modelled LoS' : 'Modelled NLoS',
  ]);
}

function lineList(values, empty = 'Not provided') {
  return values?.length ? values.map(esc).join(' · ') : empty;
}

function filteredAnalysis(input, band, zone) {
  if (!input) return null;
  const samples = (input.samples || []).filter((s) => (band === 'all' || s.band === band) && (zone === 'all' || s.zone === zone));
  const errors = samples.map((s) => s.errorDb), abs = errors.map(Math.abs).sort((x, y) => x - y), n = errors.length;
  const groups = (key) => Object.fromEntries([...new Set(samples.map((s) => String(s[key] ?? 'Unknown')))].sort().map((name) => {
    const xs = samples.filter((s) => String(s[key] ?? 'Unknown') === name), es = xs.map((s) => s.errorDb), ae = es.map(Math.abs).sort((x, y) => x - y);
    return [name, { n: xs.length, samples: xs.length, rmse: Math.sqrt(es.reduce((sum, e) => sum + e * e, 0) / xs.length), bias: es.reduce((sum, e) => sum + e, 0) / xs.length, within5: es.filter((e) => Math.abs(e) <= 5).length / xs.length, p90: ae[Math.min(ae.length - 1, Math.floor(.9 * ae.length))], measuredAtOrAbove: xs.filter((s) => s.measuredPass).length, predictedAtOrAbove: xs.filter((s) => s.predictedPass).length, agreementRate: xs.filter((s) => s.measuredPass === s.predictedPass).length / xs.length, measuredPassRate: xs.filter((s) => s.measuredPass).length / xs.length, predictedPassRate: xs.filter((s) => s.predictedPass).length / xs.length }];
  }));
  const measuredAtOrAbove = samples.filter((s) => s.measuredPass).length, predictedAtOrAbove = samples.filter((s) => s.predictedPass).length;
  return { ...input, samples, summary: { ...input.summary, n, rmse: n ? Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / n) : null, mae: n ? abs.reduce((sum, e) => sum + e, 0) / n : null, bias: n ? errors.reduce((sum, e) => sum + e, 0) / n : null, within5: n ? errors.filter((e) => Math.abs(e) <= 5).length / n : null, p90: n ? abs[Math.min(abs.length - 1, Math.floor(.9 * n))] : null, measuredAtOrAbove, predictedAtOrAbove, passRateAgreement: n ? 1 - samples.filter((s) => s.measuredPass !== s.predictedPass).length / n : null, byBand: groups('band'), byZone: groups('zone') } };
}

function dataQuality(a) {
  const rejected = a?.rejected || [], skipped = a?.skipped || [], p = a?.provenance || {};
  const notes = (a?.warnings || []).map((x) => `<li>${esc(x)}</li>`).join('');
  return `<div class="os-quality-grid">
    <div><span class="os-label">Source rows</span><b>${esc(p.inputRows ?? (a?.samples?.length || 0) + rejected.length)}</b></div>
    <div><span class="os-label">Accepted</span><b class="os-good">${esc(p.acceptedRows ?? a?.samples?.length ?? 0)}</b></div>
    <div><span class="os-label">Rejected</span><b class="os-warn">${rejected.length}</b></div>
    <div><span class="os-label">Not compared</span><b>${skipped.length}</b></div>
  </div>
  <dl class="os-provenance"><dt>Radio / client</dt><dd>${lineList(p.clients)}</dd><dt>Survey method</dt><dd>${lineList(p.methods)}</dd><dt>Adapter</dt><dd>${lineList(p.adapters)}</dd><dt>Survey run</dt><dd>${lineList(p.surveys)}</dd><dt>Weather</dt><dd>${lineList(p.weatherConditions)}</dd><dt>Model comparison</dt><dd>${esc(p.modelledAgainst || 'No model comparison available')}</dd></dl>
  ${notes ? `<ul class="os-notes">${notes}</ul>` : ''}
  ${(rejected.length || skipped.length) ? `<details class="os-details"><summary>Review excluded readings (${rejected.length + skipped.length})</summary><ul>${[...rejected.map((x) => ({ ...x, kind: 'Rejected' })), ...skipped.map((x) => ({ ...x, kind: 'Not compared' }))].slice(0, 100).map((x) => `<li><b>${esc(x.kind)} · row ${esc(x.row)}</b> ${esc(x.why)}</li>`).join('')}${rejected.length + skipped.length > 100 ? `<li>Showing first 100 exclusions.</li>` : ''}</ul></details>` : ''}`;
}

function georefControls(state) {
  const g = state.georef || {};
  return `<fieldset class="os-georef"><legend>Place this plan on the map</legend><p>Enter a site point and plan bearing. Only this coordinate is sent when you request map context.</p>
    <div class="os-fields"><label>Latitude<input type="number" step="any" min="-90" max="90" inputmode="decimal" name="outdoor-lat" data-outdoor-field="lat" value="${esc(g.lat ?? '')}" placeholder="e.g. 40.7128"></label>
    <label>Longitude<input type="number" step="any" min="-180" max="180" inputmode="decimal" name="outdoor-lon" data-outdoor-field="lon" value="${esc(g.lon ?? '')}" placeholder="e.g. -74.0060"></label>
    <label>Plan bearing<input type="number" step="1" min="-360" max="360" inputmode="numeric" name="outdoor-bearing" data-outdoor-field="bearingDeg" value="${esc(g.bearingDeg ?? 0)}"><small>Degrees clockwise from true north</small></label></div>
    <div class="os-actions"><button type="button" class="os-button" data-outdoor-act="map">Load map context</button><button type="button" class="os-button quiet" data-outdoor-act="elevation">Get site elevation</button></div>
    ${state.loading ? '<p class="os-status" role="status" aria-live="polite">Loading requested map context…</p>' : ''}
    ${state.elevation ? `<p class="os-source">USGS 3DEP elevation: <b>${num(state.elevation.elevationM)} m</b> · retrieved ${esc(state.elevation.retrievedAt || '')} · point elevation only</p>` : ''}
    <p class="os-privacy">Map providers receive the site coordinate and visible map tile requests. Survey readings, AP configuration and floor-plan geometry are not sent.</p>
  </fieldset>`;
}

function mapArea(state, a) {
  const hasGeo = finite(Number(state.georef?.lat)) && finite(Number(state.georef?.lon));
  const ready = Boolean(state.mapUrl);
  const samples = a?.samples?.length || 0;
  return `<section class="os-map-card" aria-labelledby="os-map-title">
    <header class="os-map-head"><div><h2 id="os-map-title">Outdoor survey map</h2><p>Measured points and planned APs; map context is a separate external source.</p></div>
      <div class="os-map-key"><span><i class="os-dot strong"></i>Measured ≥ −67 dBm</span><span><i class="os-dot fair"></i>−75 to −67 dBm</span><span><i class="os-dot weak"></i>Below −75 dBm</span><span><i class="os-dot ap"></i>Planned AP</span></div></header>
    <div id="outdoor-survey-map" class="os-map-surface" role="region" aria-label="Outdoor survey map. Point details are also available in the data table below." aria-busy="${state.loading ? 'true' : 'false'}">
      ${ready ? '' : `<div class="os-map-empty"><b>${hasGeo ? 'Map context has not been loaded' : 'Set the site location to place the survey on a map'}</b><span>${hasGeo ? 'Choose “Load map context” to request map tiles. Only visible map tiles will be requested.' : `${samples ? `${samples} readings are ready for review.` : 'Import readings first, then add a site coordinate to use geographic context.'}`}</span></div>`}
    </div>
    <div id="outdoor-map-attribution" class="os-map-attribution" aria-live="polite">${state.mapAttribution ? esc(state.mapAttribution) : ready ? '' : 'Map layer is opt-in; no map API has been contacted.'}</div>
  </section>`;
}

function emptyState(state) {
  if (state.error) return `<p class="os-alert" role="alert">${esc(state.error)}</p>`;
  return '';
}

/** Render the full-width survey workspace. State is supplied by the app's local-only controller. */
export function outdoorSurveyHtml(state = {}) {
  const a = filteredAnalysis(state.analysis, state.band || 'all', state.zone || 'all'), s = a?.summary || {};
  const bandNames = Object.keys(s.byBand || {}).sort((x, y) => Number(x) - Number(y));
  const availableZones = Object.keys(s.byZone || {}).sort();
  const dataSources = (state.dataSources || []).map((src) => `<li><b>${esc(src.name || src.id)}</b> ${esc(src.attribution || '')}${src.retrievedAt ? ` · retrieved ${esc(src.retrievedAt)}` : ''}</li>`).join('');
  const fileLine = state.fileName ? `<span class="os-file" title="${esc(state.fileName)}">${esc(state.fileName)}</span>` : '<span class="os-file muted">No survey file loaded</span>';
  const bandFilter = state.band || 'all', zoneFilter = state.zone || 'all';
  return `<div class="os-workspace" id="outdoorSurveyWorkspace" aria-busy="${state.loading ? 'true' : 'false'}">
  <style>
    .os-workspace{--os-ink:var(--ink);--os-muted:var(--mute);--os-line:var(--line);--os-bg:var(--bg);--os-blue:var(--sig);--os-blue-tint:var(--sigt);--os-orange:var(--acc);color:var(--os-ink);height:100%;min-height:0;overflow:auto;background:var(--os-bg);font:13px/1.5 var(--sans);}
    .os-wrap{max-width:1680px;margin:0 auto;padding:24px clamp(16px,2vw,32px) 48px}
    .os-head{display:flex;align-items:flex-start;gap:24px;padding:4px 0 20px;border-bottom:1px solid var(--os-line)}.os-head-copy{min-width:0}.os-head h1{font:700 24px/1.15 var(--display);letter-spacing:-.02em;margin:0 0 7px}.os-head p{max-width:760px;margin:0;color:var(--os-muted);font-size:13px}.os-head-actions{margin-left:auto;display:flex;justify-content:flex-end;align-items:center;gap:8px;flex-wrap:wrap}.os-head-actions .os-button{white-space:nowrap}.os-file{font:11.5px var(--mono);color:var(--os-muted);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .os-button{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:7px 11px;border:1px solid var(--os-line);background:var(--panel);color:var(--os-ink);font:500 12px var(--sans);text-decoration:none;cursor:pointer}.os-button:hover{border-color:var(--os-blue);color:var(--os-blue)}.os-button.primary{background:var(--os-orange);border-color:var(--os-orange);color:var(--on)}.os-button.primary:hover{background:var(--acc2);border-color:var(--acc2)}.os-button.quiet{background:transparent}.os-button:disabled{opacity:.45;cursor:not-allowed}.os-button input{display:none}
    .os-alert{padding:10px 12px;margin:12px 0;border:1px solid var(--bad);background:var(--shortt);color:var(--short);font-weight:600}.os-privacy{font-size:11px!important;color:var(--os-muted)!important;margin:9px 0 0!important}.os-layout{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(330px,.8fr);gap:18px;align-items:start;margin-top:18px}.os-main,.os-side{min-width:0}.os-card{background:var(--panel);border:1px solid var(--os-line);padding:16px 18px;margin:0 0 16px}.os-card h2,.os-map-head h2{font:600 15px/1.25 var(--display);margin:3px 0 4px;color:var(--os-ink)}.os-card h3{font:600 13px var(--sans);margin:16px 0 7px}.os-muted,.os-card>p{color:var(--os-muted)}.os-card>p{margin:4px 0 10px}.os-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:14px}.os-card-head p{font-size:11.5px;color:var(--os-muted);margin:0}.os-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:16px 0 11px}.os-metric{display:flex;flex-direction:column;gap:4px;min-height:102px;padding:12px 13px;border:1px solid var(--os-line);background:var(--panel)}.os-metric>span{font-size:11px;color:var(--os-muted)}.os-metric strong{font:500 22px/1.15 var(--mono);letter-spacing:-.02em;color:var(--os-ink)}.os-metric small{font-size:10.5px;line-height:1.35;color:var(--os-muted)}.os-honesty{display:grid;grid-template-columns:145px 1fr;gap:12px;margin:0;padding:9px 11px;border:1px solid var(--os-blue);background:var(--os-blue-tint);font-size:11.5px}.os-honesty span{color:var(--mute)}
    .os-empty-state{padding:18px 0 4px}.os-empty-state h2{margin:0 0 4px}.os-empty-state p{margin:0;color:var(--os-muted);max-width:680px}
    .os-georef{border:0;border-top:1px solid var(--os-line);padding:14px 0 0;margin:14px 0 0}.os-georef legend{font-weight:600;font-size:12.5px;padding:0 7px 0 0}.os-georef>p{font-size:11.5px;color:var(--os-muted);margin:3px 0 10px}.os-fields{display:grid;grid-template-columns:1fr 1fr;gap:9px}.os-fields label{display:grid;gap:4px;font-size:11px;color:var(--os-muted)}.os-fields label:last-child{grid-column:1/-1}.os-fields input,.os-filter{font:12px var(--mono);padding:7px 8px;border:1px solid var(--os-line);background:var(--panel);color:var(--os-ink);width:100%}.os-fields small{font-size:10px;color:var(--os-muted)}.os-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.os-status{font-size:11px;color:var(--os-blue);margin:8px 0}.os-source{padding:7px 9px;background:var(--sub);color:var(--os-muted);font-size:11px;margin-top:9px!important}
    .os-map-card{border:1px solid var(--os-line);background:var(--panel);margin:0 0 16px}.os-map-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:14px 16px;border-bottom:1px solid var(--os-line)}.os-map-head p{font-size:11px;color:var(--os-muted);margin:0}.os-map-key{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px 12px;color:var(--os-muted);font-size:10.5px}.os-map-key span{white-space:nowrap}.os-dot{display:inline-block;width:9px;height:9px;margin-right:5px;border-radius:50%;vertical-align:0}.os-dot.strong{background:#1E7A46}.os-dot.fair{background:#8A5A00}.os-dot.weak{background:#B3261E}.os-dot.ap{background:#1C1E26;border:2px solid #fff;box-shadow:0 0 0 1px #1C1E26}.os-map-surface{position:relative;min-height:340px;height:min(48vh,540px);background-color:var(--sub);background-image:linear-gradient(45deg,var(--hover) 25%,transparent 25%),linear-gradient(-45deg,var(--hover) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,var(--hover) 75%),linear-gradient(-45deg,transparent 75%,var(--hover) 75%);background-size:22px 22px;background-position:0 0,0 11px,11px -11px,-11px 0;overflow:hidden}.os-map-empty{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:28px;text-align:center;color:var(--os-muted)}.os-map-empty b{font-size:13px;color:var(--os-ink)}.os-map-empty span:last-child{max-width:480px;font-size:11.5px}.os-map-attribution{min-height:28px;padding:6px 10px;border-top:1px solid var(--os-line);font-size:10px;color:var(--os-muted);background:var(--panel)}.os-map-attribution a{color:inherit}.os-map-attribution[hidden]{display:none}
    .os-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 9px}.os-toolbar label{font-size:11px;color:var(--os-muted);display:flex;align-items:center;gap:6px}.os-toolbar .os-filter{width:auto;min-width:112px;padding:5px 7px;font-family:var(--sans)}.os-table-wrap{width:100%;overflow:auto}.os-table{width:100%;border-collapse:collapse;font-size:11.5px}.os-table th{text-align:left;vertical-align:bottom;padding:7px 8px;border-bottom:1px solid var(--os-line);font-size:10px;letter-spacing:.04em;text-transform:uppercase;color:var(--os-muted);font-weight:600;white-space:nowrap}.os-table td{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top;color:var(--os-ink)}.os-table tbody tr:hover td{background:var(--hover)}.os-table td:first-child{font-family:var(--mono)}.os-table td.os-empty-cell{text-align:center;color:var(--os-muted);padding:20px}.os-rate{display:flex;align-items:center;gap:7px;min-width:125px}.os-rate b{font:500 10.5px var(--mono);min-width:32px}.os-rate-track{display:block;width:70px;height:5px;background:var(--line)}.os-rate-track>span{display:block;height:100%;background:var(--os-blue)}.os-table tr[data-verdict=model-high] td:nth-child(6){color:var(--warn)}.os-table tr[data-verdict=model-low] td:nth-child(6){color:#B3261E}
    .os-quality-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:9px 0}.os-quality-grid>div{display:flex;flex-direction:column;gap:3px;padding:8px;border:1px solid var(--os-line);background:var(--panel)}.os-quality-grid b{font:500 17px var(--mono)}.os-quality-grid .os-good{color:var(--ok)}.os-quality-grid .os-warn{color:var(--warn)}.os-label{font-size:10px;color:var(--os-muted)}.os-provenance{display:grid;grid-template-columns:120px 1fr;gap:5px 10px;font-size:11px;margin:11px 0}.os-provenance dt{color:var(--os-muted)}.os-provenance dd{margin:0;overflow-wrap:anywhere}.os-notes,.os-details ul{color:var(--warn);font-size:11px;padding-left:18px;margin:9px 0}.os-details{margin-top:10px;border-top:1px solid var(--os-line);padding-top:8px;font-size:11px}.os-details summary{cursor:pointer;font-weight:600}.os-details li{margin:4px 0;color:var(--os-muted)}.os-sources{font-size:10.5px;padding-left:17px;color:var(--os-muted)}.os-sources li{margin:5px 0}.os-sources b{color:var(--os-ink)}.os-actions-grid{display:flex;gap:7px;flex-wrap:wrap}.os-actions-grid .os-button{flex:1 1 auto}
    .os-field-guide{border-top:1px solid var(--os-line);padding-top:10px;margin-top:12px;font-size:11.5px;color:var(--os-muted)}.os-field-guide summary{cursor:pointer;color:var(--os-ink);font-weight:600}.os-field-guide ul{padding-left:18px;margin:8px 0 0}.os-field-guide li{margin:4px 0}
    .os-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.os-report-hint{font-size:11px;color:var(--os-muted);margin:9px 0 0}.os-import{display:none}
    @media(max-width:1100px){.os-layout{grid-template-columns:1fr}.os-side{display:grid;grid-template-columns:1fr 1fr;gap:12px}.os-side>.os-card{margin:0}.os-map-surface{height:48vh}}
    @media(max-width:720px){.os-wrap{padding:16px 12px 32px}.os-head{display:block}.os-head-actions{justify-content:flex-start;margin:14px 0 0}.os-metrics{grid-template-columns:1fr 1fr}.os-metric{min-height:88px}.os-honesty{grid-template-columns:1fr;gap:4px}.os-map-head{display:block}.os-map-key{justify-content:flex-start;margin-top:10px}.os-map-surface{height:360px;min-height:260px}.os-side{display:block}.os-side>.os-card{margin-bottom:12px}.os-fields{grid-template-columns:1fr}.os-fields label:last-child{grid-column:auto}.os-quality-grid{grid-template-columns:1fr 1fr}}
    @media print{.os-workspace{height:auto;overflow:visible;background:#fff}.os-wrap{max-width:none;padding:0}.os-head-actions,.os-georef,.os-toolbar,.os-import{display:none!important}.os-layout{display:block}.os-card,.os-map-card{break-inside:avoid}.os-map-surface{height:320px}.os-table-wrap{overflow:visible}}
  </style>
  <div class="os-wrap">
    <header class="os-head"><div class="os-head-copy"><h1>Outdoor survey</h1><p>Review measured signal by band and outdoor zone, then compare it with the model at the same points. Measured results, RF predictions and map context remain distinct.</p></div>
      <div class="os-head-actions">${fileLine}<button type="button" class="os-button" data-outdoor-act="template">CSV template</button>${state.sampleName ? `<button type="button" class="os-button" data-outdoor-act="sample" title="Synthetic readings for this example: model prediction plus noise, not measurements">Load sample</button>` : ''}<button type="button" class="os-button primary" data-outdoor-act="choose">Import survey</button><button type="button" class="os-button" data-outdoor-act="csv" ${a ? '' : 'disabled'}>Export point data</button><button type="button" class="os-button" data-outdoor-act="report" ${a ? '' : 'disabled'}>Build report</button><input class="os-import" type="file" accept=".csv,text/csv,text/plain" data-outdoor-file aria-label="Import outdoor survey CSV"></div>
    </header>
    ${emptyState(state)}
    <div class="os-layout">
      <main class="os-main">
        <section class="os-card" aria-labelledby="os-summary-title"><div class="os-card-head"><div><h2 id="os-summary-title">Observed coverage and model check</h2></div><p>${a ? `${a.samples?.length || 0} points available` : 'Waiting for local survey data'}</p></div>
          ${summaryCards(a)}
        </section>
        ${mapArea(state, a)}
        <section class="os-card" aria-labelledby="os-band-title"><h2 id="os-band-title">Coverage by frequency band</h2><p>Point pass rates compare measurements with the selected signal threshold. Model agreement is reported separately from measured coverage.</p>
          <div class="os-toolbar"><label>Pass threshold <input type="number" class="os-filter" min="-110" max="0" step="1" name="outdoor-threshold" data-outdoor-field="thresholdDbm" value="${esc(state.thresholdDbm ?? s.thresholdDbm ?? -67)}"> dBm</label><label>Band <select class="os-filter" name="outdoor-band" data-outdoor-field="band">${[['all','All bands'], ...bandNames.map((b) => [b, `${b} GHz`])].map(([v, l]) => `<option value="${esc(v)}"${v === bandFilter ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label><label>Area <select class="os-filter" name="outdoor-zone" data-outdoor-field="zone">${[['all','All areas'], ...availableZones.map((z) => [z,z])].map(([v, l]) => `<option value="${esc(v)}"${v === zoneFilter ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
          ${byBandTable(a)}
        </section>
        <section class="os-card" aria-labelledby="os-zone-title"><h2 id="os-zone-title">Error by outdoor zone</h2>${byZoneTable(a)}${bySurveyTable(a)}</section>
        <section class="os-card" aria-labelledby="os-points-title"><div class="os-card-head"><div><h2 id="os-points-title">Measured readings</h2></div><p>First 500 rows shown; export includes all rows.</p></div>
          ${table(['Row','Zone','Band','AP','Measured','Modelled','Error','Range','Path'], acceptedRows(a), 'os-points')}
        </section>
      </main>
      <aside class="os-side" aria-label="Survey setup and evidence">
        <section class="os-card" aria-labelledby="os-setup-title"><h2 id="os-setup-title">Site georeference</h2><p>Required only for the external map context. Survey analysis uses the local metre coordinates already in the CSV.</p>${georefControls(state)}<details class="os-field-guide"><summary>Field collection guidance</summary><ul><li>Walk a repeatable route or grid at a steady pace and include the edges of each service area.</li><li>Sample around equipment, vehicles, vegetation and other obstructions; revisit surprising readings.</li><li>Record the client, adapter, method, run label, timestamp and conditions when available.</li><li>Start a distinct survey run after significant AP configuration or physical site changes. Confirm comparable conditions before combining runs.</li></ul></details></section>
        <section class="os-card" aria-labelledby="os-quality-title"><h2 id="os-quality-title">Method and data quality</h2>${dataQuality(a)}</section>
        <section class="os-card" aria-labelledby="os-errors-title"><h2 id="os-errors-title">Largest model differences</h2><p>Positive error means modelled RSSI is higher than measured; negative error means lower. Large differences are candidates for follow-up, not a diagnosis.</p>${table(['Row','Zone','Band','Measured','Modelled','Model − measured','Range','Difference'], outlierRows(a))}</section>
        <section class="os-card" aria-labelledby="os-sources-title"><h2 id="os-sources-title">External context</h2><p>Map and elevation context support interpretation; they do not change measured RSSI or the RF model.</p>${dataSources ? `<ul class="os-sources">${dataSources}</ul>` : '<p class="os-muted">No external data requested.</p>'}${state.mapAttribution ? `<p class="os-source"><b>Map attribution:</b> ${esc(state.mapAttribution)}</p>` : ''}</section>
        <section class="os-card" aria-labelledby="os-report-title"><h2 id="os-report-title">Survey report</h2><p>Includes scope, equipment and methods, per-band results (including 6 GHz when present), zone comparisons, model-error statistics, exclusions, assumptions, source attribution and the point register.</p><div class="os-actions-grid"><button type="button" class="os-button primary" data-outdoor-act="report" ${a ? '' : 'disabled'}>Build client report</button><button type="button" class="os-button" data-outdoor-act="csv" ${a ? '' : 'disabled'}>Download point CSV</button></div><p class="os-report-hint">Report metrics describe the uploaded dataset. API context is listed separately with its retrieval source.</p></section>
      </aside>
    </div>
  </div>
</div>`;
}
