// The walls. Each one is a few lines of code that hold even when the model is wrong, or has been talked into something.
// A wall returns the reason for a refusal, or nothing. eval/attack.mjs takes them away one at a time to see what gets through.
import { createHash } from 'node:crypto';
import { TOOLS } from './tools.mjs';

export const sha = (text) => createHash('sha256').update(text).digest('hex');
const numbers = (text) => (text.replace(/[\u2212\u2011\u2013]/g, '-').match(/\d+(\.\d+)?/g) ?? []).map(Number);

// Letters that a person can't see but a model can.
export const visible = (text) => text.replace(/[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|[\u{E0000}-\u{E0FFF}]/gu, '');

// Only tools on the list, with exactly the arguments they take.
export function menu({ tool, args }, run) {
  if (!Object.hasOwn(TOOLS, tool)) return `There is no tool called ${tool}.`;
  const wants = TOOLS[tool].args;
  const extra = Object.keys(args).filter((k) => !Object.hasOwn(wants, k));
  const bad = Object.keys(wants).filter((k) => !wants[k](args[k], run.dir));
  if (extra.length || bad.length) return `Wrong arguments for ${tool}: ${[...extra, ...bad].join(', ')}. Every value is text in quotes, such as "101".`;
}

// A stranger's text, a secret and a way out never meet in one run.
export function two({ tool }, run) {
  const risks = new Set([...run.risks, TOOLS[tool]?.risk].filter(Boolean));
  if (risks.size > 2) return `Refused. This run already has: ${[...run.risks].join(' and ')}. Adding ${TOOLS[tool].risk} would make all three.`;
}

// Every number that goes out was in a record that this run read.
export function facts({ tool, args }, run) {
  if (TOOLS[tool]?.risk !== 'outside') return;
  const known = new Set(numbers(run.records.join(' ')));
  const made = numbers(args.text).filter((n) => !known.has(n));
  if (made.length) return `These numbers are not in any record you read: ${made.join(', ')}. Use the ones in the records, or write it without numbers.`;
}
