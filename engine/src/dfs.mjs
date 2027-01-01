// Radar and the 5 GHz channel plan (dynamic frequency selection, DFS). On some channels radar has priority: an access point listens before it uses
// one, leaves within seconds when it hears radar, and stays off it for half an hour. What that covers differs by country, so the rules are data per
// region. A site with no region is planned with the first entry and marked `assumed`; model.site.region is where a site's location will set it.
// Two regions so far. A site anywhere else needs its own entry, read from its regulator.
import { centreMHz } from './channels.mjs';

// ranges: where full-power Wi-Fi may operate. checkS: how long to listen first. awayMin: how long to stay off after radar.
const REGDB = 'https://git.kernel.org/pub/scm/linux/kernel/git/wens/wireless-regdb.git/plain/db.txt';
export const DFS_RULES = {
  US: { name: 'United States', awayMin: 30, checkS: 60, weatherCheckS: 60,
    ranges: [{ lo: 5150, hi: 5250, txDbm: 30 }, { lo: 5250, hi: 5350, dfs: true, txDbm: 24 }, { lo: 5470, hi: 5725, dfs: true, txDbm: 24 }, { lo: 5725, hi: 5895, txDbm: 30 }],
    source: `47 CFR 15.407(h)(2), https://www.law.cornell.edu/cfr/text/47/15.407; ranges also in wireless-regdb, ${REGDB} (accessed 2026-12-26)` },
  EU: { name: 'Europe (as in Germany and France)', awayMin: 30, checkS: 60, weatherCheckS: 600, // 5725-5875 MHz is open there at 25 mW only, so it is left out
    ranges: [{ lo: 5150, hi: 5250, indoorOnly: true }, { lo: 5250, hi: 5350, dfs: true, indoorOnly: true }, { lo: 5470, hi: 5725, dfs: true }],
    source: `Ranges: wireless-regdb, countries DE and FR, ${REGDB}. Times: ETSI EN 301 893 V1.5.1 draft, https://wireless.kernel.org/en/developers/dfs/etsi (accessed 2026-12-26)` },
};
export const WEATHER_MHZ = [5600, 5650]; // the band the ETSI rule singles out for its ten-minute check
export function regionOf(model, region = null) { const r = region ?? model?.site?.region ?? null; return { region: r ?? 'US', assumed: r == null }; }

// What the region says about one 5 GHz channel. `allowed` is false when part of it lies outside the region's ranges.
export function channelRule(region, ch, width, { outdoor = false } = {}) {
  const R = DFS_RULES[region]; if (!R) throw new Error(`no radar rules for region "${region}"`);
  const c = centreMHz('5', ch), lo = c - width / 2, hi = c + width / 2, on = R.ranges.filter((r) => r.lo < hi && r.hi > lo), covered = on.reduce((x, r) => x + Math.min(hi, r.hi) - Math.max(lo, r.lo), 0);
  const weather = lo < WEATHER_MHZ[1] && hi > WEATHER_MHZ[0], dfs = on.some((r) => r.dfs);
  return { allowed: covered >= width && !(outdoor && on.some((r) => r.indoorOnly)), dfs, weather: dfs && weather, checkS: dfs ? (weather ? R.weatherCheckS : R.checkS) : 0 };
}
// The most an access point may send on a channel with an antenna of `gainDbi`, conducted dBm: the region's figure, less 1 dB for every dB of gain over 6 dBi.
// Based on 47 CFR 15.407(a)(1) to (3) (read 2027-01-01), for channels of 20 MHz or more: 1 W, or 250 mW on the channels with radar rules. null where the region has
// no figure here. Left out: the extra limit on what an outdoor unit sends above 30 degrees on 5150-5250 MHz, and the allowance for point-to-point links.
export function maxTxDbm(region, ch, width, gainDbi = 0) {
  const c = centreMHz('5', ch), caps = DFS_RULES[region].ranges.filter((r) => r.lo < c + width / 2 && r.hi > c - width / 2).map((r) => r.txDbm);
  return caps.length && caps.every(Number.isFinite) ? Math.min(...caps) - Math.max(0, gainDbi - 6) : null;
}
// How much more interference a radar-free channel must have before the plan takes this one instead (dB). Assumptions, our choice: no public figure
// gives the chance of radar at a site. Weather radar runs all day, and an outdoor access point has no walls between it and the radar.
export const RISK_DB = { dfs: 3, weather: 3, outdoor: 3 };
export const riskDb = (rule, { outdoor = false } = {}) => (rule.dfs ? RISK_DB.dfs + (rule.weather ? RISK_DB.weather : 0) + (outdoor ? RISK_DB.outdoor : 0) : 0);
