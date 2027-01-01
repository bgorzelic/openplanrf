// The suite checks itself: nothing may quietly stop being tested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS } from '../../explorer/src/projects.js';
import { AREAS } from '../run.mjs';
import { GROUPS } from '../lib/designs.mjs';
import { differences, pinned } from '../lib/pin.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url)), DIRS = ['engine/tests', 'explorer/tests', 'importer/tests', 'site/tests', 'regression/tests'];
const all = () => DIRS.flatMap((d) => readdirSync(join(root, d)).filter((f) => f.endsWith('.test.mjs')).map((f) => `${d}/${f}`));

// Screen code that needs a real browser. tests-e2e/ opens the built planner; the importer's screen has no browser test yet.
const BROWSER_ONLY = {
  'explorer/src/agent-panel.js': 'planner screen', 'explorer/src/app.js': 'planner screen', 'explorer/src/floorplan-ui.js': 'planner screen', 'explorer/src/glasses.js': 'glasses page', 'explorer/src/hero-ui.js': 'planner screen',
  'explorer/src/main.js': 'start of the planner', 'explorer/src/projects-ui.js': 'planner screen', 'explorer/src/reference-ui.js': 'planner screen', 'explorer/src/shade.js': '3D drawing', 'explorer/src/showcase.js': '3D drawing', 'explorer/src/volume.js': '3D drawing',
  'importer/src/app.js': 'importer screen', 'importer/src/ocr-browser.js': 'text recognition in the browser', 'importer/src/theme.js': 'importer screen',
};

function reached() {
  const seen = new Set(), walk = (file) => {
    if (seen.has(file) || !existsSync(file)) return; seen.add(file);
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(/(?:from\s*|import\s*\(?\s*)['"`](\.[^'"`?]+)/g)) walk(resolve(dirname(file), spec));
  };
  for (const t of all().filter((f) => f !== 'regression/tests/suite.test.mjs')) walk(join(root, t));
  return new Set([...seen].map((f) => relative(root, f)));
}

test('every test file belongs to exactly one area, so "everything" means everything', () => {
  assert.deepEqual(Object.values(AREAS).flatMap((files) => files()).sort(), all().sort());
});
test('every source file is used by a test, or is listed as needing a browser', () => {
  const seen = reached(), files = ['engine/src', 'explorer/src', 'importer/src'].flatMap((d) => readdirSync(join(root, d)).filter((f) => /\.m?js$/.test(f)).map((f) => `${d}/${f}`));
  assert.deepEqual(files.filter((f) => !seen.has(f) && !BROWSER_ONLY[f]), [], 'these files have no test: add one, or list the file in BROWSER_ONLY with the reason');
  assert.deepEqual(Object.keys(BROWSER_ONLY).filter((f) => !files.includes(f) || seen.has(f)), [], 'these no longer need the exception: take them out of BROWSER_ONLY');
});
test('every template has pinned results, and no pinned file is left over', () => {
  const ids = Object.values(GROUPS).flat(); assert.deepEqual(['demo', ...SCENARIOS.map((s) => s.id)].filter((id) => id !== 'blank' && !ids.includes(id)), [], 'add these templates to GROUPS in regression/lib/designs.mjs');
  const sources = readdirSync(join(root, 'regression/tests')).map((f) => readFileSync(join(root, 'regression/tests', f), 'utf8')).join('\n');
  const left = readdirSync(join(root, 'regression/pinned')).map((f) => f.replace('.json', '')).filter((n) => !(n.startsWith('design-') ? ids.includes(n.slice(7)) : sources.includes(`'${n}'`) || (n.startsWith('importer-picture-') && sources.includes(`'${n.slice(17)}'`)))); assert.deepEqual(left, []);
});
test('no test is switched off', () => {
  const off = all().filter((f) => f !== 'regression/tests/suite.test.mjs' && /\b(test|it|describe)\.(skip|only|todo)\b|\b(skip|only|todo):\s*true/.test(readFileSync(join(root, f), 'utf8'))); assert.deepEqual(off, []);
});
test('a changed, missing or extra result is reported with its old and new value', () => {
  assert.deepEqual(differences({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [1, 3] }, d: null }), ['b.c.1: 2 -> 3', 'd: absent -> null']); assert.deepEqual(differences({ a: 1 }, { a: 1 }), []);
  assert.throws(() => pinned('no-such-result', 1, { update: false }), /does not exist yet.*--update/);
  const office = JSON.parse(readFileSync(join(root, 'regression/pinned/design-office.json'), 'utf8')); office.coverage[0].bands['5'].primary -= 0.1;
  assert.throws(() => pinned('design-office', office, { update: false }), /coverage\.0\.bands\.5\.primary: 96\.2 -> /);
});
