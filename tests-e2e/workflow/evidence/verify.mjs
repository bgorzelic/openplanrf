// Local, read-only comparison. Never include free text or native errors in the result.
import { readFileSync, statSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RF } from '../../../engine/src/rf.mjs';
import { BACKUP_SCHEMA, BACKUP_VERSION, parseBackup } from '../../../explorer/src/backup.js';
import { readRfSettings } from '../../../explorer/src/rf-settings.js';
import { MIN_BAND, POINT_FLOOR } from '../../../explorer/src/calibration.js';
import { MAX_BYTES, parseWalk, floorScope, previewWalk, fitWalk } from '../../../explorer/field/survey/walk.js';

const object = x => x && typeof x === 'object' && !Array.isArray(x);
const parse = text => JSON.parse(text.replace(/^\uFEFF/,''));
const stop = status => ({status, qualified:false});
const ok = x => { if (!x) throw Error(); };

function loadDesign(text) {
  const file = parse(text);
  // "Design file (JSON)" exports {name,model}. Validate it with the same
  // drawable-project checks as "Back up". Only a backup includes RF settings.
  const backup = file?.schema === BACKUP_SCHEMA;
  if (backup) ok(file.projects?.length === 1);
  else ok(object(file) && file.schema == null && file.projects == null && typeof file.name === 'string' && file.model);
  const data = parseBackup(backup ? text : JSON.stringify({
    schema:BACKUP_SCHEMA, version:BACKUP_VERSION,
    projects:[{ id:'local', scenario:'import', name:file.name, model:file.model }]
  }));
  const [{id,model}] = data.projects;
  ok(model && !data.dropped.length);
  const ids = model.devices.map(d=>d.id);
  ok(ids.every(x=>typeof x==='string' && x.trim()) && new Set(ids).size===ids.length);
  const saved = data.sidecars.get(id).rfSettings;
  return {model, rf:saved ? readRfSettings(parse(saved)).rf : DEFAULT_RF,
    settings:saved ? 'backup_rf' : 'default_rf'};
}

function labels(s) {
  if (!s?.n) return {n:0};
  const metric = value => { ok(Number.isFinite(value)); return Number(value.toFixed(2)); };
  return {n:s.n, rmseDb:metric(s.rmse), biasDb:metric(s.bias), maeDb:metric(s.mae)};
}

export function verify(designText, walkText, mapText) {
  let phase = 'invalid_walk';
  try {
    const walk = parseWalk(walkText);
    if (walk.simulated !== false) return stop('simulation_blocked');
    if (walk.readings.some(r=>!r.radio)) return stop('missing_radio_tag');
    phase = 'invalid_or_multiple_designs';
    const {model,rf,settings} = loadDesign(designText);
    phase = 'invalid_registration';
    const {floor,marks,mapping} = parse(mapText);
    ok(object(floor) && typeof floor.campus==='string' && typeof floor.building==='string'
      && Number.isSafeInteger(floor.floor) && Array.isArray(marks) && marks.length===2);
    const {aps} = floorScope(model,floor);
    if (!object(mapping) || Object.keys(mapping).length!==walk.radios.length ||
        walk.radios.some(tag=>!Object.hasOwn(mapping,tag) || !aps.some(a=>a.id===mapping[tag])))
      return stop('check_radio_mapping');
    const preview = previewWalk(walk,{model,rf,floor,marks,mapping:new Map(Object.entries(mapping))});
    phase = 'calculation_failed';
    const summary = {
      provenance:'file_declares_non_simulated_unverified',
      settings, total:walk.readings.length, matched:preview.readings.length,
      excluded:preview.rejected.length, baseline:labels(preview.stats),
      minimumPerBand:MIN_BAND, minimumForCalibration:POINT_FLOOR,
      matchedByGHz:Object.fromEntries(['2.4','5','6'].map(b=>[b,preview.readings.filter(r=>r.band===b).length]))
    };
    if (!preview.enough) return {...summary,...stop('insufficient_band_samples')};
    const {res} = fitWalk(preview,model,rf);
    // Only re-emit allowlisted aggregates, never fit areas or the input fingerprint.
    return {
      ...summary, status:res.calibrated?'fit_qualified':'fit_unqualified',
      qualified:res.calibrated, fitted:res.n, blocks:res.coverage.blocks,
      heldOut:{baseline:labels(res.heldOut.uncalibrated), fitted:labels(res.heldOut.calibrated)}
    };
  } catch { return stop(phase); }
}

function input(path, limit) {
  const info=statSync(path);
  ok(info.isFile() && info.size>0 && info.size<=limit);
  return readFileSync(path,'utf8');
}
function main(args) {
  if(args.length!==3) return stop('expected_design_walk_mapping');
  try { return verify(input(args[0],64*1024*1024),input(args[1],MAX_BYTES),input(args[2],256*1024)); }
  catch { return stop('unreadable_or_oversize_input'); }
}
if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url))) {
  const summary=main(process.argv.slice(2));
  process.stdout.write(JSON.stringify(summary,null,2)+'\n');
  process.exitCode=summary.qualified ? 0 : summary.baseline ? 1 : 2;
}
