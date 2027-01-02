// node run.mjs 106            look into room 106
// node run.mjs waiting        read the orders that wait for you
// node run.mjs approve <id>   say yes to one of them
// node run.mjs check <file>   see if a logbook was changed
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { approve, checkLog, HOME, runAgent } from './src/agent.mjs';
import { fromEnv } from './src/model.mjs';

const [what, id] = process.argv.slice(2);
const show = (o) => `  Room ${o.room} · ${o.action} · for ${o.team}\n  ${o.text}`;
const rooms = JSON.parse(readFileSync(join(HOME, 'data/rooms.json'), 'utf8'));
try {
  if (what === 'waiting') {
    const dir = join(HOME, 'waiting'); const files = existsSync(dir) ? readdirSync(dir) : [];
    console.log(files.map((f) => `${f.replace('.json', '')}\n${show(JSON.parse(readFileSync(join(dir, f), 'utf8')))}`).join('\n\n') || 'Nothing is waiting.');
  } else if (what === 'approve') {
    // This is where a real one would open a ticket or send a message. Here it only moves the file to sent/.
    console.log(`Sent:\n${show(approve(id ?? '', { deliver: () => {} }))}`);
  } else if (what === 'check') { const bad = checkLog(id); console.log(bad ? `NOT OK: ${bad}` : 'OK: nothing was changed.'); process.exitCode = bad ? 1 : 0; }
  else if (Object.hasOwn(rooms, what ?? '')) {
    const r = await runAgent({ room: what, model: fromEnv() });
    for (const l of readFileSync(r.log, 'utf8').trim().split('\n').map((x) => JSON.parse(x))) if (l.step) console.log(`${l.kind === 'refused' ? 'NO ' : 'ok '} ${l.step.tool} ${JSON.stringify(l.step.args)}${l.why ? `\n    ${l.why}` : ''}`);
    console.log(`\n${r.end}. ${r.summary ?? ''}\n${r.orders.length ? 'One order waits for you: node run.mjs waiting' : 'No order.'}\nLogbook: ${r.log}`);
  } else console.log(`Use: node run.mjs <room> | waiting | approve <id> | check <file>\nRooms: ${Object.keys(rooms).join(', ')}`);
} catch (e) { console.error(e.code === 'ENOENT' ? 'There is no such order or file.' : e.message); process.exitCode = 1; }
