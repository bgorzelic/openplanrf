import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KNOBS, KNOB_GROUPS, KNOB_BY_ID, DOCUMENTED_DEFAULTS, findKnob, knobsByGroup } from '../src/knobs.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { AUTO_DEFAULTS, CH_DEFAULTS } from '../src/autoplace.js';
import { DEFAULT_REQ } from '../src/heatmap.js';
import { DEFAULT_ROLLOUT } from '../src/rollout.js';
import { POINT_FLOOR, MIN_BAND } from '../src/calibration.js';

const ids = new Set(KNOBS.map((k) => k.id));

// The drift guard: a default in the code with no catalogue entry fails the build. This is what keeps
// the Reference pane and docs/KNOBS.md from becoming decoration.
test('every engine and app default has a documented knob', () => {
  const sources = [
    ['DEFAULT_RF', DEFAULT_RF],
    ['AUTO_DEFAULTS', AUTO_DEFAULTS],
    ['CH_DEFAULTS', CH_DEFAULTS],
    ['DEFAULT_REQ', DEFAULT_REQ],
    ['DEFAULT_ROLLOUT', DEFAULT_ROLLOUT],
  ];
  for (const [name, obj] of sources) for (const key of Object.keys(obj)) assert.ok(ids.has(key), `${name}.${key} has no entry in knobs.js`);
  for (const key of ['POINT_FLOOR', 'MIN_BAND']) assert.ok(ids.size && DOCUMENTED_DEFAULTS.CALIBRATION.includes(key));
  assert.ok(ids.has('POINT_FLOOR') && ids.has('MIN_BAND'));
  assert.equal(typeof POINT_FLOOR, 'number');
  assert.equal(typeof MIN_BAND, 'number');
});

test('every knob carries the fields the pane and the agent render', () => {
  for (const k of KNOBS) {
    for (const field of ['id', 'group', 'label', 'control', 'default', 'range', 'kind', 'affects', 'effect', 'source']) {
      assert.ok(typeof k[field] === 'string' && k[field].length > 0, `${k.id}.${field}`);
    }
    assert.ok(['what-if', 'design', 'model', 'process'].includes(k.kind), k.id);
    assert.ok(['design', 'testing', 'both'].includes(k.affects), k.id);
  }
});

test('ids and groups are unique and every knob belongs to a declared group', () => {
  assert.equal(new Set(KNOBS.map((k) => k.id)).size, KNOBS.length);
  assert.equal(new Set(KNOB_GROUPS.map((g) => g.id)).size, KNOB_GROUPS.length);
  const groups = new Set(KNOB_GROUPS.map((g) => g.id));
  for (const k of KNOBS) assert.ok(groups.has(k.group), `${k.id} -> ${k.group}`);
});

test('the documented coverage list cannot name a knob that does not exist', () => {
  for (const [source, keys] of Object.entries(DOCUMENTED_DEFAULTS)) for (const k of keys) assert.ok(ids.has(k), `${source}.${k}`);
});

test('findKnob matches an id, a label and rejects a sentence with no knob', () => {
  assert.equal(findKnob('what does noiseRise do')?.id, 'noiseRise');
  assert.equal(findKnob('explain Clients per AP')?.id, 'clientsPerAp');
  assert.equal(findKnob('what is failing')?.id ?? null, null);
});

test('docs/KNOBS.md exists and contains every knob id and group', () => {
  const md = readFileSync(new URL('../../docs/KNOBS.md', import.meta.url), 'utf8');
  for (const k of KNOBS) assert.ok(md.includes(`\`${k.id}\``), `docs/KNOBS.md is missing ${k.id}`);
  for (const g of KNOB_GROUPS) assert.ok(md.includes(`## ${g.label}`), `docs/KNOBS.md is missing group ${g.label}`);
  assert.ok(md.includes('## Offsets'));
});

test('the Reference pane is generated from the catalogue, not hand-copied', () => {
  const ref = readFileSync(new URL('../src/reference-ui.js', import.meta.url), 'utf8');
  assert.match(ref, /from '\.\/knobs\.js'/);
  assert.match(ref, /KNOBS\.filter/);
  assert.match(ref, /OFFSETS/);
  // Catalogue prose must live in knobs.js, not be duplicated into the renderer.
  assert.doesNotMatch(ref, /Adds to NF 7 dB|Divides each room archetype|Absorbs the measuring instrument/);
});
