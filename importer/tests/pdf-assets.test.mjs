// Scanned pages: the image decoders built into the importer, and the message when one cannot be drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { binaryData, lostImages, lostNote } from '../src/pdf-assets.mjs';
import { SCANS, DARK_PX } from './fixtures-scan.mjs';

const files = Object.fromEntries(['jbig2.wasm', 'openjpeg.wasm'].map((f) => [f, readFileSync(new URL(`../node_modules/pdfjs-dist/wasm/${f}`, import.meta.url)).toString('base64')]));
const open = async (b64, BinaryDataFactory) => {
  const task = pdfjs.getDocument({ data: Uint8Array.from(Buffer.from(b64, 'base64')), isEvalSupported: false, useWorkerFetch: false, BinaryDataFactory, verbosity: 0 }), page = await (await task.promise).getPage(1);
  const ops = await page.getOperatorList(), ids = ops.argsArray.filter((_, i) => [pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintImageMaskXObject].includes(ops.fnArray[i])).map((a) => a[0]);
  await Promise.all(ids.map((id) => new Promise((done) => page.objs.get(id, done)))); return { task, page };
};
// Dark pixels of the page's one image, whichever layout the decoder gives (1 bit or 1, 3 or 4 bytes a pixel).
function dark({ width, height, kind, data }) {
  let n = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) n += kind === pdfjs.ImageKind.GRAYSCALE_1BPP ? !(data[y * ((width + 7) >> 3) + (x >> 3)] & (128 >> (x & 7))) : data[(y * width + x) * (kind === pdfjs.ImageKind.RGB_24BPP ? 3 : 4)] < 128;
  return n;
}

for (const [kind, pdf] of Object.entries(SCANS)) test(`a ${kind} scan is decoded with what the importer carries`, async () => {
  const { task, page } = await open(pdf, binaryData(files));
  assert.equal(lostImages(page), 0); const images = [...page.objs].map(([, d]) => d); assert.equal(images.length, 1); assert.equal(dark(images[0]), DARK_PX);
  await task.destroy();
});

test('an image that cannot be decoded is counted and said', async () => {
  const bytes = Buffer.from(SCANS.jpx, 'base64'); bytes.fill(0, bytes.indexOf('/JPXDecode') + 40, bytes.length - 400); // the picture is gone, the page around it is whole
  const { task, page } = await open(bytes.toString('base64'), binaryData(files));
  assert.equal(lostImages(page), 1); assert.match(lostNote(1), /An image on this page could not be decoded/); assert.equal(lostNote(0), null);
  await task.destroy();
});
