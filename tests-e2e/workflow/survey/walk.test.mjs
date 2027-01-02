import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RF } from '../../../engine/src/rf.mjs';
import { parseReadings, calibrate } from '../../../explorer/src/calibration.js';
import { parseWalk, registration, previewWalk, fitWalk } from '../../../explorer/field/survey/walk.js';

// Artificial grid and radio tags only. No survey or network identifiers from a real site.
const floor = { campus: 'C', building: 'B', floor: 1 };
function makeOptions() {
  return {
    floor, rf: { ...DEFAULT_RF }, mapping: new Map([['abc', 'AP-01']]),
    marks: [{x:2,y:2}, {x:18,y:2}],
    model: {
      rooms: [{ ...floor, name:'Suite', archetype:'office', box:[0,0,0,20,4,12] }],
      devices: [{ type:'ap', id:'AP-01', ...floor, room:'Suite', pos:[5,2.7,5] }],
    },
  };
}
function input() {
  return {
    schema:'openplan-survey/taps', version:1, simulated:false,
    plan:{ width:1000, height:600, image:'discard-me' }, refs:[{x:100,y:100},{x:900,y:100}],
    readings:Array.from({ length:25 }, (_,i) => ({
      x:100+200*(i%5), y:100+100*Math.floor(i/5), rssi:-56-(i%7), band:'5',
      channel:36, radio:'abc', ssid:'discard-me', t:i,
    })),
  };
}
const parse = src => parseWalk(JSON.stringify(src));

test('two landmark registration handles translation, rotation and scale without reflecting', () => {
  const t = registration(input().refs,[{x:2,y:2},{x:2,y:18}]);
  assert.deepEqual(t({x:900,y:100}), {x:2,y:18});
  assert.deepEqual(t({x:500,y:150}), {x:1,y:10});
  assert.throws(() => registration(input().refs,[{x:0,y:0},{x:0,y:0}]), /different/);
  assert.throws(() => registration(input().refs,[{x:NaN,y:0},{x:0,y:0}]), /different/);
});

test('only safe observation fields survive conversion', () => {
  const w = parse(input());
  assert.deepEqual(w.radios,['abc']);
  assert.equal(JSON.stringify(w).includes('discard-me'),false);
  const p = previewWalk(w, makeOptions());
  assert.deepEqual(p.readings[0],{row:1,x:2,y:2,ap:'AP-01',floor:1,band:'5',rssi:-56});
  assert.deepEqual(p.readings[24],{row:25,x:18,y:10,ap:'AP-01',floor:1,band:'5',rssi:-59});
  assert.equal(p.stats.n,25);
  assert.equal(p.points[0].error,p.points[0].predicted+56);
  assert.equal(Number.isFinite(p.stats.rmse),true);
});

test('invalid or ambiguous walks fail before calibration', () => {
  assert.throws(() => parseWalk('{'), /valid JSON/);
  for (const patch of [{version:2},{schema:'bad'},{simulated:null},{simulated:'false'},{simulated:undefined},
    {refs:[]},{refs:[{x:3,y:4},{x:4,y:4}]},{plan:{width:-1,height:3}},{readings:[]}])
    assert.throws(() => parse({...input(),...patch}));
  for (const patch of [{radio:'00:11:22:33:44:55'},{radio:'xyz'},{x:1001},{y:null},{band:'60'},{rssi:-111},{rssi:'-61'}]) {
    const s = input(); Object.assign(s.readings[0],patch);
    assert.throws(() => parse(s),/reading 1/);
  }
});

