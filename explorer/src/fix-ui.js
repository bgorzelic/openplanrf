// The proposed-fix bar over the plan, used from the room panel, the Checks pane and the Ask panel alike. It holds one proposal at a time,
// draws it on the plan, and changes the design only when Apply is pressed. The thinking is in fixes.js; the markup here is a pure string.
import { rfForModel } from './calibration.js';
import { fixRoom, fixRuleAsync, roomFixText, ruleFixText, STAMP } from './fixes.js';
import { heatmap } from './heatmap.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const btn = (act, label, x = '') => `<button type="button" class="act${act === 'apply' ? ' primary' : ''}" data-fix-act="${act}"${x}>${esc(label)}</button>`;

// P: { state: 'busy'|'ready'|'none'|'applied', title, text, options: [{ label, changes, lines, spatial }], at, side: 'after'|'before' }
export function fixBarHtml(P) {
  if (!P) return '';
  if (P.state === 'busy') return `<div class="fxt"><h3>${esc(P.title)}</h3><p role="status">${esc(P.text)}</p></div><div class="fxb">${btn('dismiss', 'Stop')}</div>`;
  if (P.state === 'none') return `<div class="fxt"><h3>${esc(P.title)}</h3><p role="status">${esc(P.text)}</p></div><div class="fxb">${btn('dismiss', 'Close')}</div>`;
  if (P.state === 'applied') return `<div class="fxt"><h3>${esc(P.title)}</h3><p role="status">${esc(P.text)}</p></div><div class="fxb">${btn('undo', 'Undo')}${btn('dismiss', 'Close')}</div>`;
  const o = P.options[P.at], n = o.changes.length;
  return `<div class="fxt"><h3>${esc(P.title)}</h3>${n === 1 ? `<p><b>${esc(o.changes[0])}</b></p>` : `<ul>${o.changes.slice(0, 8).map((c) => `<li>${esc(c)}</li>`).join('')}${n > 8 ? `<li>and ${n - 8} more</li>` : ''}</ul>`}${o.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`
    + `<div class="fxb">${P.options.length > 1 ? P.options.map((x, i) => btn('pick', x.label, ` data-i="${i}" aria-pressed="${i === P.at}"`)).join('') : ''}${o.spatial ? btn('before', 'Before', ` aria-pressed="${P.side === 'before'}"`) + btn('after', 'After', ` aria-pressed="${P.side === 'after'}"`) : ''}${btn('apply', 'Apply')}${btn('dismiss', 'Dismiss')}</div>`;
}

