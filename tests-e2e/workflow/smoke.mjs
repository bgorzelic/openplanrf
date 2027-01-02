// Exercise the actual offline bundle, including PDF.js and the sandboxed CAD importer.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
const app = new URL('../../dist/workflow/OpenplanRF-Review.html',import.meta.url);
const browser = await chromium.launch();
try {
  for(const kind of ['pdf','dxf']){
    console.log(await smoke(browser,process.env.REVIEW_URL || app.href,
      fileURLToPath(new URL('.',app)),process.env.SHOTS,kind));
  }
} finally { await browser.close(); }

async function smoke(browser, url, dir, shots, kind) {
  const ctx = await browser.newContext({ viewport:{width:1440,height:940}, deviceScaleFactor:2, hasTouch:true });
  const p = await ctx.newPage(), errors = [], l = s=>p.locator(s), tap = s=>l(s).tap();
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()) && new URL(url).origin!==new URL(r.url()).origin) errors.push('External request '+r.url());});
  const check = (ok,msg)=>{if(!ok) throw Error(msg);};
  const capture = async name=>{if(shots)await p.screenshot({path:shots+'/'+kind+'-'+name+'.png',scale:'css'});};
  const text = s=>l(s).innerText();
  try {
    await p.goto(url);
    await tap('#wf-pimport');
    await l('dialog.wf input[type=file]').setInputFiles(dir+'/Clinic.'+kind);
    await l('.wf-go:enabled').waitFor();
    await capture('01');
    if(kind==='pdf'){
      await tap('.wf-go');
      await p.getByText(/Set scale in the drawing/).waitFor();
      await l('.wf-settings input[type=number]').fill('450');
      await tap('.wf-go');
      await p.getByText(/Check drawing bounds|Check wall thickness/).waitFor();
      await l('.wf-settings input[type=number]').fill('20');
    }
    await tap('.wf-go');
    await l('.wf-plot circle').first().waitFor();
    const source=await text('.wf-msg');
    check(source.includes('20.00 × 12.00 m')&&source.includes('2 rooms')&&source.includes('5 segments'),source);
    await tap('.wf-toolbar button:first-child');
    const svg=l('.wf-plot svg'),box=await svg.boundingBox();
    for(const x of [.28,.43])await svg.tap({position:{x:box.width*x,y:box.height*.55}});
    check((await text('.wf-msg')).includes('6 segments'),'add');
    await tap('.wf-toolbar button:nth-child(2)');
    check((await text('.wf-msg')).includes('5 segments'),'undo');
    // PDF detection and CAD extraction can enumerate walls in different orders.
    const middle=await l('.wf-plot line[stroke="#263e50"]').evaluateAll(lines=>
      lines.findIndex(n=>['x1','x2'].every(k=>Math.abs(Number(n.getAttribute(k))-11.2)<.05)));
    check(middle>=0,'missing internal partition');
    await l('[name=segment]').selectOption(String(middle));
    await l('[name=material]').selectOption('concrete');
    await l('[name=thicknessM]').fill('0.18');
    await tap('.wf button[type=submit]');
    const loss=await text('.wf output');
    check(loss.includes('6 GHz'),'RF preview');
    await capture('02');
    await tap('.wf-go');
    await l('#rail [data-t=flr]').waitFor();
    await l('#hsave[data-ok="1"]').waitFor();
    await p.reload();
    await tap('#rail [data-t=flr]');
    await p.getByText('Edit walls',{exact:true}).tap();
    await l('[name=segment]').selectOption(String(middle));
    check(await l('[name=material]').inputValue()==='concrete' && await l('[name=thicknessM]').inputValue()==='0.18','persistence');
    await tap('.wf-close');
    await capture('03');
    await p.getByText('Import site survey →',{exact:true}).tap();
    await l('#walk input[type=file]').setInputFiles(dir+'/walk.json');
    await l('#walk [data-radio]').first().waitFor();
    for(const [i,v] of [2,2,18,2].entries())await l('#walk input[type=number]').nth(i).fill(String(v));
    await tap('#walk [data-preview]');
    check((await text('#walk [data-results]')).includes('0 matched · 25 excluded'),'unmapped readings');
    await l('#walk [data-radio]').first().selectOption({index:1});
    await tap('#walk [data-preview]');
    const score=await text('#walk [data-results]');
    check(score.includes('25 matched · 0 excluded') && await l('#walk tbody tr').count()===25,score.slice(0,150));
    check(!await l('#walk [data-results] [data-fit]').count(),'simulation gate');
    await capture('04');
    await tap('#walk [data-clear]');
    await tap('#walk [data-sample]');
    await l('#walk [data-radio]').first().selectOption({index:1});
    await tap('#walk [data-preview]');
    check(await l('#walk tbody tr').count()===25,'sample mode');
    await p.setViewportSize({width:820,height:1180});
    await p.waitForTimeout(350);
    await capture('05');
    await tap('#rail [data-t=flr]');
    await p.getByText('Edit walls',{exact:true}).tap();
    await l('[name=material]').selectOption('glass');
    await tap('.wf-go');
    check(!await l('#walk tbody tr').count(),'stale survey');
    await tap('#hundo');
    check(errors.length===0,errors.join(', '));
    return {source,loss,score:score.slice(0,90),errors};
  } finally {await ctx.close();}
}
