// The regression suite in one command, from any folder:
//   node regression/run.mjs                     everything: engine, importer, planner, survey, saved files, hosted gate
//   node regression/run.mjs planner survey      only these areas, while working on them
//   node regression/run.mjs --browser           everything, then the browser tests in tests-e2e/ (needs its own install, see its README)
//   node regression/run.mjs --update            rewrite the pinned results after an intended change, then run nothing else
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tests = (dir, keep = () => true) => readdirSync(`${root}${dir}`).filter((f) => f.endsWith('.test.mjs') && keep(f)).map((f) => `${dir}/${f}`);
const SURVEY = /^(calibration|outdoor-survey|survey)/; // the rest of explorer/tests is the planner, so a new test file always runs somewhere
export const AREAS = {
  engine: () => tests('engine/tests'),
  importer: () => [...tests('importer/tests'), ...tests('regression/tests', (f) => f.startsWith('importer-'))],
  planner: () => [...tests('explorer/tests', (f) => !SURVEY.test(f)), ...tests('regression/tests', (f) => f.startsWith('planner-'))],
  survey: () => [...tests('explorer/tests', (f) => SURVEY.test(f)), ...tests('regression/tests', (f) => f.startsWith('survey-'))],
  saved: () => tests('regression/tests', (f) => !/^(importer|planner|survey)-/.test(f)),
  gate: () => tests('site/tests'),
};

function main(args) {
  const flags = args.filter((a) => a.startsWith('--')), names = args.filter((a) => !a.startsWith('--')), unknown = [...flags.filter((f) => !['--browser', '--update'].includes(f)), ...names.filter((n) => !AREAS[n])];
  if (unknown.length) { console.error(`unknown: ${unknown.join(', ')}. Areas: ${Object.keys(AREAS).join(', ')}. Options: --browser, --update`); return 1; }
  for (const dir of ['engine', 'explorer', 'importer', '.']) if (!existsSync(`${root}${dir}/node_modules`)) { console.error(`run "npm ci" in ${dir === '.' ? 'the repository root' : `${dir}/`} first`); return 1; }
  const run = (cmd, argv, cwd = root, env = {}) => spawnSync(cmd, argv, { cwd, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;
  const node = (files, env) => run(process.execPath, ['--test', '--test-reporter=dot', ...files], root, env);
  if (flags.includes('--update')) { const ok = node(tests('regression/tests'), { REGRESSION_UPDATE: '1' }); console.log('\nPinned results rewritten. Read `git diff regression/pinned` before committing: every line is a number users will see change.'); return ok ? 0 : 1; }
  const results = [], picked = names.length ? names : Object.keys(AREAS), step = (name, go) => { console.log(`\n== ${name}`); const t = Date.now(), ok = go(); results.push([name, ok, Math.round((Date.now() - t) / 1000)]); return ok; };
  if (picked.includes('planner') || flags.includes('--browser')) step('planner build', () => run('python3', ['spec.py'], `${root}explorer`) && run(process.execPath, ['build.mjs', 'model.json', 'openplan-explorer.html'], `${root}explorer`));
  for (const name of picked) step(name, () => node(AREAS[name]()));
  if (flags.includes('--browser')) step('browser', () => run('npm', ['test'], `${root}tests-e2e`, { PLAYWRIGHT_BROWSERS_PATH: '0' }));
  console.log(`\n${results.map(([name, ok, s]) => `${ok ? 'passed' : 'FAILED'}  ${name} (${s} s)`).join('\n')}`);
  return results.every(([, ok]) => ok) ? 0 : 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
