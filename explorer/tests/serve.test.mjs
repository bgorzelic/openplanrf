import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const get = (port, path, host) => new Promise((res, rej) => { const r = request({ host: '127.0.0.1', port, path, headers: { host } }, (m) => { let b = ''; m.on('data', (c) => (b += c)); m.on('end', () => res({ status: m.statusCode, body: b })); }); r.on('error', rej); r.end(); });

test('serve.mjs serves the page to localhost and 127.0.0.1 only, and refuses any other Host (DNS rebinding)', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'serve-')), 'app.html'); writeFileSync(f, '<p>ok</p>');
  const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '..', 'serve.mjs'), f, '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const port = await new Promise((res, rej) => { child.stdout.once('data', (d) => res(+/:(\d+)/.exec(String(d))[1])); child.once('error', rej); setTimeout(() => rej(new Error('server did not start')), 5000); });
    assert.deepEqual(await get(port, '/', `localhost:${port}`), { status: 200, body: '<p>ok</p>' });
    assert.equal((await get(port, '/', `127.0.0.1:${port}`)).status, 200);
    for (const h of ['evil.example.com', `evil.example.com:${port}`, `localhost.evil.com:${port}`, 'localhost', `localhost:${port + 1}`]) assert.equal((await get(port, '/', h)).status, 403, `Host "${h}"`);
    assert.equal((await get(port, '/other', `localhost:${port}`)).status, 404);
  } finally { child.kill(); }
});
