// Standalone DOM integration check. npm ci in explorer/ and tests-e2e/ first.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const resolveDir = fileURLToPath(new URL('.', import.meta.url));
const { build } = createRequire(new URL('../../../explorer/package.json', import.meta.url))('esbuild');
const result = await build({
  stdin: {
    contents: `
      import { mountSurvey, refreshSurvey } from '../../../explorer/field/survey/index.js';
      import { DEFAULT_RF } from '../../../engine/src/rf.mjs';
      import { calibrationPaneHtml } from '../../../explorer/src/calibration-ui.js';
      import { makeProject } from '../../../explorer/field/drawing/index.js';
      import clinic from '../drawing/clinic.plan.json';
      const { model } = makeProject(clinic, 'Sample');
      const rf = { ...DEFAULT_RF };
      const root = document.getElementById('calview');
      const onFit = v => root.innerHTML = calibrationPaneHtml(rf,v);
      onFit({});
      mountSurvey({ root, getModel: () => model, getRF: () => rf, onFit });
      window.editDesign = () => { model.devices.find(d => d.type === 'ap').pos[0] += 1; refreshSurvey(); };
      window.editRF = () => { rf.power = 4; refreshSurvey(); };
    `,
    resolveDir, loader:'js',
  },
  write:false, bundle:true, platform:'browser',
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport:{width:360,height:850}, hasTouch:true });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<main><div id="calview"></div></main>');
  await page.addScriptTag({content:result.outputFiles[0].text});
  const q = s => page.locator('#walk '+s);
  const sample = () => q('[data-sample]').tap();
  const match = async () => {
    assert.equal(await q('[data-radio]').inputValue(),'');
    await q('[data-radio]').selectOption({index:1});
    await q('[data-preview]').tap();
    assert.match(await q('[data-results]').innerText(),/25 matched/);
    assert.equal(await q('tbody tr').count(),25);
  };
  const coords = () => q('input[type=number]').evaluateAll(els => els.map(n=>n.value));
  await sample();
  assert.deepEqual(await coords(),['2','2','18','2']);
  await match();
  assert.equal(await q('[data-results] [data-fit]').count(),0);
  await page.evaluate(()=>window.editDesign());
  assert.equal(await q('tbody tr').count(),0);
  assert.match(await q('[data-error]').innerText(),/changed/);
  await sample();
  await match();
  await page.evaluate(()=>window.editRF());
  assert.equal(await q('tbody tr').count(),0);

  // Exercise the real field path using only an independently generated, artificial file.
  const fixture = {
    schema:'openplan-survey/taps',version:1,simulated:false,plan:{width:1000,height:600},
    refs:[{x:100,y:100},{x:900,y:100}],
    readings:Array.from({length:25},(_,i)=>({
      x:100+(i%5)*200,y:100+Math.floor(i/5)*100,radio:'f00',band:'5',rssi:-60-i%8,
    })),
  };
  const upload = text => q('input[type=file]').setInputFiles({name:'walk.json',mimeType:'application/json',buffer:Buffer.from(text)});
  await upload(JSON.stringify(fixture));
  await q('[data-radio]').waitFor();
  assert.deepEqual(await coords(),['','','','']);
  await q('canvas').tap({position:{x:50,y:50}});
  await q('canvas').tap({position:{x:250,y:100}});
  assert.equal((await coords()).every(Boolean),true);
  for (const [i,n] of [2,2,18,2].entries()) await q('input[type=number]').nth(i).fill(String(n));
  await match();
  await q('[data-results] [data-fit]').tap();
  assert.match(await page.locator('[data-cal-verdict]').innerText(),/Not enough/);
  assert.equal(await page.locator('[data-cal-act=apply]').isDisabled(),true);
  assert.equal(await page.locator('[data-cal-act=reset]').count(),0);
  await q('input[type=number]').first().fill('4');
  assert.equal(await page.locator('[data-cal-act=apply]').count(),0);
  await upload('bad json');
  await q('[data-error]').waitFor();
  assert.equal(await q('[data-radio]').count(),0);
  assert.equal(await page.locator('[data-cal-file]').count(),1);
  assert.deepEqual(errors,[]);
  console.log('Touch registration, sample, model/RF invalidation, manual fit, CSV preservation and malformed file handling passed.');
} finally { await browser.close(); }
