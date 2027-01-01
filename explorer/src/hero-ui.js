// The landing hero on the projects screen: what this is, a live result from the most recent project, three ways to start, and a
// "describe your site" box that drafts a project the user confirms. DOM only; the logic is in landing.js and intake.js (both tested in node).
import { sessionStore, sendFetch } from './space.js';
import { SCENARIOS, createProject, createDescribedProject, saveProjectForOpen, readStore, resolveModel } from './projects.js';
import { draftProject } from './intake.js';
import { ROOM_TYPES, typeOf, normaliseProgram, describeRoom } from './program.js';
import { runRules } from './rules.js';
import { readSettings, writeSettings, listModels, leavesThisComputer } from './assistant.js';
import { pickHeroProject, heroSummary, heroCaption } from './landing.js';
import { theme, onTheme } from './theme.js';
import { paintFloor, legend, legendHtml } from './heatmap.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n[k] = v; else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v); } kids.flat().forEach((c) => c != null && c !== false && n.append(c)); return n; };
const mkCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const SCEN = SCENARIOS.filter((s) => !/^(school-grounds|distribution-yard|clinic-campus)$/.test(s.id)); // intake picks among the building templates
const EXAMPLES = ['A three-storey primary school with 24 classrooms, a gym and a library', 'A clinic with 12 exam rooms, 4 offices and a waiting room for 40', 'A 20-floor office tower', 'A 20,000-seat stadium'];

// Floor 1 as a line drawing: rooms and access points, no signal, because nothing has been checked against a real site.
export function planSvg(model) {
  const rooms = model.rooms.filter((r) => r.floor === 1), aps = model.devices.filter((d) => d.type === 'ap' && d.floor === 1 && d.pos), x0 = Math.min(...rooms.map((r) => r.box[0])), z0 = Math.min(...rooms.map((r) => r.box[2])), x1 = Math.max(...rooms.map((r) => r.box[0] + r.box[3])), z1 = Math.max(...rooms.map((r) => r.box[2] + r.box[5])), f = (v) => v.toFixed(2);
  return `<svg viewBox="${f(x0 - 1)} ${f(z0 - 1)} ${f(x1 - x0 + 2)} ${f(z1 - z0 + 2)}" role="img" aria-label="Floor 1: ${rooms.length} rooms and corridors, ${aps.length} access points">${rooms.map((r) => `<rect x="${f(r.box[0])}" y="${f(r.box[2])}" width="${f(r.box[3])}" height="${f(r.box[5])}"/>`).join('')}${aps.map((d) => `<circle cx="${f(d.pos[0])}" cy="${f(d.pos[2])}" r="${f(Math.max(x1 - x0, z1 - z0) / 90)}"/>`).join('')}</svg>`;
}

