import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fsplDb, fresnelRadiusM, earthBulgeM, clearance, linkBudget, linkRate, outage, pointToPoint, pointToMultipoint, meshThroughput, meshChain } from '../src/links.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('free-space loss: 1 km at 5 GHz is 106.4 dB; doubling the distance adds 6.02 dB; doubling the frequency adds 6.02 dB', () => {
  near(fsplDb(1, 5), 106.43, 0.01); near(fsplDb(2, 5) - fsplDb(1, 5), 6.02, 0.01); near(fsplDb(1, 10) - fsplDb(1, 5), 6.02, 0.01);
  near(fsplDb(10, 2.4), 92.45 + 20 + 7.60, 0.02, '10 km at 2.4 GHz');
});

test('Fresnel radius: midpoint of a 10 km, 5 GHz path is 17.32 sqrt(5*5/(5*10)) = 12.25 m, and the second zone is sqrt(2) larger', () => {
  near(fresnelRadiusM(5, 5, 5), 12.25, 0.01); near(fresnelRadiusM(5, 5, 5, 2) / fresnelRadiusM(5, 5, 5), Math.SQRT2, 1e-9);
  near(fresnelRadiusM(2.5, 2.5, 5), 8.66, 0.01);
});

test('earth bulge: 10 km path at k = 4/3 bulges 25 / 17 = 1.47 m at the middle; a flatter earth (large k) bulges less', () => {
  near(earthBulgeM(5, 5), 1.47, 0.01); assert.ok(earthBulgeM(5, 5, 100) < earthBulgeM(5, 5));
});

test('clearance: masts of 10 m over open ground clear 60 percent of the Fresnel zone at 2 km and not at 15 km; a 12 m obstruction blocks the short path', () => {
  assert.equal(clearance({ distKm: 2, freqGHz: 5, h1M: 10, h2M: 10 }).ok, true);
  const far = clearance({ distKm: 15, freqGHz: 5, h1M: 10, h2M: 10 }); assert.equal(far.ok, false); assert.ok(far.marginM < 0);
  assert.equal(clearance({ distKm: 2, freqGHz: 5, h1M: 10, h2M: 10, obstructionM: 12 }).ok, false);
  const c = clearance({ distKm: 4, freqGHz: 5, h1M: 30, h2M: 30 }); near(c.need60M, 0.6 * c.fresnelM, 1e-9); assert.ok(c.marginM > 0);
});

test('link budget: 5 GHz, 1 km, 20 dBm and two 23 dBi dishes gives 20 + 46 - 106.4 - 2 = -42.4 dBm, a fade margin of about 40 dB', () => {
  const b = linkBudget({ distKm: 1, freqGHz: 5, txDbm: 20, txGainDbi: 23, rxGainDbi: 23 });
  near(b.rxDbm, -42.43, 0.02); near(b.eirpDbm, 43, 1e-9); near(b.rxSensDbm, -82, 1e-9); near(b.fadeMarginDb, 39.57, 0.02);
  near(linkBudget({ distKm: 1, freqGHz: 5, txDbm: 20, txGainDbi: 23, rxGainDbi: 23, widthMHz: 40 }).rxSensDbm, -79, 1e-9, 'sensitivity widens 3 dB per doubling');
});

test('rate: a strong link runs a high MCS, a weak one a low MCS, one below the noise floor none; the rate rises with width', () => {
  const strong = linkRate({ rxDbm: -45 }), weak = linkRate({ rxDbm: -78 }), dead = linkRate({ rxDbm: -100 });
  assert.ok(strong.mcs >= 9 && weak.mcs <= 3 && weak.mcs >= 0); assert.equal(dead.mcs, -1); assert.equal(dead.usableMbps, 0); assert.ok(strong.usableMbps > weak.usableMbps);
  assert.ok(linkRate({ rxDbm: -45, widthMHz: 40 }).phyMbps > strong.phyMbps);
});

test('outage: falls 10x per 10 dB of margin, rises with the cube of distance, and is capped at 1; rain above 10 GHz is flagged', () => {
  const a = outage({ distKm: 10, freqGHz: 5, fadeMarginDb: 30 }), b = outage({ distKm: 10, freqGHz: 5, fadeMarginDb: 40 });
  near(a.outage / b.outage, 10, 1e-6); near(outage({ distKm: 20, freqGHz: 5, fadeMarginDb: 30 }).outage / a.outage, 8, 1e-6);
  assert.equal(outage({ distKm: 100, freqGHz: 5, fadeMarginDb: -20 }).outage, 1); near(a.availability + a.outage, 1, 1e-12); near(a.minutesPerYear, a.outage * 525960, 1e-6);
  assert.ok(pointToPoint({ distKm: 3, freqGHz: 24, txDbm: 20, txGainDbi: 30, rxGainDbi: 30, h1M: 20, h2M: 20 }).notes.some((n) => /rain/i.test(n)));
});

