import { mountIntake } from '../field/editor.js';
// Project list and new-project wizard: the screen in front of the design workspace.
// Pure UI over projects.js. Opening or creating a project stores its id and reloads, so the
// workspace bundle starts with that project's model (the bootstrap script in template.html).
import {
  SCENARIOS, readStore, writeStore, updateStore, getOpenId, setOpenId, createProject, createImportedProject, demoProject,
  upsertProject, saveProjectForOpen, removeProject, renameProject, projectStats, keepRefused, resolveModel, scenarioSummary, scenarioFloors, updateSamples,
  STORE_KEY, preserveDamaged, damagedCopies,
} from './projects.js';
import { SCENARIO_COUNTS } from './scenario-counts.js';
import { inTurns } from './turns.js';
import { buildBackup, parseBackup, restoreBackup, duplicateStored, removeSidecars } from './backup.js';
import { localStore, sessionStore, account, onOtherTab } from './space.js';
import { initFloorPlanImport } from './floorplan-ui.js';
import { initHero } from './hero-ui.js';
import { runRules } from './rules.js';
import { nextAction, stepReached } from './workflow.js';
import { siteCoverage } from './coverage.js';
import { paintFloor, fmtPct } from './heatmap.js';
import { theme, onTheme } from './theme.js';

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
const rel = (iso, now) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};
const scenarioName = (id) => (id === 'demo' ? 'Demo campus' : id === 'import' ? 'Imported floor plan' : id === 'described' ? 'Built from a description' : SCENARIOS.find((s) => s.id === id)?.name ?? id);

const mkCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const signed = (dbm) => `−${Math.abs(Math.floor(dbm))}`; // rounded to the weaker side, so a point just short never reads as meeting the requirement

// The predicted map for a card, drawn by the workspace's own painter to fit the sheet.
function coverageMap(shown, name) {
  const { res, floor } = shown, wM = res.nx * res.cell, hM = res.nz * res.cell, pad = 6, ppm = Math.min(560 / wM, 250 / hM, 14), dpr = Math.min(window.devicePixelRatio || 1, 2), w = wM * ppm + 2 * pad, h = hM * ppm + 2 * pad;
  const cv = mkCanvas(w * dpr, h * dpr); cv.style.aspectRatio = `${w} / ${h}`; cv.style.width = `${w}px`; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', `Predicted 5 GHz coverage of ${name}, ${floor.label}`);
  const x = cv.getContext('2d'); x.scale(dpr, dpr); paintFloor(x, res, '5', 'primary', { ppm, pad, canvas: mkCanvas, look: theme(), dpr, labels: false, stroke: 0.75 }); return cv;
}

