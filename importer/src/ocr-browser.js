// Offline tesseract.js (naptha/tesseract.js, Apache-2.0, unmodified). Its worker, core (SIMD LSTM build, wasm inlined) and the
// English LSTM model are embedded in the HTML as inert base64 <script type="application/octet-stream"> blocks and only decoded
// when the user asks for OCR. Nothing is fetched from the network.
import { createWorker, PSM, OEM } from 'tesseract.js';

const text64 = (id) => { const el = document.getElementById(id); if (!el) throw new Error(`OCR asset ${id} is missing from this build`); return el.textContent.trim(); };
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// The worker fetches `${langPath}/eng.traineddata.gz`. A data: URL ending in '#' turns that suffix into an ignored fragment,
// so the embedded model is read without any network request. (tesseract.js 7 mis-joins in-memory {code, data} languages
// in initialize, so that documented route fails.)
// The core goes in the same script, ahead of the worker, which then finds TesseractCore defined and loads nothing. Loading it from a
// second Blob URL fails when the page is opened as a file.
const workerUrl = () => URL.createObjectURL(new Blob([bytes(text64('ocr-core')), '\n', bytes(text64('ocr-worker'))], { type: 'text/javascript' }));

export async function startTesseract(onProgress) {
  if (!WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])))
    throw new Error('This browser has no WebAssembly SIMD, which the embedded OCR engine needs');
  const worker = await createWorker('eng', OEM.LSTM_ONLY, { workerPath: workerUrl(), corePath: 'in-worker.js', langPath: `data:application/gzip;base64,${text64('ocr-eng')}#`, workerBlobURL: false, cacheMethod: 'none', gzip: true, logger: onProgress });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' });
  return worker;
}

// Words with confidence and boxes, in the pixels of `canvas`.
export async function recognizeWords(worker, canvas) {
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
  const words = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) for (const w of l.words ?? [])
    words.push({ text: w.text, conf: w.confidence, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
  return words;
}
