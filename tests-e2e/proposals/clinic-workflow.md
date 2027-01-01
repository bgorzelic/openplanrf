# Clinic workflow proposal for Explorer review

Base 7cc17fd. This note carries the proposed Explorer diff for the path owner. The running planner is unchanged until the owner applies it. The comparison uses the clinic fixture with the default RF settings. The planning reference of 35 clients per AP is a scenario assumption.

1. Open Community clinic campus, then Coverage.
2. Open Signal, zone demand and channels. Compare the data, voice and secondary targets. Confirm the saved design rules are unchanged.
3. Inspect zone demand and co-channel counts. Cells below the hearing threshold must remain unassigned.
4. Review the channels, then open the bill of materials. Verify the PoE draw matches.
5. Re-run the application build, the four telemetry regression tests and the full project checks. Verify interaction and layout on physical tablets before release.

Extract the following unified diff in a clean review checkout and verify it with git apply --check first.

```diff
diff --git a/explorer/src/app.js b/explorer/src/app.js
index 70ae6fe..079c7be 100644
--- a/explorer/src/app.js
+++ b/explorer/src/app.js
@@ -1,3 +1,4 @@
+import { drawTelemetry } from './design-telemetry.js';
 import * as THREE from 'three';
 import { drawnRooms } from './plan3d.js';
 import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
@@ -496,6 +497,15 @@ function planRender() {
   mapContext(res, ppm); if (!MV?.res) floorAps(res); floorResults(); floorList();
   const lead = { secondary: ['secondary', `has a second AP at ${R.secondary} dBm`], snr: ['snr', `has SNR of ${R.snr} dB`], cochannel: ['cochannel', `hears ${R.maxCochannel} or fewer APs on its own channel`], req: ['all', 'meets all four requirements'] }[HM.layer] ?? ['primary', `is predicted to meet ${R.primary} dBm`], big = P[lead[0]];
   $('#hmstats').replaceChildren(el('p', { class: 'hmbig', 'data-short': big < 95 ? '1' : null }, fmtPct(big)), el('p', { class: 'hmsay' }, `of ${f.label} ${lead[1]} on ${HM.band} GHz (${B.stats.areaM2} m²).`), el('div', { class: 'hms' }, [[`Primary ≥ ${R.primary} dBm`, P.primary], [`Secondary ≥ ${R.secondary} dBm`, P.secondary], [`SNR ≥ ${R.snr} dB`, P.snr], [`Co-channel ≤ ${R.maxCochannel} at ${HM.coDbm} dBm`, P.cochannel], ['All four', P.all]].map(([k, v]) => el('div', {}, el('b', {}, fmtPct(v)), el('span', {}, k)))));
+  const analysis = $('#plan-analysis');
+  analysis.hidden = !!MV?.res || !!fixes?.showing();
+  const updatePanels = () => {
+    if (!analysis.hidden && analysis.open) drawTelemetry($('#floor-panels'), model, res, HM.band, {
+      label: 'Review bill of materials', open: () => activateTab('bom'),
+    });
+  };
+  analysis.ontoggle = updatePanels;
+  updatePanels();
   const sig = HM.layer === 'secondary' ? 'secondary' : 'primary', lows = weakestByRoom(res, HM.band, sig), key = (i) => `${res.floor.key}|${i}`; // the same rooms as the picker below; a click explains one
   $('#hmweak').replaceChildren(el('h3', { class: 'hmh' }, `Weakest ${sig} signal by area, dBm${lows.length > 6 ? ' (lowest six)' : ''}`), el('ul', { class: 'hmweak' }, lows.slice(0, 6).map((r) => el('li', {}, el('button', { type: 'button', 'data-short': r.dbm < R[sig] ? '1' : null, 'aria-pressed': String(HM.room === key(r.index)), onclick: () => { HM.room = HM.room === key(r.index) ? '' : key(r.index); planRender(); } }, el('span', {}, r.name), el('b', {}, String(Math.floor(r.dbm))))))));
   if (B.stats.iot) { const I = B.stats.iot; $('#hmstats').append(el('div', { class: 'hms' }, [[`IoT downlink ≥ ${I.reqDbm} dBm`, I.down], [`IoT uplink ≥ ${I.reqDbm} dBm (client ${I.txDbm} dBm)`, I.up], ['Both directions', I.link]].map(([k, v]) => el('div', {}, el('b', {}, fmtPct(v)), el('span', {}, k)))), el('p', { class: 'note' }, `${B.ssid} serves only from the APs that carry it; other APs still count as interference. The IoT client class (${I.txDbm} dBm, ${I.reqDbm} dBm requirement, ${HM.band} GHz) is an assumption, not a measurement, and uplink is the client heard at the best AP by reciprocal path loss.`)); }
diff --git a/explorer/src/design-telemetry.js b/explorer/src/design-telemetry.js
new file mode 100644
index 0000000..00ed3bf
--- /dev/null
+++ b/explorer/src/design-telemetry.js
@@ -0,0 +1,179 @@
+import { CLIENTS, outdoorAp } from '../../engine/src/rf.mjs';
+import { buildBom } from './bom.js';
+
+const targets = [
+  ['Data · −67', 'primary', -67],
+  ['Voice · −65', 'primary', -65],
+  ['Secondary · −67', 'secondary', -67],
+];
+
+// A separate occupancy scenario. Spread each room's demand evenly over its grid
+// cells, then assign each cell to its strongest eligible AP. Never mutate RF state.
+export function floorTelemetry(model, res, band) {
+  const radio = res.bands[band];
+  const demand = { ...CLIENTS, ...res.settings.demand };
+  const zones = res.rooms.map(room => ({
+    name: room.name, clients: room.clients ?? demand[room.archetype]?.[0] ?? 0,
+    cells: 0, unserved: 0, peakCci: 0, serving: new Set(),
+  }));
+  const bins = targets.map(() => [0, 0, 0, 0]);
+  const servingAt = i => radio.heard[i] > 0 ? radio.best[i] : -1;
+  const loads = new Float64Array(res.aps.length);
+  let total = 0;
+  for (let i = 0; i < res.room.length; i++) {
+    const index = res.room[i];
+    if (index < 0 || res.rooms[index].ground) continue;
+    const zone = zones[index];
+    zone.cells++;
+    total++;
+    const best = servingAt(i);
+    if (best < 0) zone.unserved++;
+    else {
+      zone.serving.add(best);
+      zone.peakCci = Math.max(zone.peakCci, radio.cochannel[i]);
+    }
+    targets.forEach(([, layer, threshold], j) => {
+      const delta = radio[layer][i] - threshold;
+      const bin = !Number.isFinite(delta) || delta < -5 ? 0 : delta < 0 ? 1 : delta < 5 ? 2 : 3;
+      bins[j][bin]++;
+    });
+  }
+  for (let i = 0; i < res.room.length; i++) {
+    const zone = zones[res.room[i]];
+    const best = servingAt(i);
+    if (zone && zone.cells && best >= 0) loads[best] += zone.clients / zone.cells;
+  }
+  const rows = zones.filter(z => z.cells).map(z => ({
+    ...z, peak: z.serving.size ? Number(Math.max(...Array.from(z.serving, j => loads[j])).toFixed(1)) : null,
+  })).sort((a,b) => b.unserved - a.unserved || b.peakCci - a.peakCci || b.peak - a.peak);
+  const devices = new Map(model.devices.map(d => [d.id, d]));
+  const aps = res.aps.filter(a => a.here).map(a => {
+    const device = devices.get(a.id);
+    return { id: a.id, channel: radio.ch[a.j], outdoor: outdoorAp(device), watts: device.watts ?? 30 };
+  });
+  return { total, bins, rows, aps, power: buildBom(model).totals.poeDrawW };
+}
+
+function element(tag, text) {
+  const node = document.createElement(tag);
+  if (text != null) node.textContent = text;
+  return node;
+}
+
+function strip(values, colors) {
+  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
+  const sum = values.reduce((a,b) => a+b, 0) || 1;
+  svg.setAttribute('aria-hidden', 'true');
+  svg.setAttribute('viewBox', '0 0 300 14');
+  svg.setAttribute('preserveAspectRatio','none');
+  let offset = 0;
+  values.forEach((value, i) => {
+    const rect = document.createElementNS(svg.namespaceURI, 'rect');
+    const width = 300 * value / sum;
+    rect.setAttribute('x', offset);
+    rect.setAttribute('width', width);
+    rect.setAttribute('height', 14);
+    rect.setAttribute('stroke', 'white');
+    rect.setAttribute('fill', colors[i]);
+    svg.append(rect);
+    offset += width;
+  });
+  return svg;
+}
+
+export function drawTelemetry(root, model, res, band, deliver) {
+  if (root.snapshot === res && root.band === band && root.currentModel === model) return;
+  const { total, bins, rows, aps, power } = floorTelemetry(model, res, band);
+  const radio = res.bands[band];
+  const active = root.querySelector('select')?.selectedIndex ?? 0;
+  const expanded = root.querySelector('details')?.open ?? false;
+  root.replaceChildren();
+  const signal = element('section');
+  const pick = element('select');
+  pick.setAttribute('aria-label', 'Signal comparison in dBm');
+  targets.forEach(([name]) => pick.append(element('option', name)));
+  pick.selectedIndex = active;
+  const readout = element('div');
+  function render() {
+    const counts = bins[pick.selectedIndex];
+    const pct = n => total ? (100*n/total).toFixed(1)+'%' : '—';
+    const legend = ['Below −5 or missing', '−5 to <0', '0 to <5', '≥5'];
+    readout.replaceChildren(element('strong', pct(counts[2]+counts[3])+' of area meets target'),
+      strip(counts, ['#852d38','#995319','#326c8a','#124a46']),
+      element('small', 'Margin in dB · '+counts.map((n,i) => legend[i]+'  '+pct(n)).join('  /  ')));
+  }
+  pick.onchange = render;
+  render();
+  signal.append(element('h3', 'Signal margin'),pick,readout);
+  const matrix = element('section');
+  matrix.append(element('h3','Zone demand and interference'));
+  const table = element('table');
+  const head = table.insertRow();
+  for (const title of ['Zone','Clients','Peak/AP','CCI']) head.append(element('th',title));
+  const peakScale = rows.reduce((max, row) => Math.max(max, row.peak ?? 0), 35);
+  for (const row of rows) {
+    const tr = table.insertRow();
+    const peak = element('td', row.peak == null ? '—' : row.peak.toFixed(1) + (row.peak > 35 ? ' ↑' : ''));
+    if (row.peak != null) {
+      const meter = strip([row.peak, peakScale - row.peak], ['#147782', '#c9d6dd']);
+      meter.style.height = '5px';
+      meter.style.display = 'block';
+      peak.append(meter);
+    }
+    const label = row.name + (row.unserved ? ' · ' + row.unserved + ' cells below hearing threshold' : '');
+    tr.append(element('th', label), element('td', row.clients), peak,
+      element('td', row.serving.size ? row.peakCci : '—'));
+  }
+  const scrolling = element('div');
+  scrolling.tabIndex = 0;
+  scrolling.append(table);
+  const high = rows.filter(row => row.peak > 35).length;
+  matrix.append(element('strong', high + ' zones served by an AP above 35 clients'), scrolling,
+    element('small', 'Peak/AP uses the strongest AP at or above ' + res.opts.heardDbm + ' dBm and even distribution of assumed room demand on this floor. Unspecified demand defaults to zero. ↑ Above the 30–35 planning range. CCI counts other co-channel APs at ≥ ' + res.opts.coDbm + ' dBm at the worst point.'));
+  const channels = element('section');
+  const used = new Set(aps.map(a => a.channel).filter(x => x != null));
+  channels.append(element('h3','Channels and power'),element('strong',used.size+' channels · '+band+' GHz · '+radio.width+' MHz'));
+  const channelCounts = new Map();
+  for (const ap of aps) {
+    if (ap.channel != null) channelCounts.set(ap.channel, (channelCounts.get(ap.channel) ?? 0) + 1);
+  }
+  const chart = element('div');
+  chart.className = 'channel-strip';
+  const maximum = Math.max(1, ...channelCounts.values());
+  for (const [channel, count] of [...channelCounts].sort(([a], [b]) => a - b)) {
+    const column = element('span');
+    const bar = strip([maximum - count, count], ['#cedbe0', '#176c81']);
+    bar.setAttribute('viewBox','0 0 14 300');
+    for (const rect of bar.children) {
+      rect.setAttribute('y',rect.getAttribute('x'));
+      rect.setAttribute('height',rect.getAttribute('width'));
+      rect.setAttribute('x',0);
+      rect.setAttribute('width',14);
+    }
+    column.setAttribute('aria-label', count + ' APs on channel ' + channel);
+    column.append(element('b', count), bar, element('span',channel));
+    chart.append(column);
+  }
+  channels.append(element('small', 'AP count by channel'), chart);
+  const list = element('div');
+  list.className = 'channel-list';
+  const ordered = [...aps].sort((a,b)=>a.channel-b.channel);
+  for (const ap of ordered) {
+    const label = element('span',ap.id.replace(/^.*-AP-/,'AP-')+' · '+(ap.channel ?? 'off'));
+    label.title = ap.id;
+    list.append(label);
+  }
+  const summary = element('details');
+  summary.open = expanded;
+  summary.append(element('summary',aps.length+' APs on floor'),list);
+  const groups = [aps.filter(a=>!a.outdoor),aps.filter(a=>a.outdoor)];
+  channels.append(strip(groups.map(g=>g.length),['#15536e','#915329']),summary);
+  groups.forEach((group,i) => channels.append(element('small',(i?'Outdoor':'Indoor')+' · '+group.length+' APs · '+group.reduce((a,d)=>a+d.watts,0)+' W')));
+  channels.append(element('small','AP allowance defaults to 30 W. Design PoE draw across all switches · '+power.toFixed(1)+' W.'));
+  const button = element('button',deliver.label);
+  button.type = 'button';
+  button.onclick = deliver.open;
+  channels.append(button);
+  root.append(signal,matrix,channels);
+  Object.assign(root,{snapshot:res,band,currentModel:model});
+}
diff --git a/explorer/src/hero-ui.js b/explorer/src/hero-ui.js
index 3841c54..e8ee575 100644
--- a/explorer/src/hero-ui.js
+++ b/explorer/src/hero-ui.js
@@ -1,3 +1,4 @@
+import { drawTelemetry } from './design-telemetry.js';
 // The landing hero on the projects screen: what this is, a live result from the most recent project, three ways to start, and a
 // "describe your site" box that drafts a project the user confirms. DOM only; the logic is in landing.js and intake.js (both tested in node).
 import { sessionStore, sendFetch } from './space.js';
@@ -34,16 +35,21 @@ export function initHero(deps) {
   const returning = !!project && !project.demo;
   if (project) {
     try {
-      const s = heroSummary(resolveModel(project, baseModel)); if (!s) throw new Error('no floor to draw');
+      const model = resolveModel(project, baseModel);
+      const s = heroSummary(model); if (!s) throw new Error('no floor to draw');
       const cap = heroCaption(s, project), cv = $('#hcv'), W = 640, ppm = Math.min(W / (s.res.nx * s.res.cell), 340 / (s.res.nz * s.res.cell)), pad = 14;
       const w = s.res.nx * s.res.cell * ppm + 2 * pad, h = s.res.nz * s.res.cell * ppm + 2 * pad, dpr = 2;
       cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.aspectRatio = `${w} / ${h}`;
-      const paint = () => { const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); paintFloor(ctx, s.res, '5', 'primary', { ppm, pad, canvas: mkCanvas, look: theme(), dpr }); $('#hleg').innerHTML = legendHtml(legend(s.res, '5', 'primary', theme())); };
+      const paint = () => { const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); paintFloor(ctx, s.res, '5', 'primary', { ppm, pad, canvas: mkCanvas, look: theme(), dpr, channels: true }); $('#hleg').innerHTML = legendHtml(legend(s.res, '5', 'primary', theme())); };
       paint(); onTheme(paint);
       cv.setAttribute('aria-label', `Coverage heatmap of ${s.floorLabel} at 5 GHz. ${cap.result}`);
       $('#hstamp').textContent = cap.stamp;
       $('#hwhere').textContent = cap.where; $('#hresult').textContent = cap.result; $('#htail').textContent = cap.tail;
       const go = $('#hgo'); go.hidden = !returning; go.textContent = `Continue ${project.name}`; go.onclick = () => open(project.id);
+      drawTelemetry($('#hero-panels'), model, s.res, '5', {
+        label: 'Open design for materials', open: () => open(project.id),
+      });
+      $('#hero-analysis').hidden = false;
       fig.hidden = false; root.classList.add('has-fig');
     } catch (e) { fig.hidden = true; root.classList.remove('has-fig'); } // a failed draw never blocks the starts
   }
@@ -74,7 +80,7 @@ export function initHero(deps) {
     const add = el('select', { 'aria-label': 'Add a room type', onchange: (e) => { if (!e.target.value) return; p = { ...p, rooms: [...p.rooms, { type: e.target.value, count: 1 }] }; e.target.value = ''; rows(); draw(); list.lastElementChild.querySelector('input').focus(); } }, el('option', { value: '' }, 'Add a room type'), ROOM_TYPES.map((t) => el('option', { value: t.id }, t.one)));
     rows(); draw();
     out.replaceChildren(
-      el('p', { class: 'phero-src' }, r.source === 'model' ? `Drafted with ${r.model}; counts come from your sentence.` : r.note), sum, pic, list, add, notes,
+      el('p', { class: 'phero-src' }, r.source === 'model' ? `Conceptual sketch · Uncalibrated · Drafted with ${r.model}; counts come from your sentence.` : "Conceptual sketch · Uncalibrated · " + r.note), sum, pic, list, add, notes,
       el('p', { class: 'phero-src' }, 'Only the rooms listed are drawn, plus corridors. The arrangement is generated, not your real plan, and every prediction is uncalibrated.'),
       el('label', { for: 'hdname', class: 'phero-lab' }, 'Project name'), name,
       el('div', { class: 'phero-acts' }, create, el('button', { type: 'button', class: 'pbtn', onclick: () => showDraft({ ...r, draft: { ...r.draft, program: null } }) }, 'Use a template instead'), el('button', { type: 'button', class: 'plink', onclick: () => { out.hidden = true; out.replaceChildren(); input.focus(); } }, 'Discard')));
@@ -85,7 +91,7 @@ export function initHero(deps) {
     const d = r.draft, sc = SCEN.find((s) => s.id === d.scenario), name = el('input', { type: 'text', id: 'hdname', value: d.name, maxlength: '80', 'aria-label': 'Project name' });
     const create = el('button', { type: 'button', class: 'pbtn primary', onclick: () => { const nm = name.value.trim() || d.name; try { saveProjectForOpen(storage, readStore(ls), createProject({ name: nm, scenario: d.scenario, floors: d.floors, now: nowFn() }, baseModel)); reload(); } catch (e) { say(`Could not build the project: ${e.message}`, true); } } }, 'Create this project');
     out.replaceChildren(
-      el('p', { class: 'phero-src' }, r.source === 'model' ? `Drafted by ${r.model}.` : r.note),
+      el('p', { class: 'phero-src' }, r.source === 'model' ? `Conceptual sketch · Uncalibrated · Drafted by ${r.model}.` : "Conceptual sketch · Uncalibrated · " + r.note),
       el('p', { class: 'phero-src' }, 'This picks a starting template, not a design: the layout is synthetic and every prediction is uncalibrated until you import the real plan and calibrate.'),
       el('p', { class: 'phero-dr' }, el('b', {}, `${sc?.name ?? d.scenario}, ${d.floors} ${d.floors === 1 ? 'floor' : 'floors'}`), d.reason ? ` ${d.reason}` : ''),
       el('label', { for: 'hdname', class: 'phero-lab' }, 'Project name'), name,
diff --git a/explorer/src/looks.js b/explorer/src/looks.js
index 236b708..4201db7 100644
--- a/explorer/src/looks.js
+++ b/explorer/src/looks.js
@@ -97,8 +97,16 @@ export function paintRequirement(look, field, w, h, req, px = 1) {
     const cover = (half, at) => Math.min(1, Math.max(0, half + 0.5 - Math.abs(x - at) / slope));
     let c = reqColor(look, x);
     if (L.stepped && x < 0 && ((i + j) / px) % 7 < 1.3) c = mix(c, L.lineRgb, 0.6);
-    const at = Math.round(x / STEP_DB) * STEP_DB; if (at && at >= -20 && at <= 25) { const a = cover(0.4 * px, at); if (a > 0) c = mix(c, at < 0 ? L.lineRgb : L.stepped ? L.inkRgb : L.bgRgb, a * (L.stepped ? 0.55 : 0.4)); if (a > 0.3 && (i + j) % 3 === 0) lines.push([i, j, at]); }
-    const casing = cover(1.9 * px, 0); if (casing > 0) { c = mix(mix(c, L.bgRgb, casing * 0.9), L.lineRgb, cover(0.95 * px, 0)); if (casing > 0.9 && (i + j) % 3 === 0) lines.push([i, j, 0]); }
+    // Contrast both edges of the boundary, including across dark and pale fills.
+    const at = Math.round(x / STEP_DB) * STEP_DB;
+    if (at >= -20 && at <= 25 && slope > 1e-4) {
+      const halfWidth = (at === 0 ? 1.1 : 0.55) * px;
+      const halo = cover(halfWidth + 0.85 * px, at);
+      if (halo > 0) {
+        c = mix(mix(c, [255,255,255], halo), [0,0,0], cover(halfWidth, at));
+        if (halo > 0.65 && (i + j) % 3 === 0) lines.push([i, j, at]);
+      }
+    }
     const q = p * 4; out[q] = c[0]; out[q + 1] = c[1]; out[q + 2] = c[2]; out[q + 3] = 255;
   }
   return { px: out, lines };
diff --git a/explorer/template.html b/explorer/template.html
index 3d4d1f5..158e6a8 100644
--- a/explorer/template.html
+++ b/explorer/template.html
@@ -348,6 +348,27 @@ header h1{font-weight:700}
 .bomt{width:100%;border-collapse:collapse;font-size:12px;margin:2px 0 12px}.bomt th{text-align:left;color:var(--mute);font-weight:600;border-bottom:1px solid var(--line);padding:4px 6px}.bomt td{padding:6px;border-bottom:1px solid var(--line);vertical-align:top}.bomt small{display:block;color:var(--mute);font-size:11px;margin:2px 0 4px}.bomt input{font:inherit;font-size:12px;border:1px solid var(--line);border-radius:var(--r);padding:3px 5px;background:var(--panel);color:var(--ink)}.bq{width:4.5em;font-variant-numeric:tabular-nums}.bn{width:100%}.bu{color:var(--mute);font-size:11px}.bt{display:block;color:var(--warn);font-size:11px}.bed td:first-child{border-left:2px solid var(--sig)}.bh{background:none;border:0;color:var(--acc2);font:inherit;font-size:12px;text-decoration:underline;cursor:pointer;padding:0}.bw{color:var(--warn);font-size:12px;padding-left:18px}.bsum{font:12px var(--mono);color:var(--mute);margin:6px 0}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}#bomview h3{font-size:12.5px;margin:14px 0 4px}.calstate{margin:6px 0;font-size:12px;color:var(--ink)}.aif{display:block;font-size:12px;color:var(--mute);margin:8px 0}.aif input{display:block;width:100%;margin-top:3px;background:var(--sub);color:var(--ink);border:1px solid var(--line);border-radius:var(--r);padding:6px 8px;font:12.5px var(--mono)}
 /* proposed changes: a flat panel on paper, 1px rule, no shadow */
 #agstop[hidden]{display:none}.agmd{white-space:normal}.agmd p{margin:0 0 6px}.agmd ul{margin:4px 0 6px;padding-left:18px}.agmd code{font:12px var(--mono);background:var(--sub);padding:0 3px}.agsrc{margin:7px 0 0;font-size:11.5px;color:var(--mute)}.agbox>summary span{font-weight:400;color:var(--mute);margin-left:6px}
+
+#hero-analysis{margin:18px 0;font-size:13px}
+#plan-analysis{margin:12px 0;font-size:13px}
+#plan-analysis summary,.rf-panels summary{cursor:pointer;font-weight:600;padding:6px 0}
+.rf-panels{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));border:1px solid var(--line);text-align:left}
+.rf-panels section{padding:14px;border:1px solid var(--line);min-width:0;font-size:13px;line-height:1.42;font-variant-numeric:tabular-nums}
+.rf-panels h3{font-size:16px;margin:0 0 10px}
+.rf-panels strong,.rf-panels small{display:block;margin:7px 0;font-size:12px}
+.rf-panels svg{height:14px;width:100%;margin:4px 0}
+.rf-panels section>div:has(table),.channel-list{max-height:149px;overflow:auto}
+.rf-panels table{border-collapse:collapse;width:100%;font-size:12px}
+.rf-panels td,.rf-panels th{text-align:right;padding:4px 3px;border-bottom:1px solid var(--line)}
+.rf-panels th:first-child{text-align:left;overflow-wrap:anywhere}
+.rf-panels tr:first-child{position:sticky;top:0;color:#fff;background:#114d62}
+.rf-panels button,.rf-panels select{border:1px solid currentColor;border-radius:4px;color:inherit;background:transparent;padding:7px 10px;font:inherit;cursor:pointer;min-height:40px}
+.rf-panels button{color:white;background:#114d62}
+.rf-panels :focus-visible{outline:3px solid currentColor;outline-offset:2px}
+.rf-panels .channel-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(25px,1fr));gap:4px;font-size:11px;text-align:center}
+.rf-panels .channel-strip svg{display:block;height:25px}
+.rf-panels .channel-list{display:flex;flex-wrap:wrap;gap:4px}
+.channel-list span{font-size:12px;padding:3px 5px;border:1px solid currentColor}
 </style></head><body data-mode="plan">
 <svg width="0" height="0" style="position:absolute" aria-hidden="true">
 <symbol id="i-design" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="6.5"/><path d="M12 2.2v2.6M12 19.2v2.6M2.2 12h2.6M19.2 12h2.6"/></symbol>
@@ -371,7 +392,7 @@ header h1{font-weight:700}
   <div class="pwrap">
     <div class="phead">
       <svg class="mark" viewBox="0 0 64 64" width="36" height="36" aria-hidden="true"><path fill="#1C1E26" d="M0 0h64v64H0z"/><path fill="#C8372D" d="M8 8h48v48H8z"/><path fill="#EE9B2E" d="M8 8h48v30.39A42.8 42.8 0 0 1 38.39 56H8z"/><path fill="#A9C23F" d="M8 8h39.29A30.8 30.8 0 0 1 8 47.29z"/><path fill="#2FA45A" d="M8 8h26.01A18.8 18.8 0 0 1 8 34.01z"/><path fill="none" stroke="#F5F4EF" stroke-width="4.48" stroke-linecap="square" d="M35.84 56H8V8h48v48h-5.76"/><rect x="13.44" y="13.44" width="9.6" height="9.6" rx="1.12" fill="#F5F4EF"/></svg>
-      <h1>OpenplanRF <span class="h1mod">Projects</span><span class="pcount" id="pcount" aria-live="polite"></span></h1>
+      <h1>Openplan <span class="h1mod">Design · Projects</span><span class="pcount" id="pcount" aria-live="polite"></span></h1>
       <span class="grow"></span>
       <div class="acct" id="pacct" hidden><span class="acctname" id="pacct-name"></span><a class="acctout" href="/auth/logout">Sign out</a></div>
       <label class="psearch"><input id="pq" type="search" placeholder="Search projects" aria-label="Search projects"></label>
@@ -418,6 +439,10 @@ header h1{font-weight:700}
         <figcaption><p id="hwhere"></p><p id="hresult"></p><p id="htail"></p><button type="button" class="pbtn primary" id="hgo" hidden></button></figcaption>
       </figure>
 </section>
+    <section id="hero-analysis" hidden aria-label="First floor analysis">
+      <p>Modelled, uncalibrated · First floor · Default RF settings · Comparison targets only</p>
+      <div id="hero-panels" class="rf-panels"></div>
+    </section>
     <ul class="pfacts" aria-label="What to expect">
       <li><b>Model first, measurement second</b><span>A dBm figure is a prediction until it is fitted to survey readings. The app labels which one you are looking at.</span></li>
       <li><b>Vendor-neutral by design</b><span>Hardware values cite a datasheet or filing; reference profiles are typical values, never a product claim.</span></li>
@@ -426,11 +451,11 @@ header h1{font-weight:700}
     </ul>
     <section class="pjourney" aria-label="Workflow">
       <ol>
-        <li><b>1</b> Scenario or floor-plan import</li>
-        <li><b>2</b> Design: place access points</li>
-        <li><b>3</b> Checks</li>
-        <li><b>4</b> Bill of materials</li>
-        <li><b>5</b> Report</li>
+        <li><b>1</b> Floor plan</li>
+        <li><b>2</b> Access points</li>
+        <li><b>3</b> Coverage</li>
+        <li><b>4</b> Checks</li>
+        <li><b>5</b> Deliver</li>
       </ol>
       <p class="pjnote">Edits are saved in this browser as you make them. Predictions are uncalibrated until fitted to survey readings. Clearing this browser's data deletes your projects, so keep a backup file.</p>
     </section>
@@ -459,7 +484,7 @@ header h1{font-weight:700}
     <div class="prow"><button type="button" class="pbtn" id="pcancel">Cancel</button><button type="submit" class="pbtn primary" id="psubmit">Create project</button></div>
   </form>
 </dialog>
-<header><svg class="mark" viewBox="0 0 64 64" width="30" height="30" aria-hidden="true"><path fill="#1C1E26" d="M0 0h64v64H0z"/><path fill="#C8372D" d="M8 8h48v48H8z"/><path fill="#EE9B2E" d="M8 8h48v30.39A42.8 42.8 0 0 1 38.39 56H8z"/><path fill="#A9C23F" d="M8 8h39.29A30.8 30.8 0 0 1 8 47.29z"/><path fill="#2FA45A" d="M8 8h26.01A18.8 18.8 0 0 1 8 34.01z"/><path fill="none" stroke="#F5F4EF" stroke-width="4.48" stroke-linecap="square" d="M35.84 56H8V8h48v48h-5.76"/><rect x="13.44" y="13.44" width="9.6" height="9.6" rx="1.12" fill="#F5F4EF"/></svg><div><h1>OpenplanRF <span class="h1mod">Design</span></h1><div class="sub"><span id="facts"></span> · <span id="ctx">synthetic demo campus, reference hardware</span></div></div><button type="button" id="pback" hidden>All projects</button><div id="modes" role="group" aria-label="View"><button type="button" data-m="plan" aria-pressed="true">Plan</button><button type="button" data-m="physical" aria-pressed="false">3D</button><button type="button" data-m="logical" aria-pressed="false">Logical</button><button type="button" data-m="survey" aria-pressed="false">Outdoor survey</button></div><span class="grow"></span><span id="hsave" role="status"></span><button type="button" class="hbtn" id="hundo" disabled>Undo</button><button type="button" class="hbtn" data-t="agent" aria-pressed="false" aria-controls="drawer" title="Ask: about the design, or for a change; it is shown on the plan before you apply it"><svg class="i"><use href="#i-agent"/></svg>Ask</button><button type="button" class="themeb" data-theme-switch aria-label="Switch theme"><svg class="i"><use href="#i-moon"/></svg></button><div class="acct" id="acct" hidden><span class="acctname" id="acct-name"></span><a class="acctout" href="/auth/logout">Sign out</a></div></header>
+<header><svg class="mark" viewBox="0 0 64 64" width="30" height="30" aria-hidden="true"><path fill="#1C1E26" d="M0 0h64v64H0z"/><path fill="#C8372D" d="M8 8h48v48H8z"/><path fill="#EE9B2E" d="M8 8h48v30.39A42.8 42.8 0 0 1 38.39 56H8z"/><path fill="#A9C23F" d="M8 8h39.29A30.8 30.8 0 0 1 8 47.29z"/><path fill="#2FA45A" d="M8 8h26.01A18.8 18.8 0 0 1 8 34.01z"/><path fill="none" stroke="#F5F4EF" stroke-width="4.48" stroke-linecap="square" d="M35.84 56H8V8h48v48h-5.76"/><rect x="13.44" y="13.44" width="9.6" height="9.6" rx="1.12" fill="#F5F4EF"/></svg><div><h1>Openplan <span class="h1mod">Design</span></h1><div class="sub"><span id="facts"></span> · <span id="ctx">synthetic demo campus, reference hardware</span></div></div><button type="button" id="pback" hidden>All projects</button><div id="modes" role="group" aria-label="View"><button type="button" data-m="plan" aria-pressed="true">Plan</button><button type="button" data-m="physical" aria-pressed="false">3D</button><button type="button" data-m="logical" aria-pressed="false">Logical</button><button type="button" data-m="survey" aria-pressed="false">Outdoor survey</button></div><span class="grow"></span><span id="hsave" role="status"></span><button type="button" class="hbtn" id="hundo" disabled>Undo</button><button type="button" class="hbtn" data-t="agent" aria-pressed="false" aria-controls="drawer" title="Ask: about the design, or for a change; it is shown on the plan before you apply it"><svg class="i"><use href="#i-agent"/></svg>Ask</button><button type="button" class="themeb" data-theme-switch aria-label="Switch theme"><svg class="i"><use href="#i-moon"/></svg></button><div class="acct" id="acct" hidden><span class="acctname" id="acct-name"></span><a class="acctout" href="/auth/logout">Sign out</a></div></header>
 <nav id="rail" aria-label="Design steps and tools"><ol class="steps"><li><button type="button" data-t="flr" data-step="floor" aria-pressed="false" aria-controls="drawer" title="Floor plan: floors, rooms and scale"><span class="sn" aria-hidden="true">1</span><span class="sl">Floor plan</span><span class="ss" id="st-floor"></span></button></li><li><button type="button" data-t="des" data-step="aps" aria-pressed="false" aria-controls="drawer" title="Access points: auto-place, move and channel plan"><span class="sn" aria-hidden="true">2</span><span class="sl">Access points</span><span class="ss" id="st-aps"></span></button></li><li><button type="button" data-t="cov" data-step="coverage" aria-pressed="false" aria-controls="drawer" title="Coverage: predicted signal, weakest areas and every floor"><span class="sn" aria-hidden="true">3</span><span class="sl">Coverage</span><span class="ss" id="st-coverage"></span></button></li><li><button type="button" data-t="chk" data-step="checks" aria-pressed="false" aria-controls="drawer" title="Checks: rules and RF verdicts"><span class="sn" aria-hidden="true">4</span><span class="sl">Checks</span><span class="ss" id="st-checks"></span></button></li><li><button type="button" data-t="bom" data-step="deliver" aria-pressed="false" aria-controls="drawer" title="Bill of materials, report and export"><span class="sn" aria-hidden="true">5</span><span class="sl">Deliver</span><span class="ss" id="st-deliver"></span></button></li></ol><details id="more"><summary>More tools</summary><button type="button" data-t="rf" aria-pressed="false" aria-controls="drawer" title="RF: scenarios and knobs"><svg class="i"><use href="#i-rf"/></svg>RF what-if</button><button type="button" data-t="cal" aria-pressed="false" aria-controls="drawer" title="Calibrate: fit the model to survey readings"><svg class="i"><use href="#i-cal"/></svg>Calibrate</button><button type="button" data-t="layers" aria-pressed="false" aria-controls="drawer" title="Layers and device list"><svg class="i"><use href="#i-layers"/></svg>Layers and devices</button><button type="button" data-t="cfg" aria-pressed="false" aria-controls="drawer" title="Config and policy per device"><svg class="i"><use href="#i-config"/></svg>Config and policy</button><button type="button" data-t="overview" aria-pressed="false" aria-controls="drawer" title="Overview: project stages, save status and report"><svg class="i"><use href="#i-overview"/></svg>Overview</button><button type="button" data-t="demo" aria-pressed="false" aria-controls="drawer" title="Demo: fault injectors"><svg class="i"><use href="#i-demo"/></svg>Fault demo</button><button type="button" data-t="ref" aria-pressed="false" aria-controls="drawer" title="Reference: every setting, default, range and effect"><svg class="i"><use href="#i-ref"/></svg>Settings reference</button><button type="button" data-t="help" aria-pressed="false" aria-controls="drawer" title="Keyboard shortcuts"><svg class="i"><use href="#i-help"/></svg>Keyboard</button></details></nav><aside id="drawer" aria-label="Tool drawer" hidden><div class="dhead"><h2 id="dtitle"></h2><button type="button" id="dclose" aria-label="Close drawer" title="Close (Esc)"><svg class="i"><use href="#i-x"/></svg></button></div><div id="dtabs" role="group" aria-label="Deliver" hidden><button type="button" data-d="bom" aria-pressed="false">Report and materials</button><button type="button" data-d="ztp" aria-pressed="false">Zero-touch rollout</button></div><section class="pane" data-t="overview" id="pane-overview" tabindex="0" hidden>
 <p class="note">The design, stage by stage. Reading this pane changes nothing.</p>
 <p id="ovsave" class="ovsave" role="status" aria-live="polite"></p>
@@ -491,7 +516,9 @@ header h1{font-weight:700}
 <details class="agbox" id="agmodel"></details>
 </section>
 <section class="pane" data-t="flr" id="pane-flr" tabindex="0" hidden><div id="flrlist"></div><div class="dl"><button type="button" class="act" id="flrimport" style="width:auto">Import another floor plan</button></div><p class="note">An import opens as its own project. Plans stay on this computer.</p></section>
-<section class="pane" data-t="cov" id="pane-cov" tabindex="0" hidden><div id="hmfoot"><div id="hmstats" aria-live="polite"></div><div id="hm-knobs"></div><div id="hmweak"></div><div id="hmroom"><label for="hm-room">Why is a room weak?</label><select id="hm-room"></select><div id="hmroomout" aria-live="polite"></div></div><div id="hm3d"><h2>In the 3D view</h2><label class="row"><input type="checkbox" id="drape">Show heatmap on floors</label><div id="drapelg" class="note" hidden></div><label class="row"><input type="checkbox" id="air">Show signal around the access points</label><div id="airlg" class="note" hidden></div><label class="row"><input type="checkbox" id="lobe" checked>Show the selected access point's antenna shape</label><div id="lobelg" class="note"></div><label class="row"><input type="checkbox" id="harm">Show what interference costs</label><div id="harmlg" class="note" hidden></div></div><div id="hmfloors" hidden></div><div id="hmassume" class="note"></div></div></section>
+<section class="pane" data-t="cov" id="pane-cov" tabindex="0" hidden><div id="hmfoot"><div id="hmstats" aria-live="polite"></div><details id="plan-analysis"><summary>Signal, zone demand and channels</summary>
+<p>Modelled · See calibration status above. Comparison targets leave the design rules unchanged.</p>
+<div id="floor-panels" class="rf-panels"></div></details><div id="hm-knobs"></div><div id="hmweak"></div><div id="hmroom"><label for="hm-room">Why is a room weak?</label><select id="hm-room"></select><div id="hmroomout" aria-live="polite"></div></div><div id="hm3d"><h2>In the 3D view</h2><label class="row"><input type="checkbox" id="drape">Show heatmap on floors</label><div id="drapelg" class="note" hidden></div><label class="row"><input type="checkbox" id="air">Show signal around the access points</label><div id="airlg" class="note" hidden></div><label class="row"><input type="checkbox" id="lobe" checked>Show the selected access point's antenna shape</label><div id="lobelg" class="note"></div><label class="row"><input type="checkbox" id="harm">Show what interference costs</label><div id="harmlg" class="note" hidden></div></div><div id="hmfloors" hidden></div><div id="hmassume" class="note"></div></div></section>
 <section class="pane" data-t="bom" id="pane-bom" tabindex="0" hidden><div id="bomview"></div></section>
 <section class="pane" data-t="cal" id="pane-cal" tabindex="0" hidden><div id="calview"></div></section>
 <section class="pane" data-t="demo" id="pane-demo" tabindex="0" hidden><details class="grp"><summary>Break the design <span>13 fault injectors</span></summary><p class="note">Each button breaks one rule. The Checks tab updates live and the offending device shows a FAIL tag.</p><div id="faults"></div></details><button type="button" class="act" id="reset">Reset to the generated design</button></section>
diff --git a/explorer/tests/design-telemetry.test.mjs b/explorer/tests/design-telemetry.test.mjs
new file mode 100644
index 0000000..a393eac
--- /dev/null
+++ b/explorer/tests/design-telemetry.test.mjs
@@ -0,0 +1,56 @@
+import test from 'node:test';
+import assert from 'node:assert/strict';
+import { createProject } from '../src/projects.js';
+import { floorTelemetry } from '../src/design-telemetry.js';
+import { heroSummary } from '../src/landing.js';
+import { buildBom } from '../src/bom.js';
+import { paintRequirement } from '../src/looks.js';
+
+test('Clinic grid preserves area, channel order, PoE and demand across views', () => {
+  const {model} = createProject({name:'Clinic', scenario:'clinic-campus', floors:1});
+  const {res} = heroSummary(model);
+  const result = floorTelemetry(model,res,'5');
+  const b = res.bands['5'];
+  for (const row of result.bins) assert.equal(row.reduce((a,x)=>a+x,0), b.stats.cells);
+  assert.equal(100*(result.bins[0][2]+result.bins[0][3])/result.total, b.stats.pct.primary);
+  assert.deepEqual(result.aps.map(a=>a.channel),b.ch);
+  assert.equal(result.power,buildBom(model).totals.poeDrawW);
+  assert.equal(result.rows.find(z=>z.name==='Waiting room').clients,60);
+  assert.ok(result.aps.some(a=>a.outdoor));
+  assert.ok(result.rows.some(z=>z.peakCci>0));
+});
+test('Exact thresholds count as passing, missing second APs count as short', () => {
+  const {model} = createProject({name:'Clinic', scenario:'clinic-campus', floors:1});
+  const {res} = heroSummary(model);
+  res.room = [0,0,0,-1];
+  Object.assign(res.bands[5],{primary:[-67,-65,-72], secondary:[NaN,-67,-73], best:[0,0,0]});
+  const {bins} = floorTelemetry(model,res,'5');
+  assert.deepEqual(bins,[[0,1,2,0],[1,1,1,0],[2,0,1,0]]);
+});
+test('A 5 dB ramp produces black cores and white edges in both themes', () => {
+  const F = Float32Array.from({length:401}, (_,i)=>-87+i/10);
+  for(const look of ['light','dark']){
+    const {px}=paintRequirement(look,{F,R:new Int32Array(F.length)},F.length,1,-67,2);
+    for(let i=50;i<400;i+=50){
+      assert.equal(px[i*4],0);
+      assert.ok(px[(i+(i===200?3:2))*4]>205);
+    }
+  }
+});
+test('Only heard cells contribute demand and the 35-client boundary survives fractional allocation', () => {
+  const {model} = createProject({name:'Clinic', scenario:'clinic-campus', floors:1});
+  const {res} = heroSummary(model);
+  res.rooms[0].clients = 35;
+  res.room = Array(13).fill(0);
+  const band = res.bands[5];
+  band.best = Array(13).fill(0);
+  band.heard = Array(13).fill(1);
+  const first = () => floorTelemetry(model,res,'5').rows[0];
+  assert.equal(first().peak,35);
+  band.heard[0] = 0;
+  assert.equal(first().unserved,1);
+  assert.equal(first().peak,32.3);
+  band.heard.fill(0);
+  assert.equal(first().peak,null);
+  assert.equal(first().unserved,13);
+});
```