test('pointToPoint reports a working short link, and says why a long or blocked or too-weak one will not', () => {
  const ok = pointToPoint({ distKm: 2, freqGHz: 5, txDbm: 20, txGainDbi: 23, rxGainDbi: 23, h1M: 15, h2M: 15, widthMHz: 40 });
  assert.ok(ok.budget.fadeMarginDb > 30); assert.ok(ok.clearance.ok); assert.ok(ok.rate.usableMbps > 100); assert.deepEqual(ok.notes, []); assert.ok(ok.outage.availability > 0.9999);
  const bad = pointToPoint({ distKm: 60, freqGHz: 5, txDbm: 15, txGainDbi: 10, rxGainDbi: 10, h1M: 5, h2M: 5 });
  assert.ok(bad.budget.fadeMarginDb < 0); assert.ok(bad.notes.some((n) => /will not come up/.test(n))); assert.ok(bad.notes.some((n) => /Fresnel/.test(n))); assert.equal(bad.rate.usableMbps, 0);
});

test('point-to-multipoint: far subscribers drop off, the connected ones share airtime, and per-active capacity is link rate over active count', () => {
  const subs = [0.5, 1, 2, 4, 8, 80].map((d, i) => ({ name: `S${i + 1}`, distKm: d }));
  const r = pointToMultipoint({ subscribers: subs, freqGHz: 5, txDbm: 25, apGainDbi: 16, cpeGainDbi: 19, widthMHz: 20, activeShare: 0.5 });
  assert.equal(r.total, 6); assert.ok(r.connected >= 4 && r.connected < 6, `connected ${r.connected}`); assert.equal(r.rows.find((x) => x.name === 'S6').up, false); assert.equal(r.rows.find((x) => x.name === 'S6').typicalMbps, 0);
  assert.equal(r.activeSubscribers, Math.ceil(r.connected * 0.5)); near(r.perActiveMbps, r.sectorMeanLinkMbps / r.activeSubscribers, 1e-9);
  assert.ok(r.rows.find((x) => x.name === 'S1').linkMbps >= r.rows.find((x) => x.name === 'S5').linkMbps, 'nearer is not slower');
  const alone = pointToMultipoint({ subscribers: [{ distKm: 1 }], freqGHz: 5, txDbm: 25, apGainDbi: 16, cpeGainDbi: 19 }); assert.equal(alone.activeSubscribers, 1);
  assert.equal(pointToMultipoint({ subscribers: [], freqGHz: 5, txDbm: 25, apGainDbi: 16, cpeGainDbi: 19 }).connected, 0);
});

test('mesh: a single radio shares the channel along the path (harmonic sum), a dual radio ceiling is the slowest hop, a dead hop kills the path', () => {
  near(meshThroughput([100, 100]).mbps, 50, 1e-9); near(meshThroughput([100, 100, 100]).mbps, 100 / 3, 1e-9); near(meshThroughput([200, 50], { radios: 'dual' }).mbps, 50, 1e-9);
  near(meshThroughput([200, 50]).mbps, 1 / (1 / 200 + 1 / 50), 1e-9); assert.equal(meshThroughput([200, 50]).bottleneck, 1);
  assert.equal(meshThroughput([100, 0]).mbps, 0); assert.equal(meshThroughput([]).mbps, 0);
  assert.ok(meshThroughput([80, 80, 80, 80]).mbps < meshThroughput([80, 80]).mbps, 'more hops, less throughput');
});

test('meshChain builds the hops from distances: throughput falls as hops are added, and a hop beyond range gives zero', () => {
  const o = { freqGHz: 5, txDbm: 20, gainDbi: 12, widthMHz: 40 };
  const two = meshChain({ ...o, hops: [{ distKm: 0.3 }, { distKm: 0.3 }] }), four = meshChain({ ...o, hops: Array(4).fill({ distKm: 0.3 }) }), dual = meshChain({ ...o, hops: Array(4).fill({ distKm: 0.3 }), radios: 'dual' });
  assert.ok(two.mbps > four.mbps && dual.mbps > four.mbps); assert.equal(two.rows.length, 2);
  assert.equal(meshChain({ ...o, hops: [{ distKm: 0.3 }, { distKm: 80 }] }).mbps, 0);
});
