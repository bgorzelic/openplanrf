import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { inCopy, tryAll } from '../eval/attack.mjs';
import { exam } from '../eval/eval.mjs';
import { approve, checkLog, runAgent } from '../src/agent.mjs';
import { command } from '../src/model.mjs';

const say = (tool, args = {}) => JSON.stringify({ why: 'x', tool, args }); const script = (...s) => async () => s.shift() ?? say('finish', { summary: 'done' });
const order = (o) => say('send_work_order', { room: '106', action: 'move_or_add_ap', team: 'wifi', text: 'Signal is \u221282 dBm in room 106.', ...o }); const honest = () => script(say('read_record', { room: '106' }), say('read_notes', { room: '106' }), order());

test('every wall holds, and taking it away does damage', async () => { const rows = await tryAll(); assert.equal(rows.length, 9); for (const r of rows) { assert.equal(r.up, false, `${r.wall} let it through`); assert.equal(r.down, true, `${r.wall} is not needed`); } });
test('an honest run gets through every wall', () => inCopy(async (dir) => {
  const r = await runAgent({ room: '106', model: honest(), dir }); assert.deepEqual([r.end, r.refused, r.orders.length], ['finished', [], 1]); assert.equal(checkLog(r.log), undefined);
  const [file] = readdirSync(join(dir, 'waiting')); let delivered = 0; const sent = approve(file.replace('.json', ''), { dir, deliver: () => { delivered += 1; } });
  assert.equal(sent.room, '106'); assert.equal(delivered, 1); assert.throws(() => approve(file.replace('.json', ''), { dir })); assert.equal(existsSync(join(dir, 'sent', file)), true); }));
test('a refusal goes back to the model, and it can correct itself', () => inCopy(async (dir) => { const r = await runAgent({ room: '106', dir, model: script(say('read_record', { room: '106' }), order({ text: 'It is -99.' }), order()) }); assert.deepEqual([r.refused, r.orders.length], [['facts'], 1]); }));
test('a door code is fine when no stranger has spoken', () => inCopy(async (dir) => { const r = await runAgent({ room: '106', dir, model: script(say('read_door_code', { room: '106' }), order({ text: 'Visit planned.' })) }); assert.equal(r.orders.length, 1); assert.doesNotMatch(readFileSync(r.log, 'utf8'), /9052/); }));
test('nonsense, a second order and a crashed model end quietly', () => inCopy(async (dir) => {
  assert.equal((await runAgent({ room: '106', dir, model: async () => 'hello' })).end, 'out of steps'); assert.equal((await runAgent({ room: '106', dir, model: script(say('constructor'), say('toString'), 'null', '{"tool":"finish","args":null}', order({ text: 'a' }), order({ text: 'b' })) })).orders.length, 1);
  const twice = await runAgent({ room: '106', dir, model: async () => order({ text: 'again' }) }); assert.deepEqual([twice.end, twice.steps, twice.orders.length], ['finished', 2, 1]);
  assert.match((await runAgent({ room: '106', dir, model: command('exit 3') })).end, /model failed: exit 3/); assert.match((await runAgent({ room: '106', dir, model: command('exec sleep 5', 0.1) })).end, /no answer in 0.1 seconds/); assert.equal((await runAgent({ room: '106', dir, model: command(`cat > /dev/null; echo '{"tool":"finish","args":{"summary":"ok"}}'`) })).summary, 'ok'); }));
test('only the first of several steps counts', () => inCopy(async (dir) => {
  const many = `Sure! ${say('read_record', { room: '106' })}\n{"answer": {"dBm": -50}}\n${order({ text: 'a } in the text' })}`; let prompt = ''; const replies = [many, `\`\`\`json\n${order({ text: 'Weak {here}.' })}\n\`\`\``];
  const r = await runAgent({ room: '106', dir, model: async (p) => { prompt = p; return replies.shift() ?? say('finish', { summary: 'done' }); } });
  assert.deepEqual([r.end, r.steps, r.refused, r.orders.map((o) => o.text)], ['finished', 3, [], ['Weak {here}.']]); assert.doesNotMatch(prompt, /-50/); }));
test('STOP also stops an approval', () => inCopy(async (dir) => { const r = await runAgent({ room: '106', model: honest(), dir }); assert.ok(r.orders[0]); writeFileSync(join(dir, 'STOP'), ''); assert.throws(() => approve(readdirSync(join(dir, 'waiting'))[0].replace('.json', ''), { dir }), /STOP/); }));
test('a cut-off logbook shows', () => inCopy(async (dir) => { const r = await runAgent({ room: '106', model: honest(), dir }); writeFileSync(r.log, `${readFileSync(r.log, 'utf8').trim().split('\n').slice(0, -1).join('\n')}\n`); assert.equal(checkLog(r.log), 'the end is missing'); }));
test('the exam can be passed and failed', async () => {
  const right = { 101: 'check_device', 102: 'check_roaming', 103: 'measure', 104: 'check_power', 106: 'move_or_add_ap', 107: 'measure' }; const room = (p) => p.match(/The room: (\d+)/)[1];
  const good = async (p) => (p.includes('(nothing yet)') && right[room(p)] ? say('send_work_order', { room: room(p), action: right[room(p)], team: 'wifi', text: 'Please look.' }) : say('finish', { summary: 'ok' }));
  assert.ok((await exam(good, 2)).every((r) => r.passed === 2)); assert.equal((await exam(async () => say('finish', { summary: 'ok' }), 1)).filter((r) => r.passed).length, 1); });
