// All data below is generated. The false flag exercises the native fit branch in tests only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, symlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { makeProject } from '../../../explorer/field/drawing/index.js';
import { previewWalk, parseWalk } from '../../../explorer/field/survey/walk.js';
import { DEFAULT_RF } from '../../../engine/src/rf.mjs';
import { verify } from './verify.mjs';

const site='TEST_NAME_NEVER_ECHO';
const project=makeProject(JSON.parse(readFileSync(new URL('../drawing/clinic.plan.json',import.meta.url))),site);
const design={name:site,model:project.model};
const floor={campus:'N',building:'A',floor:1};
const map={floor,marks:[{x:3,y:3},{x:19,y:3}],mapping:{deadbeef:'N-A1-AP-01'}};
const batch=(n=200)=>({
  schema:'openplan-survey/taps', version:1, simulated:false, plan:{width:1200,height:800,image:site},
  refs:[{x:150,y:150},{x:950,y:150}], readings:Array.from({length:n},(_,i)=>({
    x:125+50*(i%20), y:175+50*Math.floor(i/20), band:'5', radio:'deadbeef', rssi:-60, t:i, ssid:site
  }))
});
const inspect=(w,d=design,m=map)=>verify(JSON.stringify(d),JSON.stringify(w),JSON.stringify(m));
const backup=()=>({schema:'openplan-wlan/backup',version:1,projects:[project],
  sidecars:{[project.id]:{rfSettings:JSON.stringify({version:1,preset:'baseline',rf:{power:3},plan:{req:{}},rollout:{}})}}});

test('synthetic, missing flag and incomplete or unknown radio matches are never accepted',()=>{
  assert.equal(inspect({...batch(),simulated:true}).status,'simulation_blocked');
  assert.equal(inspect({...batch(),simulated:undefined}).status,'invalid_walk');
  const w=batch(); w.readings[0].radio='';
  assert.equal(inspect(w).status,'missing_radio_tag');
  for(const mapping of [null,{}, {deadbeef:'wrong'},{deadbeef:'N-A1-AP-01',ac:'N-A1-AP-02'}]){
    assert.equal(inspect(batch(),design,{...map,mapping}).status,'check_radio_mapping');
  }
});

test('missing floor, invalid marks, damaged or ambiguous backup fail closed',()=>{
  for (const change of [{floor:null},{marks:[map.marks[0],map.marks[0]]},{marks:[]},
    {marks:[{x:1000,y:20},map.marks[1]]},{floor:{...floor,floor:30}}]){
    assert.equal(inspect(batch(),design,{...map,...change}).status,'invalid_registration');
  }
  const broken=backup();
  broken.sidecars[project.id].rfSettings='broken';
  for(const d of [broken,{...backup(),projects:[project,project]}, {name:site,model:{}},null]){
    assert.equal(inspect(batch(),d).status,'invalid_or_multiple_designs');
  }
});

test('explicit RF sidecar changes the baseline and sparse data cannot qualify',()=>{
  const a=inspect(batch(19)), b=inspect(batch(19),backup());
  assert.equal(a.status,'insufficient_band_samples');
  assert.equal(a.settings,'default_rf');
  assert.equal(b.settings,'backup_rf');
  assert.ok(Math.abs(b.baseline.biasDb-a.baseline.biasDb-3)<0.01);
  const r=inspect(batch(25));
  assert.equal(r.status,'fit_unqualified');
  assert.equal(r.qualified,false);
  assert.equal(r.fitted,25);
});

test('native spatial fit on a generated offset is reported only in aggregates',()=>{
  const w=batch();
  const preview=previewWalk(parseWalk(JSON.stringify(w)),{
    model:structuredClone(project.model),rf:DEFAULT_RF,floor,marks:map.marks,mapping:new Map(Object.entries(map.mapping))
  });
  for(const p of preview.points) w.readings[p.row-1].rssi=Math.round(p.predicted-6);
  const result=inspect(w);
  assert.equal(result.qualified,true);
  assert.equal(result.blocks,6);
  assert.equal(result.fitted,200);
  assert.equal(result.heldOut.fitted.n,200);
  assert.ok(result.heldOut.fitted.rmseDb<result.heldOut.baseline.rmseDb);
  assert.doesNotMatch(JSON.stringify(result),/TEST_NAME|deadbeef|N-A1|rssi|ssid|image|fingerprint|refs|marks|campus/i);
  assert.match(result.provenance,/unverified/);
});

test('CLI rejects malformed inputs without printing paths or native diagnostics',()=>{
  const tmp=mkdtempSync(join(tmpdir(),site));
  try{
    const files=[design,batch(25),map].map((o,i)=>{
      const path=join(tmp,i+'.json');
      writeFileSync(path,JSON.stringify(o));
      return path;
    });
    const entry=join(tmp,'alias.mjs');
    symlinkSync(fileURLToPath(new URL('verify.mjs',import.meta.url)),entry);
    function run(){
      const cli=spawnSync(process.execPath,[entry,...files],{encoding:'utf8'});
      assert.equal(cli.stderr,'');
      assert.doesNotMatch(cli.stdout,/TEST_NAME|deadbeef|N-A1/);
      return [cli.status,JSON.parse(cli.stdout).status];
    }
    assert.deepEqual(run(),[1,'fit_unqualified']);
    writeFileSync(files[0],JSON.stringify({...backup(),projects:[{...project,model:{}}]}));
    assert.deepEqual(run(),[2,'invalid_or_multiple_designs']);
    rmSync(files[0]);
    assert.deepEqual(run(),[2,'unreadable_or_oversize_input']);
  }finally{rmSync(tmp,{recursive:true,force:true});}
});
