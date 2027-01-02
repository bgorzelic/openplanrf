import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pageFor, isOurs, isWeb } from './rules.js';

test('only the three packed pages are served', () => {
  for (const page of ['planner.html', 'importer.html', 'LICENSES.txt']) assert.equal(pageFor(`openplanrf://app/${page}`).file, page);
  assert.equal(pageFor('openplanrf://app/planner.html#open=clinic-campus').file, 'planner.html');
  for (const url of ['openplanrf://app/', 'openplanrf://app/main.js', 'openplanrf://app/../main.js', 'openplanrf://app/%2e%2e/main.js', 'openplanrf://other/planner.html', 'openplanrf://app/constructor', 'file:///etc/passwd', 'https://app/planner.html', 'nonsense']) assert.equal(pageFor(url), null, url);
});
test('a web link goes to the browser, and nothing else leaves the window', () => {
  assert.ok(isOurs('openplanrf://app/importer.html')); assert.ok(!isOurs('https://openplanrf.com/'));
  assert.ok(isWeb('https://openplanrf.com/'));
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'ms-settings:', 'openplanrf://app/planner.html', '']) assert.ok(!isWeb(url), url);
});
test('every page comes with limits on what it may load', () => {
  for (const page of ['planner.html', 'importer.html', 'LICENSES.txt']) assert.match(pageFor(`openplanrf://app/${page}`).headers['content-security-policy'], /^default-src 'none'/);
  assert.doesNotMatch(pageFor('openplanrf://app/planner.html').headers['content-security-policy'], /eval/);
});
test('the app icon is there', () => assert.ok(existsSync(new URL('build/icon.png', import.meta.url)) && readFileSync(new URL('build/icon.png', import.meta.url)).length > 1000));
