import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCableSheet, cableSheetHtml } from '../src/cable-sheet.js';
import { buildBom } from '../src/bom.js';
import { bomPaneHtml } from '../src/bom-ui.js';
import { cableLength, runRules, LIMITS } from '../src/rules.js';
import { addStandby } from '../src/wired.js';
import { SCENARIOS, SAMPLES, createProject } from '../src/projects.js';

const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const load = () => structuredClone(demo);
const make = (scenario, floors) => createProject({ name: scenario, scenario, floors, now: 1, id: scenario }).model;
// Every site the app can start from: each template, each bundled sample and the demo campus.
const sites = Object.fromEntries(SCENARIOS.map((s) => [s.id, make(s.id, Math.min(2, s.maxFloors ?? 2))]));
for (const [id, , scenario] of SAMPLES) sites[id] = make(scenario, 1); // one floor, as updateSamples builds them
sites.demo = demo;
const bomRow = (bom, key) => bom.sections.flatMap((s) => s.rows).find((r) => r.key === key);
const OPTS = { projectName: 'North campus', date: '2026-12-23', fingerprint: 'v2-abc123' };

test('the run count and total metres equal the bill of materials on every sample site', () => {
  assert.ok(Object.keys(sites).length > SAMPLES.length + 1);
  let withCopper = 0;
  for (const [id, m] of Object.entries(sites)) {
    assert.ok(m?.devices && m?.links, `${id}: has a model`);
    const sheet = buildCableSheet(m), bom = buildBom(m), copper = m.links.filter((l) => l.kind === 'cable').length;
    assert.equal(sheet.totals.runs, copper, `${id}: runs`);
    assert.equal(sheet.runs.length, copper, `${id}: rows`);
    assert.equal(sheet.totals.runs, bomRow(bom, 'cable:runs')?.qty ?? 0, `${id}: runs against the BOM`);
    assert.equal(sheet.totals.metres, bom.totals.cableMetres, `${id}: metres`);
    assert.equal(sheet.fibre.length, bomRow(bom, 'uplink:fiber')?.qty ?? 0, `${id}: fibre`);
    if (copper) withCopper++;
  }
  assert.equal(withCopper, Object.keys(sites).length - 1, 'every site but the blank one has copper');
});

test('each run carries its label, device, room, floor, switch, port and the length the checks use', () => {
  const m = load(), sheet = buildCableSheet(m), ap = m.devices.find((d) => d.id === 'N-A1-AP-01');
  const r = sheet.runs.find((x) => x.device === ap.id);
  assert.deepEqual({ ...r, lengthM: undefined }, { label: ap.id, device: ap.id, room: ap.room, floor: ap.floor, switch: ap.closet, port: ap.port, lengthM: undefined, standby: false, overLimit: false, note: '' });
  assert.equal(r.lengthM, cableLength(m, m.links.find((l) => l.a === ap.id && l.kind === 'cable')));
  assert.equal(new Set(sheet.runs.map((x) => x.label)).size, sheet.runs.length, 'labels are unique');
  assert.deepEqual(buildCableSheet(structuredClone(m)), sheet, 'deterministic');
});

test('runs are grouped by switch and sorted by port, with unassigned ports last', () => {
  const m = load(), sw = 'N-A1-SW-01';
  m.devices.find((d) => d.id === 'N-A1-AP-01').port = 10; // numeric order, not text order: 2 comes before 10
  delete m.devices.find((d) => d.id === 'N-A1-AP-03').port;
  const sheet = buildCableSheet(m), ids = sheet.groups.map((g) => g.switch);
  assert.deepEqual(ids, [...ids].sort());
  for (const g of sheet.groups) assert.ok(g.runs.every((r) => r.switch === g.switch));
  const ports = sheet.groups.find((g) => g.switch === sw).runs.map((r) => r.port);
  assert.deepEqual(ports, [2, 4, 5, 6, 7, 8, 9, 10, null]);
});

test('a port the design does not record is shown as not assigned, never made up', () => {
  const m = load(), ap = m.devices.find((d) => d.id === 'N-A1-AP-02'); delete ap.port;
  const moved = m.devices.find((d) => d.id === 'N-A1-AP-04'); moved.closet = 'N-A2-SW-01'; // its port belongs to another switch than its cable
  const sheet = buildCableSheet(m);
  assert.equal(sheet.runs.find((r) => r.device === ap.id).port, null);
  assert.equal(sheet.runs.find((r) => r.device === moved.id).port, null);
  const loose = m.devices.find((d) => d.id === 'N-A1-AP-06'); delete loose.closet; // no closet named: the port is the one on the end of its cable
  assert.equal(buildCableSheet(m).runs.find((r) => r.device === loose.id).port, loose.port);
  const html = cableSheetHtml(m, OPTS), cell = (id) => html.match(new RegExp(`<tr[^>]*><td>${id}</td>.*?</tr>`))[0];
  assert.match(cell(ap.id), /<td>Not assigned<\/td>/);
  assert.doesNotMatch(cell('N-A1-AP-03'), /Not assigned/);
});

