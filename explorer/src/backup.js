// Backup file: every project (or one) with the edits kept beside it, as one JSON file. Restoring adds, it never replaces: a project that
// is already here is skipped when identical and comes in as a copy when it differs. Pure, no DOM.
import { usableProject, inspectStore, readStore, writeStore, projectStats } from './projects.js';
import { runRules } from './rules.js';
import { validSidecar } from './sidecar.js';

export const BACKUP_SCHEMA = 'openplan-wlan/backup';
export const BACKUP_VERSION = 1;
// Data stored per project next to the design. Assistant settings, feedback and the open project belong to the browser, not to a project.
export const SIDECARS = { bomEdits: 'openplan.bomEdits.', calibration: 'openplan.calibration.', outdoorSurvey: 'openplan.outdoorSurvey.', rfSettings: 'openplan.rfSettings.' };
const KINDS = Object.keys(SIDECARS);

const sidecarsOf = (storage, id) => Object.fromEntries(KINDS.map((k) => [k, storage.getItem(SIDECARS[k] + id)]).filter(([, v]) => v != null));

export function buildBackup(storage, { now = Date.now(), ids = null } = {}) {
  const projects = readStore(storage).projects.filter((p) => !ids || ids.includes(p.id));
  // Saved edits this version cannot read travel in `damaged`, as found, so they are not lost and do not make the whole file unusable. Restoring leaves them out.
  // Built as entries, not by assignment: a project id comes from a file and may be "__proto__", which assignment would write to the prototype.
  const sidecars = [], damaged = [];
  for (const { id } of projects) {
    const all = Object.entries(sidecarsOf(storage, id)), ok = all.filter(([k, v]) => validSidecar(k, v)), bad = all.filter((e) => !ok.includes(e));
    sidecars.push([id, Object.fromEntries(ok)]); if (bad.length) damaged.push([id, Object.fromEntries(bad)]);
  }
  return { schema: BACKUP_SCHEMA, version: BACKUP_VERSION, createdAt: new Date(now).toISOString(), projects, sidecars: Object.fromEntries(sidecars), ...(damaged.length ? { damaged: Object.fromEntries(damaged) } : {}) };
}

// The project list runs the design checks on every project, so one that breaks them would break the whole screen. Search reads the scenario, and Reset
// puts the baseline in place of the design, so both must work as well.
const works = (p) => { if (!usableProject(p)) return false; try { if (p.model) { projectStats(p); runRules(p.model); } return true; } catch { return false; } };
const opens = (p) => works(p) && typeof p.scenario === 'string' && (p.baseline == null || works({ ...p, demo: false, model: p.baseline }));

export function parseBackup(text) {
  let b; try { b = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('This file is not valid JSON.'); }
  if (b?.schema !== BACKUP_SCHEMA || !Array.isArray(b.projects)) throw new Error('This file is not an OpenplanRF backup.');
  if (b.version !== BACKUP_VERSION) throw new Error('This backup is from a newer version of OpenplanRF.');
  if (!b.projects.length) throw new Error('This backup has no projects in it.');
  const sidecars = new Map(), seen = new Set();
  b.projects.forEach((p, i) => {
    if (!opens(p)) throw new Error(`This version cannot open project ${i + 1} in the backup${typeof p?.name === 'string' ? `, “${p.name}”` : ''}.`);
    if (seen.has(p.id)) throw new Error(`“${p.name}” is in the backup twice.`);
    seen.add(p.id);
    const mine = Object.hasOwn(b.sidecars ?? {}, p.id) ? b.sidecars[p.id] ?? {} : {}, kept = {};
    for (const k of KINDS) if (Object.hasOwn(mine, k)) { if (!validSidecar(k, mine[k])) throw new Error(`The saved edits of “${p.name}” are damaged in this backup.`); kept[k] = mine[k]; }
    sidecars.set(p.id, kept);
  });
  return { projects: b.projects, sidecars };
}

export function restoreBackup(storage, { projects, sidecars }, now = Date.now()) {
  const { store } = inspectStore(storage), here = new Map(store.projects.map((p) => [p.id, p])), result = { added: 0, copied: 0, skipped: 0 };
  const content = (p, s) => JSON.stringify([p.name, p.scenario, p.model ?? null, p.baseline ?? null, KINDS.map((k) => s[k] ?? null)]), incoming = [], edits = new Map();
  for (const p of projects) {
    const s = sidecars.get(p.id) ?? {}, mine = here.get(p.id); let q = p;
    if (mine) {
      if (content(mine, sidecarsOf(storage, p.id)) === content(p, s)) { result.skipped++; continue; }
      let id = `${p.id}-r${now.toString(36)}`; while (here.has(id)) id += 'x';
      q = { ...p, id, name: `${p.name} (restored)` }; result.copied++;
    } else result.added++;
    here.set(q.id, q); incoming.push(q);
    for (const k of KINDS) edits.set(SIDECARS[k] + q.id, s[k] ?? null); // null clears edits left behind by a deleted project with this id
  }
  if (!incoming.length) return result;
  const before = [...edits.keys()].map((k) => [k, storage.getItem(k)]);
  const put = (k, v) => { if (v == null) storage.removeItem(k); else storage.setItem(k, v); };
  try {
    for (const [k, v] of edits) put(k, v);
    writeStore(storage, { ...store, projects: [...incoming, ...store.projects] }); // last, and in one write: until it lands no restored project is listed
  } catch {
    for (const [k] of before) storage.removeItem(k); // free the room first, then put the old values back
    for (const [k, v] of before) put(k, v);
    throw new Error('There is not enough browser storage for this backup. Nothing was changed. Delete a project or free some space, then try again.');
  }
  return result;
}
