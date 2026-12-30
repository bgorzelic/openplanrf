// Build the hosted test site: both single-file apps into dist/ (explorer at /, importer at /import). Run from the repo root: node site/build.mjs
// Uses the committed explorer/model.json (regenerate it with `python3 spec.py` in explorer/ when the demo campus changes).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dist = resolve('dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
execFileSync('node', ['build.mjs', 'model.json', `${dist}/index.html`, '--hosted'], { cwd: 'explorer', stdio: 'inherit' });
execFileSync('node', ['build.mjs', `${dist}/import.html`], { cwd: 'importer', stdio: 'inherit' });
writeFileSync(`${dist}/robots.txt`, 'User-agent: *\nDisallow: /\n');
