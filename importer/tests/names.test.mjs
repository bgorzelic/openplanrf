import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textItemCentre, baseToImage, nameRoomsFromText, inferArchetype, isNameLike } from '../src/names.mjs';

// A 100 x 200 pt portrait page shown with /Rotate 90 at scale 2. pdf.js PageViewport gives [0, 2, 2, 0, 0, 0] for this case:
// canvas x = 2 * user y, canvas y = 2 * user x (user space has y up; bottom-left lands top-left). Canvas is 400 x 200 px.
const VT = [0, 2, 2, 0, 0, 0];
const frame = { baseW: 400, baseH: 200, rotation: 90, crop: { x: 10, y: 20, w: 150, h: 300 } };

test('text centre goes through the viewport, the importer rotation and the crop', () => {
  const c = textItemCentre({ str: 'Classroom', transform: [1, 0, 0, 1, 20, 50], width: 30, height: 10 }, VT);
  assert.deepEqual(c, [110, 70]); // user centre (35, 55)
  // 90 degrees clockwise maps (x, y) -> (H - y, x) = (130, 110); crop subtracts (10, 20).
  assert.deepEqual(baseToImage(c, frame), [120, 90]);
  assert.deepEqual(baseToImage([0, 0], { baseW: 400, baseH: 200, rotation: 0 }), [0, 0]);
  assert.deepEqual(baseToImage([0, 0], { baseW: 400, baseH: 200, rotation: 180 }), [400, 200]);
  assert.deepEqual(baseToImage([0, 0], { baseW: 400, baseH: 200, rotation: 270 }), [0, 400]);
});

test('text items are assigned to the room that contains them and combined into a name', () => {
  const toImg = (it) => { const [x, y] = baseToImage(textItemCentre(it, VT), frame); return { str: it.str, x, y }; };
  const items = [
    { str: 'Classroom', transform: [1, 0, 0, 1, 20, 50], width: 30, height: 10 },
    { str: '241', transform: [1, 0, 0, 1, 25, 40], width: 12, height: 10 }, // centre user (31, 45) -> image (100, 82)
    { str: 'Entrance', transform: [1, 0, 0, 1, 80, 180], width: 30, height: 10 }, // far away, outside both rooms
    { str: 'x', transform: [1, 0, 0, 1, 22, 52], width: 3, height: 3 }, // not name-like
  ].map(toImg);
  const rooms = [
    { polygon: [[80, 60], [140, 60], [140, 120], [80, 120]] },
    { polygon: [[0, 0], [50, 0], [50, 40], [0, 40]] },
  ];
  const named = nameRoomsFromText(rooms, items);
  assert.equal(named[0].name, 'Classroom 241');
  assert.equal(named[0].archetype, 'classroom');
  assert.equal(named[1], null);
});

test('number-only labels keep the number and infer no archetype', () => {
  const [r] = nameRoomsFromText([{ polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] }], [{ str: '233', x: 5, y: 5 }]);
  assert.deepEqual({ ...r, items: undefined }, { name: '233', archetype: null, words: ['233'], items: undefined });
});

test('stacked label lines join the strongest label; stray words elsewhere in the room do not', () => {
  const room = { polygon: [[0, 0], [300, 0], [300, 200], [0, 200]] };
  const it = (str, x, y, h = 12) => ({ str, x, y, box: [x - 20, y - h / 2, 40, h] });
  assert.equal(nameRoomsFromText([room], [it('Photo', 100, 90), it('Lab', 100, 106)])[0].name, 'Photo Lab');
  assert.equal(nameRoomsFromText([room], [it('RR', 260, 20), it('Classroom', 100, 90), it('226', 100, 106)])[0].name, 'Classroom 226');
  assert.equal(nameRoomsFromText([room], [it('Wood', 100, 90), it('Shop', 100, 106)])[0].archetype, 'classroom');
});

test('archetype keywords', () => {
  const cases = { 'Band Room': 'classroom', 'Choral Room': 'classroom', 'Strings Room': 'classroom', 'Main Office': 'office', Workroom: 'office',
    Storage: 'storage', 'Stor.': 'storage', 'Commons/ Lobby': 'corridor', Library: 'library', Gymnasium: 'gym', Cafeteria: 'cafeteria',
    Auditorium: 'auditorium', 'Photography Classroom': 'classroom', Mechanical: null, 'Room 12': null };
  for (const [name, want] of Object.entries(cases)) assert.equal(inferArchetype(name), want, name);
  assert.ok(isNameLike('241') && isNameLike('A101') && isNameLike('Classroom') && !isNameLike('Entrance') && !isNameLike('International'));
});
