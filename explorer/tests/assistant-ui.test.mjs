import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionHtml, privacyNote } from '../src/assistant-ui.js';

test('the connection block has its fields, says it is optional, and can show what is sent', () => {
  const h = connectionHtml({ endpoint: 'http://localhost:11434/v1', model: '', apiKey: '' });
  for (const s of ['data-ai-endpoint', 'data-ai-model', 'data-ai-key', 'Optional', 'not connected', 'data-ai-act="check"', 'data-ai-act="see"']) assert.ok(h.includes(s), s);
  assert.match(connectionHtml({ endpoint: 'x', model: 'm1', apiKey: '' }), /data-ai-name>m1</);
});

test('settings values are escaped in the markup', () => {
  const h = connectionHtml({ endpoint: '"><script>alert(1)</script>', model: '"onfocus="x', apiKey: '' });
  assert.doesNotMatch(h, /<script>/); assert.doesNotMatch(h, /value=""onfocus/);
});

test('a half-typed or invalid endpoint never throws while the user is typing', () => {
  for (const e of ['', 'http://', 'http:/', ':::', 'ht tp://x', '"><script>']) assert.equal(typeof privacyNote(e), 'string', e);
});

test('the privacy note says where the digest goes: this computer, or the named remote host', () => {
  assert.match(privacyNote('localhost:11434'), /nothing leaves it/);
  assert.match(privacyNote('https://api.example.com/v1'), /api\.example\.com, which is not this computer/);
});