// deps: { baseModel, ls, storage, open(id), openWizard(draft), reload(), nowFn(), shown }. shown false: a design is open and this screen is hidden until the page
// loads again, so its result is not worked out (6 of the 14 seconds a 245-AP stadium took to open in a container).
export function initHero(deps) {
  const root = $('#phero'); if (!root) return;
  const { baseModel, ls, storage, open, openWizard, reload, nowFn } = deps;
  let settings = readSettings(ls, sessionStore()), busy = false;
  const ss = sessionStore();

  // ---- the figure: the featured project's own result, drawn by the workspace's painter ----
  const fig = $('#hfig'), project = pickHeroProject(readStore(ls));
  const returning = !!project && !project.demo;
  if (project && deps.shown !== false) {
    try {
      const s = heroSummary(resolveModel(project, baseModel)); if (!s) throw new Error('no floor to draw');
      const cap = heroCaption(s, project), cv = $('#hcv'), W = 640, ppm = Math.min(W / (s.res.nx * s.res.cell), 340 / (s.res.nz * s.res.cell)), pad = 14;
      const w = s.res.nx * s.res.cell * ppm + 2 * pad, h = s.res.nz * s.res.cell * ppm + 2 * pad, dpr = 2;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.aspectRatio = `${w} / ${h}`;
      const paint = () => { const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); paintFloor(ctx, s.res, '5', 'primary', { ppm, pad, canvas: mkCanvas, look: theme(), dpr }); $('#hleg').innerHTML = legendHtml(legend(s.res, '5', 'primary', theme())); };
      paint(); onTheme(paint);
      cv.setAttribute('aria-label', `Coverage heatmap of ${s.floorLabel} at 5 GHz. ${cap.result}`);
      $('#hstamp').textContent = cap.stamp;
      $('#hwhere').textContent = cap.where; $('#hresult').textContent = cap.result; $('#htail').textContent = cap.tail;
      const go = $('#hgo'); go.hidden = !returning; go.textContent = `Continue ${project.name}`; go.onclick = () => open(project.id);
      fig.hidden = false; root.classList.add('has-fig');
    } catch (e) { fig.hidden = true; root.classList.remove('has-fig'); } // a failed draw never blocks the starts
  }

  // ---- starts ----
  $('#hnew').addEventListener('click', () => $('#pnew')?.click());
  $('#himport').addEventListener('click', () => $('#pimport')?.click());
  $('#hdemo').addEventListener('click', () => { const d = readStore(ls).projects.find((p) => p.demo); if (d) open(d.id); });

  // ---- describe your site: draft, show, let the user decide ----
  const form = $('#hintake'), input = $('#hbrief'), btn = $('#hdraft'), out = $('#hdraftout'), status = $('#hstatus');
  const say = (t, bad) => { status.textContent = t; status.dataset.bad = bad ? '1' : ''; };
  const examples = $('#hexamples'); examples.replaceChildren(...EXAMPLES.map((t) => el('button', { type: 'button', class: 'plink', onclick: () => { input.value = t; input.focus(); } }, t)));
  // Rooms were named: list them with editable counts beside the plan they make. The project is built by the same code as every other one, so what is previewed is what opens.
  const showRooms = (r) => {
    let p = r.draft.program, built = null, timer = 0; const name = el('input', { type: 'text', id: 'hdname', value: r.draft.name, maxlength: '80', 'aria-label': 'Project name' });
    const list = el('ul', { class: 'phero-rooms' }), pic = el('div', { class: 'phero-plan' }), sum = el('p', { class: 'phero-dr', role: 'status' }), notes = el('p', { class: 'phero-src' });
    const create = el('button', { type: 'button', class: 'pbtn primary', onclick: () => { clearTimeout(timer); if (!draw()) return; try { saveProjectForOpen(storage, readStore(ls), { ...built, name: name.value.trim() || r.draft.name }, { tab: ss }); reload(); } catch (e) { say(`Could not build the project: ${e.message}`, true); } } }, 'Create this project');
    const draw = () => {
      try {
        const fit = normaliseProgram(p); if (!fit) throw new Error('Give at least one room a count.'); built = createDescribedProject({ name: r.draft.name, program: p, now: nowFn() });
        const m = built.model, n = (t) => m.devices.filter((d) => d.type === t).length, rules = runRules(m).filter((x) => x.status !== 'info'), ok = rules.filter((x) => x.status === 'pass').length, rooms = m.rooms.filter((x) => !/^Corridor /.test(x.name)).length;
        pic.innerHTML = planSvg(m); sum.textContent = `${rooms} rooms on ${built.floors} ${built.floors === 1 ? 'floor' : 'floors'}, ${n('ap')} access points, ${n('access-switch')} access ${n('access-switch') === 1 ? 'switch' : 'switches'}. ${ok} of ${rules.length} checks pass.`;
        notes.textContent = [...new Set([...(r.draft.program.notes ?? []), ...fit.notes])].filter((t) => !p.rooms.some((q) => q.count && t.startsWith(`No number was given for ${typeOf(q.type).many},`))).concat(built.model.rooms.some((x) => /^IT room /.test(x.name)) ? ['Each floor has a small IT room for its switches, assumed.'] : []).join(' '); create.disabled = false; return true;
      } catch (e) { built = null; pic.replaceChildren(); sum.textContent = e.message; create.disabled = true; return false; }
    };
    const rows = () => list.replaceChildren(...p.rooms.map((q, i) => { const t = typeOf(q.type); return el('li', {}, el('input', { type: 'number', min: '0', max: '160', value: String(q.count), 'aria-label': `Number of ${t.many}`, oninput: (e) => { p = { ...p, rooms: p.rooms.map((x, j) => (j === i ? { ...x, count: Math.max(0, Math.round(+e.target.value) || 0) } : x)) }; clearTimeout(timer); timer = setTimeout(draw, 250); } }), el('b', {}, t.many[0].toUpperCase() + t.many.slice(1)), el('span', {}, describeRoom(q))); }));
    const add = el('select', { 'aria-label': 'Add a room type', onchange: (e) => { if (!e.target.value) return; p = { ...p, rooms: [...p.rooms, { type: e.target.value, count: 1 }] }; e.target.value = ''; rows(); draw(); list.lastElementChild.querySelector('input').focus(); } }, el('option', { value: '' }, 'Add a room type'), ROOM_TYPES.map((t) => el('option', { value: t.id }, t.one)));
    rows(); draw();
    out.replaceChildren(
      el('p', { class: 'phero-src' }, r.source === 'model' ? `Drafted with ${r.model}; counts come from your sentence.` : r.note), sum, pic, list, add, notes,
      el('p', { class: 'phero-src' }, 'Only the rooms listed are drawn, plus corridors. The arrangement is generated, not your real plan, and every prediction is uncalibrated.'),
      el('label', { for: 'hdname', class: 'phero-lab' }, 'Project name'), name,
      el('div', { class: 'phero-acts' }, create, el('button', { type: 'button', class: 'pbtn', onclick: () => showDraft({ ...r, draft: { ...r.draft, program: null } }) }, 'Use a template instead'), el('button', { type: 'button', class: 'plink', onclick: () => { out.hidden = true; out.replaceChildren(); input.focus(); } }, 'Discard')));
    out.hidden = false; say('');
  };
  const showDraft = (r) => {
    if (r.draft.program) { showRooms(r); return; }
    const d = r.draft, sc = SCEN.find((s) => s.id === d.scenario), name = el('input', { type: 'text', id: 'hdname', value: d.name, maxlength: '80', 'aria-label': 'Project name' });
    const create = el('button', { type: 'button', class: 'pbtn primary', onclick: () => { const nm = name.value.trim() || d.name; try { saveProjectForOpen(storage, readStore(ls), createProject({ name: nm, scenario: d.scenario, floors: d.floors, now: nowFn() }, baseModel), { tab: ss }); reload(); } catch (e) { say(`Could not build the project: ${e.message}`, true); } } }, 'Create this project');
    out.replaceChildren(
      el('p', { class: 'phero-src' }, r.source === 'model' ? `Drafted by ${r.model}.` : r.note),
      el('p', { class: 'phero-src' }, 'This picks a starting template, not a design: the layout is synthetic and every prediction is uncalibrated until you import the real plan and calibrate.'),
      el('p', { class: 'phero-dr' }, el('b', {}, `${sc?.name ?? d.scenario}, ${d.floors} ${d.floors === 1 ? 'floor' : 'floors'}`), d.reason ? ` ${d.reason}` : ''),
      el('label', { for: 'hdname', class: 'phero-lab' }, 'Project name'), name,
      el('div', { class: 'phero-acts' }, create, el('button', { type: 'button', class: 'pbtn', onclick: () => openWizard({ name: name.value.trim() || d.name, scenario: d.scenario, floors: d.floors }) }, 'Adjust in the wizard'), el('button', { type: 'button', class: 'plink', onclick: () => { out.hidden = true; out.replaceChildren(); input.focus(); } }, 'Discard')));
    out.hidden = false; say('');
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return; busy = true; btn.disabled = true; btn.textContent = 'Drafting…'; say(''); out.hidden = true;
    try { showDraft(await draftProject({ brief: input.value, settings, scenarios: SCEN, fetchImpl: sendFetch })); } catch (err) { say(err.message, true); }
    finally { busy = false; btn.disabled = false; btn.textContent = 'Draft a project'; }
  });

  // ---- model connection (shared with the Assistant tab through the same stored settings) ----
  const ep = $('#hep'), md = $('#hmd'), ck = $('#hcheck'), cs = $('#hconn-status'), priv = $('#hpriv');
  ep.value = settings.endpoint; md.value = settings.model;
  const save = () => { settings = { endpoint: ep.value.trim(), model: md.value.trim(), apiKey: settings.apiKey }; writeSettings(ls, ss, settings); priv.textContent = leavesThisComputer(settings.endpoint) ? 'Only the sentence you type is sent, and it goes to a server that is not this computer.' : 'Only the sentence you type is sent, and only to a server on this computer.'; };
  ep.addEventListener('input', save); md.addEventListener('input', save); save();
  ck.addEventListener('click', async () => { cs.textContent = 'Checking…'; save(); try { const ms = await listModels(settings, sendFetch); $('#hmodels').replaceChildren(...ms.map((m) => el('option', { value: m }))); if (!settings.model && ms.length) { md.value = ms[0]; save(); } cs.textContent = ms.length ? `Connected. ${ms.length} models available.` : 'Connected, but the server lists no models.'; } catch (err) { cs.textContent = err.message; } });
}
