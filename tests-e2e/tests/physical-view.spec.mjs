import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const appUrl = pathToFileURL(path.resolve(process.cwd(), '../explorer/openplan-explorer.html')).href;

test('the wheel and a drag move the 3D camera, and the signal layer finishes', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(appUrl);
  await page.getByRole('button', { name: 'Community clinic campus', exact: true }).first().click();
  await page.locator('#modes [data-m="physical"]').click();
  const label = page.locator('#stage .rl', { hasText: 'Waiting room' }), at = async () => { const b = await label.boundingBox(); return [Math.round(b.x), Math.round(b.y)].join(); };
  const settled = async () => { let a = '', b = await at(); while (a !== b) { await page.waitForTimeout(700); a = b; b = await at(); } return b; };
  const first = await settled();
  await page.mouse.move(1100, 700); await page.mouse.wheel(0, -400);
  await expect.poll(at, { message: 'wheel zooms' }).not.toBe(first);
  const zoomed = await settled();
  await page.mouse.down(); await page.mouse.move(1220, 690, { steps: 4 }); await page.mouse.up();
  await expect.poll(at, { message: 'drag orbits' }).not.toBe(zoomed);
  await page.locator('#air').evaluate((e) => e.click());
  await expect(page.locator('#airlg')).toContainText('dBm', { timeout: 60000 });
  expect(errors).toEqual([]);
});

test('a tall site opens whole, and the floor buttons open one storey at a time', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(appUrl);
  await page.getByRole('button', { name: 'New project', exact: true }).first().click();
  await page.locator('#pname').fill('Test hospital');
  await page.locator('[data-scenario="hospital-campus"]').click();
  await page.locator('#psubmit').click();
  await page.locator('#modes [data-m="physical"]').click();
  const pressed = page.locator('#floors button[aria-pressed="true"]');
  await expect(pressed).toHaveText('Outside');
  const inside = page.locator('#stage .rl', { hasText: 'Healing garden' });
  await expect(inside).toBeHidden();
  await page.getByRole('button', { name: 'Floor 1', exact: true }).click();
  await expect(pressed).toHaveText('1'); await expect(inside).toBeVisible();
  await page.evaluate(() => window.__campus.select(window.__campus.model.devices.find((d) => d.type === 'ap' && d.floor === 4).id));
  expect(errors).toEqual([]);
});

test('selecting an access point draws its antenna shape, and a source shows what it costs', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(appUrl);
  await page.getByRole('button', { name: 'Community clinic campus', exact: true }).first().click();
  await page.locator('#modes [data-m="physical"]').click();
  await page.evaluate(() => window.__campus.select(window.__campus.model.devices.find((d) => d.type === 'ap').id));
  await expect(page.locator('#lobelg')).toContainText(/Peak gain|even in every direction/);
  await page.locator('#harm').evaluate((e) => e.click());
  await expect(page.locator('#harmlg')).toContainText('No interference source is switched on');
  await page.locator('#rail button[data-t="rf"]').evaluate((e) => e.click()); // the pane is drawn when it opens
  await page.locator('#int-kind').evaluate((e) => { e.value = 'microwave'; e.dispatchEvent(new Event('change')); });
  await page.locator('#int-add').evaluate((e) => e.click());
  await expect(page.locator('#stage .rl.src')).toHaveText('Microwave oven');
  await expect(page.locator('#harmlg')).toContainText('5 GHz', { timeout: 60000 });
  expect(errors).toEqual([]);
});

test('a sentence becomes a furnished building in 3D', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(appUrl);
  await page.locator('.phero textarea, .phero input[type="text"]').first().fill('A two-storey clinic with 12 exam rooms, 4 offices, a waiting room for 40 and a parking lot');
  await page.getByRole('button', { name: 'Draft a project', exact: true }).click();
  await page.getByRole('button', { name: 'Create this project', exact: true }).click();
  await page.locator('#modes [data-m="physical"]').click();
  await expect(page.locator('#floors button[aria-pressed="true"]')).toHaveText('Outside');
  await page.getByRole('button', { name: 'Floor 1', exact: true }).click();
  await expect(page.locator('#stage .rl', { hasText: 'Parking' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a floor plan picture becomes a furnished building in 3D', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(appUrl);
  await page.locator('#pimport').click();
  const png = await page.evaluate(() => { // synthetic: a 20 x 12 m building, two rooms above one long one, 30 px to the metre
    const c = Object.assign(document.createElement('canvas'), { width: 720, height: 480 }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 720, 480); g.fillStyle = '#111';
    for (const r of [[60, 60, 600, 9], [60, 411, 600, 9], [60, 60, 9, 360], [651, 60, 9, 360], [60, 300, 120, 5], [210, 300, 240, 5], [480, 300, 180, 5], [330, 60, 5, 240]]) g.fillRect(...r);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#pfile').setInputFiles({ name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const cv = page.locator('#pimportcv'); await expect(cv).toBeVisible();
  const click = (x, y) => cv.evaluate((c, [u, v]) => { const r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + (u * r.width) / c.width, clientY: r.top + (v * r.height) / c.height, bubbles: true })); }, [x, y]);
  await click(60, 240); await click(660, 240);
  await page.locator('#prefdist').fill('20');
  await page.locator('#pdetect').click();
  await expect(page.locator('#pimportrooms li')).toHaveCount(3);
  await page.locator('#pimportroom3').selectOption('cafeteria');
  await page.locator('#pfloors').fill('2');
  await page.locator('#psubmit').click();
  await page.locator('#modes [data-m="physical"]').click();
  await expect(page.locator('#floors button[aria-pressed="true"]')).toHaveText('Outside');
  await page.getByRole('button', { name: 'Floor 2', exact: true }).click();
  await expect(page.locator('#stage .rl', { hasText: 'Cafeteria' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
