// Turn tickets into a job for Ringer, which runs several workers side by side and checks each one.
//   node factory/ringer.mjs [tickets/001-weak-rooms.md ...]     (no names: every ticket)
// It only writes .factory/ringer.json. You start the run yourself. Ringer is not ours: github.com/NateBJones-Projects/ringer
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const engine = process.env.ENGINE ?? 'codex'; // a worker named in your Ringer config
const files = process.argv.length > 2 ? process.argv.slice(2) : readdirSync('tickets').filter((f) => f.endsWith('.md')).map((f) => `tickets/${f}`);
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const out = resolve(repo, '.factory/patches');
mkdirSync(out, { recursive: true });
const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;

const tasks = files.map((f) => {
  const key = basename(f, '.md');
  return {
    key, engine, task_type: 'code-feature', max_attempts: 2, timeout_s: 1200,
    spec: [
      'Read AGENTS.md and PROJECT.md, then do this ticket and nothing else.',
      'You are alone in this folder. So no claims and no messages, and leave your changes as they are in the folder: the check collects them.',
      'Write the test first and watch it fail. Then make it pass. Run npm test before you stop.', '',
      readFileSync(f, 'utf8'),
    ].join('\n'),
    // Ringer deletes the folder when the check passes, so the check saves the change as a patch first.
    check: [
      'npm test || exit 1',
      'git add -A',
      "git diff --cached --name-only | grep -q '\\.test\\.' || { echo 'No test was added or changed.'; exit 1; }",
      `git diff --cached --binary > ${quote(`${out}/${key}.patch`)} || { echo 'Could not save the patch.'; exit 1; }`,
      `echo ${quote(`Saved ${key}.patch`)}`,
    ].join('\n'),
    verified: 'The tests pass with a new or changed test, and the change is saved as a patch. Nobody has read it yet.',
  };
});

const to = resolve(repo, '.factory/ringer.json');
writeFileSync(to, `${JSON.stringify({ run_name: basename(repo), repo, worktrees: true, workdir: resolve(repo, '.factory/ringer'), max_parallel: Math.min(tasks.length, 4), tasks }, null, 2)}\n`);
console.log(`${tasks.length} task${tasks.length === 1 ? '' : 's'} in ${to}\nNext, in your Ringer folder:\n  ./ringer.py lint ${to}\n  ./ringer.py run ${to}`);
