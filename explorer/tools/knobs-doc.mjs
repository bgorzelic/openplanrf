// Generate docs/KNOBS.md from the same catalogue the app renders. Run from explorer/:
//   node tools/knobs-doc.mjs
// The test suite fails if the file is missing an id, so this is a build step with a guard, not a
// separate source of truth.
import { writeFileSync } from 'node:fs';
import { KNOBS, KNOB_GROUPS, OFFSETS, knobsByGroup } from '../src/knobs.js';

const out = [];
out.push('# Knob reference');
out.push('');
out.push('Every setting that changes the design, the checks or the RF model. Generated from `explorer/src/knobs.js`; a test fails when a default in the code has no entry here, but it does not compare the values. Check those against the code.');
out.push('');
out.push('`kind` says what a change does: **what-if** changes a prediction for the current view and is not saved; **design** is a saved decision; **model** is a physical-model assumption; **process** is a rollout or calibration rule.');
out.push('');
out.push(`Settings: ${KNOBS.length} in ${KNOB_GROUPS.length} groups.`);
out.push('');
out.push('## Contents');
out.push('');
for (const g of KNOB_GROUPS) out.push(`- [${g.label}](#${g.id}) — ${knobsByGroup(g.id).length} settings`);
out.push('- [Offsets](#offsets) — the things that move a level');
out.push('');

for (const g of KNOB_GROUPS) {
  out.push(`## ${g.label}`);
  out.push('');
  out.push(g.blurb);
  out.push('');
  for (const k of knobsByGroup(g.id)) {
    out.push(`### ${k.label} \`${k.id}\``);
    out.push('');
    out.push(`- **Kind:** ${k.kind}; **affects:** ${k.affects}`);
    out.push(`- **Where:** ${k.control}`);
    out.push(`- **Default:** ${k.default}`);
    out.push(`- **Range:** ${k.range}`);
    out.push(`- **Effect:** ${k.effect}`);
    if (k.watch) out.push(`- **Watch:** ${k.watch}`);
    out.push(`- **Source:** ${k.source}`);
    out.push('');
  }
}

out.push('## Offsets');
out.push('');
out.push('Two of these can double-count if they are stacked. The rule is one offset per comparison, each with provenance: raw reading → instrument offset → reference domain → compare with the model.');
out.push('');
out.push('| Offset | Where | Range | Kind | Applies to | Why it matters |');
out.push('|---|---|---|---|---|---|');
for (const o of OFFSETS) out.push(`| ${o.label} (\`${o.id}\`) | ${o.where} | ${o.range} | ${o.kind} | ${o.applies} | ${o.note} |`);
out.push('');
out.push('## How to read a predicted number');
out.push('');
out.push('A dBm value in this app is a model output, not a measurement. It is either uncalibrated (a design estimate) or calibrated to a named instrument and a bounded survey area. The interface says which one, everywhere a level is shown.');
out.push('');
out.push('- Direction and ranking are more trustworthy than the absolute dBm.');
out.push('- A green map with a high noise rise can still be a failing client experience: the map is downlink, noise is not drawn.');
out.push('- A calibration is scoped to the instrument that took the readings. Without an instrument, “calibrated” is withdrawn.');
out.push('- Every assumption names itself. A reference profile is typical values, never a product claim.');
out.push('');

writeFileSync(new URL('../../docs/KNOBS.md', import.meta.url), `${out.join('\n')}`, 'utf8');
console.log(`docs/KNOBS.md: ${KNOBS.length} settings, ${KNOB_GROUPS.length} groups`);
