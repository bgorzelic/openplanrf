import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isUndoKey } from '../src/keys.js';

const key = (o = {}, target = { tagName: 'BODY' }) => ({ key: 'z', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target, ...o });

test('Ctrl+Z and Cmd+Z undo; plain Z, redo chords and text fields do not', () => {
  assert.ok(isUndoKey(key({ ctrlKey: true }))); assert.ok(isUndoKey(key({ metaKey: true, key: 'Z' })));
  assert.ok(!isUndoKey(key())); assert.ok(!isUndoKey(key({ ctrlKey: true, shiftKey: true }))); assert.ok(!isUndoKey(key({ ctrlKey: true, key: 'y' })));
  for (const t of [{ tagName: 'TEXTAREA' }, { tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT', type: 'number' }, { tagName: 'DIV', isContentEditable: true }]) assert.ok(!isUndoKey(key({ ctrlKey: true }, t)), JSON.stringify(t));
  for (const t of [{ tagName: 'INPUT', type: 'range' }, { tagName: 'INPUT', type: 'checkbox' }, { tagName: 'SELECT' }]) assert.ok(isUndoKey(key({ ctrlKey: true }, t)), JSON.stringify(t));
});

test('the planner listens for it before it drops other Ctrl chords', async () => {
  const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /function onKey\(e\) \{\n\s*if \(isUndoKey\(e\)/);
});
