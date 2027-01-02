// Starts the packaged desktop app and does the planner's short job in it, then opens a drawing in the importer and starts the app again.
// Usage: node desktop/smoke.mjs <the app's program file> [extra switches, like --no-sandbox]
// Needs Playwright installed in tests-e2e/. On a server, run it under xvfb-run.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { sampleDxf } from '../importer/tests/fixtures-dxf.mjs';

const { chromium } = createRequire(new URL('../tests-e2e/package.json', import.meta.url))('@playwright/test');
const [program, ...switches] = process.argv.slice(2), home = mkdtempSync(join(tmpdir(), 'openplanrf-')), saved = mkdtempSync(join(tmpdir(), 'openplanrf-saved-'));
// How long a step may take, in milliseconds. An Intel Mac app on an Apple chip is translated while it runs, and the first start takes minutes.
const patience = Number(process.env.PATIENCE) || 30000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), did = [], errors = [], outside = [];

// Every connection the app tries, Chromium's own included, comes through here, is written down and refused.
const proxy = createServer((q, r) => { outside.push(q.url); r.writeHead(502).end(); }).on('connect', (q, sock) => { outside.push(q.url); sock.end('HTTP/1.1 502 Refused\r\n\r\n'); });
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));

const usual = [`--user-data-dir=${home}`, `--proxy-server=http://127.0.0.1:${proxy.address().port}`, ...switches];
async function start() {
  const port = 9300 + Math.floor(Math.random() * 500), child = spawn(program, [`--remote-debugging-port=${port}`, ...usual], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = ''; child.stderr.on('data', (d) => { log += d; });
  for (const end = Date.now() + patience; Date.now() < end;) {
    if (child.exitCode !== null) throw new Error(`the app stopped: ${log.slice(-600)}`);
    try { const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: patience }), ctx = browser.contexts()[0]; if (ctx?.pages().length) return { browser, ctx, page: watch(ctx.pages()[0]), stop: async () => { const gone = new Promise((r) => child.once('exit', () => r(true)));
      for (const p of ctx.pages()) p.evaluate(() => window.close()).catch(() => {}); // the way a person closes it, so the last change has to be kept
      const closed = await Promise.race([gone, wait(patience / 3)]); child.kill(); if (!await Promise.race([gone, wait(patience / 3)])) child.kill('SIGKILL'); return closed === true; } }; await browser.close(); } catch { /* not up yet */ }
    await wait(500);
  }
  child.kill(); throw new Error(`the app did not open a window: ${log.slice(-600)}`);
}
const watch = (page) => {
  page.setDefaultTimeout(patience);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return page;
};
const does = async (what, go) => { try { await go(); did.push(what); } catch (e) { throw new Error(`${what}: ${e.message}`); } };

let app;
try {
  app = await start(); let { page, ctx } = app;
  await does('open the planner', async () => { await page.locator('#pgrid .pcard').nth(3).waitFor(); assert.match(page.url(), /^openplanrf:\/\/app\/planner\.html/); });
  await does('save a backup', async () => {
    const cdp = await ctx.newCDPSession(page); await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: saved });
    await page.locator('#pbackup').first().click();
    for (let i = 0; i < 40 && !readdirSync(saved).some((f) => f.endsWith('.json')); i++) await wait(250);
    const file = readdirSync(saved).find((f) => f.endsWith('.json')); assert.ok(file, 'no file was saved'); assert.equal(JSON.parse(readFileSync(join(saved, file), 'utf8')).schema, 'openplan-wlan/backup');
  });
  await does('open a sample and read its coverage', async () => {
    await page.getByText(/^Continue to/).first().click(); await page.locator('[data-m="plan"]').first().waitFor();
    await page.locator('#rail button[aria-pressed="true"]').first().waitFor(); // the project is open once its step is: a click before that is overruled
    await page.getByText('Coverage', { exact: true }).locator('visible=true').first().click(); await page.getByText('Primary ≥', { exact: false }).first().waitFor();
  });
  await does('draw the site in 3D', async () => { await page.locator('#modes [data-m="physical"]').click(); await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some((c) => c.width > 300 && !!(c.getContext('webgl2') || c.getContext('webgl')))); });
  await does('open a drawing in the importer', async () => {
    const importer = watch(await (await Promise.all([ctx.waitForEvent('page'), page.evaluate(() => { window.open('openplanrf://app/importer.html'); })]))[0]);
    await importer.waitForLoadState('load');
    await importer.locator('#fileIn').setInputFiles({ name: 'two-rooms.dxf', mimeType: 'application/dxf', buffer: Buffer.from(sampleDxf()) });
    await importer.getByText('8 walls, 2 rooms (2 named from the drawing)').first().waitFor();
  });
  await does('start it twice and get one', async () => {
    const second = spawn(program, usual, { stdio: 'ignore' }), left = await Promise.race([new Promise((r) => second.once('exit', () => r(true))), wait(patience)]);
    second.kill('SIGKILL'); assert.ok(left, 'the second copy kept running'); assert.equal(await page.locator('#modes').count(), 1);
  });
  await page.evaluate(() => localStorage.setItem('openplan.theme', 'dark'));
  await wait(100); // nobody closes a window sooner after a change. With no pause at all, about one change in ten is lost
  const closed = await app.stop(); assert.ok(closed || process.platform === 'darwin', 'the app kept running after its windows closed'); app = await start(); page = app.page;
  await does('keep the projects after a restart', async () => { await page.locator('#pgrid .pcard').nth(3).waitFor({ state: 'attached' }); assert.equal(await page.evaluate(() => localStorage.getItem('openplan.theme')), 'dark'); assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('openplan.projects.v1')).projects.length) >= 4); });
  assert.deepEqual(outside, [], 'the app contacted a server'); assert.deepEqual(errors, [], 'page errors');
  console.log(`passed  ${did.join('; ')}`);
} catch (e) { console.error(`FAILED  after: ${did.join('; ') || 'nothing'}\n  ${e.message}\n  page errors: ${errors.join(' | ')}`); process.exitCode = 1; }
await app?.stop(); rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); rmSync(saved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
process.exit();
