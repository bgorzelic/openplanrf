// Bundle three.js and the app into one self-contained HTML. Run: node build.mjs [model.json] [out.html] [--hosted]
// Without --hosted this is the offline build: it works from a file or a plain web server with no accounts. The hosted build (site/build.mjs) opens
// nothing until the sign-in gate names the account.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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
const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, legalComments: 'none' });
const hosted = process.argv.includes('--hosted'), [model = 'model.json', out2 = 'openplan-explorer.html'] = process.argv.slice(2).filter((a) => a !== '--hosted');
// Offline stays single-file. Hosted loads the tools on demand without sending a drawing.
const dir = mkdtempSync(join(tmpdir(), 'openplan-import-'));
let embedded = '';
try {
  const tools = join(hosted ? dirname(resolve(out2)) : dir, 'drawing-tools.txt');
  execFileSync(process.execPath, ['build.mjs', tools, '--embedded'], { cwd: '../importer', stdio:'inherit' });
  if (!hosted) embedded = gzipSync(readFileSync(tools)).toString('base64');
} finally { rmSync(dir, {recursive:true, force:true}); }
const html = readFileSync('template.html', 'utf8')
  .replace('/*__DRAWING_TOOLS__*/', () => embedded)
  .replace('/*__FIELD_STYLE__*/', () => readFileSync('field/review.css', 'utf8'))
  .replace('data-build="hosted"', `data-build="${hosted ? 'hosted' : 'offline'}"`)
  .replace('/*__FONTS__*/', () => fontCss('../fonts'))
  .replace('/*__MODEL__*/', () => readFileSync(model, 'utf8'))
  .replace('/*__BUNDLE__*/', () => out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
writeFileSync(out2, html);
console.log(out2, Math.round(html.length / 1024), 'KB');
