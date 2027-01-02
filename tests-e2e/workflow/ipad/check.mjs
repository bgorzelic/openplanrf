// Self-contained to run under Playwright or an isolated browser test harness.
// Use a fresh context. Never run on a real survey project.
export async function checkTablet(page, options = {}) {
  const { url = page.url(), method = 'tap', shots, kind = 'DXF' } = options;
  if (!['PDF','DXF'].includes(kind) || !['tap','click'].includes(method)) throw Error('Choose PDF or DXF, tap or click.');
  const portrait = { width:820, height:1180 }, landscape = { width:1180, height:820 };
  const l = selector => page.locator(selector);
  const press = (selector, position) => (typeof selector === 'string' ? l(selector) : selector)[method]({ position, timeout:10000 });
  const check = (ok, name) => { if (!ok) throw Error('Tablet check failed at ' + name); };
  const errors = [], record = error => errors.push(error.name);
  const controls = ['#rail [data-t=flr]', '#walk [data-preview]', '.wf-go', '.wf-close'];
  const undersized = new Set();
  async function capture(step) {
    for (const selector of controls) {
      const button = l(selector).first();
      if (!(await button.isVisible())) continue;
      const size = await button.boundingBox();
      if (size && Math.min(size.width,size.height)<44) undersized.add(selector);
    }
    if (shots) await page.screenshot({ path:shots+'/'+kind+'-'+step+'.png',scale:'css' });
  }
  async function resize(size) {
    await page.setViewportSize(size);
    await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    check(await page.evaluate(() => document.documentElement.scrollWidth<=window.innerWidth+1),'horizontal page overflow');
  }
  // Exercise the file change handlers with in-memory fixtures, never the device's Files library.
  const putFile = (selector, name, data, type) => l(selector).evaluate((input, [name,data,type]) => {
    const files = new DataTransfer();
    files.items.add(new File([data],name,{type}));
    input.files = files.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  },[name,data,type]);
  const floor = async () => { if (!await l('#pane-flr').isVisible()) await press('#rail [data-t=flr]'); };
  const inputs = l('#walk input[type=number]');
  const values = () => inputs.evaluateAll(nodes => nodes.map(n=>n.value));
  const segments = () => l('.wf-edit [name=segment] option').count();
  page.on('pageerror',record);
  try {
    await page.setViewportSize(portrait);
    await page.goto(url,{waitUntil:'domcontentloaded'});
    const start=l('#wf-pimport:visible, #wf-himport:visible').first();
    await start.waitFor({timeout:15000});
    await press(start);
    await press(page.getByText('Sample '+kind,{exact:true}));
    await l('.wf-go:enabled').waitFor({timeout:20000});
    await press('.wf-go');
    await l('.wf-plot svg circle').first().waitFor({timeout:12000});
    check(await segments()===5,'imported walls');
    await press('.wf-toolbar button:first-child');
    const plan = l('.wf-plot svg'), box = await plan.boundingBox();
    for(const x of [.33,.46]) await press(plan,{x:box.width*x,y:box.height*.48});
    check(await segments()===6,'two tapped endpoints');
    await resize(landscape);
    check(await segments()===6,'unsaved wall after rotation');
    await press('.wf-toolbar button:nth-child(2)');
    check(await segments()===5,'undo after rotation');
    await l('.wf [name=segment]').selectOption('0');
    await l('.wf [name=material]').selectOption('concrete');
    await l('.wf [name=thicknessM]').fill('0.18');
    await press('.wf button[type=submit]');
    await capture('walls-landscape');
    await press('.wf-go');
    await l('#hsave[data-ok="1"]').waitFor({state:'attached',timeout:15000});
    await page.reload();
    await l('#rail [data-t=flr]').waitFor({timeout:12000});
    await floor();
    await press(page.getByText('Edit walls',{exact:true}));
    check(await l('.wf [name=material]').inputValue()==='concrete' &&
      await l('.wf [name=thicknessM]').inputValue()==='0.18','persisted material and thickness');
    await press('.wf-close');
    await press(page.getByText(/Import site survey/).first());
    await putFile('#walk input[type=file]','invalid.json','{','application/json');
    await l('#walk [data-error]').waitFor({timeout:4000});
    check(!await l('#walk [data-radio]').count(),'stale AP on bad file');
    await press('#walk [data-sample]');
    check(!await l('#walk [data-error]').isVisible(),'error recovery');
    const canvas = l('#walk canvas');
    await canvas.scrollIntoViewIfNeeded();
    const c = await canvas.boundingBox();
    await press(canvas,{x:c.width*.3,y:c.height*.45});
    const marks = await values();
    check(Number(marks[0])>3 && Number(marks[0])<10 && marks[2]==='18','tap A');
    await resize(portrait);
    await canvas.scrollIntoViewIfNeeded();
    const after = await canvas.boundingBox();
    await press(canvas,{x:after.width*.7,y:after.height*.3});
    const next = await values();
    check(next[0]===marks[0] && next[1]===marks[1] && Number(next[2])>10 && Number(next[2])<17,'tap B after rotation');
    for(const [i,v] of [2,2,18,2].entries()) await inputs.nth(i).fill(String(v));
    await press('#walk [data-preview]');
    check((await l('#walk [data-results]').innerText()).includes('0 matched · 25 excluded'),'unmatched radio');
    const radio = l('#walk [data-radio]').first();
    await radio.selectOption({index:1});
    const ap = await radio.inputValue();
    await press('#walk [data-preview]');
    const matched = () => l('#walk tbody tr').count();
    check(await matched()===25 && !await l('#walk [data-results] [data-fit]').count(),'simulated review only');
    await press('#walk [data-compare]');
    check((await l('.wc-stats').innerText()).includes('RMSE'),'survey comparison');
    await press('.walk-comparison button');
    await capture('walk-portrait');
    await resize(landscape);
    check(await matched()===25 && await radio.inputValue()===ap,'preserve mapping and rows');
    await l('#walk [data-results]').scrollIntoViewIfNeeded();
    await capture('walk-landscape');
    // A separate artificial CSV exercises the native calibration review. Never apply.
    const rows = Array.from({length:25},(_,i)=>[2+4*(i%5),2+2*Math.floor(i/5),1,5,-60-i%8,ap].join(','));
    await putFile('#calview [data-cal-file]','synthetic-qa.csv',['x_m,y_m,floor,band,rssi,ap',...rows].join('\n'),'text/csv');
    await l('[data-cal-verdict]').waitFor({timeout:6000});
    check((await l('[data-cal-verdict]').innerText()).includes('Not enough'),'small site verdict');
    check(!await matched() && !await l('[data-cal-act=reset]').count(),'no stale walk or applied fit');
    await resize(portrait);
    await l('[data-cal-verdict]').scrollIntoViewIfNeeded();
    await capture('verdict-portrait');
    await putFile('#walk input[type=file]','invalid-after-csv.json','{','application/json');
    await l('#walk [data-error]').waitFor({timeout:6000});
    check(!await l('[data-cal-act=apply]').count(),'invalid JSON must dismiss the old CSV fit');
    await press('#walk [data-sample]');
    check(!await l('[data-cal-verdict]').count(),'new walk invalidates prior fit');
    await press('#walk [data-clear]');
    check(!await l('#walk [data-radio]').count(),'clear walk');
    check(!errors.length,errors.join(', '));
    return {kind, method, synthetic:true, physicalDevice:false, matched:25, applied:false, below44px:[...undersized]};
  } finally { page.off('pageerror',record); }
}
