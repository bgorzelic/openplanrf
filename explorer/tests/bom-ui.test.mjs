import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { bomPaneHtml, readBomEdits, writeBomEdits } from '../src/bom-ui.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const m = JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
const template = readFileSync(join(root, 'template.html'), 'utf8');

test('the pane shows one table per section with a labelled quantity field for every row', () => {
  const h = bomPaneHtml(m, []);
  for (const t of ['Access points', 'Switches', 'Uplinks', 'Cabling', 'Power (PoE)', 'Other devices']) assert.ok(h.includes(`<h3>${t}</h3>`), t);
  assert.match(h, /<input[^>]*data-bom-key="ap:REF-AP"[^>]*aria-label="Quantity for REF-AP"[^>]*value="72"/);
  assert.match(h, /Quantities follow the design; edits are overrides\./);
  for (const act of ['copy', 'csv', 'reset']) assert.ok(h.includes(`data-bom-act="${act}"`), act);
  assert.ok(!/undefined|NaN/.test(h));
});

test('reference rows are labelled as assumptions', () => {
  assert.match(bomPaneHtml(m, []), /Reference profile: typical values, an assumption/);
});

test('an edited row shows its derived value, a hidden row can be restored, and user text is escaped', () => {
  const h = bomPaneHtml(m, [{ key: 'ap:REF-AP', qty: 70, note: '<b>spares</b> & more' }, { key: 'cable:longest', hidden: true }]);
  assert.match(h, /value="70"/); assert.match(h, /derived 72/);
  assert.match(h, /&lt;b&gt;spares&lt;\/b&gt; &amp; more/); assert.ok(!h.includes('<b>spares</b>'));
  assert.match(h, /data-bom-show="cable:longest"/);
});

test('warnings and orphaned edits are shown, not hidden', () => {
  const x = structuredClone(m); x.devices.push({ id: 'X-AP-1', type: 'ap', model: 'ACME-UNKNOWN', pos: [0, 0, 0], floor: 1 });
  const h = bomPaneHtml(x, [{ key: 'gone:row', qty: 3 }]);
  assert.match(h, /ACME-UNKNOWN/); assert.match(h, /no longer in the design/i); assert.match(h, /data-bom-drop="gone:row"/);
});

test('edits persist per project and survive a bad store', () => {
  const mem = new Map(), ls = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(readBomEdits(ls, 'p1'), []);
  writeBomEdits(ls, 'p1', [{ key: 'ap:REF-AP', qty: 70 }]);
  assert.deepEqual(readBomEdits(ls, 'p1'), [{ key: 'ap:REF-AP', qty: 70 }]);
  assert.deepEqual(readBomEdits(ls, 'p2'), []);
  mem.set('openplan.bomEdits.bad', '{not json'); assert.deepEqual(readBomEdits(ls, 'bad'), []);
  const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(readBomEdits(denied, 'p1'), []); assert.doesNotThrow(() => writeBomEdits(denied, 'p1', []));
});

test('the workspace has a BOM tool on the rail and a pane for it', () => {
  assert.match(template, /data-t="bom"[^>]*title="Bill of materials/);
  assert.match(template, /id="pane-bom"/); assert.match(template, /id="bomview"/); assert.match(template, /id="i-bom"/);
});
