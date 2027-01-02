// Start the record of a real access point: every field of the format, all of them empty, so that nothing is left over from another model.
// Usage: node engine/tools/new-profile.mjs "<maker>" "<model>"      Explained in docs/handbook/1-your-first-change.md, section 11.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const empty = (note = 'Not looked up yet.') => ({ value: null, source: null, note });

export function blankProfile(vendor, model) {
  return {
    schema: 'openplan-wlan/vendor-profile', version: 1, kind: 'ap', vendor, model, family: '', hardwareVersion: empty(), skus: [],
    generation: '', placement: 'indoor', antenna: { type: empty(), pattern: empty() },
    radios: ['2.4', '5', '6'].map((band) => ({ band, streams: empty(), maxWidthMHz: empty(), maxTxDbm: empty(), antennaGainDbi: empty(), averageGainDbi: empty() })),
    sixGhz: { lowPowerIndoor: empty(), standardPowerAfc: empty() }, ethernet: [],
    power: { maxDrawW: empty(), poeIn: empty(), reducedModeOn: empty() }, bom: { mountKit: empty(), licence: empty() }, sources: [], notes: [],
  };
}
export const profilePath = (vendor, model) => `engine/profiles/${slug(vendor)}/${slug(model)}.json`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [vendor, model] = process.argv.slice(2);
  if (!vendor || !model || !slug(vendor) || !slug(model)) { console.error('Use: node engine/tools/new-profile.mjs "<maker>" "<model>"'); process.exit(1); }
  const path = profilePath(vendor, model), file = new URL(`../../${path}`, import.meta.url);
  if (existsSync(file)) { console.error(`${path} is there already`); process.exit(1); }
  mkdirSync(new URL('.', file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(blankProfile(vendor, model), null, 2)}\n`);
  console.log(`Made ${path}. Fill in only what you have read yourself.`);
}
