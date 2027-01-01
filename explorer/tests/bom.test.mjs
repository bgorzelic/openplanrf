import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildBom, applyBomEdits, bomToCsv, bomToTsv } from '../src/bom.js';
import { cableLength, poeDraw, runRules } from '../src/rules.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = () => JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
const rows = (bom, id) => bom.sections.find((s) => s.id === id)?.rows ?? [];
const row = (bom, id, key) => rows(bom, id).find((r) => r.key === key);

// small CSV reader so the export can be round-tripped without a dependency
function parseCsv(text) {
  const out = []; let cur = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { cur.push(f); f = ''; }
    else if (c === '\n') { cur.push(f); out.push(cur); cur = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || cur.length) { cur.push(f); out.push(cur); }
  return out;
}

test('counts follow the demo model: 72 APs, 8 access switches, 2 core switches, 72 copper runs', () => {
  const m = load(), b = buildBom(m);
  assert.equal(row(b, 'access-points', 'ap:REF-AP').qty, 72);
  assert.equal(row(b, 'switches', 'switch:REF-ACCESS-24').qty, 8);
  assert.equal(row(b, 'switches', 'switch:REF-CORE-48').qty, 2);
  assert.equal(row(b, 'cabling', 'cable:runs').qty, m.links.filter((l) => l.kind === 'cable').length);
  assert.equal(row(b, 'uplinks', 'uplink:fiber').qty, m.links.filter((l) => l.kind === 'fiber').length);
});

test('cable length uses the same arithmetic as the checks: sum of runs rounded up, longest run reported', () => {
  const m = load(), b = buildBom(m);
  const lens = m.links.filter((l) => l.kind === 'cable').map((l) => cableLength(m, l));
  assert.equal(row(b, 'cabling', 'cable:metres').qty, Math.ceil(lens.reduce((a, x) => a + x, 0)));
  assert.equal(row(b, 'cabling', 'cable:longest').qty, Math.ceil(Math.max(...lens)));
  assert.match(row(b, 'cabling', 'cable:metres').description, /slack/i);
});

test('PoE rows equal an independent sum of each switch\'s powered devices, and the rule agrees', () => {
  const m = load(), b = buildBom(m), dev = Object.fromEntries(m.devices.map((d) => [d.id, d]));
  for (const s of m.devices.filter((d) => d.type === 'access-switch')) {
    const want = m.links.filter((l) => l.kind === 'cable' && l.b === s.id).reduce((x, l) => x + (dev[l.a].watts ?? 30), 0) + (s.extra_poe_ports || 0) * 30;
    assert.equal(poeDraw(m, s), want);
    const r = row(b, 'power', `poe:${s.id}`);
    assert.equal(r.qty, want);
    assert.match(r.description, new RegExp(`${s.watts_budget} W`));
  }
  assert.ok(runRules(m).find((r) => r.id === 'poe').status === 'pass');
});

test('changing the design changes the BOM: one more AP on one switch', () => {
  const m = load(), before = buildBom(m), sw = m.devices.find((d) => d.type === 'access-switch');
  const next = structuredClone(m), ap = structuredClone(next.devices.find((d) => d.type === 'ap'));
  ap.id = 'N-X-AP-99'; next.devices.push(ap); next.links.push({ a: ap.id, b: sw.id, kind: 'cable' });
  const after = buildBom(next);
  assert.equal(row(after, 'access-points', 'ap:REF-AP').qty, 73);
  assert.equal(row(after, 'cabling', 'cable:runs').qty, 73);
  assert.equal(row(after, 'power', `poe:${sw.id}`).qty, row(before, 'power', `poe:${sw.id}`).qty + (ap.watts ?? 30));
});

test('a device whose model has no spec is listed and warned about, never dropped', () => {
  const m = load(); m.devices.push({ id: 'X-AP-1', type: 'ap', model: 'ACME-UNKNOWN', pos: [0, 0, 0], floor: 1 });
  const b = buildBom(m), r = row(b, 'access-points', 'ap:ACME-UNKNOWN');
  assert.equal(r.qty, 1); assert.equal(r.description, '');
  assert.ok(b.warnings.some((w) => /ACME-UNKNOWN/.test(w)));
});

test('every row says where it came from: reference models are labelled assumptions', () => {
  const b = buildBom(load());
  for (const s of b.sections) for (const r of s.rows) assert.ok(typeof r.source === 'string' && r.source.length > 0, `${r.key} has a source`);
  const ap = row(b, 'access-points', 'ap:REF-AP');
  assert.equal(ap.assumed, true); assert.match(ap.source, /reference/i);
});

test('output is deterministic and has no undefined or NaN', () => {
  const m = load(), a = buildBom(m), b = buildBom(structuredClone(m));
  assert.deepEqual(a, b);
  const text = JSON.stringify(a);
  assert.ok(!/undefined|NaN/.test(text));
  assert.deepEqual(a.sections.map((s) => s.id), ['access-points', 'switches', 'uplinks', 'cabling', 'power', 'other']);
});

test('totals: devices by type, cable metres, PoE draw and budget', () => {
  const m = load(), b = buildBom(m);
  assert.equal(b.totals.devices.ap, 72);
  assert.equal(b.totals.devices['access-switch'], 8);
  assert.equal(b.totals.cableMetres, row(b, 'cabling', 'cable:metres').qty);
  assert.equal(b.totals.poeBudgetW, m.devices.filter((d) => d.type === 'access-switch').reduce((x, s) => x + s.watts_budget, 0));
});

