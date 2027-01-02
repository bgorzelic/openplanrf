// Bundle the importer and pdf.js into one self-contained offline HTML file. Run: node build.mjs [out.html] [--debug]
// --debug keeps the source readable in the browser's developer tools (source map, nothing minified). Never publish that build.
// The pdf.js worker (shipped pdf.worker.min.mjs, Apache-2.0) is inlined as a string and started from a Blob URL at runtime;
// the web-ifc wasm (MPL-2.0) is inlined as base64 the same way, and so are the two image decoders of pdf.js (JBIG2 and CCITT, JPEG 2000) that scanned PDFs need.
import { build, transform } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { lookCss } from './src/looks.mjs';
// Binding typefaces (fonts/README.md, OFL-1.1) embedded as data URIs so the single file works offline and under a font-src data: CSP.
const fontCss = (dir) => {
  const f = (name) => `url(data:font/woff2;base64,${readFileSync(`${dir}/${name}`).toString('base64')}) format('woff2')`;
  return [
    `@font-face{font-family:Archivo;font-style:normal;font-weight:500 800;font-stretch:75% 100%;font-display:swap;src:${f('archivo-latin.woff2')}}`,
    `@font-face{font-family:"IBM Plex Sans";font-style:normal;font-weight:100 700;font-display:swap;src:${f('ibm-plex-sans-latin.woff2')}}`,
    `@font-face{font-family:"IBM Plex Mono";font-style:normal;font-weight:400;font-display:swap;src:${f('ibm-plex-mono-400-latin.woff2')}}`,
    `@font-face{font-family:"IBM Plex Mono";font-style:normal;font-weight:500;font-display:swap;src:${f('ibm-plex-mono-500-latin.woff2')}}`,
  ].join('\n');
};

// Rebuilt as a classic script: Chrome refuses to start a module worker from a Blob on a page opened as a file.
const workerSource = (await transform(readFileSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'utf8'), { format: 'iife', minify: true, legalComments: 'inline', define: { 'import.meta.url': 'self.location.href' } })).code;
const inlineWorker = {
  name: 'inline-pdf-worker',
  setup(b) {
    b.onResolve({ filter: /^virtual:pdf-worker$/ }, () => ({ path: 'pdf-worker', namespace: 'inline' }));
    b.onLoad({ filter: /^pdf-worker$/, namespace: 'inline' }, () => ({ contents: `export default ${JSON.stringify(workerSource)};`, loader: 'js' }));
    // web-ifc (MPL-2.0, unmodified): its single-threaded wasm is inlined as base64 and handed to IfcAPI.Init via a Blob URL.
    b.onResolve({ filter: /^virtual:web-ifc-wasm$/ }, () => ({ path: 'web-ifc-wasm', namespace: 'inline' }));
    b.onLoad({ filter: /^web-ifc-wasm$/, namespace: 'inline' }, () => ({ contents: `export default ${JSON.stringify(readFileSync('node_modules/web-ifc/web-ifc.wasm').toString('base64'))};`, loader: 'js' }));
    b.onResolve({ filter: /^virtual:pdf-decoders$/ }, () => ({ path: 'pdf-decoders', namespace: 'inline' }));
    b.onLoad({ filter: /^pdf-decoders$/, namespace: 'inline' }, () => ({ contents: `export default ${JSON.stringify(Object.fromEntries(['jbig2.wasm', 'openjpeg.wasm'].map((f) => [f, readFileSync(`node_modules/pdfjs-dist/wasm/${f}`).toString('base64')])))};`, loader: 'js' }));
  },
};
const debug = process.argv.includes('--debug');
const out = await build({
  entryPoints: ['src/app.js'], bundle: true, minify: !debug, sourcemap: debug && 'inline', format: 'iife', target: 'es2022', write: false, legalComments: 'eof', plugins: [inlineWorker], logLevel: 'warning',
});
const js = out.outputFiles[0].text;
if (js.includes('<!--')) console.warn('warning: bundle contains "<!--", which can confuse the HTML parser inside <script>');
const html = readFileSync('template.html', 'utf8').replace('/*__FONTS__*/', () => fontCss('../fonts')).replace('/*__LOOK__*/', lookCss).replace('/*__BUNDLE__*/', () => js.replace(/<\/script/gi, '<\\/script'));
// OCR assets (tesseract.js worker and SIMD-LSTM core, Apache-2.0, unmodified; English LSTM model 4.0.0_best_int from
// @tesseract.js-data/eng) go in inert base64 blocks that the page decodes only when OCR is first used.
const ocrAssets = [
  ['ocr-worker', 'node_modules/tesseract.js/dist/worker.min.js'],
  ['ocr-core', 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['ocr-eng', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
].map(([id, f]) => `<script type="application/octet-stream" id="${id}">${readFileSync(f).toString('base64')}</script>`).join('\n');
const htmlOut = html.replace('<!--__OCR_ASSETS__-->', () => ocrAssets);
console.log('OCR assets', Math.round(ocrAssets.length / 1024), 'KB');
const target = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'plan-import.html';
writeFileSync(target, htmlOut);
console.log(target, Math.round(htmlOut.length / 1024), 'KB');
