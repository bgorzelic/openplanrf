// Invented survey readings with a known answer: the levels come from RF settings the planner is not told (TRUTH), plus repeatable scatter.
import { createProject } from '../../explorer/src/projects.js';
import { apTxDbm, AP_GAIN, attachWalls, DEFAULT_RF, pathGeometry, pathLossDb } from '../../engine/src/rf.mjs';

const truth = (defaults) => ({ ...defaults, pathN: { '2.4': 3, '5': 3.6, '6': 3 }, levelOff: { '2.4': 0, '5': -3, '6': 0 }, wallScale: 1.5 });
export const TRUTH = truth(DEFAULT_RF);
// Today's code. make-saved.mjs passes a release's own engine instead, so that an old file never contains today's work.
const TODAY = { apTxDbm, AP_GAIN, attachWalls, DEFAULT_RF, pathGeometry, pathLossDb };
const random = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);

export const surveyedSchool = (id = 'survey-school') => createProject({ name: 'Surveyed school', scenario: 'school', floors: 2, now: 1, id });

export function surveyCsv(model, count, { seed = 7, scatterDb = 2.5, code = TODAY } = {}) {
  const { apTxDbm, AP_GAIN, attachWalls, DEFAULT_RF, pathGeometry, pathLossDb } = code, settings = truth(DEFAULT_RF);
  attachWalls(model);
  const r = random(seed), aps = model.devices.filter((d) => d.type === 'ap'), rows = ['x_m,y_m,floor,band,rssi,ap'];
  for (let tries = 0; rows.length <= count && tries < count * 200; tries++) {
    const ap = aps[Math.floor(r() * aps.length)], x = ap.pos[0] + (r() - 0.5) * 30, z = ap.pos[2] + (r() - 0.5) * 30;
    const room = model.rooms.find((q) => q.campus === ap.campus && q.building === ap.building && q.floor === ap.floor && x > q.box[0] && x < q.box[0] + q.box[3] && z > q.box[2] && z < q.box[2] + q.box[5]);
    if (!room || Math.hypot(x - ap.pos[0], z - ap.pos[2]) < 2) continue;
    const path = pathGeometry({ pos: [x, room.box[1] + 1, z], floor: ap.floor, campus: ap.campus, building: ap.building, room: room.name }, ap, model.rooms);
    const level = apTxDbm(ap, model, '5') + AP_GAIN['5'] - pathLossDb(path, '5', settings) + (r() + r() + r() - 1.5) * 2 * scatterDb;
    rows.push([x.toFixed(2), z.toFixed(2), ap.floor, 5, level.toFixed(1), ap.id].join(','));
  }
  return rows.join('\n');
}
