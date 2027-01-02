// The small factory in docs/handbook does what the handbook says, with stand-ins for the agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const factory = fileURLToPath(new URL('../../docs/handbook/factory.mjs', import.meta.url));
// A repo whose check wants "good" in answer.txt, or "start" before anything has changed.
function shop(agentJs, { answer = 'start', env = {} } = {}) {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'factory-'))), repo = join(top, 'repo'); mkdirSync(repo);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8' });
  git('init', '-q'); writeFileSync(join(repo, 'answer.txt'), answer); git('add', '.'); git('commit', '-qm', 'start', '--no-verify');
  writeFileSync(join(top, 'agent.mjs'), agentJs); writeFileSync(join(top, 'check.mjs'), "import fs from 'node:fs'; const a = fs.readFileSync('answer.txt', 'utf8'); if (!['start', 'good'].includes(a)) { console.log('CHECK SAYS: ' + a); process.exit(1); }"); writeFileSync(join(top, 'task.md'), 'Write good.');
  const r = spawnSync(process.execPath, [factory, join(top, 'task.md')], { cwd: repo, encoding: 'utf8', env: { ...process.env, AGENT: `node "${join(top, 'agent.mjs')}"`, CHECK: `node "${join(top, 'check.mjs')}"`, ...env } });
  return { ...r, top, repo, git, end: () => rmSync(top, { recursive: true, force: true }) };
}
const SAVE = "import fs from 'node:fs'; const prompt = fs.readFileSync(0, 'utf8');";

test('a failed check goes back to the agent, and the repo itself is never touched', () => {
  const s = shop(`${SAVE} fs.writeFileSync('answer.txt', prompt.includes('CHECK SAYS: bad') ? 'good' : 'bad');`);
  try {
    assert.equal(s.status, 0, s.stderr); assert.match(s.stdout, /Try 2 of 3[\s\S]*The check passes/); assert.doesNotMatch(s.stdout, /Try 3/);
    assert.equal(readFileSync(join(s.repo, 'answer.txt'), 'utf8'), 'start'); assert.equal(s.git('log', '--all', '--oneline').trim().split('\n').length, 1, 'nothing is committed');
  } finally { s.end(); }
});
test('it stops after the last try, and says what failed', () => {
  const s = shop(`${SAVE} fs.writeFileSync('answer.txt', 'bad');`, { env: { TRIES: '2' } });
  try { assert.equal(s.status, 1); assert.match(s.stderr, /Stopped after 2 tries[\s\S]*CHECK SAYS: bad/); } finally { s.end(); }
});
test('a check that already fails stops it before the agent runs', () => {
  const s = shop("console.log('agent ran'); process.exit(1);", { answer: 'broken' });
  try { assert.equal(s.status, 1); assert.match(s.stderr, /fails on the untouched code/); assert.doesNotMatch(s.stdout, /Try 1/); } finally { s.end(); }
});
test('an agent that changes nothing has not finished, though the check is green', () => {
  const s = shop('', { env: { TRIES: '1' } });
  try { assert.equal(s.status, 1); assert.match(s.stderr, /Nothing was changed/); } finally { s.end(); }
});
