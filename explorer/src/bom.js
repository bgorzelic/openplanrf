// Live bill of materials. Pure functions, no DOM: the same code runs in the browser and in node tests.
// Every quantity is derived from the design model (devices and links), never typed in separately, so changing the design changes the BOM.
// Cable length and PoE draw come from rules.js, the same code the design checks use, so the BOM and the checks cannot disagree.
// Edits (quantity, note, hide) are overrides applied on top of the derived BOM; they never touch the design.
import { cableLength, poeDraw, w1, LIMITS } from './rules.js';
import { SPECS } from './hardware.js';
import { WIRED_TYPES, WIRED_LABEL } from './wired.js';

const AP_TYPES = new Set(['ap']);
const SWITCH_TYPES = new Set(['access-switch', 'core-switch']);
const SERVICE_TYPES = { isp: 'Internet circuit (a service, no hardware)', cloud: 'Cloud dashboard (a service, no hardware)' };
const SECTIONS = [['access-points', 'Access points'], ['switches', 'Switches'], ['uplinks', 'Uplinks'], ['cabling', 'Cabling'], ['power', 'Power (PoE)'], ['other', 'Other devices']];
const REF_SOURCE = 'Reference profile: typical values, an assumption';

// A spec is a description string or { description, source, assumed }. A model with no spec is still listed, with no description.
function specOf(specs, model) {
  const s = specs[model];
  if (s == null) return { description: '', source: 'No profile loaded for this model', assumed: false, known: false };
  const o = typeof s === 'string' ? { description: s } : s;
  const description = o.description ?? '';
  const assumed = o.assumed ?? /^Reference|an assumption/i.test(description);
  return { description, source: o.source ?? (assumed ? REF_SOURCE : 'No source recorded'), assumed, known: true };
}

const groupBy = (items, keyOf) => { const g = new Map(); for (const x of items) { const k = keyOf(x); (g.get(k) ?? g.set(k, []).get(k)).push(x); } return [...g.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); };

export function buildBom(model, specs = SPECS) {
  const warnings = [], unknown = new Set();
  const spec = (m) => { const s = specOf(specs, m); if (!s.known && !unknown.has(m)) { unknown.add(m); warnings.push(`Model "${m}" has no profile: its description and source are blank.`); } return s; };
  const devices = model.devices, links = model.links;
  const byType = (set) => devices.filter((d) => set.has(d.type));
  const sections = Object.fromEntries(SECTIONS.map(([id, title]) => [id, { id, title, rows: [] }]));

  for (const [m, ds] of groupBy(byType(AP_TYPES), (d) => d.model)) {
    const s = spec(m);
    sections['access-points'].rows.push({ key: `ap:${m}`, title: m, qty: ds.length, unit: 'each', description: s.description, source: s.source, assumed: s.assumed });
  }

  for (const [m, ds] of groupBy(byType(SWITCH_TYPES), (d) => d.model)) {
    const s = spec(m), same = (f) => ds.every((d) => d[f] === ds[0][f]);
    const per = ds[0].type === 'access-switch' && ds[0].watts_budget != null && same('ports') && same('watts_budget') ? ` In this design: ${ds[0].ports} ports and a ${ds[0].watts_budget} W PoE budget per unit.` : '';
    sections.switches.rows.push({ key: `switch:${m}`, title: m, qty: ds.length, unit: 'each', description: (s.description + per).trim(), source: s.source, assumed: s.assumed });
  }

  const fiber = links.filter((l) => l.kind === 'fiber').length;
  if (fiber) sections.uplinks.rows.push({ key: 'uplink:fiber', title: 'Fibre uplinks (access switch to core)', qty: fiber, unit: 'link', description: 'Link type and optics are not specified by the reference profiles; confirm before ordering.', source: 'Derived from the design links; optics not specified', assumed: true });

  const copper = links.filter((l) => l.kind === 'cable'), lens = copper.map((l) => cableLength(model, l));
  let cableMetres = 0;
  if (copper.length) {
    cableMetres = Math.ceil(lens.reduce((a, x) => a + x, 0));
    const src = 'Derived from the design links and device positions';
    sections.cabling.rows.push(
      { key: 'cable:runs', title: 'Copper runs (device to access switch)', qty: copper.length, unit: 'run', description: `One run per powered device uplink${copper.some((l) => l.role === 'standby') ? `, ${copper.filter((l) => l.role === 'standby').length} of them standby (dual uplink, no PoE in normal operation)` : ''}.`, source: src, assumed: false },
      { key: 'cable:metres', title: 'Copper cable, total length', qty: cableMetres, unit: 'm', description: `Cat6A. Horizontal plus vertical distance per run, plus ${LIMITS.cableSlack} m slack per run (an assumption).`, source: src, assumed: true },
      { key: 'cable:longest', title: 'Longest copper run', qty: Math.ceil(Math.max(...lens)), unit: 'm', description: `Design limit ${LIMITS.cableMax} m.`, source: src, assumed: false },
    );
  }

  let poeDrawW = 0, poeBudgetW = 0;
  for (const s of devices.filter((d) => d.type === 'access-switch' && d.watts_budget != null).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const w = poeDraw(model, s), n = links.filter((l) => l.kind === 'cable' && l.role !== 'standby' && l.b === s.id).length;
    poeDrawW += w; poeBudgetW += s.watts_budget;
    sections.power.rows.push({ key: `poe:${s.id}`, title: s.id, qty: w1(w), unit: 'W', description: `of ${s.watts_budget} W PoE budget (${Math.round((w / s.watts_budget) * 100)}%), ${n} powered devices at worst-case draw.`, source: 'Derived from the design links and device power', assumed: false });
  }

  const other = devices.filter((d) => !AP_TYPES.has(d.type) && !SWITCH_TYPES.has(d.type));
  for (const [k, ds] of groupBy(other, (d) => `${d.type}:${d.model}`)) {
    const [type] = k.split(':'), m = ds[0].model;
    const svc = SERVICE_TYPES[type];
    const s = svc ? { description: svc, source: 'Design entry, not hardware', assumed: false } : spec(m);
    // Cameras, NVRs and sensors: say what they are and the PoE draw the design budgets for each (from the device, not the catalogue).
    const wired = WIRED_TYPES.has(type), same = ds.every((d) => d.watts === ds[0].watts);
    const draw = !wired ? '' : same && ds[0].watts != null ? ` In this design: ${ds[0].watts} W PoE draw each.` : ' Draw differs per device; see the Power section.';
    sections.other.rows.push({ key: `other:${k}`, title: wired ? `${WIRED_LABEL[type]}: ${m}` : m, qty: ds.length, unit: 'each', description: (s.description + draw).trim(), source: s.source, assumed: s.assumed });
  }

  const count = {};
  for (const d of devices) count[d.type] = (count[d.type] ?? 0) + 1;
  return { sections: SECTIONS.map(([id]) => sections[id]), totals: { devices: count, cableMetres, poeDrawW, poeBudgetW }, warnings };
}

