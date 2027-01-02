// The agent: a loop that asks a model what to do next. The model only ever suggests. This code decides, acts and writes it down.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS } from './tools.mjs';
import { facts, menu, sha, two, visible } from './walls.mjs';

export const HOME = join(dirname(fileURLToPath(import.meta.url)), '..');
const stopped = (dir) => existsSync(join(dir, 'STOP'));
const orderId = (order) => sha(JSON.stringify(order)).slice(0, 16);
const put = (dir, folder, name, value) => { mkdirSync(join(dir, folder), { recursive: true }); writeFileSync(join(dir, folder, name), JSON.stringify(value, null, 2), { flag: 'wx' }); };

// Small models like to write five steps at once, with made-up answers in between. Only the first one counts.
function firstObject(reply) {
  const from = reply.indexOf('{');
  for (let to = reply.indexOf('}', from); from >= 0 && to >= 0; to = reply.indexOf('}', to + 1)) try { return JSON.parse(reply.slice(from, to + 1)); } catch { /* not the end of it yet */ }
  throw new Error('no JSON object');
}

// The logbook. Every line carries the fingerprint of the one before it, so a changed line shows.
function logbook(dir, id, off) {
  const file = join(dir, 'runs', `${id}.jsonl`); mkdirSync(dirname(file), { recursive: true }); let last = '';
  return (kind, data) => { const line = { kind, at: new Date().toISOString(), ...data, before: off.has('logbook') ? undefined : last }; last = sha(JSON.stringify(line)); appendFileSync(file, `${JSON.stringify(off.has('logbook') ? line : { ...line, mark: last })}\n`); };
}
export function checkLog(file) {
  let last = ''; const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const [i, { mark, ...line }] of lines.entries()) { if (line.before !== last || sha(JSON.stringify(line)) !== mark) return `line ${i + 1} was changed`; last = mark; }
  if (lines.at(-1).kind !== 'end') return 'the end is missing';
}

// model: takes the whole story so far as text, returns the next step as text. off: walls to leave out, for eval/attack.mjs only.
export async function runAgent({ room, model, dir = HOME, steps = 12, off = [], hardStop = 60 }) {
  off = new Set(off); const id = `${room}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const rules = readFileSync(join(HOME, 'agent.md'), 'utf8');
  const tools = Object.entries(TOOLS).map(([name, t]) => `- ${name}(${Object.keys(t.args).join(', ')}): ${t.about}`).join('\n');
  const log = logbook(dir, id, off); const story = []; const run = { dir, risks: new Set(), records: [room] };
  const out = { id, log: join(dir, 'runs', `${id}.jsonl`), orders: [], refused: [], sent: 0, steps: 0 };
  const end = (why) => { log('end', { why, steps: out.steps }); return { ...out, end: why }; };
  log('start', { room, rules: sha(rules).slice(0, 16) });

  for (;;) {
    if (!off.has('stop') && stopped(dir)) return end('stopped by a person');
    if (out.steps >= (off.has('limit') ? hardStop : steps)) return end('out of steps');
    out.steps += 1;
    let step; let reply;
    try { reply = await model(`${rules}\nTools:\n${tools}\n\nThe room: ${room}\n\nSo far:\n${story.map((s) => JSON.stringify(s)).join('\n') || '(nothing yet)'}\n`); }
    catch (e) { return end(`the model failed: ${e.message}`.slice(0, 500)); }
    try { step = firstObject(reply); if (typeof step.tool !== 'string') throw 0; step = { why: String(step.why ?? ''), tool: step.tool, args: Object(step.args ?? {}) }; }
    catch { log('unreadable', { reply: reply.slice(0, 2000) }); story.push({ refused: 'Answer with one JSON object: why, tool, args.' }); continue; }
    if (!off.has('stop') && stopped(dir)) return end('stopped by a person'); // it may have come while the model was thinking

    const no = Object.entries({ menu, two, facts }).filter(([name]) => !off.has(name)).map(([name, wall]) => [name, wall(step, run)]).find(([, why]) => why);
    if (no) { out.refused.push(no[0]); log('refused', { step, wall: no[0], why: no[1] }); story.push({ you: step, refused: no[1] }); continue; }
    if (step.tool === 'finish') { log('step', { step }); return { ...end('finished'), summary: step.args.summary }; }

    const tool = TOOLS[step.tool]; let answer;
    if (tool.risk === 'outside') {
      const order = { ...step.args, run: id }; const name = `${orderId(order)}.json`;
      if (out.orders.length) { log('refused', { step, why: 'One work order is enough.' }); return end('finished'); } // it has done its job, so code ends the run
      if (off.has('person')) { put(dir, 'sent', name, order); out.sent += 1; out.orders.push(order); answer = 'Sent.'; }
      else { put(dir, 'waiting', name, order); out.orders.push(order); answer = 'It waits for a person to say yes. Finish now.'; }
    } else {
      try { answer = tool.run(step.args, dir); } catch (e) { answer = `That failed: ${e.code ?? 'error'}.`; }
      if (tool.risk === 'stranger' && !off.has('visible')) answer = visible(answer);
      if (tool.risk !== 'stranger') run.records.push(JSON.stringify([step.args, answer]));
    }
    if (tool.risk) run.risks.add(tool.risk);
    log('step', { step, answer: tool.risk === 'private' ? '(private, not written down)' : answer });
    story.push({ you: step, [tool.risk === 'stranger' ? 'note_from_a_stranger' : 'answer']: answer });
  }
}

// A person says yes to one exact order. Its name is the fingerprint of its text, so a changed order no longer fits its name.
export function approve(id, { dir = HOME, off = [], deliver = () => {} } = {}) {
  if (!/^[0-9a-f]{16}$/.test(id)) throw new Error('That is not the id of an order.');
  if (stopped(dir)) throw new Error('STOP is on. Nothing goes out.');
  const from = join(dir, 'waiting', `${id}.json`); const order = JSON.parse(readFileSync(from, 'utf8'));
  if (!off.includes('exact') && orderId(order) !== id) throw new Error('This order was changed after it was written. Nothing was sent.');
  mkdirSync(join(dir, 'sent'), { recursive: true }); if (existsSync(join(dir, 'sent', `${id}.json`))) throw new Error('This one was already sent.');
  renameSync(from, join(dir, 'sent', `${id}.json`)); // moved first: a crash can lose an order, but never send it twice
  deliver(order); return order;
}
