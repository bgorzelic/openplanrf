// Glasses view, pure parts: which furniture a room gets, the planner's channels in the shape the 3D scenes read,
// a measured reading set against the prediction at the same spot, and unwrapping a design file. DOM-free; node and browser.
import { planAllBands } from '../../engine/src/channelplan.mjs';
import { cellAt } from './heatmap.js';

// Furniture kind for a room. Archetype first; the room name refines generic archetypes (a "Server hall" is not an office).
// 'none' is deliberate for corridors, shafts and outdoor areas: an empty room is honest, a guessed one is not.
export function furnitureFor(room) {
  const a = String(room?.archetype || 'other').toLowerCase(), n = String(room?.name || '').toLowerCase();
  if (a === 'gym') return 'court';
  if (a === 'auditorium') return 'seats';
  if (a === 'classroom') return 'desks';
  if (a === 'library') return 'shelves';
  if (a === 'ward' || /patient|guest room|suite|\bunit\b|\bbed/.test(n)) return 'beds';
  if (/server|data hall|\brack/.test(n) || a === 'warehouse') return 'racks';
  if (a === 'cafeteria') return /waiting|lounge|lobby/.test(n) ? 'benches' : 'tables';
  if (a === 'storage') return 'crates';
  if (a === 'retail' || /\bshop|\bstore|anchor/.test(n)) return 'shelves';
  if (a === 'concourse' || /lobby|waiting|lounge|\bgate/.test(n)) return 'benches';
  if (a === 'office') return 'office';
  return 'none';
}

const KEY = { '2.4': 'ch24', '5': 'ch5', '6': 'ch6' };
// The planner's channel plan as { ch: { band: Map(apId -> channel) }, widths, conflicts }. opts go straight to planAllBands.
export function plannerChannels(model, opts = {}) {
  const p = planAllBands(model, opts), ch = { '2.4': new Map(), '5': new Map(), '6': new Map() }, widths = {}, conflicts = {};
  for (const b of Object.keys(KEY)) { widths[b] = p.bands[b]?.width ?? null; conflicts[b] = p.bands[b]?.conflicts?.length ?? 0; for (const a of p.aps) if (a[KEY[b]] !== undefined) ch[b].set(a.id, a[KEY[b]]); }
  return { ch, widths, conflicts };
}
// The planner's 6 GHz assignment at another width, or null when its channel table has nothing at that width.
export function plannerAtWidth(model, width6) { const m = plannerChannels(model, { width6 }).ch['6']; return m.size ? m : null; }

// One measured reading against the predicted primary signal in the same grid cell. null when the point is outside every room.
export function compareReading(res, band, x, z, rssi) {
  const c = cellAt(res, x, z), p = c < 0 ? NaN : res.bands?.[band]?.primary?.[c];
  return Number.isFinite(p) && Number.isFinite(rssi) ? { predicted: Math.round(p), delta: Math.round(rssi - p) } : null;
}
// Mean (bias) and RMS of measured minus predicted, in dB.
export function readingStats(deltas) {
  const d = deltas.filter(Number.isFinite); if (!d.length) return { n: 0, mean: null, rms: null };
  return { n: d.length, mean: +(d.reduce((t, v) => t + v, 0) / d.length).toFixed(1), rms: +Math.sqrt(d.reduce((t, v) => t + v * v, 0) / d.length).toFixed(1) };
}

// A design file is a bare model, one project ({ name, model }) or the explorer's project store ({ projects: [...] }, pick by id or name).
export function unwrapDesign(json, pick) {
  const ok = (m) => m && Array.isArray(m.rooms) && Array.isArray(m.devices) && m.campuses;
  if (ok(json)) return { name: 'design', model: json };
  if (ok(json?.model)) return { name: json.name || 'design', model: json.model };
  if (Array.isArray(json?.projects)) {
    const withModel = json.projects.filter((p) => ok(p.model)), p = pick ? withModel.find((x) => x.id === pick || x.name === pick) : withModel.length === 1 ? withModel[0] : null;
    if (p) return { name: p.name || p.id, model: p.model };
    throw new Error(pick ? `no project "${pick}" with a saved design in this file` : `this file holds ${withModel.length} projects with a design: name one with --project`);
  }
  throw new Error('not a design: expected a model, a project, or a project store');
}
