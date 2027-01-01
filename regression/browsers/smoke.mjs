#!/usr/bin/env node
// Opens the built planner in several browsers, does the same short job in each, compares the answers, and fails if the planner contacts anything.
// Usage: node regression/browsers/smoke.mjs [chromium firefox webkit] [--planner file.html]
// Needs the planner built (explorer/) and Playwright installed in tests-e2e/, with the browsers named.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const args = process.argv.slice(2), fileArg = args.indexOf('--planner');
const planner = fileArg < 0 ? at('explorer/openplan-explorer.html') : args.splice(fileArg, 2)[1];
const names = args.length ? args : ['chromium', 'firefox', 'webkit'];
const playwright = createRequire(at('tests-e2e/package.json'))('@playwright/test');

async function job(name) {
  // CHROMIUM_PATH: a Chromium that is already on the machine.
  // Without a graphics card, Firefox draws 3D only in a real window, so it gets one where there is a screen (on a server: xvfb-run).
  const browser = await playwright[name].launch({ ...(name === 'chromium' && process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }), ...(name === 'firefox' && process.env.DISPLAY && { headless: false }) });
  const out = { version: browser.version(), did: [], errors: [], answers: {} };
  let step = 'open';
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (e) => out.errors.push(`${step}: ${e.message}`));
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) out.errors.push(`${step}: the planner contacted ${r.url().slice(0, 120)}`); }); // it has to work offline and send nothing
    const does = async (what, go) => { step = what; await go(); out.did.push(what); };
    const text = (sel) => page.locator(sel).first().innerText();
    const save = async (sel) => { const wait = page.waitForEvent('download'); await page.locator(sel).first().click(); return readFile(await (await wait).path(), 'utf8'); };

    await does('open the file from disk', async () => { await page.goto(pathToFileURL(planner).href); await page.locator('#pgrid .pcard').nth(3).waitFor(); out.answers.projects = await page.locator('#pgrid .pcard').count(); });
    await does('back up every project to a file', async () => { const b = JSON.parse(await save('#pbackup')); out.answers.backup = `${b.schema}, ${b.projects.length} projects`; });
    await does('open a sample', async () => { await page.getByText(/^Continue to/).first().click(); await page.locator('[data-m="plan"]').first().waitFor(); });
    await does('read the coverage', async () => { await page.getByText('Coverage', { exact: true }).locator('visible=true').first().click(); await page.getByText('Primary ≥', { exact: false }).first().waitFor(); out.answers.coverage = (await page.locator('body').innerText()).match(/[\d.]+%\s+Primary ≥[\s\S]*?All four/)?.[0].replace(/\s+/g, ' '); });
    await does('turn the site in 3D', async () => {
      await page.locator('#modes [data-m="physical"]').click(); await page.waitForTimeout(3000);
      out.answers.webgl = await page.evaluate(() => [...document.querySelectorAll('canvas')].some((c) => c.width > 300 && !!(c.getContext('webgl2') || c.getContext('webgl'))));
    });
    await does('keep the project after a reload', async () => { await page.reload(); await page.locator('body').waitFor(); await page.waitForTimeout(1500); out.answers.saved = await page.evaluate(() => JSON.parse(localStorage.getItem('openplan.projects.v1'))?.projects?.length ?? null); });
    step = 'done';
  } catch (e) { out.failed = `${step}: ${e.message.split('\n')[0]}`; }
  await browser.close();
  return out;
}

if (!existsSync(planner)) { console.error(`${planner} is not built`); process.exit(1); }
let ok = true, first;
for (const name of names) {
  const r = await job(name).catch((e) => ({ did: [], errors: [], answers: {}, failed: `start: ${e.message.split('\n')[0]}` }));
  const same = !first || JSON.stringify(r.answers) === JSON.stringify(first.answers);
  first ??= r;
  const good = !r.failed && !r.errors.length && same && r.answers.webgl === true && !!r.answers.coverage;
  ok &&= good;
  console.log(`${good ? 'passed' : 'FAILED'}  ${name} ${r.version ?? ''}\n  did: ${r.did.join('; ')}\n  answers: ${JSON.stringify(r.answers)}${same ? '' : `\n  differs from ${names[0]}`}${r.failed ? `\n  stopped at ${r.failed}` : ''}${r.errors.length ? `\n  page errors: ${r.errors.join(' | ')}` : ''}`);
}
process.exitCode = ok ? 0 : 1;
