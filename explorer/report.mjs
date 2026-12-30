// Node entry: build the printable report for a model. Usage: node report.mjs [model.json] [out.html]
import { readFileSync, writeFileSync } from 'node:fs';
import { buildReport } from './src/report.js';
const [inp = 'model.json', out = 'report.html'] = process.argv.slice(2);
writeFileSync(out, buildReport(JSON.parse(readFileSync(inp, 'utf8')), { generatedAt: new Date().toISOString().slice(0, 10) }));
console.log(out);