// edits: [{ key, qty?, note?, hidden? }] keyed by the stable row key. Edits whose key is no longer in the design are reported, not lost.
export function applyBomEdits(bom, edits = []) {
  const by = new Map(edits.map((e) => [e.key, e])), seen = new Set();
  const sections = bom.sections.map((s) => ({
    ...s,
    rows: s.rows.flatMap((r) => {
      const e = by.get(r.key); if (!e) return [r];
      seen.add(r.key); if (e.hidden) return [];
      const out = { ...r, edited: true };
      if (Number.isFinite(e.qty)) { out.derivedQty = r.qty; out.qty = e.qty; }
      if (e.note) out.note = e.note;
      return [out];
    }),
  }));
  return { ...bom, sections, orphanEdits: edits.filter((e) => !seen.has(e.key) && !bom.sections.some((s) => s.rows.some((r) => r.key === e.key))) };
}

const HEAD = ['Section', 'Item', 'Quantity', 'Unit', 'Description', 'Source', 'Assumption', 'Edited', 'Note'];
const flat = (bom) => bom.sections.flatMap((s) => s.rows.map((r) => [s.title, r.title, r.qty, r.unit, r.description, r.source, r.assumed ? 'yes' : '', r.edited ? 'yes' : '', r.note ?? '']));
// Spreadsheet programs run cells that start with = + - @ as formulas, so text that does is prefixed with an apostrophe.
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
export const csvCell = (v) => { const s = String(safe(v) ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function bomToCsv(bom, { fingerprint, date } = {}) {
  const lines = [HEAD, ...flat(bom)].map((r) => r.map(csvCell).join(','));
  lines.push('# Quantities are derived from the design model; edited rows are overrides.');
  if (fingerprint) lines.push(`# Design fingerprint: ${fingerprint}`);
  if (date) lines.push(`# Generated: ${date}`);
  return lines.join('\n') + '\n';
}

// The onboarding list: one row per device with a serial, for the platform it will be adopted into.
export function onboardingCsv(model) {
  const rows = model.devices.filter((d) => d.serial).map((d) => [d.id, d.model, d.serial, model.campuses[d.campus].name, d.building || '', d.floor || '', d.room || '', d.closet || '', d.port]);
  return [['label', 'model', 'serial', 'network', 'building', 'floor', 'room', 'closet', 'port'], ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}

export function bomToTsv(bom) {
  const cell = (v) => String(safe(v)).replace(/[\t\r\n]+/g, ' ');
  return [HEAD, ...flat(bom)].map((r) => r.map(cell).join('\t')).join('\n') + '\n';
}
