// Nobody's work comes in without their own agreement to CLA.md: see scripts/agreement.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, sentence } from '../../scripts/agreement.mjs';

const cla = readFileSync(new URL('../../CLA.md', import.meta.url), 'utf8');
const ann = { login: 'ann', type: 'User' }; const ben = { login: 'ben', type: 'User' };
const commit = (author, message = 'x') => ({ author, commit: { author: { name: author?.login ?? 'Cem' }, message } });
const says = (user, body, edited) => ({ user, body, created_at: '2027-01-03T10:00:00Z', updated_at: edited ? '2027-01-04T10:00:00Z' : '2027-01-03T10:00:00Z', html_url: 'https://example.test/1' });
const run = (o) => check({ cla, opener: ann, commits: [commit(ann)], comments: [], ...o });

test('the sentence from CLA.md, posted by the author, counts and is kept with its date and link', () => {
  const r = run({ comments: [says(ann, `Sure!\n\n${sentence(cla)}`)] });
  assert.deepEqual(r, { agreed: ['ann version 1 2027-01-03T10:00:00Z https://example.test/1'], missing: [], unknown: [] });
});
test('no comment, another person\'s comment, a quote, an edited one or other words do not count', () => {
  for (const comments of [[], [says(ben, sentence(cla))], [says(ann, `> ${sentence(cla)}\n\nNo.`)], [says(ann, sentence(cla), true)], [says(ann, 'I agree')]]) assert.deepEqual(run({ comments }).missing, ['ann']);
});
test('everyone who wrote a commit has to agree', () => {
  assert.deepEqual(run({ commits: [commit(ann), commit(ben)], comments: [says(ann, sentence(cla))] }).missing, ['ben']);
});
test('an author without an account and a co-author are named', () => {
  assert.deepEqual(run({ commits: [commit(null), commit(ann, 'x\n\nCo-authored-by: Dee <d@example.com>')], comments: [says(ann, sentence(cla))] }).unknown, ['Cem', 'Dee']);
});
test('an earlier agreement to the same version is enough, one to another version is not', () => {
  assert.deepEqual(run({ earlier: ['ann version 1 2027-01-01 https://example.test/0'] }).missing, []);
  assert.deepEqual(run({ earlier: ['ann version 0 2027-01-01 https://example.test/0', 'annabel version 1 x y'] }).missing, ['ann']);
});
test('a bot does not have to agree', () => assert.deepEqual(run({ opener: { login: 'dependabot[bot]', type: 'Bot' }, commits: [] }).missing, []));
