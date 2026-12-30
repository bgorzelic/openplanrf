// Serve the built explorer on http://localhost so it can talk to a local model server. Ollama refuses requests from a page opened as a file
// (origin "null") unless OLLAMA_ORIGINS is set, but accepts pages served from localhost by default.
// Usage: node serve.mjs [built.html] [port]   (default openplan-explorer.html on 4173; binds to 127.0.0.1 only; port 0 picks a free one)
// The Host header must be localhost or 127.0.0.1 on this port: a page on another name that was re-pointed at 127.0.0.1 (DNS rebinding) is refused.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const [file = 'openplan-explorer.html', port = 4173] = process.argv.slice(2);
export const hostOk = (host, p) => host === `localhost:${p}` || host === `127.0.0.1:${p}`;
const server = createServer((req, res) => {
  if (!hostOk(req.headers.host, server.address().port)) { res.writeHead(403).end('forbidden host'); return; }
  if (req.url !== '/' && !req.url.startsWith('/?')) { res.writeHead(404).end('not found'); return; }
  try { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(file)); }
  catch { res.writeHead(500).end(`Cannot read ${file}: build it first (node build.mjs model.json ${file})`); }
});
server.listen(+port, '127.0.0.1', () => console.log(`http://localhost:${server.address().port}  (${file})`));
