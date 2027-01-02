import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReadings } from '../src/rooms.mjs';

test('reads rooms and levels, and keeps an unmeasured room', () => {
  assert.deepEqual(parseReadings('room,dbm\nLobby,-52\nLab,\n'), [
    { room: 'Lobby', dbm: -52 },
    { room: 'Lab', dbm: null },
  ]);
});