test('edits are overrides: quantity, note and hide apply, the design and the derived value stay intact', () => {
  const m = load(), snap = JSON.stringify(m), b = buildBom(m);
  const e = applyBomEdits(b, [{ key: 'ap:REF-AP', qty: 80, note: 'includes 8 spares' }, { key: 'cable:longest', hidden: true }, { key: 'gone:row', qty: 1 }]);
  const ap = row(e, 'access-points', 'ap:REF-AP');
  assert.equal(ap.qty, 80); assert.equal(ap.derivedQty, 72); assert.equal(ap.edited, true); assert.equal(ap.note, 'includes 8 spares');
  assert.equal(row(e, 'cabling', 'cable:longest'), undefined);
  assert.deepEqual(e.orphanEdits.map((x) => x.key), ['gone:row']);
  assert.equal(JSON.stringify(m), snap);
  assert.equal(row(b, 'access-points', 'ap:REF-AP').qty, 72, 'the derived BOM is not mutated');
  assert.deepEqual(applyBomEdits(b, []).sections, b.sections, 'no edits changes nothing');
});

test('CSV round-trips, escapes user text, marks edited rows and carries the design fingerprint', () => {
  const m = load(), b = applyBomEdits(buildBom(m), [{ key: 'ap:REF-AP', qty: 70, note: 'spares, "7" of them' }]);
  const csv = bomToCsv(b, { fingerprint: 'abc123', date: '2026-11-04' }), parsed = parseCsv(csv);
  assert.deepEqual(parsed[0], ['Section', 'Item', 'Quantity', 'Unit', 'Description', 'Source', 'Assumption', 'Edited', 'Note']);
  const total = b.sections.reduce((n, s) => n + s.rows.length, 0);
  const data = parsed.slice(1).filter((r) => r[0] && !r[0].startsWith('#'));
  assert.equal(data.length, total);
  const ap = data.find((r) => r[1] === 'REF-AP');
  assert.equal(ap[2], '70'); assert.equal(ap[7], 'yes'); assert.equal(ap[8], 'spares, "7" of them');
  assert.match(csv, /# Design fingerprint: abc123/); assert.match(csv, /# Generated: 2026-11-04/);
  assert.ok(!/undefined|NaN/.test(csv));
});

test('copy text is tab separated with the same rows', () => {
  const b = buildBom(load()), tsv = bomToTsv(b), lines = tsv.replace(/\n$/, '').split('\n'); // not trim(): trailing empty cells are columns
  assert.equal(lines[0].split('\t')[0], 'Section');
  assert.equal(lines.length - 1, b.sections.reduce((n, s) => n + s.rows.length, 0));
  assert.ok(lines.every((l) => l.split('\t').length === lines[0].split('\t').length));
});

test('fractions of a watt are printed to 0.1 W, and the longest run is the same whole metres in the parts list and the check', async () => {
  const { createProject } = await import('../src/projects.js'), { addWired } = await import('../src/wired.js'), { runRules } = await import('../src/rules.js');
  let m = createProject({ name: 'o', scenario: 'office', floors: 1, now: 1, id: 'o' }).model; const r = m.rooms[0];
  for (let i = 0; i < 7; i++) m = addWired(m, { type: 'camera', campus: 'N', building: 'A', floor: 1, x: r.box[0] + 1 + i * 0.3, z: r.box[2] + 1 }).model;
  const bom = buildBom(m); for (const row of bom.sections.find((s) => s.id === 'power').rows) assert.match(String(row.qty), /^\d+(\.\d)?$/);
  const yard = createProject({ name: 'y', scenario: 'distribution-yard', floors: 1, now: 1, id: 'y' }).model, longest = buildBom(yard).sections.flatMap((s) => s.rows).find((x) => x.key === 'cable:longest').qty;
  assert.equal(runRules(yard).find((x) => x.id === 'cable').detail, `longest run: ${longest} m`);
});

test('the onboarding list and the channel plan quote names and never hold a live formula', async () => {
  const { createProject } = await import('../src/projects.js'), { onboardingCsv } = await import('../src/bom.js'), { planCsv, channelPlan } = await import('../src/autoplace.js');
  const m = createProject({ name: 'o', scenario: 'office', floors: 1, now: 1, id: 'o' }).model, aps = m.devices.filter((d) => d.type === 'ap');
  const names = ['Lab, north', 'The "big" room', '=HYPERLINK("http://x.invalid","open")', '@SUM(A1)'], cells = ['"Lab, north"', '"The ""big"" room"', '"\'=HYPERLINK(""http://x.invalid"",""open"")"', "'@SUM(A1)"];
  names.forEach((n, i) => { const old = aps[i].room; for (const r of m.rooms) if (r.name === old) r.name = n; for (const d of m.devices) if (d.room === old) d.room = n; });
  const plan = planCsv(m, channelPlan(m)), list = onboardingCsv(m); assert.equal(list.split('\n')[0], 'label,model,serial,network,building,floor,room,closet,port');
  for (const c of cells) { assert.ok(list.includes(`,${c},`), `onboarding ${c}`); assert.ok(plan.includes(`,${c},`), `channel plan ${c}`); }
  assert.equal(list.split('\n').length, 1 + m.devices.filter((d) => d.serial).length);
});
