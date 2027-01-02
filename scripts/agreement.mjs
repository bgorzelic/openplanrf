// Has everyone who wrote part of a public pull request agreed to the contributor agreement (CLA.md)?
//   node scripts/agreement.mjs 12     prints one line per agreement, to keep with the commit; exit 1 and the missing names if not
// Run by scripts/take-contribution.sh. It reads the pull request through `gh api` and changes nothing.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const flat = (s) => s.replace(/\s+/g, ' ').trim();
export const sentence = (cla) => flat(cla.match(/```text\n([\s\S]+?)\n```/)[1]);

// earlier: lines this script printed before, found in the log. An edited comment doesn't count: nobody can tell what it said at first.
export function check({ cla, opener, commits, comments, earlier = [] }) {
  const words = sentence(cla); const version = cla.match(/^Version (\d+)/m)[1];
  const people = new Map([[opener.login, opener]]); const unknown = new Set();
  for (const c of commits) {
    if (c.author?.login) people.set(c.author.login, c.author); else unknown.add(c.commit.author.name);
    for (const [, name] of c.commit.message.matchAll(/^Co-authored-by: (.+?) </gim)) unknown.add(name);
  }
  const agreed = []; const missing = [];
  for (const { login, type } of people.values()) {
    if (type === 'Bot') continue;
    const before = earlier.find((l) => l.startsWith(`${login} version ${version} `));
    const now = comments.find((c) => c.user?.login === login && c.created_at === c.updated_at
      && flat(c.body.split('\n').filter((l) => !/^\s*>/.test(l)).join(' ')).includes(words));
    if (now) agreed.push(`${login} version ${version} ${now.created_at} ${now.html_url}`);
    else if (before) agreed.push(before); else missing.push(login);
  }
  return { agreed, missing, unknown: [...unknown] };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const n = process.argv[2]; if (!/^[1-9]\d*$/.test(n ?? '')) { console.error('Use: node scripts/agreement.mjs <pull request number>'); process.exit(2); }
  const repo = process.env.PUBLIC_SLUG || 'bgorzelic/openplanrf';
  const api = (path) => JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${path}`], { encoding: 'utf8', maxBuffer: 1e8 }));
  const all = (path) => { const out = []; for (let p = 1; ; p++) { const part = api(`${path}?per_page=100&page=${p}`); out.push(...part); if (part.length < 100) return out; } };
  const earlier = execFileSync('git', ['log', '--format=%(trailers:key=Agreement,valueonly)'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter(Boolean);
  const r = check({ cla: readFileSync(new URL('../CLA.md', import.meta.url), 'utf8'), opener: api(`pulls/${n}`).user, commits: all(`pulls/${n}/commits`), comments: all(`issues/${n}/comments`), earlier });
  if (r.unknown.length) console.error(`Also named as authors, without a GitHub account we can check: ${r.unknown.join(', ')}. A person has to agree too; an AI tool doesn't.`);
  if (r.missing.length) { console.error(`No agreement (CLA.md) yet from: ${r.missing.join(', ')}. Ask them to post the sentence in point 11.`); process.exit(1); }
  console.log(r.agreed.join('\n'));
}
