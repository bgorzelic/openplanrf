import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { blankProfile, profilePath } from '../tools/new-profile.mjs';

test('a new record has no figure in it, and every gap says why', () => {
  const seen = [], visit = (o) => { if (!o || typeof o !== 'object') return; if ('value' in o) { seen.push(o); return; } Object.values(o).forEach(visit); };
  visit(blankProfile('Maker', 'Model 1'));
  assert.ok(seen.length > 15);
  for (const o of seen) { assert.equal(o.value, null); assert.equal(o.source, null); assert.ok(o.note); }
});
test('it has the same fields as a record in use', () => {
  const used = JSON.parse(readFileSync(new URL('../profiles/ubiquiti/u7-pro.json', import.meta.url), 'utf8')), blank = blankProfile('Maker', 'Model 1');
  assert.deepEqual(Object.keys(blank).sort(), Object.keys(used).sort());
  assert.deepEqual(blank.radios.map((r) => Object.keys(r).sort()), used.radios.map((r) => Object.keys(r).sort()));
});
test('the file name is safe on every system', () => assert.equal(profilePath('HPE Aruba Networking', 'AP-735 (US)'), 'engine/profiles/hpe-aruba-networking/ap-735-us.json'));
