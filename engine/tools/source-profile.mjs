// Draft a vendor AP profile from its datasheet(s) with a local model (Ollama), then verify every value against the source text.
// Usage: node tools/source-profile.mjs <vendor> <model> <url-or-file> [more sources...]   (env: OLLAMA_MODEL, default qwen3-coder:30b)
// Writes profiles/_drafts/<vendor>-<model>.json and prints which fields were verified. A value whose quote, or whose number inside the
// quote, is not found in the source text is set to null with a note: the model may propose, only the source text can confirm.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyProfile } from './verify-profile.mjs';

const [vendor, model, ...srcs] = process.argv.slice(2);
if (!vendor || !model || !srcs.length) { console.error('usage: node tools/source-profile.mjs <vendor> <model> <url-or-file>...'); process.exit(2); }
const LLM = process.env.OLLAMA_MODEL || 'qwen3-coder:30b', today = new Date().toISOString().slice(0, 10), here = dirname(fileURLToPath(import.meta.url));

// 1. Fetch and convert each source to plain text (pdftotext for PDFs, tag-stripping for HTML)
function textOf(src) {
  let buf = existsSync(src) ? readFileSync(src) : execFileSync('curl', ['-sL', '--http1.1', '--max-time', '90', '-A', 'Mozilla/5.0 (openplan-wlan profile sourcing)', src], { maxBuffer: 64 << 20 });
  if (buf.subarray(0, 4).toString() === '%PDF') return execFileSync('pdftotext', ['-layout', '-', '-'], { input: buf, maxBuffer: 64 << 20 }).toString();
  const named = { nbsp: ' ', amp: '&', times: '×', bull: '•', deg: '°', plusmn: '±', le: '≤', ge: '≥', quot: '"', apos: "'", lt: '<', gt: '>' };
  return buf.toString('utf8').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>|<\/br>|<\/(td|tr|li|p|div|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, ' ');
}
const sources = srcs.map((u, i) => ({ id: `s${i + 1}`, url: u, accessed: today, text: textOf(u) }));

// 2. Keep only the passages that can hold profile facts, so a local model's context is enough
const KEY = /dBm|dBi|transmit|tx power|antenna|gain|spatial|stream|\bMIMO\b|MHz|\bGHz\b|PoE|802\.3|watts?\b|\bW\b|power draw|consumption|ethernet|GbE|uplink|6 ?GHz|AFC|standard power|LPI|SKU|part number|mount|licen[cs]e|subscription/i;
const passages = sources.map((s) => `### SOURCE ${s.id} (${s.url})\n` + s.text.split(/\n/).filter((l) => KEY.test(l)).map((l) => l.trim()).filter(Boolean).slice(0, 400).join('\n')).join('\n\n');

// 3. Ask the local model for the profile, one quote per value
const schema = readFileSync(join(here, '..', 'profiles', 'SCHEMA.md'), 'utf8');
const prompt = `You fill a JSON vendor profile for the ${vendor} ${model} access point from the SOURCE passages below only.
Return JSON only, matching the structure of the AP profile in the schema. The schema's example values (numbers, SKUs, notes) are placeholders: never copy them.
Every value object MUST have this shape: {"value": <from the passages>, "source": "s1", "quote": "<exact text from the passages that states it, copied character for character, at most 200 characters>"}.
A value object without a quote copied from the passages is discarded. Put one radios entry per band the passages describe.
If a value is not stated in the passages, use {"value": null, "source": null, "note": "not published in the provided sources"}. Never use outside knowledge. US regulatory domain unless stated.
Put the sources list as: ${JSON.stringify(sources.map(({ id, url, accessed }) => ({ id, url, accessed })))}

SCHEMA:
${schema}

PASSAGES:
${passages}`;
const res = await fetch('http://localhost:11434/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: LLM, prompt, format: 'json', stream: false, options: { temperature: 0, num_ctx: 32768 } }) });
if (!res.ok) throw new Error(`ollama ${res.status}: ${await res.text()}`);
const reply = await res.json();
console.error(`prompt ${prompt.length} chars, model read ${reply.prompt_eval_count} tokens of num_ctx 32768`);
const draft = JSON.parse(reply.response);

// 4. Verify every value object against the source text (tools/verify-profile.mjs)
const report = verifyProfile(draft, sources);
Object.assign(draft, { schema: 'openplan-wlan/vendor-profile', version: 1, kind: 'ap', vendor, model, sources: sources.map(({ id, url, accessed }) => ({ id, url, accessed })), draftedBy: `${LLM} via Ollama, ${today}; values verified against source text by tools/source-profile.mjs` });

const out = join(here, '..', 'profiles', '_drafts'); mkdirSync(out, { recursive: true });
const file = join(out, `${vendor}-${model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json');
writeFileSync(file, JSON.stringify(draft, null, 2) + '\n');
const n = (k) => report.filter((r) => r[1] === k).length;
console.log(`${file}\nverified ${n('verified')} · rejected ${n('REJECTED')} · empty ${n('empty')}`);
for (const r of report) if (r[1] !== 'empty') console.log(`  ${r[1].padEnd(8)} ${r[0]} = ${r[2]}`);