const keyOf = (d) => `${d.campus}-${d.building}-${d.floor}`;
// deps: { bar, getModel, getResults, settings, commit, undo, readout, show, look }
export function initFixes(deps) {
  const { bar, getModel, getResults, settings, commit, undo, readout, show, look } = deps;
  let P = null, run = 0, cache = new Map(), applying = false;
  const paint = () => { bar.innerHTML = fixBarHtml(P); bar.hidden = !P; };
  const opt = () => (P?.state === 'ready' ? P.options[P.at] : null), showing = () => !!opt()?.spatial && P.side === 'after';
  const set = (next, view = {}) => { P = next; cache = new Map(); paint(); show(view); };
  const clear = () => { run++; if (!P) return; P = null; cache = new Map(); paint(); show(); };
  const spatial = (o) => o.added.length + o.moved.length > 0;
  const where = (o) => { const id = o.added[0]?.id ?? o.moved[0]?.id, d = id && o.model.devices.find((x) => x.id === id); return d ? keyOf(d) : undefined; };
  const tick = () => new Promise((r) => setTimeout(r, 30)); // lets the busy line paint first

  async function room(target) {
    const me = ++run, s = settings(); set({ state: 'busy', title: `Fix ${target.name}`, text: 'Trying positions near the room and measuring each one…' }, {}); await tick(); if (me !== run) return null;
    let f; try { f = fixRoom(getModel(), target, { ...s, results: getResults() }); } catch (e) { f = { options: [], why: `The fix could not be worked out: ${e.message}.` }; }
    if (!f.options.length) { set({ state: 'none', title: `Fix ${target.name}`, text: f.why }); return f; }
    set({ state: 'ready', title: `Fix ${f.target.name}`, at: Math.max(0, f.best), side: 'after', options: f.options.map((o) => ({ label: o.title, changes: o.changes, lines: roomFixText(f, o, s.calibrated && !!rfForModel(o.model, s.rf).calInfo?.calibrated), spatial: spatial(o), o })) }, { floorKey: f.target.key, layer: f.goal === 'secondary' ? 'secondary' : f.goal === 'primary' ? 'primary' : undefined });
    return f;
  }
  async function rule(id) {
    const me = ++run, s = settings(), r = getResults().find((x) => x.id === id), title = `Fix: ${r?.title ?? id}`; set({ state: 'busy', title, text: 'Working out a change and re-running every check on it…' }); await tick(); if (me !== run) return null;
    let f; try { f = await fixRuleAsync(getModel(), id, { ...s, results: getResults() }, { stopped: () => me !== run, onStep: (p) => { if (me === run && P?.state === 'busy') { P.text = `Working on ${p.room}, ${p.done + 1} of ${p.of}…`; paint(); } } }); } catch (e) { f = { option: null, why: `The fix could not be worked out: ${e.message}.` }; }
    if (!f || me !== run) return null;
    if (!f.option) { set({ state: 'none', title, text: f.why }); return f; }
    const o = f.option, sp = spatial(o); set({ state: 'ready', title, at: 0, side: 'after', options: [{ label: 'Fix', changes: o.changes, lines: [...ruleFixText(f), ...(sp ? [`Figures are ${STAMP(s.calibrated && !!rfForModel(o.model, s.rf).calInfo?.calibrated)}.`] : [])], spatial: sp, o }] }, { floorKey: where(o), layer: sp ? 'primary' : undefined });
    return f;
  }
  // A change worked out elsewhere (the Ask panel's own proposals) shown and applied the same way.
  function propose({ title, changes, lines, model, added = [], moved = [] }) { run++; const o = { model, added, moved, changes }; set({ state: 'ready', title, at: 0, side: 'after', options: [{ label: 'Change', changes, lines, spatial: spatial(o), o }] }, { floorKey: where(o) }); }
  function apply() {
    const o = opt(); if (!o) return false; const title = P.title, text = o.changes.join('. '); run++;
    applying = true; try { commit(o.o.model, title.charAt(0).toLowerCase() + title.slice(1)); } finally { applying = false; }
    set({ state: 'applied', title: 'Applied', text: `${text}. The checks, coverage and bill of materials are updated.` }); readout(`Applied: ${text}. Undo reverts it.`); return true;
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fix-act]'); if (!b) return; const a = b.dataset.fixAct;
    if (a === 'apply') apply(); else if (a === 'undo') { run++; P = null; paint(); undo(); show(); readout('The fix was undone.'); } else if (a === 'dismiss') clear();
    else if (a === 'pick') { P.at = +b.dataset.i; cache = new Map(); paint(); show(); } else { P.side = a; paint(); show(); }
    bar.querySelector(`[data-fix-act="${a}"]${a === 'pick' ? `[data-i="${b.dataset.i}"]` : ''}`)?.focus(); // the markup was replaced: keep the keyboard where it was
  });

  return {
    room, rule, propose, apply, clear, showing, get state() { return P; },
    stale() { if (!applying) { run++; P = null; paint(); } }, // the design changed under the proposal
    // The proposal's own heatmap for the floor on screen, or null when the plan should show the design as it is.
    result(f, band) {
      if (!showing()) return null; const s = settings(), k = `${f.key}|${band}|${JSON.stringify(s)}`; if (!cache.has(k)) cache.set(k, heatmap(opt().o.model, rfForModel(opt().o.model, s.rf), f, { ...s.hm, bands: [band] })); return cache.get(k);
    },
    overlay(ctx, res, ppm, pad) {
      if (!showing()) return; const o = opt().o, K = look(), X = (x) => pad + (x - res.x0) * ppm, Z = (z) => pad + (z - res.z0) * ppm, r = Math.min(8, Math.max(4.5, ppm * 0.35)) + 7, here = (id) => { const d = o.model.devices.find((q) => q.id === id); return d && keyOf(d) === res.floor.key; };
      ctx.save(); ctx.font = '600 11px ui-monospace,Menlo,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 2; ctx.strokeStyle = K.select;
      const mark = (x, z, t) => { ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(X(x), Z(z), r, 0, 7); ctx.stroke(); const w = ctx.measureText(t).width; ctx.setLineDash([]); ctx.fillStyle = K.bg; ctx.fillRect(X(x) - w / 2 - 3, Z(z) - r - 17, w + 6, 15); ctx.strokeRect(X(x) - w / 2 - 3, Z(z) - r - 17, w + 6, 15); ctx.fillStyle = K.ink; ctx.fillText(t, X(x), Z(z) - r - 15); };
      for (const a of o.added) if (here(a.id)) mark(a.x, a.z, 'new');
      for (const m of o.moved) if (here(m.id)) { ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(X(m.from[0]), Z(m.from[1])); ctx.lineTo(X(m.to[0]), Z(m.to[1])); ctx.stroke(); mark(m.to[0], m.to[1], 'moved'); }
      ctx.restore();
    },
  };
}
