// Use the production build and add fixtures beside it for browser checks.
import { execFileSync } from 'node:child_process';
import { mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pdf, dxf } from '../../explorer/field/samples.mjs';
const dir = new URL('../../dist/workflow/',import.meta.url);
mkdirSync(dir,{recursive:true});
execFileSync(process.execPath,['build.mjs','model.json', fileURLToPath(new URL('OpenplanRF-Review.html',dir))],
  {cwd:new URL('../../explorer/',import.meta.url),stdio:'inherit'});
for(const [file,generate] of [['Clinic.pdf',pdf],['Clinic.dxf',dxf]])writeFileSync(new URL(file,dir),generate());
copyFileSync(new URL('../../explorer/field/walk.json',import.meta.url),new URL('walk.json',dir));