// failed: why the workspace could not start, in which case this screen shows whatever project was open. mayLeave: asks before unsaved work is left behind.
export function initProjects({ baseModel, current, failed = null, mayLeave = () => true, storage = localStore(), tab = sessionStore(), reload = () => location.reload(), nowFn = () => Date.now() } = {}) {
  const screen = $('#projects');
  const grid = $('#pgrid');
  const empty = $('#pempty');
  const dialog = $('#pdlg');
  const back = $('#pback');
  if (!screen || !grid || !dialog) return;
  // A browser or embedded view can deny local storage (file://, private mode). The screen still works,
  // it just cannot remember anything between loads.
  let damage = null;
  try { damage = preserveDamaged(storage, nowFn()); } catch { /* storage denied */ }
  const held = damage?.key === null; // damaged projects and no room to copy them: this page must not write over the only copy
  const ls = keepRefused(storage, { held });
  if (failed) setOpenId(ls, null, tab); // or the next load would try the same project again

  const first = readStore(ls);
  const firstRun = first.projects.length === 0;
  if (firstRun) upsertProject(first, demoProject(baseModel, nowFn()));
  const samplesChanged = updateSamples(first, { baseModel, get: (k) => ls.getItem(k), openId: getOpenId(ls, tab) ?? getOpenId(ls), now: nowFn(), firstRun });
  if (firstRun || samplesChanged) writeStore(ls, first); // new sample layouts reach browsers that hold older copies; edited ones are kept
  let filter = '';
  let mode = 'create';
  let renameTarget = null;

  const open = (id) => { setOpenId(ls, id, tab); reload(); };
  mountIntake(p => {
    if (ls.pending(STORE_KEY) || held) throw Error('Back up existing projects and resolve storage issues before importing.');
    if (!mayLeave()) return false;
    saveProjectForOpen(storage, readStore(ls), p, {tab});
    reload();
  });
  const projectById = (id) => readStore(ls).projects.find((p) => p.id === id);

  // ---- saving to a file, bringing one back, and damaged data ----
  const save = (name, text) => { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  const day = () => new Date(nowFn()).toISOString().slice(0, 10);
  const backUp = (project = null) => save(project ? `openplan-rf-${project.id}-${day()}.json` : `openplan-rf-backup-${day()}.json`, JSON.stringify(buildBackup(ls, { now: nowFn(), ids: project && [project.id] })));
  const status = $('#pstatus'), notice = $('#pdamage'), restoreFile = $('#prestorefile');
  const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); status.hidden = !text; };
  async function restore(file) {
    try {
      const backup = parseBackup(await file.text());
      if (ls.pending(STORE_KEY)) throw new Error('Browser storage is full or blocked, so nothing can be restored here yet.');
      const r = restoreBackup(storage, backup, nowFn()), n = (x) => `${x} ${x === 1 ? 'project' : 'projects'}`;
      render();
      say([r.added && `${n(r.added)} restored.`, r.copied && `${n(r.copied)} added as a copy, because a different version is already here.`, r.skipped && `${n(r.skipped)} already here, unchanged.`, ...backup.dropped.map((d) => `Left out of “${d.name}” because it could not be read: ${d.lost.join(', ')}.`)].filter(Boolean).join(' '));
    } catch (e) { say(e.message, true); }
  }
  function damageNotice() {
    const copies = held ? [{ key: STORE_KEY, raw: damage.raw }] : damagedCopies(ls);
    notice.hidden = !copies.length; if (!copies.length) return;
    const drop = () => {
      if (!window.confirm('Delete the damaged data? Download it first if you may want it recovered. This cannot be undone.')) return;
      if (!held) updateStore(ls, () => {}); // replace a store that is still partly unreadable, or the next visit would copy it again
      for (const c of copies) try { storage.removeItem(c.key); } catch { /* storage denied */ }
      if (held) reload(); else damageNotice();
    };
    notice.replaceChildren(
      el('p', {}, el('b', {}, 'Some saved projects could not be read. '), `${damage ? `The cause: ${damage.reason}. ` : ''}The original data is kept in this browser, untouched. ${held ? 'There is no room to copy it, so changes on this page are not saved until you download and delete it.' : 'Any project that could be read is listed below.'}`),
      el('button', { type: 'button', class: 'pbtn', onclick: () => copies.forEach((c, i) => save(`openplan-rf-damaged-${day()}${i ? `-${i + 1}` : ''}.txt`, c.raw)) }, 'Download the damaged data'),
      el('button', { type: 'button', class: 'plink', onclick: drop }, 'Delete it'));
  }

  // Disclosure-style actions: a real button toggles a plain list of buttons (no menu role, so no arrow-key model to get wrong).
  const closeMenus = () => {
    for (const p of grid.querySelectorAll('.pmenu')) p.hidden = true;
    for (const b of grid.querySelectorAll('.pkebab')) b.setAttribute('aria-expanded', 'false');
  };
  document.addEventListener('click', () => closeMenus());
  function menu(project) {
    const id = `pmenu-${project.id}`;
    const pop = el('div', { class: 'pmenu', id, hidden: 'hidden' },
      el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); startRename(project); } }, 'Rename'),
      el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); duplicate(project); } }, 'Duplicate'),
      el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); closeMenus(); backUp(project); } }, 'Save to a file'),
      el('button', { type: 'button', class: 'danger', onclick: (e) => { e.stopPropagation(); remove(project); } }, 'Delete'));
    const btn = el('button', { type: 'button', class: 'pkebab', 'aria-label': `Actions for ${project.name}`, 'aria-expanded': 'false', 'aria-controls': id }, '⋯');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const was = !pop.hidden;
      closeMenus();
      pop.hidden = was; btn.setAttribute('aria-expanded', String(!was));
      if (!was) pop.querySelector('button')?.focus();
    });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenus(); btn.focus(); } });
    return [pop, btn];
  }

  // Coverage is a real prediction of every floor, so cards fill in one at a time after the page is up, and only once they are near the viewport.
  // Results are kept per project and edit time; a rename or a search does not run them again.
  const found = new Map(), queue = []; let working = false;
  const keyOf = (p) => `${p.id}|${p.updatedAt}`;
  const next = () => { const job = queue.shift(); if (!job) { working = false; return; } working = true; setTimeout(() => { if (job.card.isConnected) fillCoverage(job.card, job.project); next(); }, 0); };
  const near = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { near.unobserve(e.target); queue.push(e.target.job); if (!working) next(); } }, { root: screen, rootMargin: '300px' }) : null;
  function fillCoverage(card, project) {
    const key = keyOf(project), top = card.querySelector('.pcardtop'), box = card.querySelector('.pcover');
    let c = found.get(key); if (c === undefined) { try { c = siteCoverage(resolveModel(project, baseModel)); } catch { c = null; } found.set(key, c); }
    if (!c) { top.replaceChildren(el('p', { class: 'pwait' }, 'No access points placed yet, so there is no coverage to predict.')); box.replaceChildren(); return; }
    const short = c.pct < 95, met = c.weakest.dbm >= c.req, where = c.floors > 1 ? `${c.weakest.name}, ${c.weakest.floor.label}` : c.weakest.name;
    top.replaceChildren(coverageMap(c.shown, project.name)); card.shown = c.shown; box.dataset.short = short ? '1' : '';
    if (short) card.querySelector('.pnext').textContent = `Next: close the coverage gap in ${c.weakest.name}.`; // the coverage check warns only when most of a room is short; the card names smaller gaps too
    box.replaceChildren(el('p', { class: 'ppct' }, fmtPct(c.pct)), el('p', { class: 'pweak' }, `${met ? 'Weakest point' : 'Falls short, down to'} ${signed(c.weakest.dbm)} dBm: ${where}`));
  }
  onTheme(() => { for (const c of grid.querySelectorAll('.pcard')) if (c.shown) c.querySelector('.pcardtop').replaceChildren(coverageMap(c.shown, c.job.project.name)); });

  // Not a control itself: the name is a real button, and the actions are a sibling. A pointer click on the body also opens the project.
  function card(project) {
    const stats = projectStats(project, baseModel);
    const model = resolveModel(project, baseModel), results = runRules(model), a = nextAction({ model, results }), step = stepReached({ model, results });
    const go = () => { try { sessionStore().setItem('openplan.step', a.go); } catch { /* the design then opens on Coverage */ } open(project.id); };
    const pass = results.filter((r) => r.status === 'pass').length, warn = results.filter((r) => r.status === 'warn').length, fail = results.filter((r) => r.status === 'fail').length;
    const checks = stats.aps ? `Baseline checks: ${pass} pass · ${warn} warn · ${fail} fail` : 'Checks: not run, no APs placed';
    const [pop, btn] = menu(project);
    const c = el('article', { class: 'pcard', onclick: (e) => { if (!e.target.closest('.pmenu,.pkebab,button')) open(project.id); } },
      el('div', { class: 'pcardtop' }, el('p', { class: 'pwait' }, 'Predicting coverage…')),
      el('div', { class: 'pcardbody' },
        el('h3', { class: 'pname' }, el('button', { type: 'button', class: 'pnamebtn', onclick: () => open(project.id) }, project.name)),
        el('p', { class: 'pmeta' }, `${scenarioName(project.scenario) === project.name ? '' : `${scenarioName(project.scenario)} · `}${stats.floors} ${stats.floors === 1 ? 'floor' : 'floors'} · ${stats.rooms} ${stats.rooms === 1 ? 'room' : 'rooms'} · ${stats.aps} ${stats.aps === 1 ? 'AP' : 'APs'} placed${stats.floors > 1 ? ' · weakest floor shown' : ''}`),
        el('p', { class: 'pstep' }, 'Step ', el('b', {}, `${step.n} of 5, ${step.label}`)),
        el('p', { class: 'pcheck' }, checks),
        el('p', { class: 'pnext' }, a.text),
        el('p', { class: 'pwhen' }, `Edited ${rel(project.updatedAt, nowFn())}, kept in this browser`),
        project.demo ? el('span', { class: 'ptag' }, 'Bundled demo · synthetic site') : '',
        el('div', { class: 'pgo' }, el('button', { type: 'button', class: 'pbtn', 'aria-label': `Continue ${project.name}: ${step.label}`, onclick: go }, `Continue to ${step.label}`))),
      el('div', { class: 'pcover' }), btn, pop);
    c.job = { card: c, project };
    if (project.demo) c.dataset.demo = '1';
    return c;
  }

  // One project that cannot be worked out must not take the list down with it.
  function brokenCard(project) {
    return el('article', { class: 'pcard' }, el('div', { class: 'pcardtop' }), el('div', { class: 'pcardbody' }, el('h3', { class: 'pname' }, project.name),
      el('p', { class: 'pcheck' }, 'This project cannot be read, so it cannot be opened. Save it to a file to keep it, or delete it.')), el('div', { class: 'pcover' }), ...menu(project).reverse());
  }
  const REFUSED = 'Browser storage is full or blocked, so the last change on this page is not saved. Back up your projects, then delete one or free some space.';
  function render() {
    if (ls.pending(STORE_KEY) && !held) say(REFUSED, true); else if (status.textContent === REFUSED) say('');
    const q = filter.trim().toLowerCase();
    const list = readStore(ls).projects.filter((p) => !q || p.name.toLowerCase().includes(q) || scenarioName(p.scenario).toLowerCase().includes(q));
    queue.length = 0; near?.disconnect(); const cards = list.map((p) => { try { return card(p); } catch { return brokenCard(p); } }); grid.replaceChildren(...cards);
    for (const c of cards) if (!c.job) continue; else if (found.has(keyOf(c.job.project))) fillCoverage(c, c.job.project); else if (near) near.observe(c); else { queue.push(c.job); if (!working) next(); }
    const count = document.querySelector('#pcount'); if (count) count.textContent = `${list.length}`;
    empty.hidden = list.length > 0;
    if (!list.length) empty.textContent = q ? `No project matches “${filter.trim()}”.` : 'No projects yet. Create one to start a design.';
  }

  const gone = () => { render(); say('That project was deleted in another tab.', true); };
  function duplicate(project) {
    if (ls.pending(STORE_KEY)) { say('Browser storage is full or blocked, so nothing can be copied here yet.', true); return; }
    try { if (!duplicateStored(storage, project.id, nowFn())) { gone(); return; } render(); } catch (e) { say(e.message, true); }
  }
  function remove(project) {
    if (!window.confirm(`Delete “${project.name}”? This cannot be undone.`)) return;
    updateStore(ls, (s) => { removeProject(s, project.id); if (!s.projects.length) upsertProject(s, demoProject(baseModel, nowFn())); });
    if (!ls.pending(STORE_KEY)) removeSidecars(ls, project.id); // a refused delete keeps the project, so it keeps its edits too
    if (getOpenId(ls) === project.id) setOpenId(ls, null);
    render();
  }

  // Dialog: create (scenario + floors) or rename (name only)
  const title = $('#pdlgtitle'), nameInput = $('#pname'), scen = $('#pscen'), floors = $('#pfloors'), err = $('#perr'), submit = $('#psubmit');
  const scenCards = $('#pscencards');

  // Summaries are real builds. The ones at each template's own floor count ship with the app (scenario-counts.js); any other count is built when it is
  // typed, one card per turn with the chosen card first, after a short pause.
  const sumCache = new Map(SCENARIO_COUNTS.map((s) => [`${s.scenario}|${s.floors}`, s]));
  const summaryOf = (k, id, n) => { if (!sumCache.has(k)) sumCache.set(k, scenarioSummary(id, n)); return sumCache.get(k); };
  const pl = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const sumText = (s) => `${SCENARIOS.find((x) => x.id === s.scenario)?.real ? 'Real building, invented Wi-Fi, engine first pass, not a recommendation' : 'Synthetic layout, engine first pass, not a recommendation'}: ${pl(s.floors, 'floor')} · ${pl(s.roomsPerFloor, 'room')} a floor · ${pl(s.aps, 'AP')} · ${pl(s.closets, 'closet')} · ${+s.footprint.widthM.toFixed(1)} × ${+s.footprint.depthM.toFixed(1)} m`;
  // Each card uses its own default floor count until a count is typed; a typed count applies to every card so they compare like for like.
  let sumStop = () => {};
  function refreshSummaries() {
    sumStop(); const typed = floors.dataset.touched ? Math.round(+floors.value) || 1 : null, todo = [];
    for (const b of scenCards?.querySelectorAll('[data-summary]') ?? []) {
      const def = SCENARIOS.find((x) => x.id === b.dataset.summary), n = scenarioFloors(def, typed ?? def.floors), k = `${def.id}|${n}`;
      if (sumCache.has(k)) b.textContent = sumText(sumCache.get(k));
      else { b.textContent = 'Counting access points…'; todo.push({ b, k, id: def.id, n }); }
    }
    todo.sort((a, c) => (c.id === scen.value) - (a.id === scen.value));
    sumStop = inTurns(todo, ({ b, k, id, n }) => { b.textContent = sumText(summaryOf(k, id, n)); });
  }
  let sumTimer = 0;
  const scheduleSummaries = () => { clearTimeout(sumTimer); sumTimer = setTimeout(refreshSummaries, 150); };

  function selectScenario(id) {
    for (const b of scenCards.querySelectorAll('[data-scenario]')) b.setAttribute('aria-pressed', String(b.dataset.scenario === id));
    scen.value = id;
    const def = SCENARIOS.find((s) => s.id === id);
    floors.max = String(def?.maxFloors ?? 8); if (+floors.value > +floors.max) floors.value = floors.max; // a stadium has one level, a tower up to 40
    if (def && !floors.dataset.touched) floors.value = def.floors;
    refreshSummaries();
  }
  if (scenCards && !scenCards.children.length) {
    for (const s of SCENARIOS) {
      scenCards.append(el('button', {
        type: 'button', class: 'pscen', 'data-scenario': s.id, 'aria-pressed': 'false',
        onclick: () => selectScenario(s.id),
      }, el('b', {}, s.name), el('span', {}, s.blurb), el('span', { class: 'psum', 'data-summary': s.id })));
    }
  }
  const floorImport = initFloorPlanImport({
    file: $('#pfile'), canvas: $('#pimportcv'), distance: $('#prefdist'), unit: $('#prefunit'),
    detect: $('#pdetect'), status: $('#pimportstatus'), rooms: $('#pimportrooms'),
    onFileName: (suggested) => { if (mode === 'import' && !nameInput.value.trim()) nameInput.value = suggested; },
    onChange: ({ ready }) => { submit.disabled = mode === 'import' && !ready; },
  });

  function openDialog(m, project = null, prefill = null) {
    mode = m;
    renameTarget = project;
    err.hidden = true; err.textContent = '';
    $('#pscenrow').hidden = m !== 'create';
    $('#pfloorrow').hidden = m !== 'create' && m !== 'import';
    $('#pfloornote').hidden = m !== 'import';
    $('#pimportrow').hidden = m !== 'import';
    submit.disabled = m === 'import';
    if (m === 'create') {
      title.textContent = 'New project';
      submit.textContent = 'Create project';
      nameInput.value = '';
      floors.dataset.touched = '';
      selectScenario('school');
      floors.value = SCENARIOS.find((s) => s.id === 'school').floors;
      if (prefill) { nameInput.value = prefill.name; selectScenario(prefill.scenario); floors.value = prefill.floors; floors.dataset.touched = '1'; } // from the hero's drafted project
      refreshSummaries();
    } else if (m === 'import') {
      title.textContent = 'Import floor plan';
      submit.textContent = 'Create project';
      nameInput.value = '';
      floors.value = 1;
      floorImport.reset();
    } else {
      title.textContent = 'Rename project';
      submit.textContent = 'Save name';
      nameInput.value = project?.name ?? '';
    }
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
  }
  function startRename(project) { openDialog('rename', project); }

  if (!dialog.dataset.bound) {
    dialog.dataset.bound = '1';
    $('#pcancel').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { sumStop(); if (mode === 'import') floorImport.reset(); });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    floors.addEventListener('input', () => { floors.dataset.touched = '1'; scheduleSummaries(); });
    floors.addEventListener('change', () => { clearTimeout(sumTimer); refreshSummaries(); });
    dialog.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name) { err.textContent = 'Give the project a name.'; err.hidden = false; return; }
      try {
        if (mode === 'create' || mode === 'import') {
          const p = mode === 'import'
            ? createImportedProject({ name, design: floorImport.getDesign(), floors: +floors.value, now: nowFn() })
            : createProject({ name, scenario: scen.value, floors: +floors.value, now: nowFn() }, baseModel);
          saveProjectForOpen(storage, readStore(ls), p, { tab });
          reload();
        } else {
          const now = projectById(renameTarget.id); dialog.close();
          if (!now) { gone(); return; }
          updateStore(ls, (s) => upsertProject(s, renameProject(now, name, nowFn()))); render();
        }
      } catch (e2) {
        err.textContent = `Could not build the project: ${e2.message}`;
        err.hidden = false;
      }
    });
  }

  $('#pnew')?.addEventListener('click', () => openDialog('create'));
  $('#pimport')?.addEventListener('click', () => openDialog('import'));
  $('#pbackup')?.addEventListener('click', () => backUp());
  $('#prestore')?.addEventListener('click', () => restoreFile.click());
  restoreFile?.addEventListener('change', () => { const f = restoreFile.files?.[0]; restoreFile.value = ''; if (f) restore(f); });
  $('#pempty')?.addEventListener('click', () => openDialog('create'));
  $('#pq')?.addEventListener('input', (e) => { filter = e.target.value; render(); });

  // A first visit lands on the projects screen and its hero (which draws the bundled demo and opens it in one click), not straight in the 3D workspace.
  const opened = current && projectById(current.id);
  screen.hidden = !!opened;
  if (opened) {
    if (back) { back.hidden = false; back.addEventListener('click', () => { if (!mayLeave()) return; setOpenId(ls, null, tab); reload(); }); }
    const ctx = $('#ctx');
    if (ctx) ctx.textContent = `${opened.name} · modelled, uncalibrated`;
  }
  render(); damageNotice(); if (failed) say(failed, true);
  // Another tab changed the list: show it. Only while this screen is up; the workspace has its own notice for the open design.
  onOtherTab((key) => { if (!screen.hidden && (key === STORE_KEY || key === null)) render(); });

  // ---- projects saved in this browser before each account had its own list (hosts with sign-in only) ----
  $('#plegacy').hidden = !account().tag;
  initHero({ baseModel, ls, storage, open, openWizard: (d) => openDialog('create', null, d), reload, nowFn, shown: !opened });
}
