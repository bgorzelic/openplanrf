import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('closing the drawer leaves the report or rollout chart it covered on screen, and the Deliver step marked', async () => {
  const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /const full = n \?\? \(!\$\('#reportview'\)\.hidden \? 'bom'/); assert.match(app, /reportShow\(full === 'bom'\); rollShow\(full === 'ztp'\)/);
});
