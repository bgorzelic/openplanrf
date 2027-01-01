#!/usr/bin/env node
// Accuracy bench: how far the engine's predicted signal is from levels measured in real buildings. Run it before and after an RF change.
// Usage: node engine/bench/bench.mjs [--json] [site.json ...]   (no file: the sites in this folder. A site that may not be shared can be scored from its own path.)
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DEFAULTS, crossValidate, metrics } from '../src/calibrate.mjs';
import { DEFAULT_RF, attachWalls, pathGeometry, pathLossDb, wallLossDb } from '../src/rf.mjs';

export const SITES = [new URL('./coverage-cs-kau/site.json', import.meta.url)];
export const loadSite = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Site file: aps [{ id, pos: [x, z] }], points [{ id, area, pos, levels: [[apId, band, dBm], ...] }], walls [[ax, az, bx, bz, material?], ...] in metres, one floor,
// and assumptions { eirpDbm, apHeightM, clientHeightM }. A wall without a material takes the engine's wall-loss setting.
// `s` is an RF settings object, so a proposed setting can be scored next to the shipped one.
export function observations(site, s = DEFAULT_RF) {
  const { eirpDbm, apHeightM, clientHeightM } = site.assumptions, model = { rooms: [], walls: site.walls.map(([ax, az, bx, bz, material]) => ({ a: [ax, az], b: [bx, bz], floor: 1, ...(material && { material }) })) };
  attachWalls(model);
  const aps = new Map(site.aps.map((a) => [a.id, { pos: [a.pos[0], apHeightM, a.pos[1]], floor: 1 }]));
  return site.points.flatMap((p) => p.levels.map(([ap, band, rssi]) => {
    const g = pathGeometry({ pos: [p.pos[0], clientHeightM, p.pos[1]], floor: 1 }, aps.get(ap), model.rooms, s.paths);
    return { ap, band, rssi, area: p.area, tx: eirpDbm, dist_m: g.d, wallDb: wallLossDb(g, band, s), predicted: eirpDbm - pathLossDb(g, band, s), block: `${Math.floor(p.pos[0] / 10)}_${Math.floor(p.pos[1] / 10)}` };
  }));
}

const FOLDS = 5;
// One level per access point, learned from the other areas: what knowing each AP's real power would buy, with the engine otherwise as shipped.
function levelPerAp(obs) {
  const blocks = [...new Set(obs.map((o) => o.block))].sort(), fold = (o) => blocks.indexOf(o.block) % FOLDS, pred = [], meas = [];
  for (const o of obs) { const rest = obs.filter((x) => x.ap === o.ap && fold(x) !== fold(o)); if (rest.length) { pred.push(o.predicted + rest.reduce((t, x) => t + x.rssi - x.predicted, 0) / rest.length); meas.push(o.rssi); } }
  return metrics(pred, meas);
}

// Errors in dB, predicted minus measured. `spread` is the error left once a constant offset is taken out, so it does not depend on the assumed AP power.
export function score(site, s = DEFAULT_RF) {
  const all = observations(site, s);
  return ['2.4', '5', '6'].flatMap((band) => {
    const obs = all.filter((o) => o.band === band); if (!obs.length) return [];
    const shipped = metrics(obs.map((o) => o.predicted), obs.map((o) => o.rssi));
    return [{ band, readings: obs.length, shipped, spread: Math.sqrt(Math.max(0, shipped.rmse ** 2 - shipped.bias ** 2)), calibrated: crossValidate(obs, FOLDS, { init: DEFAULTS, freeOffsets: true }).calibrated, levelPerAp: levelPerAp(obs) }];
  });
}

function main(args) {
  const files = args.filter((a) => !a.startsWith('--')), sites = (files.length ? files : SITES).map(loadSite), out = sites.map((site) => ({ site: site.name, eirpDbm: site.assumptions.eirpDbm, bands: score(site) }));
  if (args.includes('--json')) return console.log(JSON.stringify(out, null, 2));
  const cell = (v, w) => String(v).padStart(w), f = (v) => v.toFixed(1);
  for (const { site, eirpDbm, bands } of out) {
    console.log(`${site}: RMSE in dB (AP power is not known: ${eirpDbm} dBm EIRP assumed)`);
    console.log(' band  readings  shipped    bias  spread  calibrated*  level per AP*');
    for (const b of bands) console.log([cell(b.band, 5), cell(b.readings, 9), cell(f(b.shipped.rmse), 8), cell(f(b.shipped.bias), 7), cell(f(b.spread), 7), cell(f(b.calibrated.rmse), 12), cell(f(b.levelPerAp.rmse), 14)].join(' '));
  }
  console.log('* fitted on part of the building, scored on the areas left out');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
