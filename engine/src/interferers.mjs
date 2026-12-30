// Interference sources with a place in the plan: model.interferers = [{ id, kind, name, on, pos: [x, height, z], floor, campus, room?, outdoor?,
// lowMHz, highMHz, eirpDbm, duty, ... }]. addSource() makes one from a kind, and every field can be changed afterwards. The RF engine gives a source
// the same path loss as an access point, then does two things with it: adds its power, times the share of time it is on the channel, to the
// interference a client hears, and takes airtime from any access point that hears it above the level at which a radio waits. Wi-Fi that is waited for
// does not interfere as well (see clash).
// Predictions, uncalibrated. Pure data and arithmetic, no DOM.
import { centreMHz } from './channels.mjs';
import { aciRejectionDb } from './phy.mjs';
import { OUTDOOR_ARCHETYPES, pointInRoom } from './rf.mjs';

// hops: the signal is narrow and moves over lowMHz..highMHz, so a channel gets all of its power for its share of the time.
// Otherwise it fills the range and a channel gets its share of the power all the time.
export const KINDS = {
  microwave: { name: 'Microwave oven', lowMHz: 2400, highMHz: 2500, hops: true, eirpDbm: 20, duty: 0.5,
    source: 'Nassar, Lin and Evans, IEEE ICC 2011: household ovens emit about 20 dBm, for half of each mains cycle, sweeping 2.4-2.5 GHz. https://users.ece.utexas.edu/~bevans/papers/2011/microwave/WiFiInterferenceICC2011Paper.pdf (accessed 2026-12-26)' },
  bluetooth: { name: 'Bluetooth audio', lowMHz: 2402, highMHz: 2480, hops: true, eirpDbm: 4, duty: 0.3, assumption: 'Power (4 dBm) and airtime (30%) are assumed; real devices avoid busy channels, which is not modelled.' },
  video: { name: 'Analogue video sender', lowMHz: 5735, highMHz: 5755, eirpDbm: 14, duty: 1, assumption: 'Always on, 20 MHz wide and 14 dBm are assumed. Set the range from the device label.' },
  wifi: { name: 'Neighbour Wi-Fi', wifi: true, band: '5', channel: 36, widthMHz: 20, eirpDbm: 20, duty: 0.35, assumption: 'Power (20 dBm) and airtime (35%) are assumed. Set channel and width from a scan.' },
  radar: { name: 'Weather radar', lowMHz: 5600, highMHz: 5650, eirpDbm: null, levelDbm: -55, duty: 0, assumption: 'The level it arrives at (-55 dBm at every access point) is assumed. It only makes access points change channel; its own pulses are not counted as interference.' },
};
export const WIFI_WAIT_DBM = -82, OTHER_WAIT_DBM = -62; // 802.11 clear-channel assessment, 20 MHz: preamble detection of other Wi-Fi, energy detection of anything else (-62 dBm is also the default in the ns-3 simulator: arXiv 1604.06826)
// Radar detection threshold for a master device of 200 mW EIRP or more; -62 dBm below that (ETSI EN 301 893, via wireless.kernel.org/en/developers/dfs/etsi,
// accessed 2026-12-26). Read for Europe only: check the regulator of the country the site is in.
export const DFS_DETECT_DBM = -64;

const locate = (model, s) => { const [x, y, z] = s.pos, here = (model?.rooms ?? []).filter((r) => r.box && (s.campus == null || r.campus === s.campus) && (s.floor == null || r.floor === s.floor) && pointInRoom(r, x, z) && y >= r.box[1] - 0.05 && y <= r.box[1] + r.box[4]);
  return here.find((r) => !OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase())) ?? here[0] ?? null; };
export function addSource(model, kind, o = {}) {
  const { source, assumption, ...k } = KINDS[kind] ?? {}; if (!k.name) throw new Error(`unknown interference source "${kind}"`);
  const used = new Set((model?.interferers ?? []).map((x) => x.id)); let n = 1; while (used.has(`INT-${String(n).padStart(2, '0')}`)) n++;
  const s = { id: `INT-${String(n).padStart(2, '0')}`, kind, on: true, ...k, ...o }, r = s.pos ? locate(model, s) : null;
  return { ...s, campus: s.campus ?? r?.campus ?? model?.rooms?.[0]?.campus, floor: s.floor ?? r?.floor ?? 1, room: s.room ?? r?.name ?? null, outdoor: s.outdoor ?? (!r || OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase())) };
}
export const activeSources = (model) => (model?.interferers ?? []).filter((s) => s.on !== false && KINDS[s.kind] && (s.pos || s.kind === 'radar'));

// The range a source covers, and what it does to one Wi-Fi channel: { offsetDb: its power there against its full power, duty: the share of time, co: in
// the channel itself }. null when it does nothing there.
const rangeOf = (s) => { if (!s.wifi) return [s.lowMHz, s.highMHz]; const c = centreMHz(s.band, s.channel); return [c - s.widthMHz / 2, c + s.widthMHz / 2]; };
const BAND_MHZ = { '2.4': [2400, 2500], '5': [5150, 5925], '6': [5925, 7125] };
export function onChannel(s, band, ch, width) {
  if (ch == null || s.kind === 'radar') return null; const [lo, hi] = rangeOf(s), [b0, b1] = BAND_MHZ[band]; if (hi <= b0 || lo >= b1) return null;
  const c = centreMHz(band, ch), a = c - width / 2, b = c + width / 2, over = Math.min(b, hi) - Math.max(a, lo), w = hi - lo;
  if (over > 0) return s.hops ? { offsetDb: 0, duty: s.duty * Math.min(1, over / w), co: true } : { offsetDb: Math.min(0, 10 * Math.log10(over / w)), duty: s.duty, co: true };
  if (s.hops) return null; return { offsetDb: -aciRejectionDb(-over < Math.min(width, w) ? 1 : 2), duty: s.duty, co: false }; // the receiver's own 802.11 rejection, as for a neighbour channel
}
// The chance an access point that hears the source at `dbm` waits for it, with the engine's soft decision (log-normal spread, dB).
export function deferChance(s, dbm, shadowDb = 4) { const x = (dbm - (s.wifi ? WIFI_WAIT_DBM : OTHER_WAIT_DBM)) / Math.max(0.1, shadowDb), t = 1 / (1 + 0.2316419 * Math.abs(x)), q = 0.3989422804 * Math.exp((-x * x) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x >= 0 ? 1 - q : q; }
// How much of the source's power still lands on this AP's frames when the AP waits for it with chance `wait`. Two Wi-Fi radios that hear each other take
// turns, so only the part not heard collides (the rare simultaneous starts are left out). Anything else never listens and starts over a frame in the air.
export const clash = (s, wait) => (s.wifi ? 1 - wait : 1);
// Which access points must leave their channel: those whose channel shares spectrum with a radar they hear at the detection level. A radar is far away,
// so it has one level everywhere (levelDbm) unless it is given a place and a power; levelAt(source, ap) then says what arrives.
export function radarHits(radars, aps, ch, width, levelAt = () => -Infinity) {
  return aps.map((_, i) => i).filter((i) => ch[i] != null && radars.some((r) => { const c = centreMHz('5', ch[i]); return c + width / 2 > r.lowMHz && c - width / 2 < r.highMHz && (r.pos && r.eirpDbm != null ? levelAt(r, aps[i]) : r.levelDbm) >= DFS_DETECT_DBM; }));
}
