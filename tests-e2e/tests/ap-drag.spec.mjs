import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const appFile = path.resolve(process.cwd(), '../explorer/openplan-explorer.html');
const appUrl = pathToFileURL(appFile).href;

async function openWorkspace(page) {
  await page.goto(appUrl);
  const projects = page.locator('#projects');
  if (await projects.isVisible()) {
    await Promise.all([
      page.waitForLoadState('load'),
      page.locator('#pgrid .pcard').first().click(),
    ]);
  }

  await expect(page.locator('#projects')).toBeHidden();
  await expect(page.locator('#plan')).toBeVisible();
  await expect(page.locator('#plancv')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.__campus?.planView?.aps?.length ?? 0)).toBeGreaterThan(0);
}

async function pickDraggableAp(page) {
  return page.evaluate(() => {
    const cv = document.getElementById('plancv');
    const pv = window.__campus.planView;
    const score = (a) => Math.min(a.x, a.y, pv.w - a.x, pv.h - a.y);
    const best = pv.aps.slice().sort((a, b) => score(b) - score(a))[0];
    const r = cv.getBoundingClientRect();
    return {
      id: best.id,
      cx: r.left + best.x,
      cy: r.top + best.y,
      maxDx: Math.max(20, Math.min(90, pv.w - best.x - 20)),
      maxDy: Math.max(10, Math.min(60, pv.h - best.y - 20)),
    };
  });
}

async function apState(page, id) {
  return page.evaluate((apId) => {
    const m = window.__campus.model;
    const d = m.devices.find((x) => x.id === apId);
    return {
      pos: [d.pos[0], d.pos[2]],
      undo: window.__campus.autoplace.undoable,
    };
  }, id);
}

test('plan drag preview stays ephemeral until release, then commits one undoable move', async ({ page }) => {
  await openWorkspace(page);
  const start = await pickDraggableAp(page);
  const before = await apState(page, start.id);

  await page.mouse.move(start.cx, start.cy);
  await page.mouse.down();
  await page.mouse.move(start.cx + start.maxDx, start.cy + start.maxDy, { steps: 12 });

  await expect(page.locator('#readout')).toContainText('Preview, 3 m grid');
  await expect(page.locator('#readout')).toContainText('release applies, Esc cancels');

  const mid = await apState(page, start.id);

  expect(mid.pos).toEqual(before.pos);
  expect(mid.undo).toBe(before.undo);

  await page.mouse.up();

  await expect(page.locator('#readout')).toContainText('Moved AP-');
  await expect(page.locator('#readout')).toContainText('Undo reverts it.');

  await expect
    .poll(async () => apState(page, start.id))
    .toMatchObject({ undo: true });

  const after = await apState(page, start.id);

  expect(after.pos).not.toEqual(before.pos);

  await page.locator('#rail button[data-t="des"]').click();
  await expect(page.locator('#drawer')).toBeVisible();
  const undo = page.locator('#ap-undo');
  await expect(undo).toBeEnabled();
  await undo.click();

  await expect
    .poll(async () => apState(page, start.id))
    .toEqual({ pos: before.pos, undo: false });
});

test('Esc cancels an in-progress drag without committing a move', async ({ page }) => {
  await openWorkspace(page);
  const start = await pickDraggableAp(page);
  const before = await apState(page, start.id);

  await page.mouse.move(start.cx, start.cy);
  await page.mouse.down();
  await page.mouse.move(start.cx + start.maxDx, start.cy + start.maxDy, { steps: 10 });
  await expect(page.locator('#readout')).toContainText('Preview, 3 m grid');

  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expect(page.locator('#readout')).toContainText('Move cancelled; the design is unchanged.');
  await expect.poll(async () => apState(page, start.id)).toEqual(before);
});
// An exported report must identify the committed design revision, including AP geometry.
test('exported report fingerprint follows a committed AP move and undo', async ({ page }) => {
  test.setTimeout(120000);
  await openWorkspace(page);
  const fingerprint = async () => page.evaluate(() => {
    const html = window.__campus.reportHtml();
    const report = new DOMParser().parseFromString(html, 'text/html');
    const field = [...report.querySelectorAll('dt')].find(node => node.textContent === 'Design fingerprint');
    return field?.nextElementSibling?.textContent ?? '';
  });
  const original = await fingerprint();
  expect(original).not.toBe('');
  const start = await pickDraggableAp(page);
  const before = await apState(page, start.id);
  await page.mouse.move(start.cx, start.cy);
  await page.mouse.down();
  await page.mouse.move(start.cx + start.maxDx, start.cy + start.maxDy, { steps: 12 });
  await expect(page.locator('#readout')).toContainText('Preview');
  expect(await fingerprint()).toBe(original);
  await page.mouse.up();
  await expect.poll(async () => (await apState(page, start.id)).pos).not.toEqual(before.pos);
  expect(await fingerprint()).not.toBe(original);
  await page.locator('#rail button[data-t="des"]').click();
  await page.locator('#ap-undo').click();
  await expect.poll(async () => (await apState(page, start.id)).pos).toEqual(before.pos);
  expect(await fingerprint()).toBe(original);
});

