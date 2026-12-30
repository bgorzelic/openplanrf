import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const template = readFileSync(join(root, 'template.html'), 'utf8'), app = readFileSync(join(root, 'src/app.js'), 'utf8');

test('RF verdict badges: only a fail is a filled badge; watch is a small dashed ring with no glyph, down stays grey', () => {
  assert.match(template, /\.rfb\[data-s=fail\]\{background:var\(--bad\)\}/);
  const warn = template.match(/\.rfb\[data-s=warn\]\{([^}]*)\}/)[1];
  assert.match(warn, /width:11px/); assert.match(warn, /background:var\(--panel\)/); assert.match(warn, /border:2px dashed var\(--warn\)/);
  assert.match(app, /warn: \['', 'watch'\]/); assert.ok(!/warn: \['!'/.test(app));
  assert.match(app, /fail: \['×', 'fail'\]/);
});
test('a verdict is never colour alone: the badge keeps its accessible name and title', () => {
  assert.match(app, /title: `\$\{w\.id\}: RF \$\{g\[1\]\}`, 'aria-label': `\$\{w\.id\} RF \$\{g\[1\]\}`/);
});
