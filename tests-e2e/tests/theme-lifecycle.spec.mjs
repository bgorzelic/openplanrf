import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const appUrl = pathToFileURL(path.resolve(process.cwd(), '../explorer/openplan-explorer.html')).href;

test('switching themes retains one physical scene label per room', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto(appUrl);
  await page.getByRole('button', { name: 'Demo campus', exact: true }).click();
  await page.locator('#modes [data-m="physical"]').click();
  await page.getByRole('button', { name: 'Floor 1', exact: true }).click(); // a tall site opens from outside, where rooms have no labels
  const labels = page.locator('#stage .rl');
  await expect.poll(() => labels.count(), { timeout: 20000 }).toBeGreaterThan(0);
  const initial = await labels.count();
  for (let i = 0; i < 3; i++) {
    await page.locator('header [data-theme-switch]').click();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await labels.count(), `room label count after theme toggle ${i + 1}`).toBe(initial);
  }
});
