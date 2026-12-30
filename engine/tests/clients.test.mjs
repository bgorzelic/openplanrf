import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLIENT_RADIOS, CLIENT_TX_DBM } from '../src/clients.mjs';

test('every client row has a source label and a URL', () => { for (const c of CLIENT_RADIOS) { assert.ok(['V', 'S'].includes(c.src), c.id); assert.match(c.url, /^https:\/\//, c.id); } });
test('only 6E and 7 parts report 6 GHz, and none exceeds 2 streams except where unknown', () => {
  for (const c of CLIENT_RADIOS) assert.ok(c.streams <= 2, c.id);
  assert.deepEqual(CLIENT_RADIOS.filter((c) => c.sixGhz).map((c) => c.id).sort(), ['intel-ax210-211', 'intel-be200', 'ipad-wifi6e']);
});
test('every client row names its PHY generation: Wi-Fi 5 parts are ac, Wi-Fi 6/6E ax, Wi-Fi 7 be', () => {
  const s = Object.fromEntries(CLIENT_RADIOS.map((c) => [c.id, c.std]));
  assert.deepEqual([s.qca6174a, s['ipad-wifi5'], s['intel-ax200-201'], s.mt7921, s['intel-ax210-211'], s['intel-be200']], ['ac', 'ac', 'ax', 'ax', 'ax', 'be']);
  for (const c of CLIENT_RADIOS) assert.ok(['ac', 'ax', 'be'].includes(c.std), c.id);
});
test('client transmit power range is ordered', () => assert.ok(CLIENT_TX_DBM.low < CLIENT_TX_DBM.typical && CLIENT_TX_DBM.typical < CLIENT_TX_DBM.high));
