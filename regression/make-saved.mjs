// Writes the files a user of one release would have on disk, using that release's own code. Run once per release and never again for the same one:
//   node regression/make-saved.mjs <folder with the release's source, npm ci done in explorer/ and importer/> <version>
// Everything in them is invented. The product code, the sample drawing included, comes only from the release's folder; lib/ adds the steps between, and nothing here may import today's engine/, explorer/ or importer/.
// The tests then open the files with today's code.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { memoryStorage } from './lib/storage.mjs';
import { importDrawing } from './lib/importer.mjs';
import { surveyCsv } from './lib/survey.mjs';

const [from, version] = process.argv.slice(2);
if (!from || !/^v\d+\.\d+\.\d+$/.test(version ?? '')) { console.error('usage: node regression/make-saved.mjs <release source folder> v1.2.3'); process.exit(1); }
const out = fileURLToPath(new URL(`./saved/${version}/`, import.meta.url));
if (existsSync(out)) { console.error(`${out} exists. Files of a published release are never rewritten: people still have them.`); process.exit(1); }
const old = (path) => import(pathToFileURL(resolve(from, path)));
const { createProject, emptyStore, upsertProject, writeStore } = await old('explorer/src/projects.js');
const { buildBackup, SIDECARS } = await old('explorer/src/backup.js');
const { movedModel } = await old('explorer/src/apdrag.js');
const { parseReadings, calibrate, applyCalibration } = await old('explorer/src/calibration.js');
const { calPatch } = await old('explorer/src/calibration-ui.js');
const { captureRfSettings } = await old('explorer/src/rf-settings.js');
const { DEFAULT_HM } = await old('explorer/src/heatmap.js');
const { DEFAULT_ROLLOUT } = await old('explorer/src/rollout.js');
const { parseOutdoorSurveyCsv } = await old('explorer/src/outdoor-survey.js');
const { serializeProject, toDesigner } = await old('importer/src/project.mjs');
const rfCode = await old('engine/src/rf.mjs'), { DEFAULT_RF } = rfCode;
const { sampleDxf } = await old('importer/tests/fixtures-dxf.mjs');
const importerCode = Object.assign({}, ...await Promise.all(['dxf', 'cad', 'detect', 'names', 'materials-list'].map((m) => old(`importer/src/${m}.mjs`))));

const now = Date.parse('2026-12-31T00:00:00Z'), storage = memoryStorage(), store = emptyStore(), rf = { ...DEFAULT_RF, width: 40, dfs: true };
const office = createProject({ name: 'Saved office', scenario: 'office', floors: 1, now, id: 'saved-office' }), ap = office.model.devices.find((d) => d.type === 'ap');
({ model: office.model } = movedModel(office.model, ap.id, ap.pos[0] + 1, ap.pos[2] + 0.5));
const clinic = createProject({ name: 'Saved clinic', scenario: 'clinic-campus', floors: 1, now, id: 'saved-clinic' }), yard = clinic.model.devices.find((d) => d.type === 'ap' && d.outdoor);
upsertProject(store, clinic); upsertProject(store, office); writeStore(storage, store);
const put = (kind, id, value) => storage.setItem(SIDECARS[kind] + id, JSON.stringify(value)), csv = surveyCsv(structuredClone(office.model), 200, { code: rfCode });
put('calibration', office.id, calPatch(applyCalibration(rf, calibrate(office.model, parseReadings(csv, office.model).readings, rf))));
put('rfSettings', office.id, captureRfSettings('baseline', rf, { ...DEFAULT_HM, band: '5', layer: 'primary', ssid: '', iotTx: 14, iotReq: -70 }, DEFAULT_ROLLOUT));
put('bomEdits', office.id, [{ key: 'ap:REF-AP', qty: 12, note: 'two spares' }]);
// One metre in from the wall the access point hangs on: the wall line itself belongs to the room behind it, and the planner refuses readings there.
const garden = clinic.model.rooms.find((r) => r.name === yard.room), yardY = Math.min(yard.pos[2], garden.box[2] + garden.box[5] - 1);
const outdoorCsv = `x_m,y_m,floor,band,rssi,ap\n${[2, 5, 9].map((d) => `${(yard.pos[0] + d).toFixed(1)},${yardY.toFixed(1)},1,5,${-50 - d},${yard.id}`).join('\n')}`;
const outdoor = parseOutdoorSurveyCsv(outdoorCsv, clinic.model);
if (outdoor.rejected.length) throw new Error(`the release refused its own yard readings: ${outdoor.rejected[0].why}`);
put('outdoorSurvey', clinic.id, { parsed: outdoor, fileName: 'yard.csv' });
const plan = importDrawing(sampleDxf(), 'two-rooms.dxf', importerCode);
mkdirSync(out, { recursive: true });
const write = (name, text) => writeFileSync(`${out}${name}`, `${text}\n`), json = (v) => JSON.stringify(v);
write('planner-backup.json', json(buildBackup(storage, { now }))); write('office-survey.csv', csv);
write('importer-plan.json', json({ ...serializeProject(plan), savedAt: new Date(now).toISOString() })); write('importer-designer.json', json(toDesigner(plan)));
console.log(`written to ${out}`);
