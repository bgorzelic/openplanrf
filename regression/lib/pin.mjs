// Pinned results: what the apps answered when a person last agreed with the answer. A test compares today's answer with the file and lists every
// difference. After an intended change, `node regression/run.mjs --update` rewrites the files, and the pull request then shows old and new numbers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const fileOf = (name) => new URL(`../pinned/${name}.json`, import.meta.url);
export const round = (n, digits = 1) => { const r = Number(n.toFixed(digits)); return r === 0 ? 0 : r; };

export function differences(was, now, path = '') {
  const both = was && now && typeof was === 'object' && typeof now === 'object' && Array.isArray(was) === Array.isArray(now);
  if (!both) return Object.is(was, now) ? [] : [`${path || 'result'}: ${JSON.stringify(was) ?? 'absent'} -> ${JSON.stringify(now) ?? 'absent'}`];
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].flatMap((k) => differences(was[k], now[k], path ? `${path}.${k}` : k));
}

export function pinned(name, value, { update = process.env.REGRESSION_UPDATE === '1', file = fileOf(name) } = {}) {
  const now = JSON.parse(JSON.stringify(value));
  if (update) { writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`); return; }
  const how = 'If the change is intended, run `node regression/run.mjs --update`, read the difference and commit it.';
  if (!existsSync(file)) assert.fail(`regression/pinned/${name}.json does not exist yet. ${how}`);
  const diff = differences(JSON.parse(readFileSync(file, 'utf8')), now), more = diff.length > 25 ? [`... and ${diff.length - 25} more`] : [];
  if (diff.length) assert.fail(`${name}: ${diff.length} results changed\n  ${[...diff.slice(0, 25), ...more].join('\n  ')}\n${how}`);
}
