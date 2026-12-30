// One mark and one spelling of the name on every page this repository serves (DESIGN.md, Brand mark).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import gate from '../../middleware.js';

const root = new URL('../../', import.meta.url), read = (f) => readFileSync(new URL(f, root), 'utf8');
const inner = (svg) => svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/)[1], mark = inner(read('brand/openplanrf-mark.svg'));
const icon = (html) => inner(decodeURIComponent(html.match(/<link rel="icon"[^>]*href="data:image\/svg\+xml,([^"]*)"/)[1]));
const pages = { 'explorer/template.html': 2, 'importer/template.html': 1, 'explorer/glasses-template.html': 0 };

test('every page draws the mark in brand/', () => {
  for (const [file, headers] of Object.entries(pages)) {
    const html = read(file), drawn = [...html.matchAll(/<svg class="mark"[^>]*>[\s\S]*?<\/svg>/g)];
    assert.equal(icon(html), mark, `${file}: tab icon`);
    assert.equal(drawn.length, headers, `${file}: header marks`);
    for (const [svg] of drawn) assert.equal(inner(svg), mark, `${file}: header mark`);
  }
});

test('the sign-in page has the mark and the name', async () => {
  const html = await (await gate(new Request('https://x.test/auth/logout'))).text();
  assert.equal(icon(html), mark); assert.ok(html.includes(mark) && html.includes('OpenplanRF'));
});

test('the name is written OpenplanRF', () => {
  const src = readdirSync(new URL('explorer/src/', root)).map((f) => `explorer/src/${f}`);
  for (const file of [...Object.keys(pages), 'middleware.js', ...src]) assert.doesNotMatch(read(file), /Openplan RF|Openplan WLAN|Open Plan/, file);
});
