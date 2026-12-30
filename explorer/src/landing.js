// What the landing hero shows: the most recent project's real result, computed by the same engine the workspace uses.
// Pure and DOM-free (the painting lives in hero-ui.js). Every number is modelled and uncalibrated unless the project says otherwise.
import { floorsOf, heatmap, fmtPct, DEFAULT_REQ } from './heatmap.js';
import { runRules } from './rules.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';

// The project to feature: the one edited last (the bundled demo on a first visit, when it is the only one). null for an empty store.
export function pickHeroProject(store) {
  const list = store?.projects ?? []; if (!list.length) return null;
  return list.reduce((best, p) => (Date.parse(p.updatedAt) > Date.parse(best.updatedAt) || !Number.isFinite(Date.parse(best.updatedAt)) ? p : best));
}

// First floor of the first building at 5 GHz, plus the design checks. res is kept so the caller can paint it; null model gives null.
export function heroSummary(model) {
  if (!model?.rooms?.length) return null;
  const f = floorsOf(model)[0], res = heatmap(model, DEFAULT_RF, f, { bands: ['5'] }), B = res.bands['5'], rules = runRules(model).filter((r) => r.status !== 'info');
  return {
    res, floor: f, floorLabel: f.label, req: DEFAULT_REQ.primary, pctPrimary: B.stats.pct.primary, band: '5',
    rulesPass: rules.filter((r) => r.status === 'pass').length, rulesTotal: rules.length,
    aps: model.devices.filter((d) => d.type === 'ap').length, floors: floorsOf(model).length,
  };
}

// Plain sentences for under the figure; numbers go in <b class="num"> by the caller. `calibrated` flips the word, never the figures.
export function heroCaption(s, project, { calibrated = false } = {}) {
  const what = project.demo ? 'The bundled demo, a synthetic site with reference hardware' : `${project.name}, your most recent project`;
  return {
    where: `${what}. ${s.floorLabel}, ${s.band} GHz.`,
    result: `In the model, ${fmtPct(s.pctPrimary)} of this floor meets ${s.req} dBm and ${s.rulesPass} of ${s.rulesTotal} design checks pass.`,
    stamp: calibrated ? 'MODELLED, CALIBRATED' : 'MODELLED, UNCALIBRATED',
    tail: 'The same model produces the bill of materials.',
  };
}
