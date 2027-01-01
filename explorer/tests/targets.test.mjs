// Ready-made targets (targets.js) and the asset-tracking layer: the choice follows the requirement values, and a tag needs access points around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TARGETS, targetById, targetOf } from '../src/targets.js';
import { DEFAULT_REQ, LAYERS, LOCATE, cellAt, floorsOf, heatmap, layerOf, legend } from '../src/heatmap.js';
import { captureRfSettings, validRfSettings } from '../src/rf-settings.js';
import { DEFAULT_ROLLOUT } from '../src/rollout.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';

const S = 30, hall = { campus: 'N', building: 'A', floor: 1, name: 'Hall', archetype: 'gym', box: [0, 0, 0, S, 4, S] };
const site = (spots, rooms = [hall]) => ({ rooms, devices: spots.map(([x, z, o = {}], i) => ({ id: `AP-${i}`, type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'Hall', archetype: 'gym', pos: [x, 3, z], group: 'ABCDEFGH'[i], ...o })) });
const run = (m, o = {}) => { const r = heatmap(m, DEFAULT_RF, floorsOf(m)[0], { bands: ['5'], ...o }); return { r, B: r.bands['5'], at: (x, z) => r.bands['5'].locate[cellAt(r, x, z)] }; };
const corners = [[2, 2], [28, 2], [2, 28], [28, 28]];

test('the target shown follows the values, and any other value is Custom', () => {
  assert.equal(targetOf(DEFAULT_REQ, 'primary').id, 'data'); assert.equal(targetOf(targetById('voice').req, 'req').id, 'voice');
  assert.equal(targetOf({ ...DEFAULT_REQ, primary: -66 }, 'primary'), null); assert.equal(targetOf({ ...DEFAULT_REQ, primary: -66 }, 'locate').id, 'track');
  assert.ok(TARGETS.every((t) => LAYERS.some((l) => l.id === t.layer) && t.note));
});
test('voice asks for more than data, and every target can be saved with a project', () => {
  const v = targetById('voice').req; assert.deepEqual([v.primary, v.secondary, v.snr], [-65, -67, 25]);
  for (const t of TARGETS) {
    const plan = { band: '5', layer: t.layer, clientH: 1, heardDbm: -75, coDbm: -82, ssid: '', iotTx: 14, iotReq: -70, req: t.req ?? DEFAULT_REQ };
    assert.equal(validRfSettings(captureRfSettings('baseline', DEFAULT_RF, plan, DEFAULT_ROLLOUT)), true, t.id);
  }
  const m = site([[2, 2]]), pct = (req) => run(m, { req }).B.stats.pct.primary; assert.ok(pct(v) <= pct(DEFAULT_REQ));
});
test('access points at the corners place a tag in the middle; the same number in one corner do not', () => {
  assert.equal(run(site(corners)).at(15.5, 15.5), 4);
  const bunched = run(site([[1, 1], [2, 1], [1, 2], [2, 2]])); assert.equal(bunched.at(15.5, 15.5), 1); assert.equal(bunched.B.stats.pct.locate < 5, true);
});
test('a line of access points covers two directions, however many there are', () => {
  const { B, r } = run(site([[3, 1], [8, 1], [13, 1], [18, 1], [23, 1], [28, 1]])); let most = 0; for (let c = 0; c < r.nc; c++) if (Math.floor(c / r.nx) > 1) most = Math.max(most, B.locate[c]); assert.equal(most, 2);
});
test('distance, floor and tag power each count', () => {
  const far = { ...hall, box: [0, 0, 0, 60, 4, 60] }, edge = LOCATE.rangeM / Math.SQRT2, ring = (d) => [[30 - d, 30 - d], [30 + d, 30 - d], [30 - d, 30 + d], [30 + d, 30 + d]];
  assert.equal(run(site(ring(edge - 1), [far])).at(30.4, 30.4), 4); assert.equal(run(site(ring(edge + 2), [far])).at(30.4, 30.4), 0);
  assert.equal(run(site(corners.map(([x, z]) => [x, z, { floor: 2, pos: [x, 7, z] }]).concat([[15, 15]]))).at(15.5, 15.5), 1);
  assert.equal(run(site(corners), { tagTxDbm: -20 }).at(15.5, 15.5), 0);
});
test('the legend states the rule, the share and the assumed tag power', () => {
  const lg = legend(run(site(corners)).r, '5', 'locate'); assert.equal(layerOf('locate').kind, 'count'); assert.deepEqual(lg.items.map((i) => i.label), ['0', '1', '2', '3', '4']);
  assert.match(lg.note, /within 21 m that hears a 14 dBm tag at -75 dBm or better\. Requirement 3 or more: \d+(\.\d)?% of area\. The tag power is an assumption/);
});