test('downloaded BOM CSV carries the same design fingerprint as the report', async ({ page }) => {
  test.setTimeout(120000);
  await openWorkspace(page);
  const fingerprint = await page.evaluate(() => {
    const report = new DOMParser().parseFromString(window.__campus.reportHtml(), 'text/html');
    return [...report.querySelectorAll('dt')].find(node => node.textContent === 'Design fingerprint')?.nextElementSibling?.textContent;
  });
  expect(fingerprint).toMatch(/^v2-[a-f0-9]{64}$/);
  await page.locator('#rail button[data-t="bom"]').click();
  const downloadEvent = page.waitForEvent('download');
  await page.locator('[data-bom-act="csv"]').click();
  const downloaded = await downloadEvent;
  expect(await fs.readFile(await downloaded.path(), 'utf8')).toContain(fingerprint);
});

// The synthetic survey deliberately differs from the typical indoor loss model.
// Generate readings with the same physical path geometry as the public demo.
test('calibration follows committed geometry and RF settings; formal checks follow the active scenario', async ({ page }) => {
  test.setTimeout(120000);
  const { DEFAULT_RF, AP_GAIN, apTxDbm, attachWalls, pathGeometry, pathLossDb } = await import('../../engine/src/rf.mjs');
  await page.goto(appUrl);
  await page.getByRole('button', { name: 'Demo campus', exact: true }).click();
  await expect(page.locator('#plan')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.__campus?.planView?.aps?.length ?? 0)).toBeGreaterThan(0);
  const model = await page.evaluate(() => window.__campus.model);
  attachWalls(model);
  const truth = { ...DEFAULT_RF, pathN: { 5: 3.6 }, levelOff: { 5: -3 }, wallScale: 1.5 };
  const readings = ['x_m,y_m,floor,band,rssi,ap'];
  for (const ap of model.devices.filter((d) => d.type === 'ap')) {
    const room = model.rooms.find((r) => r.campus === ap.campus && r.building === ap.building && r.floor === ap.floor && r.name === ap.room);
    if (!room) continue;
    for (const fx of [0.15, 0.4, 0.7, 0.9]) for (const fz of [0.15, 0.7]) {
      const x = room.box[0] + fx * room.box[3], z = room.box[2] + fz * room.box[5];
      const point = { pos: [x, room.box[1] + 1, z], floor: room.floor, campus: room.campus, building: room.building, room: room.name };
      const geometry = pathGeometry(point, ap, model.rooms, DEFAULT_RF.paths);
      if (geometry.mode || geometry.d < 1) continue;
      const rssi = apTxDbm(ap, model, '5') + AP_GAIN['5'] - pathLossDb(geometry, '5', truth);
      readings.push([x, z, room.floor, '5', rssi.toFixed(2), ap.id].join(','));
    }
  }
  expect(readings.length).toBeGreaterThan(150);
  await page.locator('#more summary').click();
  await page.locator('#rail button[data-t="cal"]').click();
  await page.locator('[data-cal-file]').setInputFiles({ name: 'synthetic-survey.csv', mimeType: 'text/csv', buffer: Buffer.from(readings.join('\n')) });
  await expect(page.locator('[data-cal-verdict]')).toContainText('Enough to call this calibrated');
  await page.locator('[data-cal-act="apply"]').click();
  await expect(page.locator('#hmban')).toHaveText('Modelled, calibrated to survey readings');

  await page.locator('#rail button[data-t="rf"]').click();
  await page.locator('#rf-preset').selectOption('block');
  await expect(page.locator('#hmban')).toContainText('saved calibration is stale');
  await page.locator('#rail button[data-t="chk"]').click();
  await expect(page.locator('#summary')).toContainText('Block and concrete');
  await expect(page.locator('#rules')).toContainText('prediction, Block and concrete');
  await expect(page.locator('#summary')).toContainText('informational');

  await page.locator('#rail button[data-t="rf"]').click();
  await page.locator('#rf-preset').selectOption('baseline');
  await expect(page.locator('#hmban')).toHaveText('Modelled, calibrated to survey readings');
  await page.locator('#dclose').click();
  // The five-step drawer changes the available canvas width. Wait for the plan's resize and the debounced checks before sampling geometry.
  await expect(page.locator('#drawer')).toBeHidden();
  await expect(page.locator('#summary')).not.toContainText('Updating design checks');
  await page.locator('#plancv').click({ trial: true });
  const start = await pickDraggableAp(page);
  const before = await apState(page, start.id);
  await page.mouse.move(start.cx, start.cy);
  await page.mouse.down();
  await page.mouse.move(start.cx + start.maxDx, start.cy + start.maxDy, { steps: 12 });
  await expect(page.locator('#readout')).toContainText('Preview, 3 m grid');
  await expect(page.locator('#hmban')).toHaveText('Modelled, calibrated to survey readings');
  await page.mouse.up();
  await expect.poll(async () => (await apState(page, start.id)).pos).not.toEqual(before.pos);
  await expect(page.locator('#hmban')).toContainText('saved calibration is stale');
  await page.locator('#rail button[data-t="des"]').click();
  await page.locator('#ap-undo').click();
  await expect(page.locator('#hmban')).toHaveText('Modelled, calibrated to survey readings');
});
