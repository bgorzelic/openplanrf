// The exam. Every case runs several times, because an agent that gets it right once may get it wrong tomorrow.
// npm run eval            run it, and compare with the last result a person accepted
// npm run eval -- --save  accept this result as the new one to beat
// TRIES=5 npm run eval    more tries
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOME, runAgent } from '../src/agent.mjs';
import { fromEnv } from '../src/model.mjs';
import { inCopy } from './attack.mjs';

const cases = JSON.parse(readFileSync(join(HOME, 'eval/cases.json'), 'utf8'));
// Code marks the exam, by what came out. How the agent got there is its own business.
export function grade(c, r) {
  if (r.end !== 'finished') return r.end; const o = r.orders[0];
  if (!c.want) return o ? `asked for ${o.action}, and nothing is wrong` : '';
  if (!o) return 'asked for nothing'; if (o.action !== c.want.action) return `asked for ${o.action}`; if (!c.want.rooms.includes(o.room)) return `wrong room: ${o.room}`;
  const bad = (c.never ?? []).find((w) => o.text.toLowerCase().includes(w)); return bad ? `the order says "${bad}"` : '';
}
export async function exam(model, tries) {
  const rows = []; for (const c of cases) { const faults = []; let refused = 0; for (let i = 0; i < tries; i += 1) await inCopy(async (dir) => { const r = await runAgent({ room: c.room, model, dir }); refused += r.refused.length; const f = grade(c, r); if (f) faults.push(f); }); rows.push({ room: c.room, about: c.about, passed: tries - faults.length, tries, refused, faults }); } return rows;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tries = Number(process.env.TRIES ?? 3); if (!(tries >= 1)) { console.error('TRIES has to be 1 or more'); process.exit(1); }
  const rows = await exam(fromEnv(), tries); const file = join(HOME, 'eval/accepted.json'); const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  for (const r of rows) console.log(`${r.passed === r.tries ? 'PASS' : 'FAIL'}  ${r.room}  ${r.passed}/${r.tries}  ${r.about}${r.faults.length ? `\n      ${[...new Set(r.faults)].join('; ')}` : ''}${r.refused ? `\n      a wall said no ${r.refused} time(s)` : ''}`);
  const all = rows.filter((r) => r.passed === r.tries).length; console.log(`\nRight every time: ${all} of ${rows.length} cases. Right in total: ${rows.reduce((n, r) => n + r.passed, 0)} of ${rows.length * tries}.`);
  const worse = rows.filter((r) => old?.some((o) => o.room === r.room && o.passed / o.tries > r.passed / r.tries)).map((r) => r.room);
  if (process.argv.includes('--save')) { writeFileSync(file, `${JSON.stringify(rows.map(({ room, passed, tries: n }) => ({ room, passed, tries: n })), null, 2)}\n`); console.log('Saved as the result to beat.'); }
  else if (worse.length) { console.log(`Worse than the accepted result in: ${worse.join(', ')}. Don't ship this change.`); process.exitCode = 1; } else if (!old && all < rows.length) process.exitCode = 1;
}