test('unmatched, missing, out-of-bounds and foreign-building data stay out of the fit', () => {
  const s = input(), opts = makeOptions();
  s.readings[0].radio = '';
  s.readings[1].radio = '1234';
  s.readings[2].y = 600;
  opts.model.devices.push({...opts.model.devices[0],building:'Elsewhere',id:'AP-02'});
  opts.mapping.set('1234','AP-02');
  const p = previewWalk(parse(s),opts);
  assert.equal(p.stats.n,22);
  assert.deepEqual(p.rejected.map(r=>r.row), [1,2,3]);
  assert.equal(previewWalk(parse(s), {...opts,mapping:new Map()}).stats.n,0);
  assert.throws(() => previewWalk(parse(s),{...opts,floor:{...floor,floor:3}}),/floor/);
  assert.throws(() => previewWalk(parse(s),{...opts,marks:[{x:-1,y:0},{x:1,y:1}]}),/bounds/);
});

test('production fitter matches the same readings through the legacy CSV path', () => {
  const opts = makeOptions(), {model,rf} = opts;
  const p = previewWalk(parse(input()),opts);
  const csv = 'x_m,y_m,floor,band,rssi,ap\n' + p.readings.map(r=>[r.x,r.y,r.floor,r.band,r.rssi,r.ap].join(',')).join('\n');
  const expected = calibrate(model, parseReadings(csv,model).readings,rf);
  const view = fitWalk(p,model,rf);
  assert.deepEqual(view.res,expected);
  assert.equal(view.res.calibrated,false);
  assert.equal(view.res.before.rmse,p.stats.rmse);
  assert.equal(view.fitFingerprint,p.fingerprint);
  assert.equal(rf.calInfo,undefined);
});

test('simulation, sparse bands and stale plan previews cannot produce an applicable fit', () => {
  const opts = makeOptions(), {model,rf} = opts;
  const sim = previewWalk(parse({...input(),simulated:true}),opts);
  assert.equal(sim.stats.n,25);
  assert.throws(() => fitWalk(sim,model,rf),/Simulated/);
  const s = input();
  s.readings.slice(10).forEach(r => r.band = '6');
  const sparse = previewWalk(parse(s), opts);
  assert.equal(sparse.enough,false);
  assert.throws(() => fitWalk(sparse,model,rf),/20/);
  const p = previewWalk(parse(input()), opts);
  model.devices[0].pos[0] += 1;
  assert.throws(() => fitWalk(p,model,rf),/changed/);
});

test('built-in field export registers all 25 readings on the imported clinic without making a fit', async () => {
  const { readFileSync } = await import('node:fs');
  const { makeProject } = await import('../../../explorer/field/drawing/index.js');
  const { floorsOf } = await import('../../../explorer/src/heatmap.js');
  const { model } = makeProject(JSON.parse(readFileSync(new URL('../drawing/clinic.plan.json',import.meta.url),'utf8')), 'Test site');
  const walk = parseWalk(readFileSync(new URL('../../../explorer/field/walk.json',import.meta.url),'utf8'));
  assert.equal(walk.simulated,true);
  const opts = { ...makeOptions(), model, floor:floorsOf(model)[0],
    mapping:new Map([[walk.radios[0],model.devices.find(d=>d.type==='ap').id]]) };
  const p = previewWalk(walk,opts);
  assert.equal(p.stats.n,25);
  assert.equal(p.rejected.length,0);
  assert.throws(() => fitWalk(p,model,opts.rf),/Simulated/);
});

test('a changed RF setting invalidates a non-simulated preview even if no AP has moved', () => {
  const opts = makeOptions();
  const p = previewWalk(parse(input()),opts);
  assert.equal(fitWalk(p,opts.model,opts.rf).res.n,25);
  assert.throws(() => fitWalk(p,opts.model,{...opts.rf,power:4}),/changed/);
});

test('the five taps falling in the gap between two rooms stay excluded',()=>{
  const opts=makeOptions(), room=opts.model.rooms[0];
  opts.model.rooms=[{...room,box:[0,0,0,9.9,4,12]},{...room,name:'Study',box:[10.1,0,0,9.9,4,12]}];
  const result=previewWalk(parse(input()),opts);
  assert.equal(result.stats.n,20);
  assert.deepEqual(result.rejected.map(r=>r.row),[3,8,13,18,23]);
});
