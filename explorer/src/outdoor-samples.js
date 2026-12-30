// Picks the bundled synthetic sample that fits the open design, or null (a user's own or imported project).
import { OUTDOOR_SAMPLES } from './outdoor-sample-data.js';
import { parseOutdoorSurveyCsv } from './outdoor-survey.js';

const cache = new WeakMap();

export function sampleFor(model) {
  if (!model || typeof model !== 'object') return null;
  if (cache.has(model)) return cache.get(model);
  const zones = new Set((model.rooms || []).map((r) => r.name));
  const hit = OUTDOOR_SAMPLES.find((s) => {
    try {
      const parsed = parseOutdoorSurveyCsv(s.csv, model);
      return parsed.rejected.length === 0 && parsed.readings.length > 0 && parsed.readings.every((r) => zones.has(r.zone));
    } catch { return false; }
  }) || null;
  cache.set(model, hit);
  return hit;
}