test('an over-length run is noted, and it is the run the cable check fails', () => {
  const m = load(), ap = m.devices.find((d) => d.id === 'N-A1-AP-05'); ap.pos = [ap.pos[0] + 200, ap.pos[1], ap.pos[2]];
  const sheet = buildCableSheet(m), over = sheet.runs.filter((r) => r.overLimit);
  assert.deepEqual(over.map((r) => r.device), [ap.id]);
  assert.ok(over[0].lengthM > LIMITS.cableMax);
  assert.equal(over[0].note, `This run is over the ${LIMITS.cableMax} m design limit.`);
  assert.deepEqual(runRules(m).find((r) => r.id === 'cable').offenders, [ap.id]);
  assert.ok(sheet.runs.filter((r) => !r.overLimit).every((r) => r.note === ''));
  assert.match(cableSheetHtml(m, OPTS), new RegExp(`<tr class="over"><td>${ap.id}</td>.*?over the ${LIMITS.cableMax} m design limit\\.`));
});

test('a standby link is its own run on the standby switch, marked and with no port', () => {
  const base = load(), ap = base.devices.find((d) => d.id === 'N-A1-AP-01'), other = base.devices.find((d) => d.type === 'access-switch' && d.id !== ap.closet);
  const m = addStandby(base, ap.id, other.id), sheet = buildCableSheet(m), mine = sheet.runs.filter((r) => r.device === ap.id);
  assert.equal(mine.length, 2);
  const sb = mine.find((r) => r.standby), main = mine.find((r) => !r.standby);
  assert.equal(sb.switch, other.id); assert.equal(sb.port, null); assert.notEqual(sb.label, main.label);
  assert.match(sb.note, /This is a standby uplink\./);
  assert.equal(main.port, ap.port);
  assert.ok(sheet.groups.find((g) => g.switch === other.id).runs.includes(sb));
  assert.equal(sheet.totals.runs, buildBom(m).sections.flatMap((s) => s.rows).find((r) => r.key === 'cable:runs').qty);
  assert.equal(sheet.totals.metres, buildBom(m).totals.cableMetres);
});

test('fibre uplinks are listed apart from the copper runs', () => {
  const m = load(), sheet = buildCableSheet(m), fibre = m.links.filter((l) => l.kind === 'fiber');
  assert.equal(sheet.fibre.length, fibre.length); assert.ok(fibre.length > 0);
  assert.ok(sheet.runs.every((r) => !fibre.some((l) => l.a === r.device && l.b === r.switch)));
  const html = cableSheetHtml(m, OPTS);
  assert.ok(html.indexOf('<h2>Fibre uplinks</h2>') > html.lastIndexOf('<h2>Switch '));
});

test('the page is light only and carries the project name, the date, the fingerprint and empty columns to fill in', () => {
  const m = load(), html = cableSheetHtml(m, OPTS), sheet = buildCableSheet(m);
  assert.match(html, /Project: North campus/); assert.match(html, /Date: 2026-12-23/); assert.match(html, /v2-abc123/);
  assert.match(html, /color-scheme:light/); assert.doesNotMatch(html, /prefers-color-scheme/);
  assert.match(html, /<th scope="col">Tested<\/th><th scope="col">Initials<\/th>/);
  assert.equal(html.match(/<td class="blank"><\/td><td class="blank"><\/td><\/tr>/g).length, sheet.runs.length + sheet.fibre.length);
  assert.match(html, new RegExp(`The design has ${sheet.totals.runs} copper runs, ${sheet.totals.metres} m of Cat6A in all\\.`));
  assert.match(html, /slack per run, which is an assumption/);
  assert.ok(!/undefined|NaN|null/.test(html));
  assert.equal(cableSheetHtml(m, OPTS), html, 'the same input gives the same page');
});

test('a design with no copper still gives a page', () => {
  const m = load(); m.links = m.links.filter((l) => l.kind !== 'cable');
  assert.deepEqual(buildCableSheet(m).totals, { runs: 0, metres: 0 });
  assert.match(cableSheetHtml(m, OPTS), /The design has no copper runs\./);
});

test('everything taken from the project is escaped before it reaches the page', () => {
  const m = load(), bad = '<img src=x onerror=alert(1)>', ap = m.devices.find((d) => d.id === 'N-A1-AP-01');
  ap.room = `Lab ${bad} & "store"`; ap.port = '<b>7</b>'; ap.floor = '<i>1</i>';
  const evil = '<script>x</script>', swap = (id) => (id === 'N-A1-AP-02' ? `AP${evil}` : id === 'N-A1-SW-01' ? `SW${evil}` : id);
  for (const d of m.devices) { d.id = swap(d.id); if (d.closet) d.closet = swap(d.closet); }
  for (const l of m.links) { l.a = swap(l.a); l.b = swap(l.b); }
  const html = cableSheetHtml(m, { projectName: `Site ${bad}`, date: '<u>today</u>', fingerprint: '"><script>y</script>' });
  for (const raw of ['<img', '<script>', '<b>7', '<i>1', '<u>today']) assert.ok(!html.includes(raw), raw);
  assert.match(html, /Lab &lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;store&quot;/);
  assert.match(html, /<title>Cabling sheet · Site &lt;img/);
  assert.match(html, /<h2>Switch SW&lt;script&gt;x&lt;\/script&gt;<\/h2>/);
  assert.match(html, /&lt;b&gt;7&lt;\/b&gt;/);
});

test('the button sits beside the bill of materials actions', () => {
  assert.match(bomPaneHtml(demo, []), /data-bom-act="csv">Download CSV<\/button><button[^>]*data-bom-act="sheet"[^>]*>Cabling sheet<\/button>/);
});
