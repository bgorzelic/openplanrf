// Switchboard, pocket edition: a shared notebook for agents on one computer.
// Same six-field record as the full Switchboard. It is a file, not a network, and a name in it proves nothing.
//   join NAME [--role R] · send TOPIC "TEXT" [--to NAME] [--kind K] · log [COUNT] [TOPIC] · claim FILE · release FILE · claims
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const die = (why, code = 1) => { console.error(`switchboard: ${why}`); process.exit(code); };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
// Every worktree of a repository shares one notebook: it lives beside the main copy's .git folder.
const top = git('rev-parse', '--show-toplevel');
const home = process.env.FACTORY_HOME ?? join(dirname(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir'))), '.factory');
const log = join(home, 'log.jsonl'), claims = join(home, 'claims');

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) {
  if (args[i + 1] === undefined) die(`${args[i]} needs a value`);
  opt[args[i].slice(2)] = args[i + 1]; args.splice(i--, 2);
}
const [command, a, b] = args;
const me = () => process.env.SWITCHBOARD_FROM || die('say who you are first: export SWITCHBOARD_FROM=builder');
const beforeWrite = () => {
  if (existsSync(join(home, 'HALT'))) die(`stopped: ${join(home, 'HALT')} exists. Nothing was written.`, 75);
  mkdirSync(claims, { recursive: true });
};
const write = (topic, body, to = '*', kind = 'msg') => {
  beforeWrite();
  const r = { ts: Math.floor(Date.now() / 1000), from: me().slice(0, 40), to: to.slice(0, 40), topic: topic.slice(0, 64), kind: kind.slice(0, 40), body: body.slice(0, 2000) };
  appendFileSync(log, `${JSON.stringify(r)}\n`); // one append per record, so two agents can't mix their lines
  console.log(plain(`written: ${r.from} -> ${r.to}  [${r.topic}] ${r.kind}: ${r.body}`));
};
const file = () => relative(top, resolve(a ?? die('which file?')));
const claimPath = () => join(claims, encodeURIComponent(file()));
const plain = (s) => String(s).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

if (command === 'join') {
  if (!a) die('join as whom?');
  if (me() !== a) die(`SWITCHBOARD_FROM is ${me()}, not ${a}`);
  write('agents', `${a} joined${opt.role ? `: ${opt.role}` : ''}`, '*', 'agent.joined');
} else if (command === 'send') {
  if (!a || !b) die('send TOPIC "TEXT" [--to NAME]');
  write(a, b, opt.to, opt.kind);
} else if (command === 'log') {
  const [count, topic] = /^\d+$/.test(a ?? '') ? [Number(a), b] : [40, a];
  const rows = (existsSync(log) ? readFileSync(log, 'utf8') : '').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
  for (const r of count ? rows.filter((r) => !topic || r.topic === topic).slice(-count) : []) {
    console.log(plain(`${new Date(r.ts * 1000).toTimeString().slice(0, 8)}  ${r.from} -> ${r.to}  [${r.topic}] ${r.kind}: ${r.body}`));
  }
  if (existsSync(join(home, 'HALT'))) die('STOPPED by a person. Stop work.', 75);
} else if (command === 'claim') {
  beforeWrite();
  try { writeFileSync(claimPath(), me(), { flag: 'wx' }); } // 'wx' fails if the file is there, so only one agent can win
  catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const holder = readFileSync(claimPath(), 'utf8');
    if (holder !== me()) { write('agents', `${me()} wanted ${file()}, held by ${holder}`, holder, 'claim.denied'); die(`denied: ${holder} has ${file()}`); }
  }
  write('agents', `${me()} has ${file()}`, '*', 'claim.taken');
} else if (command === 'release') {
  beforeWrite();
  if (!existsSync(claimPath()) || readFileSync(claimPath(), 'utf8') !== me()) die(`you don't hold ${file()}`);
  rmSync(claimPath());
  write('agents', `${me()} gave back ${file()}`, '*', 'claim.released');
} else if (command === 'claims') {
  for (const f of existsSync(claims) ? readdirSync(claims) : []) console.log(`${readFileSync(join(claims, f), 'utf8')}  ${decodeURIComponent(f)}`);
} else die('use: join, send, log, claim, release or claims');
