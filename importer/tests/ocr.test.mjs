import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordsToLines, parseOcrJson, combineSources, proposeNames, estimateTextHeight, LOW_CONFIDENCE } from '../src/ocr.mjs';

const W = (text, conf, x0, y0, x1, y1) => ({ text, conf, x0, y0, x1, y1 });

test('words merge into lines by row and gap; separate labels stay separate', () => {
  const lines = wordsToLines([W('Room', 90, 60, 20, 90, 30), W('Band', 95, 20, 20, 52, 30), W('102', 60, 30, 34, 50, 44), W('Office', 88, 300, 20, 340, 30)]);
  assert.deepEqual(lines.map((l) => [l.str, l.conf]), [['Band Room', 90], ['Office', 88], ['102', 60]]);
  assert.deepEqual(lines[0].box, [20, 20, 70, 10]);
});

test('Vision helper JSON parses and scales to working-image pixels', () => {
  const items = parseOcrJson(JSON.stringify([{ text: ' Classroom ', confidence: 99.5, box: [100, 40, 80, 20] }, { text: '', confidence: 10, box: [0, 0, 1, 1] }, { bad: 1 }]), 0.5);
  assert.deepEqual(items, [{ str: 'Classroom', conf: 100, x: 70, y: 25, box: [50, 20, 40, 10] }]);
  assert.throws(() => parseOcrJson('{"x":1}'), /expected an array/);
  assert.equal(parseOcrJson({ results: [{ text: 'A', confidence: 50, box: [0, 0, 2, 2] }] }).length, 1);
});

test('PDF text wins over OCR where both read the same label; OCR adds the words the PDF lacks', () => {
  const room = { polygon: [[0, 0], [200, 0], [200, 100], [0, 100]] };
  const pdf = [{ str: '241', x: 100, y: 62 }];
  const ocr = [{ str: 'Classroom', conf: 91, x: 100, y: 45, box: [70, 40, 60, 10] }, { str: '24l', conf: 40, x: 100, y: 62, box: [90, 57, 20, 10] }];
  const items = combineSources(pdf, ocr);
  assert.deepEqual(items.map((t) => [t.str, t.source]), [['241', 'pdf-text'], ['Classroom', 'ocr']]);
  const [p] = proposeNames([room], items);
  assert.equal(p.name, 'Classroom 241'); assert.equal(p.archetype, 'classroom'); assert.equal(p.conf, 91); assert.equal(p.low, false);
  assert.deepEqual(p.sources.sort(), ['ocr', 'pdf-text']);
});

test('low-confidence OCR is flagged; rooms without text get no proposal', () => {
  const rooms = [{ polygon: [[0, 0], [100, 0], [100, 100], [0, 100]] }, { polygon: [[200, 0], [300, 0], [300, 100], [200, 100]] }];
  const out = proposeNames(rooms, [{ str: 'Choral Room', conf: LOW_CONFIDENCE - 5, x: 50, y: 50, source: 'ocr' }]);
  assert.equal(out.length, 1); assert.equal(out[0].roomIndex, 0); assert.equal(out[0].low, true); assert.equal(out[0].archetype, 'classroom');
});

test('text height estimate from small blobs inside rooms', () => {
  const w = 200, h = 100, m = new Uint8Array(w * h);
  for (let k = 0; k < 9; k++) for (let y = 40; y < 50; y++) for (let x = 20 + k * 12; x < 26 + k * 12; x++) m[y * w + x] = 1; // nine 6x10 glyphs
  for (let x = 0; x < w; x++) m[5 * w + x] = 1; // a wall line, not text
  assert.equal(estimateTextHeight(m, w, h, [{ polygon: [[0, 20], [200, 20], [200, 100], [0, 100]] }]), 10);
  assert.equal(estimateTextHeight(m, w, h, [{ polygon: [[0, 60], [10, 60], [10, 70], [0, 70]] }]), null);
});
