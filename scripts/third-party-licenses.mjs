// Write one text file with this project's license and notice, and the full license of every package and typeface built into the two apps.
// Run after `npm ci` in explorer/ and importer/: node scripts/third-party-licenses.mjs <out.txt>. Fails when a license file is missing.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), read = (p) => readFileSync(join(root, p), 'utf8').trim();
const parts = [['OpenplanRF', `${read('NOTICE')}\n\n${read('LICENSE')}`]];
// esbuild only builds the apps and is not part of them.
const SKIP = /^(@esbuild\/|esbuild$|@napi-rs\/)/;
// Packages that ship no license file: the text from their source repository, kept in scripts/license-texts/ with its address.
// A first line "License: ..." there replaces the label from package.json, for a package whose declared license is not the one its content is under.
const kept = (name) => { const p = `scripts/license-texts/${name.replace('/', '__')}.txt`; return existsSync(join(root, p)) ? read(p) : null; };
// Parts inside a package that come from someone else: their license files, beside the package's own. pdf.js ships its image decoders this way.
const INSIDE = { 'pdfjs-dist': ['wasm/LICENSE_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG'] };
for (const app of ['explorer', 'importer']) {
  const lock = JSON.parse(read(`${app}/package-lock.json`)).packages;
  for (const [path, info] of Object.entries(lock)) {
    const name = path.split('node_modules/').pop();
    if (!path || info.dev || SKIP.test(name)) continue;
    const dir = join(root, app, path);
    if (!existsSync(dir)) { if (info.optional) continue; throw new Error(`${app}/${path} is not installed: run npm ci`); }
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')), kind = pkg.license ?? pkg.licenses?.map((l) => l.type).join(', ');
    const text = file ? readFileSync(join(dir, file), 'utf8').trim() : kept(name);
    if (!text) throw new Error(`${name} ships no license file: add its text as scripts/license-texts/${name.replace('/', '__')}.txt`);
    parts.push([`${name} ${info.version} (${(!file && text.match(/^License: (.+)/)?.[1]) || (kind ?? 'see text')})`, text]);
    for (const f of INSIDE[name] ?? []) parts.push([`${name} ${info.version}: ${f}`, readFileSync(join(dir, f), 'utf8').trim()]);
  }
}
for (const f of readdirSync(join(root, 'fonts/licenses')).sort()) parts.push([`Typeface: ${f.replace('-OFL.txt', '')}`, read(`fonts/licenses/${f}`)]);
const seen = new Set(), unique = parts.filter(([t]) => !seen.has(t) && seen.add(t));
writeFileSync(process.argv[2] ?? 'LICENSES.txt', unique.map(([t, body]) => `${'='.repeat(78)}\n${t}\n${'='.repeat(78)}\n\n${body}\n`).join('\n'));
console.log(`${unique.length} licenses`);
