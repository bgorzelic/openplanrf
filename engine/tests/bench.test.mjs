import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITES, loadSite, observations, score } from '../bench/bench.mjs';
import { DEFAULTS, predict } from '../src/calibrate.mjs';
import { DEFAULT_RF } from '../src/rf.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} is not within ${tol} of ${b}`);
const ring = (eirpDbm) => ({ name: 'made up', assumptions: { eirpDbm, apHeightM: 2, clientHeightM: 2 }, aps: [{ id: 'A', pos: [0, 0] }], walls: [[5, -5, 5, 5]], points: [] });

test('a level the engine predicts exactly scores zero, and the wall between counts once', () => {
  const site = ring(20); site.points = [{ id: 'p', area: 'x', pos: [10, 0], levels: [['A', '5', 0]] }];
  const [o] = observations(site); near(o.dist_m, 10, 1e-9, 'distance'); near(o.wallDb, DEFAULT_RF.wallDb, 1e-9, 'one wall'); near(o.predicted, 20 - 47.3 - 30 - DEFAULT_RF.wallDb, 1e-9, 'level');
  site.points[0].levels[0][2] = o.predicted; const [b] = score(site); near(b.shipped.rmse, 0, 1e-9, 'error');
});
test('an RF setting reaches the score', () => {
  const site = ring(20); site.points = [{ id: 'p', area: 'x', pos: [10, 0], levels: [['A', '5', -80]] }];
  near(observations(site, { ...DEFAULT_RF, wallDb: 6.5 })[0].predicted - observations(site)[0].predicted, DEFAULT_RF.wallDb - 6.5, 1e-9, 'wall loss');
});
test('spread does not depend on the assumed power', () => {
  const site = loadSite(SITES[0]), a = score(site), b = score({ ...site, assumptions: { ...site.assumptions, eirpDbm: 14 } });
  a.forEach((x, i) => { near(b[i].spread, x.spread, 1e-6, 'spread'); near(b[i].shipped.bias, x.shipped.bias - 6, 1e-6, 'bias'); });
});
test('Coverage@CS-KAU: the file is whole and carries its licence', () => {
  const site = loadSite(SITES[0]), ids = new Set(site.aps.map((a) => a.id));
  assert.equal(site.licence, 'CC-BY-4.0'); assert.match(site.source, /zenodo\.22681162$/); assert.equal(site.aps.length, 13); assert.equal(site.points.length, 60);
  for (const p of site.points) for (const [ap, band, dbm] of p.levels) assert.ok(ids.has(ap) && ['2.4', '5'].includes(band) && dbm < -20 && dbm > -100, `${p.id} ${ap} ${band} ${dbm}`);
});
test('Coverage@CS-KAU: the loudest 5 GHz access point is one of the two nearest at every point', () => { // catches a plan, AP or point that is out of place
  const site = loadSite(SITES[0]);
  for (const p of site.points) { const loud = p.levels.filter((l) => l[1] === '5').sort((a, b) => b[2] - a[2])[0], byDist = [...site.aps].sort((a, b) => Math.hypot(a.pos[0] - p.pos[0], a.pos[1] - p.pos[1]) - Math.hypot(b.pos[0] - p.pos[0], b.pos[1] - p.pos[1])); assert.ok(byDist.slice(0, 2).some((a) => a.id === loud[0]), p.id); }
});
test('the bench scores the same formula that calibration fits', () => { for (const o of observations(loadSite(SITES[0]))) near(o.predicted, predict(o, DEFAULTS), 1e-9, 'predicted'); });
test('accuracy on Coverage@CS-KAU has not changed', () => { // an RF change that moves these is not wrong: say in the PR whether it got better, then record the new figures here
  const [b24, b5] = score(loadSite(SITES[0]));
  near(b24.shipped.rmse, 14.6, 0.1, '2.4 GHz as shipped'); near(b24.spread, 8.3, 0.1, '2.4 GHz spread'); near(b24.calibrated.rmse, 7.9, 0.1, '2.4 GHz calibrated');
  near(b5.shipped.rmse, 9.8, 0.1, '5 GHz as shipped'); near(b5.spread, 8.1, 0.1, '5 GHz spread'); near(b5.calibrated.rmse, 7.9, 0.1, '5 GHz calibrated');
});
