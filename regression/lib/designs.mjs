// What a template's design comes out as: rooms, equipment, coverage per floor, channels, checks and bill of materials.
// Numbers only, no screen text, so a change of wording never shows up here.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SCENARIOS, createProject } from '../../explorer/src/projects.js';
import { floorsOf, heatmap } from '../../explorer/src/heatmap.js';
import { runRules } from '../../explorer/src/rules.js';
import { buildBom } from '../../explorer/src/bom.js';
import { rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';
import { pinned, round } from './pin.mjs';

const tally = (list) => Object.fromEntries([...list.reduce((m, k) => m.set(String(k), (m.get(String(k)) ?? 0) + 1), new Map())].sort(([a], [b]) => (a < b ? -1 : 1)));
export const FLOORS = 2; // tall templates repeat floors, and two already hold a closet, an uplink and the path through a floor

export function designResults(model) {
  const aps = model.devices.filter((d) => d.type === 'ap'), rf = rfReport(model, DEFAULT_RF);
  return {
    rooms: model.rooms.length, walls: model.walls?.length ?? 0, devices: tally(model.devices.map((d) => d.type)), links: tally(model.links.map((l) => l.kind)),
    coverage: floorsOf(model).map((f) => ({
      campus: f.campus, building: f.building, floor: f.floor,
      bands: Object.fromEntries(Object.entries(heatmap(model, DEFAULT_RF, f, { report: rf }).bands).map(([band, b]) => [band, Object.fromEntries(Object.entries(b.stats.pct).map(([k, v]) => [k, Number.isFinite(v) ? round(v) : null]))])),
    })),
    channels5: tally(rf.rows.map((r) => r.channel)), radio: { ok: rf.summary.ok, warn: rf.summary.warn, fail: rf.summary.fail, medianSinrDb: round(rf.summary.medianSinr) },
    accessPoints: Object.fromEntries(aps.map((a) => { const r = rf.rows.find((x) => x.id === a.id); return [a.id, `${a.room} @ ${round(a.pos[0])}, ${round(a.pos[2])} m, ch ${r?.channel}, edge ${Number.isFinite(r?.edgeDbm) ? round(r.edgeDbm) : null} dBm`]; })),
    checks: Object.fromEntries(runRules(model).map((r) => [r.id, r.status])),
    bom: Object.fromEntries(buildBom(model).sections.flatMap((s) => s.rows.map((r) => [r.key, `${round(r.qty)} ${r.unit}`]))),
  };
}

const modelOf = (id) => {
  if (id === 'demo') return JSON.parse(readFileSync(new URL('../../explorer/model.json', import.meta.url), 'utf8'));
  const s = SCENARIOS.find((x) => x.id === id);
  return createProject({ name: id, scenario: id, floors: Math.min(FLOORS, s.maxFloors ?? FLOORS), now: 1, id }).model;
};
export const designsStay = (ids) => { for (const id of ids) test(`${id}: the design, its coverage, checks and bill of materials are what they were`, () => pinned(`design-${id}`, designResults(modelOf(id)))); };

// The slow ones sit in different groups, because Node runs test files side by side.
export const GROUPS = {
  a: ['demo', 'school', 'office', 'warehouse', 'white-house', 'independence-hall', 'high-rise', 'apartment', 'hospital', 'hotel', 'school-grounds', 'distribution-yard'],
  e: ['big-stadium'],
  b: ['stadium', 'clinic-campus', 'hospital-campus', 'iolani-palace'],
  c: ['airport', 'data-center'],
  d: ['mall', 'ballpark'],
};
