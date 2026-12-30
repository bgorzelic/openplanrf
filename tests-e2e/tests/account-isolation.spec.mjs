import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const appFile = path.resolve(process.cwd(), '../explorer/openplan-explorer.html');
const origin = 'https://openplan.test';
const alice = 'alice@example.invalid';
const bob = 'bob@example.invalid';

test('hosted browser project data is isolated by verified account identity', async ({ page }) => {
  test.setTimeout(120000); // three full workspace loads, including the larger demo models
  const html = await fs.readFile(appFile, 'utf8');
  let user = alice;
  await page.route(`${origin}/**`, async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/auth/me') {
      await route.fulfill({ status: user ? 200 : 401, json: { user } });
    } else if (pathname === '/') {
      await route.fulfill({ contentType: 'text/html', body: html });
    } else {
      await route.fulfill({ status: 404 });
    }
  });

  await page.goto(origin);
  await expect(page.locator('#pacct-name')).toHaveText(alice);
  await page.getByRole('button', { name: 'Actions for Community clinic campus' }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.locator('#pname').fill('Alice private clinic');
  await page.locator('#psubmit').click();
  await expect(page.getByRole('button', { name: 'Alice private clinic', exact: true })).toBeVisible();

  user = bob;
  await page.reload();
  await expect(page.locator('#pacct-name')).toHaveText(bob);
  await expect(page.getByRole('button', { name: 'Alice private clinic', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Community clinic campus', exact: true })).toBeVisible();

  user = alice;
  await page.reload();
  await expect(page.locator('#pacct-name')).toHaveText(alice);
  await expect(page.getByRole('button', { name: 'Alice private clinic', exact: true })).toBeVisible();
});

test('hosted accounts cannot recover ownerless legacy designs by name', async ({ page }) => {
  const html = await fs.readFile(appFile, 'utf8');
  const legacy = JSON.stringify({ schema: 'openplan-wlan/projects', version: 1, projects: [{ id: 'legacy-secret', name: 'Confidential legacy clinic', scenario: 'demo', demo: true, model: null, createdAt: '2026-01-01', updatedAt: '2026-01-02' }] });
  await page.addInitScript((data) => { if (location.origin === 'https://openplan.test') localStorage.setItem('openplan.projects.v1', data); }, legacy);
  await page.route(`${origin}/**`, (route) => new URL(route.request().url()).pathname === '/auth/me'
    ? route.fulfill({ status: 200, json: { user: bob } })
    : route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(origin);
  await expect(page.locator('#pacct-name')).toHaveText(bob);
  await expect(page.getByRole('button', { name: 'Confidential legacy clinic' })).toHaveCount(0);
  await expect(page.locator('#plegacyform')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('openplan.projects.v1'))).toBe(legacy);
});

test('signing out in one tab immediately locks another same-account tab', async ({ context, page }) => {
  const html = await fs.readFile(appFile, 'utf8');
  let user = alice;
  await context.route(`${origin}/**`, (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/auth/me') return route.fulfill({ status: user ? 200 : 401, json: { user } });
    if (pathname === '/auth/logout') { user = null; return route.fulfill({ contentType: 'text/html', body: '<h1>Signed out</h1>' }); }
    return route.fulfill({ contentType: 'text/html', body: html });
  });
  await page.goto(origin);
  await expect(page.locator('#pacct-name')).toHaveText(alice);
  const other = await context.newPage(); await other.goto(origin);
  await expect(other.locator('#pacct-name')).toHaveText(alice);
  await page.locator('#pacct a[href="/auth/logout"]').click();
  await expect(page.getByRole('heading', { name: 'Signed out' })).toBeVisible();
  await expect(other.locator('#gate')).toBeVisible();
  await expect(other.locator('#gate-title')).toHaveText('You are signed out');
});

test('a stale account page cannot send site coordinates to map tiles', async ({ page }) => {
  const html = await fs.readFile(appFile, 'utf8');
  let user = alice, tileRequests = 0;
  await page.route(`${origin}/**`, (route) => new URL(route.request().url()).pathname === '/auth/me'
    ? route.fulfill({ status: 200, json: { user } })
    : route.fulfill({ contentType: 'text/html', body: html }));
  await page.route('https://tile.openstreetmap.org/**', (route) => { tileRequests++; return route.abort(); });
  await page.goto(origin);
  await expect(page.locator('#pacct-name')).toHaveText(alice);
  await page.getByRole('button', { name: 'Community clinic campus', exact: true }).click();
  await page.locator('#modes [data-m="survey"]').click();
  for (const [field, value] of [['lat', '0'], ['lon', '0']]) {
    const input = page.locator(`[data-outdoor-field="${field}"]`);
    await input.fill(value); await input.press('Tab');
    await expect(input).toHaveValue(value);
  }
  user = bob;
  await page.locator('[data-outdoor-act="map"]').click();
  await expect(page.locator('#gate')).toBeVisible();
  expect(tileRequests).toBe(0);
});
