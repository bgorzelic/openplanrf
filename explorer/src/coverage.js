// Predicted coverage of a floor or a whole site against the primary-signal requirement: the share of area that meets it and the weakest point.
// Pure; used by the Projects cards and the plan view. Every figure is modelled and uncalibrated unless the project was fitted to readings.
import { heatmap, floorsOf, weakestFloor, DEFAULT_REQ } from './heatmap.js';
import { rfReport, idleArea, DEFAULT_RF } from '../../engine/src/rf.mjs';

// The weakest signal in each room of one floor, weakest first, without areas where nobody is expected. layer: 'primary' (the best AP) or 'secondary' (the second best).
export function weakestByRoom(res, band, layer = 'primary') {
  const V = res.bands[band][layer], lo = new Map();
  for (let c = 0; c < res.nc; c++) { const r = res.room[c]; if (r >= 0 && !idleArea(res.rooms[r]) && Number.isFinite(V[c]) && V[c] < (lo.get(r) ?? Infinity)) lo.set(r, V[c]); }
  return [...lo].map(([index, dbm]) => ({ index, name: res.rooms[index].name, dbm })).sort((a, b) => a.dbm - b.dbm);
}
// Every floor of a site at 5 GHz with the default scenario. shown: the floor meeting the requirement least, kept for painting.
// null when there is nothing to predict (no rooms, or no AP).
export function siteCoverage(model) {
  if (!model?.rooms?.length || !model.devices.some((d) => d.type === 'ap')) return null;
  const report = rfReport(model, DEFAULT_RF), floors = floorsOf(model), results = floors.map((f) => heatmap(model, DEFAULT_RF, f, { report, bands: ['5'] }));
  let cells = 0, met = 0, weakest = null;
  results.forEach((res, i) => {
    const s = res.bands['5'].stats; cells += s.cells; met += (s.cells * s.pct.primary) / 100;
    const w = weakestByRoom(res, '5')[0]; if (w && (!weakest || w.dbm < weakest.dbm)) weakest = { ...w, floor: floors[i] };
  });
  if (!cells || !weakest) return null;
  const at = weakestFloor(results, '5');
  return { band: '5', req: DEFAULT_REQ.primary, pct: (100 * met) / cells, weakest, floors: floors.length, shown: { floor: floors[at], res: results[at] } };
}
