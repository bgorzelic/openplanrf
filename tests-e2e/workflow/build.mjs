// Build in an isolated mirror. Never patch the installed planner, importer or hosted build.
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { pdf, dxf } from './samples.mjs';
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here,'../..');
const out = join(root,'dist/workflow');
mkdirSync(out,{recursive:true});
const work = mkdtempSync(join(out,'.assemble-'));
const source = name => readFileSync(join(here,name),'utf8');
function insert(path, anchor, extra) {
  const file = join(work,path), text = readFileSync(file,'utf8');
  if (text.split(anchor).length !== 2) throw Error('Check the review integration point in '+path+' at '+anchor);
  writeFileSync(file,text.replace(anchor,()=>anchor+extra));
}
function bundle(dir,...args) {
  execFileSync(process.execPath,['build.mjs',...args],{cwd:join(work,dir),stdio:'inherit'});
}
try {
  for (const dir of ['engine','fonts','tests-e2e']) symlinkSync(join(root,dir),join(work,dir),'dir');
  for (const dir of ['explorer','importer']) {
    mkdirSync(join(work,dir));
    for (const file of ['src','template.html','build.mjs']) cpSync(join(root,dir,file),join(work,dir,file),{recursive:true});
    symlinkSync(join(root,dir,'node_modules'),join(work,dir,'node_modules'),'dir');
  }
  const importer=join(work,'importer/src/app.js');
  writeFileSync(importer,readFileSync(importer,'utf8')+'\n'+source('bridge.js'));
  bundle('importer');
  const encoded=gzipSync(readFileSync(join(work,'importer/plan-import.html'))).toString('base64');
  insert('explorer/template.html','</title>','<style>'+source('review.css')+'</style>');
  insert('explorer/template.html','<script>window.__BASE_MODEL__ = /*__MODEL__*/;</script>',
    '<script type="application/octet-stream" id="wf-bundle">'+encoded+'</script>');
  insert('explorer/src/projects-ui.js','const open = (id) => { setOpenId(ls, id, tab); reload(); };',`
    mountIntake(p => {
      if (ls.pending(STORE_KEY) || held) throw Error('Back up existing projects and resolve storage issues before importing.');
      if (!mayLeave()) return false;
      saveProjectForOpen(storage, readStore(ls), p, {tab});
      reload();
    });`);
  insert('explorer/src/app.js','init(); bomWire(); calWire();',`
    mountSurvey({root: $('#calview'), getModel: () => model, getRF: () => RFS,
      onFit: view => { calView = view; calRender(); }});
    mountWalls({getModel: () => model, commit, survey: () => activateTab('cal')});
  `);
  insert('explorer/src/app.js','function syncCalibration() {',' refreshSurvey();');
  insert('explorer/src/app.js','refreshOutdoorAnalysis();\n  buildDevices(); buildLinks();',
    ' if (model.import?.drawing) { bare = paused(); if (!bare) buildDecor(); }');
  for (const [file,imports] of [['projects-ui.js',"import {mountIntake} from '../../tests-e2e/workflow/editor.js';"],
    ['app.js',"import {mountWalls} from '../../tests-e2e/workflow/editor.js'; import {mountSurvey, refreshSurvey} from '../../tests-e2e/workflow/survey/index.js';"]]){
    const path=join(work,'explorer/src',file);
    writeFileSync(path,imports+'\n'+readFileSync(path,'utf8'));
  }
  bundle('explorer',join(root,'explorer/model.json'),join(out,'OpenplanRF-Review.html'));
  writeFileSync(join(out,'Clinic.pdf'),pdf());
  writeFileSync(join(out,'Clinic.dxf'),dxf());
  cpSync(join(here,'walk.json'),join(out,'walk.json'));
} finally { rmSync(work,{recursive:true,force:true}); }
