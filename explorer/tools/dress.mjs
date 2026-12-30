// Second half of spec.py: adds walls, doors and room contents to the demo campus, then the AP reuse groups, with the same code the app uses.
// Usage: node tools/dress.mjs model.json (rewrites the file)
import { readFileSync, writeFileSync } from 'node:fs';
import { dressModel } from '../src/building.js';
import { reuseGroups } from '../src/autoplace.js';

const file = process.argv[2] ?? 'model.json', model = JSON.parse(readFileSync(file, 'utf8')), entrances = model.entrances ?? [];
delete model.entrances;
dressModel(model, entrances);
const aps = model.devices.filter((d) => d.type === 'ap');
reuseGroups(aps, model).forEach((g, i) => { aps[i].group = g; aps[i].ztp.reuse_group = g; });
writeFileSync(file, JSON.stringify(model, null, 1));
console.log(`${model.walls.length} walls, ${model.doors.length} doors, ${new Set(aps.map((a) => a.group)).size} reuse groups`);
