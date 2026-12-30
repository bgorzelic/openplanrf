import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const appUrl = pathToFileURL(path.resolve(process.cwd(), '../explorer/openplan-explorer.html')).href;

test('project backup downloads and restores without replacing existing designs', async ({ page }) => {
  await page.goto(appUrl);
  await expect(page.locator('#projects')).toBeVisible();
  await expect(page.locator('#pgrid .pcard')).toHaveCount(4);

  const downloadEvent = page.waitForEvent('download');
  await page.locator('#pbackup').click();
  const download = await downloadEvent;
  const backup = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  expect(backup.schema).toBe('openplan-wlan/backup');
  expect(backup.projects).toHaveLength(4);

  const restore = async (data) => {
    await page.locator('#prestorefile').setInputFiles({
      name: 'project-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
  };

  await restore(backup);
  await expect(page.locator('#pstatus')).toContainText('4 projects already here, unchanged.');
  await expect(page.locator('#pgrid .pcard')).toHaveCount(4);

  const project = backup.projects.find((item) => !item.demo);
  const originalName = project.name;
  project.name = 'Backup browser verification';
  await restore(backup);
  await expect(page.locator('#pstatus')).toContainText('1 project added as a copy');
  await expect(page.locator('#pgrid .pcard')).toHaveCount(5);
  await expect(page.getByRole('button', { name: originalName, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Backup browser verification (restored)', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.locator('#pgrid .pcard')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Backup browser verification (restored)', exact: true })).toBeVisible();
});

test('invalid reset baseline and scenario are rejected before browser persistence', async ({ page }) => {
  await page.goto(appUrl);
  await expect(page.locator('#pgrid .pcard')).toHaveCount(4);
  const saved = await page.evaluate(() => localStorage.getItem('openplan.projects.v1'));
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#pbackup').click();
  const backup = JSON.parse(await fs.readFile(await (await downloadEvent).path(), 'utf8'));
  const index = backup.projects.findIndex((p) => !p.demo);
  for (const invalid of [{ baseline: {} }, { scenario: 123 }]) {
    const candidate = structuredClone(backup);
    Object.assign(candidate.projects[index], invalid);
    await page.locator('#prestorefile').setInputFiles({ name: 'invalid-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(candidate)) });
    await expect(page.locator('#pstatus')).toContainText('cannot open project');
    expect(await page.evaluate(() => localStorage.getItem('openplan.projects.v1'))).toBe(saved);
    await expect(page.locator('#pgrid .pcard')).toHaveCount(4);
  }
  await page.locator('#pq').fill('Community clinic');
  await expect(page.locator('#pgrid .pcard')).toHaveCount(1);
});

test('active RF settings survive reload and a backup restore into a separate project', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto(appUrl);
  await page.getByRole('button', { name: 'Community clinic campus', exact: true }).click();
  await expect(page.locator('#plan')).toBeVisible();
  await page.locator('#more').evaluate((el) => { el.open = true; });
  await page.locator('#rail button[data-t="rf"]').click();
  await page.locator('#rf-preset').selectOption('cap');
  await page.locator('#hm-band').selectOption('6');
  await page.locator('#hm-primary').evaluate((el) => { el.value = '-65'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const check = async () => {
    await expect.poll(() => page.evaluate(() => window.__campus ? ({ width: window.__campus.rf.width, band: window.__campus.hm.band, primary: window.__campus.hm.req.primary }) : null), { timeout: 15000 }).toEqual({ width: 40, band: '6', primary: -65 });
  };
  await check();
  await page.reload();
  await check();
  await page.locator('#pback').click();
  const event = page.waitForEvent('download');
  await page.locator('#pbackup').click();
  const backup = JSON.parse(await fs.readFile(await (await event).path(), 'utf8'));
  const project = backup.projects.find((p) => p.name === 'Community clinic campus');
  expect(JSON.parse(backup.sidecars[project.id].rfSettings).rf.width).toBe(40);
  project.name = 'RF backup copy';
  await page.locator('#prestorefile').setInputFiles({ name: 'rf-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: 'RF backup copy (restored)', exact: true }).click();
  await check();
});
