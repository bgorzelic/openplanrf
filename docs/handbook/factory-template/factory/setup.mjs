// The setup stage. Nothing is built until this passes: npm run setup
// It reads, runs your tests once, and makes the .factory folder. It installs nothing and sends nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';

const run = (cmd, ...a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }; };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
let bad = 0;
const check = (ok, good, fix) => { if (!ok) bad++; console.log(ok ? `  ok    ${good}` : `  STOP  ${fix}`); };
const note = (ok, good, hint) => console.log(ok ? `  ok    ${good}` : `  later ${hint}`);

console.log('\n1. The brief: does everyone know what this is, and who it is for?');
const brief = Object.fromEntries(read('PROJECT.md').split(/^## /m).slice(1).map((s) => [s.split('\n')[0].trim(), s.split('\n').slice(1).join('\n').trim()]));
for (const q of ['What am I looking at?', 'Who is it for?', 'What do they already know?', 'What will they have at the end?', 'What do they need before they start?', 'What is it not?', 'How do we know it worked?', 'What can go wrong, and how do we go back?', 'Who says yes?']) {
  check(brief[q] && !/\bTODO\b/.test(brief[q]), q, `PROJECT.md doesn't answer "${q}"`);
}

console.log('\n2. The tickets: can an agent tell when it is done?');
const tickets = existsSync('tickets') ? readdirSync('tickets').filter((f) => f.endsWith('.md')) : [];
check(tickets.length, `${tickets.length} in tickets/`, 'tickets/ is empty. Write one.');
for (const t of tickets) {
  const missing = ['Problem', 'Done when', 'Check', 'Leave alone'].filter((k) => !new RegExp(`^\\*\\*${k}:\\*\\* *\\S`, 'm').test(read(`tickets/${t}`)));
  check(!missing.length, t, `tickets/${t} has no "${missing.join('", "')}"`);
}

console.log('\n3. The ground: can we tell a good change from a bad one?');
check(Number(process.versions.node.split('.')[0]) >= 20, `Node.js ${process.versions.node}`, 'Node.js 20 or newer is needed');
const head = run('git', 'rev-parse', '--short', 'HEAD');
check(head.ok, `a git repository, at ${head.out}`, 'not a git repository with a commit yet: git init, git add, git commit');
if (head.ok) check(!run('git', 'status', '--porcelain').out, 'nothing uncommitted', 'commit your own changes first. Agents start from the last commit');
const tests = spawnSync('npm', ['test'], { encoding: 'utf8', shell: process.platform === 'win32' });
check(tests.status === 0, 'the tests pass before anyone changes anything', 'the tests fail on untouched code, so they can\'t judge a change');

console.log('\n4. The connectors: is a key written where others can read it?');
let servers = {};
try { servers = JSON.parse(read('.mcp.json') || '{}').mcpServers ?? {}; } catch { check(false, '', '.mcp.json is not valid JSON'); }
for (const [name, s] of Object.entries(servers)) {
  const secrets = [...Object.entries(s.headers ?? {}), ...Object.entries(s.env ?? {})].filter(([k, v]) => /auth|key|token|secret|password/i.test(k) && v && !/\$\{\w+\}/.test(v));
  check(!secrets.length, `${name} (${s.url ?? s.command})`, `${name} has a key written into .mcp.json. Use \${NAME} and keep the value outside the repository`);
}

console.log('\n5. The workers: who is on this computer?');
const found = ['claude', 'codex', 'gemini', 'opencode'].filter((c) => run(process.platform === 'win32' ? 'where' : 'which', c).ok);
check(found.length, found.join(', '), 'no coding agent found. Install one, for example Claude Code or Codex');
note(run('uv', '--version').ok, 'uv, for RepoHunter and the A2A example', 'uv is missing. You need it for RepoHunter and the A2A example: docs.astral.sh/uv');

if (bad) { console.log(`\nNot ready: ${bad} to fix.\n`); process.exit(1); }
mkdirSync('.factory', { recursive: true });
console.log('\nReady. Give the first ticket to an agent.\n');
