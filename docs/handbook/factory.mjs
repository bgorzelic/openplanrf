// A small software factory: one agent, one check, one loop. Explained in 2-workflow-and-factory.md.
// AGENT='command that reads a prompt from standard input' CHECK='npm test' node factory.mjs task.md
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';

const { AGENT, CHECK, SETUP, TRIES = '3' } = process.env, taskFile = process.argv[2];
const stop = (why) => { console.error(why); process.exit(1); };
if (!AGENT || !CHECK || !taskFile) stop("Use: AGENT='...' CHECK='...' node factory.mjs task.md");
if (!(Number(TRIES) >= 1)) stop('TRIES has to be 1 or more');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const task = readFileSync(taskFile, 'utf8'), name = basename(taskFile).replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-');
const root = git('rev-parse', '--show-toplevel');
if (git('status', '--porcelain', '--untracked-files=no')) stop('Commit or put away your own changes first: the agent starts from the last commit.');

// 1. A separate folder and branch, beside the repo.
const branch = `factory/${name}-${Date.now().toString(36)}`, folder = join(dirname(root), `${basename(root)}-${branch.replace('/', '-')}`);
git('worktree', 'add', '-q', '-b', branch, folder);
const run = (command, input) => {
  const r = spawnSync(command, { cwd: folder, shell: true, input, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ?? ''}` };
};

// 2. The check has to pass before anyone changes anything.
if (SETUP) { const s = run(SETUP); if (!s.ok) stop(`Setup failed in ${folder}\n${s.output}`); }
const before = run(CHECK);
if (!before.ok) stop(`The check fails on the untouched code, so it can't judge a change. Fix that first.\n${before.output}`);

// 3. Agent, check, and back to the agent with the error.
const rules = 'Do only this task. Do not weaken, skip or delete a test. Do not commit, push or merge.';
let failure = '';
for (let n = 1; n <= Number(TRIES); n++) {
  console.log(`Try ${n} of ${TRIES}`);
  const agent = run(AGENT, `${rules}\n\n${task}${failure && `\n\nYour last try failed this check: ${CHECK}\n\n${failure}`}`);
  const changed = execFileSync('git', ['status', '--porcelain'], { cwd: folder, encoding: 'utf8' }).trim();
  const check = !agent.ok ? { output: `The agent stopped with an error.\n${agent.output}` } : !changed ? { output: 'Nothing was changed.' } : run(CHECK);
  if (check.ok) {
    // 4. A person decides.
    console.log(`The check passes. Now read it yourself, changed tests first:\n\n  cd "${folder}"\n  git add -N . && git diff\n`);
    process.exit(0);
  }
  failure = check.output.slice(-8000);
}
stop(`Stopped after ${TRIES} tries. The work so far is in ${folder}\n\n${failure}`);
