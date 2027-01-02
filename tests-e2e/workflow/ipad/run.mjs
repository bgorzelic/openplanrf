import { chromium, webkit } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkTablet } from './check.mjs';

const engine = process.env.ENGINE || 'webkit';
if (!['webkit','chromium'].includes(engine)) throw Error('Use ENGINE=webkit or ENGINE=chromium.');
const browserType = engine === 'webkit' ? webkit : chromium;
const target = new URL(process.env.PLANNER_URL || '../../../explorer/openplan-explorer.html',import.meta.url);
if (target.protocol === 'file:') {
  if (!existsSync(fileURLToPath(target))) throw Error('Build the planner first. See tests-e2e/workflow/ipad/README.md.');
} else if (!['http:','https:'].includes(target.protocol) || !['127.0.0.1','localhost','[::1]'].includes(target.hostname)) {
  throw Error('Use the built local file or a loopback test server in a fresh profile.');
}
if (!existsSync(browserType.executablePath())) throw Error('Install the Playwright engine in tests-e2e first. Run npx playwright install '+engine);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
const browser = await browserType.launch();
try {
  for (const kind of ['DXF','PDF']) {
    const context = await browser.newContext({
      viewport:{width:820,height:1180}, deviceScaleFactor:2, hasTouch:true, isMobile:true
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      console.log(JSON.stringify({engine, version:browser.version(), ...await checkTablet(page,{url:target.href,kind,shots})}));
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
