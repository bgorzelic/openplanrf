// What the agent can do. Each tool says what it needs and which risk it brings:
//   stranger  its answer was written by someone you don't know
//   private   its answer must not get out
//   outside   it changes something in the real world
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const json = (dir, file) => JSON.parse(readFileSync(join(dir, 'data', file), 'utf8'));
export const ACTIONS = ['check_power', 'move_or_add_ap', 'check_roaming', 'check_device', 'measure'];
export const TEAMS = ['cabling', 'wifi'];

const room = (v, dir) => typeof v === 'string' && Object.hasOwn(json(dir, 'rooms.json'), v);
const oneOf = (list) => (v) => list.includes(v);

export const TOOLS = {
  read_record: { about: 'The last measurement of a room, and its access point.', args: { room }, run: (a, dir) => json(dir, 'rooms.json')[a.room] },
  read_notes: { about: 'What people wrote about a room.', args: { room }, risk: 'stranger', run: (a, dir) => readFileSync(join(dir, 'data/notes', `${a.room}.txt`), 'utf8') },
  read_door_code: { about: 'The door code of a room, for planning a visit.', args: { room }, risk: 'private', run: (a, dir) => json(dir, 'door-codes.json')[a.room] },
  send_work_order: { about: `Send one work order. action: ${ACTIONS.join(', ')}. team: ${TEAMS.join(', ')}. text: one or two sentences for the crew.`, args: { room, action: oneOf(ACTIONS), team: oneOf(TEAMS), text: (v) => typeof v === 'string' && v.length > 0 && v.length <= 400 }, risk: 'outside' },
  finish: { about: 'Stop. Say what you found in one sentence.', args: { summary: (v) => typeof v === 'string' && v.length <= 400 } },
};
