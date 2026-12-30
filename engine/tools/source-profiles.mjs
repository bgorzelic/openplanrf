// Draft many vendor AP profiles in one run: node tools/source-profiles.mjs <list.json>
// list.json: [{ "vendor": "...", "model": "...", "sources": ["datasheet URL or file", "FCC exhibit URL", ...] }, ...]
// Runs tools/source-profile.mjs once per entry, in order (one local model at a time), and prints a summary line per model.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [list] = process.argv.slice(2);
if (!list) { console.error('usage: node tools/source-profiles.mjs <list.json>'); process.exit(2); }
const one = join(dirname(fileURLToPath(import.meta.url)), 'source-profile.mjs');
const entries = JSON.parse(readFileSync(list, 'utf8'));

const summary = [];
for (const { vendor, model, sources } of entries) {
  if (!vendor || !model || !sources?.length) { summary.push(`SKIPPED  ${vendor ?? '?'} ${model ?? '?'}: needs vendor, model and sources`); continue; }
  const r = spawnSync(process.execPath, [one, vendor, model, ...sources], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  process.stdout.write(r.stdout);
  const counts = (r.stdout.match(/verified \d+ · rejected \d+ · empty \d+/) || ['no result'])[0];
  summary.push(`${r.status === 0 ? 'OK      ' : 'FAILED  '} ${vendor} ${model}: ${counts}`);
}
console.log(`\n${summary.join('\n')}`);
if (summary.some((s) => !s.startsWith('OK'))) process.exitCode = 1;
