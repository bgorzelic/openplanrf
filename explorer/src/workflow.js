// Project workflow: what each stage says, in words, from the model, the rule results and the calibration state. Pure and DOM-free.
// No scores and no readiness claims: a stage reports what is there, and the next action names the first thing still to look at.
import { buildBom } from './bom.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const count = (results, s) => results.filter((r) => r.status === s).length;
const aps = (model) => model.devices.filter((d) => d.type === 'ap');
const floorKeys = (model) => new Set(model.rooms.map((r) => `${r.campus}-${r.building}-${r.floor}`));

export const CALIBRATION_NOTE = {
  uncalibrated: 'Predictions are uncalibrated: they are estimates until fitted to survey readings (Calibrate tab). Quote dBm only with that caveat.',
  calibrated: 'Calibrated to survey readings for this project (Calibrate tab). Still an estimate outside the surveyed area.',
};

// The first thing still to look at. Zero APs means the checks have nothing to test, so placing APs comes first.
export function nextAction({ model, results = [] }) {
  if (!aps(model).length) return { go: 'des', text: 'Next: place access points, automatically or by hand.' };
  const fail = count(results, 'fail'), warn = count(results, 'warn');
  if (fail || warn) {
    const parts = [fail && plural(fail, 'failing check'), warn && plural(warn, 'warning')].filter(Boolean).join(' and ');
    return { go: 'chk', text: `Next: review ${parts} in Checks.` };
  }
  return { go: 'bom', text: 'Next: review the bill of materials, then export the report.' };
}

// Overview stages. Each has a status in words, a one-line summary and one action that opens an existing tool.
export function workflowStages({ model, results = [], calibrated = false, bomEdits = [] }) {
  const placed = aps(model).length, groups = new Set(aps(model).map((d) => d.group).filter(Boolean)).size;
  const pass = count(results, 'pass'), warn = count(results, 'warn'), fail = count(results, 'fail');
  const bomLines = buildBom(model).sections.reduce((n, s) => n + s.rows.length, 0);
  const checksStatus = !placed ? 'Not run: no APs placed' : fail ? `Failing: ${plural(fail, 'check')}` : warn ? `Warnings: ${plural(warn, 'check')}` : 'No failing or warning checks';
  const info = count(results, 'info');
  const checksSummary = placed ? `${pass} pass · ${warn} warn · ${fail} fail${info ? ` · ${info} informational` : ''}` : 'Nothing to test until APs are placed';
  return [
    { id: 'floor', label: 'Floor', status: model.rooms.length ? 'Plan loaded' : 'No rooms', summary: `${plural(floorKeys(model).size, 'floor')} · ${plural(model.rooms.length, 'room')}`, action: { label: 'Open plan', go: 'plan' } },
    { id: 'design', label: 'Design', status: placed ? 'APs placed' : 'No APs placed', summary: placed ? `${plural(placed, 'AP')} (engine first pass)${groups ? ` · ${plural(groups, 'reuse group')}` : ''}` : 'Auto-place or place APs by hand', action: { label: 'Open Design', go: 'des' } },
    { id: 'checks', label: 'Checks', status: checksStatus, summary: checksSummary, action: { label: 'Open Checks', go: 'chk' } },
    { id: 'bom', label: 'Bill of materials', status: bomLines ? 'Built from the design' : 'Empty', summary: `${plural(bomLines, 'line')}${bomEdits.length ? ` · ${plural(bomEdits.length, 'edit')}` : ''}`, action: { label: 'Open BOM', go: 'bom' } },
    { id: 'report', label: 'Report', status: 'HTML download of the current design', summary: 'Checks, BOM, RF scenarios and assumptions in one printable file', action: { label: 'Export report', go: 'report' } },
  ];
}

// The five steps in the rail, in the order the work is done. `tab` is the pane that opens; `state` only styles the words, it never replaces them.
// coverage: { pct, req } for the whole site, or null when there is nothing to predict.
export function designSteps({ model, results = [], coverage = null }) {
  const placed = aps(model).length, warn = count(results, 'warn'), fail = count(results, 'fail'), rooms = model.rooms.length;
  const lines = buildBom(model).sections.reduce((n, s) => n + s.rows.length, 0);
  return [
    { id: 'floor', tab: 'flr', label: 'Floor plan', status: rooms ? `${plural(floorKeys(model).size, 'floor')}, ${plural(rooms, 'room')}` : 'No rooms yet', state: rooms ? '' : 'todo' },
    { id: 'aps', tab: 'des', label: 'Access points', status: placed ? `${placed} placed` : 'None placed', state: placed ? '' : 'todo' },
    { id: 'coverage', tab: 'cov', label: 'Coverage', status: placed && coverage ? `${Math.floor(coverage.pct + 1e-9)}% meets \u2212${Math.abs(coverage.req)} dBm` : 'Nothing to predict', state: placed && coverage && coverage.pct < 95 ? 'warn' : '' },
    { id: 'checks', tab: 'chk', label: 'Checks', status: !placed ? 'Not run' : fail ? `${fail} failing${warn ? `, ${plural(warn, 'warning')}` : ''}` : warn ? plural(warn, 'warning') : 'None failing', state: !placed ? 'todo' : fail ? 'fail' : warn ? 'warn' : '' },
    { id: 'deliver', tab: 'bom', label: 'Deliver', status: `Report, ${plural(lines, 'BOM line')}`, state: '' },
  ];
}
// The step a project has reached: the first one with something left to do.
export function stepReached({ model, results = [] }) {
  if (!model.rooms.length) return { n: 1, label: 'Floor plan' };
  return { des: { n: 2, label: 'Access points' }, chk: { n: 4, label: 'Checks' }, bom: { n: 5, label: 'Deliver' } }[nextAction({ model, results }).go];
}

export const caveat = (calibrated) => (calibrated ? CALIBRATION_NOTE.calibrated : CALIBRATION_NOTE.uncalibrated);
