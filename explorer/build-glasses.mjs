// Build the glasses view for one design: a self-contained, read-only HTML page (three.js, the scenes and the design inlined).
//   node build-glasses.mjs <design.json> [out.html] [--project <id or name>] [--publish <dir> [--key-file <file>] [--origin <https://host>]]
// <design.json> is a model, a project, or the explorer's project store (see unwrapDesign). With --publish the page is also copied into a
// directory that a relay serves as private pages, one key per file: key = first 24 hex of HMAC-SHA256(secret, "app:" + file name). The
// secret is read from --key-file at publish time and is never written into the page; the printed link is the read-only view key.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { basename, join } from 'node:path';
import { unwrapDesign } from './src/glasses-core.js';

const args = process.argv.slice(2), flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const project = flag('--project'), publish = flag('--publish'), keyFile = flag('--key-file'), origin = flag('--origin');
if (!args[0]) { console.error('usage: node build-glasses.mjs <design.json> [out.html] [--project <id or name>] [--publish <dir> [--key-file <file>] [--origin <https://host>]]'); process.exit(2); }
const { name, model } = unwrapDesign(JSON.parse(readFileSync(args[0], 'utf8')), project);
const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'design', outFile = args[1] || `openplan-glasses-${slug}.html`;
const inline = (v) => JSON.stringify(v).replace(/</g, '\\u003c'); // a "</script" inside the design cannot close the tag
const out = await build({ entryPoints: [new URL('./src/glasses.js', import.meta.url).pathname], bundle: true, minify: true, format: 'iife', write: false, legalComments: 'none' });
const html = readFileSync(new URL('./glasses-template.html', import.meta.url), 'utf8')
  .replace('/*__NAME__*/', () => inline(name)).replace('/*__MODEL__*/', () => inline(model))
  .replace('/*__BUNDLE__*/', () => out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
writeFileSync(outFile, html);
console.log(outFile, Math.round(html.length / 1024), 'KB', `· ${model.rooms.length} rooms, ${model.devices.filter((d) => d.type === 'ap').length} APs`);
if (publish) {
  const file = basename(outFile); mkdirSync(publish, { recursive: true }); copyFileSync(outFile, join(publish, file)); console.log('published', join(publish, file));
  if (keyFile) { const key = createHmac('sha256', readFileSync(keyFile, 'utf8').trim()).update(`app:${file}`).digest('hex').slice(0, 24); console.log(`view link: ${(origin || '').replace(/\/+$/, '')}/private/${file}?k=${key}#ui`); }
}
