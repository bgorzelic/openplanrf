// The Ask panel's rule-based answers. Pure and DOM-free, like workflow.js and bom.js.
//
// Every answer here is produced from the design model, the rule results and the RF settings in this browser; nothing in this file
// touches the network. It never mutates the model: it returns plain action descriptors, the panel renders each as a button, and app.js
// runs it when a person clicks. Measured answers and fixes are in ask.js; the optional language model is in assistant.js.

import { nextAction } from './workflow.js';
import { buildBom } from './bom.js';
import { diagnose, repairFor, summariseFeedback, policyHint } from './feedback.js';
import { findKnob } from './knobs.js';

export const AGENT_NAME = 'Planner';
export const AGENT_TAGLINE = 'Ask about this design, or ask for a change. Changes are shown on the plan first, and you apply them.';
export const SNAPSHOT_SCHEMA = 'openplan-wlan/agent-snapshot';
export const SNAPSHOT_VERSION = 1;

const STATUSES = ['pass', 'warn', 'fail', 'info'];
const byStatus = (results, s) => results.filter((r) => r.status === s);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const floorKey = (r) => `${r.campus}|${r.building}|${r.floor}`;

// Redaction is for free text the user typed or pasted. It is deliberately conservative: a false
// positive costs a placeholder; a false negative sends an address to someone else's server.
export function redactText(text) {
  return String(text ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer <token>')
    .replace(/\b(?:sk|pk|rk|api)[-_][A-Za-z0-9_-]{8,}\b/gi, '<key>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>')
    .replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '<mac>')
    .replace(/(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s"']+/g, '<path>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>');
}

// The design in counts, statuses and settings, for the summary answers. Room names, device ids, coordinates, SSIDs and addresses stay local.
export function snapshotOf({ model = {}, results = [], rf = {}, bomEdits = [] } = {}) {
  const devices = Array.isArray(model.devices) ? model.devices : [];
  const rooms = Array.isArray(model.rooms) ? model.rooms : [];
  const groups = new Set(devices.filter((d) => d.type === 'ap' && d.group).map((d) => d.group));
  const buildings = new Set(rooms.map((r) => `${r.campus}|${r.building}`));
  const campuses = new Set(rooms.map((r) => `${r.campus}`));
  const rule = (r) => ({ id: redactText(r.id), title: redactText(r.title), status: r.status });
  const failing = byStatus(results, 'fail').map(rule);
  const warnings = byStatus(results, 'warn').map(rule);
  const cal = rf.calInfo ?? null;
  const counts = {
    aps: devices.filter((d) => d.type === 'ap').length,
    accessSwitches: devices.filter((d) => d.type === 'access-switch').length,
    coreSwitches: devices.filter((d) => d.type === 'core-switch').length,
    firewalls: devices.filter((d) => d.type === 'firewall').length,
    rooms: rooms.length,
    floors: new Set(rooms.map(floorKey)).size,
    buildings: buildings.size,
    campuses: campuses.size,
    reuseGroups: groups.size,
    ssids: Array.isArray(model.ssids) ? model.ssids.length : 0,
  };
  const checks = Object.fromEntries(STATUSES.map((s) => [s, byStatus(results, s).length]));
  return {
    schema: SNAPSHOT_SCHEMA,
    version: SNAPSHOT_VERSION,
    counts,
    checks: { ...checks, total: results.length, failing, warnings },
    rf: {
      band: rf.band ?? null,
      widthMHz: rf.width ?? null,
      noiseRiseDb: rf.noiseRise ?? null,
      outsideDuty: rf.duty ?? null,
      wallLossDb: rf.wallDb ?? null,
      floorLossDb: rf.floorDb ?? null,
      clientTxDbm: rf.clientTx ?? null,
    },
    calibration: {
      calibrated: !!cal?.calibrated,
      points: Number.isFinite(cal?.points) ? cal.points : null,
      bands: cal?.bands ?? null,
      instrument: cal?.instrument ?? 'unknown',
    },
    bom: { edits: Array.isArray(bomEdits) ? bomEdits.length : 0 },
  };
}

// Intent classification. Precedence matters: "why does check x fail" is an explanation, not a
// status request, and "how many APs" is a count, not a placement command.
export function intentOf(text = '') {
  const t = String(text).toLowerCase().trim();
  if (!t) return 'help';
  if (/^(help|commands|what can you do|what can i ask|capabilities)\b/.test(t)) return 'help';
  if (/\b(feedback|not helpful|that.?s wrong|wrong answer|(answer|this|that) is wrong|incorrect|report a (bug|problem)|this is broken)\b/.test(t)) return 'feedback';
  if (/\b(self[- ]?heal|integrity|repair|fix the model|diagnos)\b/.test(t)) return 'heal';
  if (/\b(what have you learned|feedback summary|policy|tune)\b/.test(t)) return 'learn';
  if (/\b(privacy|offline|external|cloud|api key|consent|network|sent|send)\b/.test(t)) return 'privacy';
  if (/\b(undo|revert|roll ?back)\b/.test(t)) return 'undo';
  if (/^(why|explain)\b/.test(t) || /\b(explain|why does|why is)\b/.test(t)) return 'explain';
  if (/\b(report|export|pdf|print)\b/.test(t)) return 'report';
  if (/\b(calibrat\w*|survey|reading|instrument)\b/.test(t)) return 'calibrate';
  if (/\b(bom|bill of materials|cost|price|quantity|quantities)\b/.test(t)) return 'bom';
  if (/\b(how many|count)\b/.test(t)) return 'status';
  if (/\b(place|autoplace\w*|auto-?place\w*|layout|access points?)\b/.test(t)) return 'autoplace';
  if (/\b(rf|coverage|signal|dbm|heatmap|scenario|noise|interference|sinr|snr|mcs)\b/.test(t)) return 'rf';
  if (/\b(check|rule|fails?|failing|failures?|problem|issue|wrong|broken|valid)\b/.test(t)) return 'checks';
  if (/\b(next|what should|what now|todo|to do|step)\b/.test(t)) return 'next';
  if (/\b(status|summary|summar\w*|overview|health|state)\b/.test(t)) return 'status';
  return 'fallback';
}

const action = (type, label, detail, params = {}) => ({ type, label, detail, params });

const OPEN = {
  des: action('navigate', 'Open Design', 'Auto-place preview, channel plan and undo live here.', { tab: 'des' }),
  chk: action('navigate', 'Open Checks', 'Every rule, with the devices that fail it.', { tab: 'chk' }),
  rf: action('navigate', 'Open RF', 'Scenarios, counters and the heatmap layers.', { tab: 'rf' }),
  bom: action('navigate', 'Open BOM', 'Quantities derived from the design.', { tab: 'bom' }),
  cal: action('navigate', 'Open Calibrate', 'Paste survey readings and fit the model.', { tab: 'cal' }),
  ztp: action('navigate', 'Open Rollout', 'Zero-touch flowchart, rollout waves and transfer budgets.', { tab: 'ztp' }),
  overview: action('navigate', 'Open Overview', 'The design, stage by stage.', { tab: 'overview' }),
  ref: action('navigate', 'Open Reference', 'Every setting, its default and its effect.', { tab: 'ref' }),
};

const TOOL_FOR_INTENT = { status: OPEN.overview, checks: OPEN.chk, next: OPEN.chk, autoplace: OPEN.des, bom: OPEN.bom, rf: OPEN.rf, calibrate: OPEN.cal, explain: OPEN.chk, heal: OPEN.overview };

const CHIPS = ['What is failing?', 'What is the next step?', 'Summarise the design', 'What is in the BOM?', 'Preview auto-placement'];

function helpReply() {
  return {
    intent: 'help',
    reply: `These answers come from the design itself, not a language model. Connect a model below for open questions. I can:`,
    bullets: [
      'review the design, explain a weak room, and work out a measured fix (“fix Office 101”)',
      'add an access point to a room (“add an AP in Office 101”)',
      'summarise the design and count APs, rooms, floors and SSIDs',
      'list failing and warning checks, and explain a rule',
      'preview and apply auto-placement (each step is a button)',
      'summarise the bill of materials and the current RF settings',
      'report calibration state and the honest caveat on any dBm figure',
      'check the model for structural damage and offer a safe repair',
      'show what the feedback ledger says and tune its own suggestions',
      'open the tool that fixes what you asked about, and undo the last change',
    ],
    actions: [OPEN.overview],
    suggestions: CHIPS,
  };
}

function statusReply({ model, results }) {
  const s = snapshotOf({ model, results });
  const c = s.counts, k = s.checks;
  const parts = [
    `${plural(c.aps, 'AP')} · ${plural(c.rooms, 'room')} · ${plural(c.floors, 'floor')}`,
    `${plural(c.buildings, 'building')} · ${plural(c.campuses, 'campus')} · ${plural(c.ssids, 'SSID')}`,
    c.reuseGroups ? plural(c.reuseGroups, 'reuse group') : 'no reuse groups',
  ];
  const checkLine = results.length
    ? `Checks: ${k.pass} pass · ${k.warn} warn · ${k.fail} fail.`
    : 'Checks have not run: there is nothing to test yet.';
  const actions = [];
  if (!c.aps) actions.push(OPEN.des);
  else if (k.fail || k.warn) actions.push(OPEN.chk);
  else actions.push(OPEN.bom);
  return {
    intent: 'status',
    reply: `${parts.join(' · ')}. ${checkLine}`,
    bullets: [],
    actions,
    suggestions: CHIPS,
  };
}

function checksReply({ results }) {
  if (!results.length) return { intent: 'checks', reply: 'No checks have run yet. Place access points first, then the rules have something to test.', bullets: [], actions: [OPEN.des], suggestions: CHIPS };
  const fail = byStatus(results, 'fail'), warn = byStatus(results, 'warn');
  const bullets = [];
  for (const r of fail.slice(0, 8)) bullets.push(`FAIL ${r.id}: ${r.title}`);
  for (const r of warn.slice(0, 5)) bullets.push(`WARN ${r.id}: ${r.title}`);
  if (fail.length > 8) bullets.push(`…and ${fail.length - 8} more failures.`);
  const reply = fail.length
    ? `${plural(fail.length, 'check')} failing${warn.length ? `, ${plural(warn.length, 'warning')}` : ''}. Each one names the device it applies to in Checks.`
    : warn.length
      ? `No failures. ${plural(warn.length, 'warning')} to review.`
      : 'No failing or warning checks.';
  return { intent: 'checks', reply, bullets, actions: [OPEN.chk], suggestions: ['Explain the first failure', 'What is the next step?', 'Summarise the design'] };
}

function nextReply({ model, results }) {
  const next = nextAction({ model, results });
  const actions = next.go && OPEN[next.go] ? [OPEN[next.go]] : [];
  return { intent: 'next', reply: next.text, bullets: [], actions, suggestions: CHIPS };
}

function autoplaceReply({ model }) {
  const rooms = Array.isArray(model.rooms) ? model.rooms : [];
  if (!rooms.length) return { intent: 'autoplace', reply: 'This project has no rooms yet, so there is nowhere to place an AP. Import a floor plan or start from a scenario first.', bullets: [], actions: [], suggestions: CHIPS };
  return {
    intent: 'autoplace',
    reply: 'Auto-placement runs the engine and returns a preview: dashed rings mark proposed APs and crosses mark the ones it would remove. Nothing changes until you press Apply.',
    bullets: ['Preview is a proposal, not a result. It is uncalibrated.'],
    actions: [
      action('preview-placement', 'Preview auto-placement', 'Proposes APs and shows the diff without changing the model.'),
      action('apply-placement', 'Apply the preview', 'Only works after a preview exists. The change is undoable.'),
      OPEN.des,
    ],
    suggestions: ['What is failing?', 'Summarise the design', 'Undo'],
  };
}

function bomReply({ model }) {
  const bom = buildBom(model);
  const lines = bom.sections.reduce((n, s) => n + s.rows.length, 0);
  const bullets = bom.sections.filter((s) => s.rows.length).map((s) => `${s.title}: ${plural(s.rows.length, 'line')}`);
  const warnings = bom.warnings.length ? [`${plural(bom.warnings.length, 'model')} without a profile: descriptions and sources are blank.`] : [];
  return {
    intent: 'bom',
    reply: lines ? `The bill of materials has ${plural(lines, 'line')} across ${plural(bom.sections.filter((s) => s.rows.length).length, 'section')}. Every quantity is derived from the design.` : 'The bill of materials is empty: there are no devices yet.',
    bullets: [...bullets, ...warnings],
    actions: [OPEN.bom],
    suggestions: CHIPS,
  };
}

function rfReply({ rf = {}, results }) {
  const cal = rf.calInfo;
  const settings = [];
  if (rf.band) settings.push(`band ${rf.band} GHz`);
  if (rf.width) settings.push(`${rf.width} MHz`);
  if (Number.isFinite(rf.noiseRise)) settings.push(`noise rise +${rf.noiseRise} dB`);
  if (Number.isFinite(rf.duty)) settings.push(`outside duty ${rf.duty}`);
  if (Number.isFinite(rf.wallDb)) settings.push(`wall loss ${rf.wallDb} dB`);
  const rfRules = (results ?? []).filter((r) => /^(rf|coverage|sinr|snr|edge|cells?|load)/i.test(r.id));
  const bullets = rfRules.slice(0, 5).map((r) => `${r.status.toUpperCase()} ${r.id}: ${r.title}`);
  return {
    intent: 'rf',
    reply: settings.length ? `Current RF what-if: ${settings.join(' · ')}.` : 'The RF tab holds the what-if settings and the heatmap layers.',
    bullets: [...bullets, cal?.calibrated ? 'Predictions are calibrated to this project’s survey readings; still an estimate outside the surveyed area.' : 'Predictions are uncalibrated: estimates until fitted to survey readings.'],
    actions: [OPEN.rf],
    suggestions: ['What is the next step?', 'Summarise the design', 'What does uncalibrated mean?'],
  };
}

function calibrateReply({ rf = {} }) {
  const cal = rf.calInfo;
  if (!cal?.calibrated) {
    return {
      intent: 'calibrate',
      reply: 'This project is uncalibrated. Every dBm figure is a model estimate until survey readings are fitted in the Calibrate tab.',
      bullets: ['A calibration needs enough readings per band, and it is only valid for the instrument that took them.'],
      actions: [OPEN.cal],
      suggestions: ['What does uncalibrated mean?', 'What is the next step?'],
    };
  }
  const inst = cal.instrument ?? 'unknown';
  return {
    intent: 'calibrate',
    reply: `Calibrated to ${Number.isFinite(cal.points) ? plural(cal.points, 'reading') : 'survey readings'}${cal.bands ? ` on ${cal.bands}` : ''}.`,
    bullets: [
      inst === 'unknown' ? 'The measuring instrument is not recorded, so this fit is only valid for the readings it was given.' : `Instrument: ${inst}.`,
      'The fit is an estimate outside the surveyed area, and the per-band offset already absorbs that instrument’s RSSI mapping.',
    ],
    actions: [OPEN.cal],
    suggestions: ['What is failing?', 'Summarise the design'],
  };
}

function reportReply() {
  return {
    intent: 'report',
    reply: 'The design report is one printable HTML file: checks, bill of materials, RF scenarios and the assumptions behind them. It is generated locally.',
    bullets: ['Nothing is uploaded. The file is written by this browser.'],
    actions: [action('export-report', 'Export the design report', 'Downloads the same file as the Overview button.'), OPEN.overview],
    suggestions: CHIPS,
  };
}

function undoReply({ undoDepth = 0 } = {}) {
  if (!undoDepth) return { intent: 'undo', reply: 'There is nothing to undo in this session. The undo stack holds the last 20 applied changes.', bullets: [], actions: [], suggestions: CHIPS };
  return {
    intent: 'undo',
    reply: `The last change can be undone. ${plural(undoDepth, 'change')} on the undo stack.`,
    bullets: [],
    actions: [action('undo', 'Undo the last change', 'Reverts the most recent applied auto-placement or channel plan.')],
    suggestions: CHIPS,
  };
}

function privacyReply() {
  return {
    intent: 'privacy',
    reply: 'The planner’s own answers are worked out in this browser and send nothing. A question goes to a language model only if you connect one.',
    bullets: [
      'A connected model receives your question and a summary of the design: device ids, room names, check results and coverage figures. “See what is sent” shows the exact text. Floor plan images are never sent.',
      'If the model is not on this computer, the first question in a session waits for you to confirm.',
      'The API key lasts for this browser session. It is not written to the project or the report.',
      'Feedback is stored in this browser. It leaves it only when you press Export, turn on the copy to the server or press Sync now.',
    ],
    actions: [],
    suggestions: CHIPS,
  };
}

function feedbackReply() {
  return {
    intent: 'feedback',
    reply: 'Use the thumbs under any answer for a quick verdict, or write a note in the feedback box. It is stored in this browser and changes how suggestions are ranked.',
    bullets: [
      'A note exported from this panel is the only thing a maintainer receives; nothing is sent automatically.',
      'Two clear negatives on the same intent make me add a direct tool link to that answer.',
    ],
    actions: [],
    suggestions: CHIPS,
  };
}

function healReply({ model, rf, projects = [] }) {
  const d = diagnose({ model, rf, projects });
  if (d.healthy) {
    return {
      intent: 'heal',
      reply: 'No structural problems found. Every device id is unique, every link points at a device that exists, and every room has a usable box.',
      bullets: ['Design rule failures are not integrity problems; they are decisions to review in Checks.'],
      actions: [OPEN.chk],
      suggestions: CHIPS,
    };
  }
  const bullets = d.findings.map((f) => `${f.severity === 'error' ? 'ERROR' : 'WARN'} ${f.title} — ${f.detail}`);
  const actions = d.findings.filter((f) => repairFor(f.id)).map((f) => {
    const r = repairFor(f.id);
    return action('repair-model', r.label, f.title, { fix: r.fix });
  });
  if (d.findings.some((f) => f.id === 'calibration-unbounded')) {
    actions.push(action('withdraw-calibration', 'Withdraw the calibrated claim', 'Keeps the fit parameters but stops calling the project calibrated until an instrument is recorded.'));
  }
  actions.push(OPEN.overview);
  return {
    intent: 'heal',
    reply: `${plural(d.errors, 'error')} and ${plural(d.warnings, 'warning')} found. Safe repairs below change only the broken record; unsaved changes stay undoable.`,
    bullets,
    actions,
    suggestions: ['What is failing?', 'Summarise the design', 'What have you learned?'],
  };
}

function learnReply({ feedback = [], policy }) {
  const s = summariseFeedback(feedback);
  if (!s.total) {
    return {
      intent: 'learn',
      reply: 'The feedback ledger is empty. Use the thumbs under an answer and I will start ranking suggestions by what you actually apply.',
      bullets: ['The ledger stays in this browser, up to 200 entries, unless you turn on the copy to the server or press Sync now.'],
      actions: [],
      suggestions: CHIPS,
    };
  }
  const hints = Object.entries(s.byIntent).filter(([, v]) => v.wrong + v.bug >= 2 && v.helpful === 0).map(([i]) => i);
  return {
    intent: 'learn',
    reply: `${plural(s.total, 'verdict')} recorded: ${s.byVerdict.helpful} helpful, ${s.byVerdict.wrong} wrong, ${s.byVerdict.bug} bug.`,
    bullets: [
      ...s.problems.slice(0, 5).map((p) => `${p.intent}: ${p.wrong} wrong, ${p.bug} bug, ${p.helpful} helpful`),
      hints.length ? `Direct tool links are now added for: ${hints.join(', ')}.` : 'No intent has crossed the hint threshold yet.',
      policy?.updated ? `Policy last tuned ${new Date(policy.updated).toLocaleString()}.` : 'Policy has not been tuned yet.',
    ],
    actions: [],
    suggestions: CHIPS,
  };
}

function explainReply({ text, model, results }) {
  const t = String(text).toLowerCase();
  // A rule id or a distinctive word from a rule title is the most useful thing to explain.
  const hit = (results ?? []).find((r) => t.includes(String(r.id).toLowerCase()))
    ?? (results ?? []).find((r) => String(r.title).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4).some((w) => t.includes(w)));
  if (hit) {
    return {
      intent: 'explain',
      reply: `${hit.status.toUpperCase()} ${hit.id}: ${hit.title}`,
      bullets: [hit.detail, hit.offenders?.length ? `Applies to ${plural(hit.offenders.length, hit.offenders.every((o) => o.startsWith('room:')) ? 'room' : 'device')}.` : ''].filter(Boolean),
      actions: [OPEN.chk],
      suggestions: ['What is failing?', 'What is the next step?'],
    };
  }
  if (/\b(uncalibrated|calibrat)\b/.test(t)) return { ...calibrateReply({ rf: {} }), intent: 'explain' };
  if (/\b(coverage|signal|dbm|rf)\b/.test(t)) return { ...rfReply({ rf: {}, results }), intent: 'explain' };
  if (/\b(bom|bill of materials)\b/.test(t)) return { ...bomReply({ model }), intent: 'explain' };
  return {
    intent: 'explain',
    reply: 'I can explain a rule by its id or title (for example “why does ap-count fail?”), any setting in Reference (for example “what does noiseRise do?”), or what uncalibrated, coverage and the bill of materials mean.',
    bullets: results?.length ? [`Failing now: ${byStatus(results, 'fail').map((r) => r.id).join(', ') || 'none'}.`] : [],
    actions: [OPEN.chk, OPEN.ref],
    suggestions: [...CHIPS, 'What does noiseRise do?'],
  };
}

const KIND_WORD = { 'what-if': 'a view-time what-if, not a saved design change', design: 'a saved design decision', model: 'a physical-model assumption', process: 'a process rule, not a radio setting' };

function knobReply(k) {
  return {
    intent: 'knob',
    reply: `${k.label} (${k.id}) is ${KIND_WORD[k.kind] ?? k.kind}. Default ${k.default}; range ${k.range}.`,
    bullets: [`Effect: ${k.effect}`, k.watch ? `Watch: ${k.watch}` : '', `Source: ${k.source}`, `Where: ${k.control}`].filter(Boolean),
    actions: [OPEN[k.tab] ?? OPEN.ref, OPEN.ref].filter((a, i, arr) => arr.findIndex((b) => b.params?.tab === a.params?.tab) === i),
    suggestions: ['What is failing?', 'What is the next step?', 'What does uncalibrated mean?'],
  };
}

function fallbackReply() {
  return {
    intent: 'fallback',
    reply: 'I did not match that to an action. I answer from this project’s own rules and do not guess.',
    bullets: ['Try “review this design”, “where is coverage weakest”, “fix” and a room name, “next step”, “BOM”, or a check id. For open questions, connect a model below.'],
    actions: [OPEN.overview],
    suggestions: CHIPS,
  };
}

// runAgent is the whole offline brain. It returns data, never side effects.
export function runAgent({ text = '', model = {}, results = [], rf = {}, bomEdits = [], undoDepth = 0, feedback = [], policy = null, projects = [] } = {}) {
  const state = { model, results, rf, bomEdits };
  const asksAbout = /(what|how|does|mean|affect|impact|change|explain|why)/i.test(text);
  const knob = asksAbout ? findKnob(text) : null;
  const intent = knob ? 'knob' : intentOf(text);
  let out;
  if (knob) out = knobReply(knob);
  else switch (intent) {
    case 'help': out = helpReply(); break;
    case 'status': out = statusReply(state); break;
    case 'checks': out = checksReply(state); break;
    case 'next': out = nextReply(state); break;
    case 'autoplace': out = autoplaceReply(state); break;
    case 'bom': out = bomReply(state); break;
    case 'rf': out = rfReply(state); break;
    case 'calibrate': out = calibrateReply(state); break;
    case 'report': out = reportReply(state); break;
    case 'undo': out = undoReply({ undoDepth }); break;
    case 'privacy': out = privacyReply(); break;
    case 'feedback': out = feedbackReply(); break;
    case 'heal': out = healReply({ model, rf, projects }); break;
    case 'learn': out = learnReply({ feedback, policy }); break;
    case 'explain': out = explainReply({ text, ...state }); break;
    default: out = fallbackReply();
  }
  // Local evolution: after repeated negative feedback on an intent, add the raw tool link and say
  // so. This is a stored policy preference, not a trained model, and the wording says that.
  if (policyHint(policy, intent) && TOOL_FOR_INTENT[intent] && !out.actions.some((a) => a.type === 'navigate' && a.params?.tab === TOOL_FOR_INTENT[intent].params.tab)) {
    out = {
      ...out,
      bullets: [...(out.bullets ?? []), 'You marked this kind of answer wrong before, so here is the tool to check it directly.'],
      actions: [...(out.actions ?? []), TOOL_FOR_INTENT[intent]],
    };
  }
  return {
    ...out,
    intent,
    snapshot: snapshotOf(state),
    offline: true,
  };
}
