// The Ask panel: one place to ask about the design or ask for a change. Thin DOM layer over ask.js (measured answers and fixes),
// agent-core.js (answers from the design's own rules), assistant.js (a language model, when one is connected) and feedback.js.
//
// The planner answers first whenever it can. Only what it does not recognise goes to the model, and nothing is sent on load.
import { AGENT_NAME, AGENT_TAGLINE, runAgent, redactText } from './agent-core.js';
import { askPlanner, replyActions } from './ask.js';
import { readSettings, writeSettings, listModels, streamChat, buildMessages, renderMd, leavesThisComputer, QUICK } from './assistant.js';
import { connectionHtml, privacyNote, hostOf } from './assistant-ui.js';
import { ACTIONS_HELP, parseActions, validateActions } from './actions.js';
import { localStore } from './space.js';
import { FEEDBACK_KEY, POLICY_KEY, appendFeedback, summariseFeedback, tunePolicy, rankSuggestions, diagnose, repairFor, syncFeedback } from './feedback.js';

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

const LOCAL = ['help', 'undo', 'heal', 'learn', 'feedback', 'privacy', 'knob', 'autoplace', 'report']; // answered here even when a model is connected
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const readJson = (ls, key, fallback) => {
  try { const raw = ls.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
};
const writeJson = (ls, key, value) => { try { ls.setItem(key, JSON.stringify(value)); } catch { /* storage denied: the panel still works for this session */ } };

export function initAgent({ getState, getContext, api, storage = localStore(), session = storage, nowFn = () => Date.now(), download, confirmMe = async () => true, sendFetch = undefined, user = '' } = {}) {
  const pane = $('#pane-agent');
  if (!pane || typeof getState !== 'function') return null;

  const ls = {
    getItem: (k) => { try { return storage.getItem(k); } catch { return null; } },
    setItem: (k, v) => { try { storage.setItem(k, v); } catch { /* ignore */ } },
    removeItem: (k) => { try { storage.removeItem(k); } catch { /* ignore */ } },
  };

  ls.removeItem('openplan.agent.v1'); // the earlier second model connection
  let settings = readSettings(ls, session), ctl = null, confirmed = '', history = [];
  let feedback = readJson(ls, FEEDBACK_KEY, []);
  if (!Array.isArray(feedback)) feedback = [];
  let policy = readJson(ls, POLICY_KEY, null);
  let busy = false;

  const log = $('#aglog');
  const chips = $('#agsug');
  const input = $('#agin');
  const form = $('#agform');
  const tag = $('#agtag'), conn = $('#agmodel'), stop = $('#agstop');
  if (tag) tag.textContent = AGENT_TAGLINE;

  // Follows the conversation, but a new message taller than the space left is shown from its first line.
  const scroll = (m = log?.lastElementChild) => { if (log && m) log.scrollTop = Math.min(log.scrollHeight, m.offsetTop - log.offsetTop - 6); };

  function message(role, text, extra = {}) {
    const who = extra.who ?? (role === 'user' ? 'You' : role === 'system' ? 'Note' : AGENT_NAME);
    const body = el('div', { class: 'agbody' });
    body.textContent = text;
    const m = el('div', { class: `agmsg ag-${role}` }, el('p', { class: 'agwho' }, who), body);
    for (const b of extra.bullets ?? []) m.append(el('p', { class: 'agbullet' }, b));
    if (extra.actions?.length) m.append(actionRow(extra.actions));
    if (extra.answer) m.append(answerTools(extra.answer));
    log?.append(m); scroll();
    return m;
  }

  function actionRow(actions) {
    return el('div', { class: 'agacts' }, actions.map((a) => {
      const btn = el('button', { type: 'button', class: 'act', 'data-kind': a.type }, a.label);
      if (a.detail) btn.title = a.detail;
      btn.onclick = () => runAction(a, btn);
      return btn;
    }));
  }

  // Thumbs and a "send" hook live with the answer they judge, so the verdict carries the intent.
  function answerTools(answer) {
    const box = el('div', { class: 'agfb' });
    const verdict = (v) => {
      record(v, '', answer);
      box.replaceChildren(el('span', { class: 'agthanks' }, v === 'helpful' ? 'Noted as helpful.' : 'Noted. This changes how suggestions rank.'));
    };
    box.append(
      el('button', { type: 'button', class: 'agthumb', 'aria-label': 'This answer was helpful', title: 'Helpful', onclick: () => verdict('helpful') }, 'Helpful'),
      el('button', { type: 'button', class: 'agthumb', 'aria-label': 'This answer was wrong', title: 'Wrong', onclick: () => verdict('wrong') }, 'Wrong'),
      el('button', { type: 'button', class: 'agthumb', 'aria-label': 'This answer was not understood (bug)', title: 'Bug', onclick: () => verdict('bug') }, 'Bug'),
    );
    return box;
  }

  function record(verdict, note, answer, applied = []) {
    feedback = appendFeedback(feedback, {
      at: nowFn(), intent: answer?.intent ?? 'unknown', verdict, note,
      actions: (answer?.actions ?? []).map((a) => a.type),
      applied,
    });
    writeJson(ls, FEEDBACK_KEY, feedback);
    policy = tunePolicy(feedback, policy ?? undefined, nowFn());
    writeJson(ls, POLICY_KEY, policy);
    renderSummary();
  }

  function renderSummary() {
    const sum = $('#agfbsum');
    if (!sum) return;
    const s = summariseFeedback(feedback);
    sum.textContent = s.total
      ? `${s.total} verdict${s.total === 1 ? '' : 's'} in this browser: ${s.byVerdict.helpful} helpful, ${s.byVerdict.wrong} wrong, ${s.byVerdict.bug} bug.`
      : 'No feedback recorded yet.';
  }

  async function runAction(a, btn) {
    if (!api?.apply) return;
    if (btn) btn.disabled = true;
    let out;
    try { out = await api.apply(a); }
    catch (e) { out = { ok: false, message: `That action failed: ${e.message}` }; }
    if (btn) btn.disabled = false;
    if (out?.ok === false) { message('system', out.message || 'The action did not apply.'); return; }
    // A repair is a model change: record that this person applied an agent action, so the policy
    // can rank the actions they actually use.
    if (a.type === 'repair-model' || a.type === 'withdraw-calibration') record('helpful', `Applied: ${a.label}`, lastAnswer, [a.type]);
    if (!out?.silent) message(out?.by ?? 'system', out?.message || `${a.label}: done.`);
  }

  const remember = (role, content) => { history = [...history, { role, content }].slice(-24); };

  async function ask(text) {
    if (busy) return;
    const q = String(text ?? '').trim();
    if (!q) return;
    setBusy(true);
    message('user', QUICK.find(([, p]) => p === q)?.[0] ?? q);
    if (input) input.value = '';
    try {
      const planned = askPlanner(q, getContext()), local = planned ?? runAgent({ text: q, ...getState(), feedback, policy });
      if (!planned && settings.model && !LOCAL.includes(local.intent)) { await askModel(q); return; }
      lastAnswer = local;
      message('agent', local.reply, { bullets: local.bullets, actions: local.actions, answer: local });
      remember('user', q); remember('assistant', [local.reply, ...(local.bullets ?? [])].join('\n'));
      renderChips(local.suggestions);
      persistPolicy();
      if (local.run) await runAction(local.run, null);
    } catch (e) {
      message('system', `That could not be answered: ${e.message}. This is a bug; the feedback box below records it.`);
      record('bug', `Answer threw: ${e.message}`, null);
    } finally {
      setBusy(false);
    }
  }

  // ---------- the language model ----------
  const messagesFor = (q) => {
    const clean = leavesThisComputer(settings.endpoint) ? redactText : (t) => t; // addresses, keys and paths typed into a question stay here
    return buildMessages(getContext().digest(), [...history, { role: 'user', content: q }].map((m) => (m.role === 'user' ? { ...m, content: clean(m.content) } : m)), ACTIONS_HELP);
  };

  function askModel(q) {
    if (!leavesThisComputer(settings.endpoint) || confirmed === settings.endpoint) return sendToModel(q);
    const host = hostOf(settings.endpoint), box = message('system', `This question needs the model at ${host}, which is not this computer. It would send your question and a summary of the design. You are asked once per session.`);
    const pre = el('pre', { class: 'agpre', tabindex: '0', hidden: true }); pre.textContent = messagesFor(q).map((m) => m.content).join('\n\n');
    const send = el('button', { type: 'button', class: 'act primary' }, `Send to ${host}`), see = el('button', { type: 'button', class: 'act' }, 'See what is sent'), no = el('button', { type: 'button', class: 'act' }, 'Cancel');
    see.onclick = () => { pre.hidden = !pre.hidden; };
    no.onclick = () => { box.remove(); if (input && !input.value) input.value = q; };
    send.onclick = async () => { if (busy) return; confirmed = settings.endpoint; box.remove(); setBusy(true); try { await sendToModel(q); } finally { setBusy(false); } };
    box.append(pre, el('div', { class: 'agacts' }, send, see, no)); scroll();
  }

  async function sendToModel(q) {
    const m = message('agent', 'Thinking…', { who: settings.model }), body = $('.agbody', m); let full = '';
    ctl = new AbortController(); if (stop) stop.hidden = false;
    try { full = await streamChat({ ...settings, messages: messagesFor(q), signal: ctl.signal, onDelta: (_, t) => { body.classList.add('agmd'); body.innerHTML = renderMd(parseActions(t).prose.replace(/```(?:actions|json)[\s\S]*$/, '')); scroll(); } }, sendFetch); }
    catch (e) { m.remove(); message('system', e.name === 'AbortError' ? 'Stopped.' : e.message); if (e.name !== 'AbortError' && input && !input.value) input.value = q; return; }
    finally { ctl = null; if (stop) stop.hidden = true; }
    const { prose, actions } = parseActions(full);
    body.classList.add('agmd'); body.innerHTML = renderMd(prose) || '<p>No answer came back.</p>';
    if (actions) {
      const v = validateActions(getState().model, actions, getState().results), r = replyActions(v.items);
      for (const c of r.changes) m.append(el('p', { class: 'agbullet' }, c));
      for (const w of r.skipped) m.append(el('p', { class: 'agbullet' }, `Left out: ${w}.`));
      if (v.extra) m.append(el('p', { class: 'agbullet' }, `${v.extra} more were left out.`));
      if (r.actions.length) m.append(actionRow(r.actions));
    }
    m.append(el('p', { class: 'agsrc' }, 'Written by a language model from a summary of the design. Figures in a proposal are measured by the planner.'));
    lastAnswer = { intent: 'model', actions: [] }; m.append(answerTools(lastAnswer));
    remember('user', q); remember('assistant', full); scroll();
  }

  let lastAnswer = null;

  function persistPolicy() {
    if (!policy) policy = tunePolicy(feedback, undefined, nowFn());
    writeJson(ls, POLICY_KEY, policy);
  }

  function renderChips(list = []) {
    if (!chips) return;
    const ordered = rankSuggestions(list, policy ?? {}).map((s) => [s, s]);
    if (settings.model) ordered.push(...QUICK); // these need a model: a client summary, a survey list
    chips.replaceChildren(...ordered.map(([label, q]) => el('button', { type: 'button', class: 'agchip', onclick: () => ask(q) }, label)));
  }

  function setBusy(on) { busy = on; const b = $('#agsend'); if (b) b.disabled = on; }

  // ---------- wiring ----------
  form?.addEventListener('submit', (e) => { e.preventDefault(); ask(input?.value); });
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form?.requestSubmit(); }
  });

  $('#agfbsend')?.addEventListener('click', () => {
    const note = String($('#agfbnote')?.value ?? '').trim();
    if (!note) { message('system', 'Write a note first.'); return; }
    record('bug', note, lastAnswer);
    $('#agfbnote').value = '';
    message('system', 'Note recorded in this browser. Use Export feedback to hand it to a maintainer.');
  });

  $('#agfbexport')?.addEventListener('click', () => {
    const payload = {
      schema: 'openplan-wlan/feedback-export',
      version: 1,
      exportedAt: new Date(nowFn()).toISOString(),
      summary: summariseFeedback(feedback),
      policy,
      entries: feedback,
      integrity: diagnose({ ...getState() }),
    };
    const text = JSON.stringify(payload, null, 2);
    if (typeof download === 'function') download('openplan-feedback.json', text, 'application/json');
    else {
      const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: 'openplan-feedback.json' });
      document.body.append(a); a.click(); a.remove();
    }
    message('system', `Exported ${feedback.length} entr${feedback.length === 1 ? 'y' : 'ies'}. The export also includes the integrity findings as they stand.`);
  });

  $('#agfbsyncnow')?.addEventListener('click', async () => {
    const btn = $('#agfbsyncnow'); btn.disabled = true;
    // the server files the ledger under whoever is signed in now, so make sure that is still the person whose ledger this is
    const out = await confirmMe() ? await syncFeedback(feedback, { client: 'openplan-wlan/explorer', expectedUser: user }) : { ok: false, message: 'Your sign-in could not be confirmed, so nothing was sent.' };
    btn.disabled = false;
    const state = $('#agfbsyncstate');
    if (state) state.textContent = out.message;
    message('system', out.ok ? `Synced ${out.stored} entr${out.stored === 1 ? 'y' : 'ies'} to the server.` : `Sync failed: ${out.message}`);
  });

  // ---------- model connection ----------
  if (conn) {
    conn.innerHTML = connectionHtml(settings); const f = (k) => conn.querySelector(`[data-ai-${k}]`);
    const read = () => { settings = { endpoint: f('endpoint').value.trim(), model: f('model').value.trim(), apiKey: f('key').value }; writeSettings(ls, session, settings); f('privacy').textContent = privacyNote(settings.endpoint || 'localhost'); f('name').textContent = settings.model || 'not connected'; renderChips(CHIPS_DEFAULT); return settings; };
    conn.addEventListener('input', (e) => { if (e.target.matches('[data-ai-endpoint],[data-ai-model],[data-ai-key]')) read(); });
    conn.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-ai-act]')?.dataset.aiAct, st = f('status');
      if (act === 'see') { const pre = f('sent'); pre.hidden = !pre.hidden; if (!pre.hidden) pre.textContent = getContext().digest(); }
      if (act !== 'check') return;
      st.textContent = 'Checking…';
      try {
        const list = await listModels(read(), sendFetch); conn.querySelector('#ai-models').replaceChildren(...list.map((m) => el('option', { value: m })));
        st.textContent = list.length ? `Connected. ${plural(list.length, 'model')}: ${list.slice(0, 6).join(', ')}${list.length > 6 ? ', …' : ''}.` : 'Connected, but the endpoint lists no models.';
        if (!settings.model && list.length) { f('model').value = list[0]; read(); }
      } catch (err) { st.textContent = err.message; }
    });
  }
  stop?.addEventListener('click', () => ctl?.abort());
  renderSummary();
  renderChips(CHIPS_DEFAULT);

  return {
    focus: () => input?.focus(),
    ask,
    settings: () => ({ endpoint: settings.endpoint, model: settings.model }), // never includes the key
    feedback: () => feedback.slice(),
  };
}

const CHIPS_DEFAULT = ['Review this design', 'Where is coverage weakest?', 'What is the next step?', 'Summarise the design'];
