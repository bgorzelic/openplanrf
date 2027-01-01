// Real access point models: the sourced records in engine/profiles (format and rules in SCHEMA.md there), and the change that puts one on an access point.
// The prediction uses a model's published PEAK antenna gain per band, for every maker alike, because the reference gain it replaces is a peak too. It does not
// use the combined average gain some makers add, the highest transmit power (each maker states it on another basis) or the stream count; those are shown only.
// Pure functions, no DOM.
import p0 from '../../engine/profiles/cisco/cw9166i.json' with { type: 'json' };
import p1 from '../../engine/profiles/cisco/cw9178i.json' with { type: 'json' };
import p2 from '../../engine/profiles/extreme-networks/ap5010.json' with { type: 'json' };
import p3 from '../../engine/profiles/extreme-networks/ap5020.json' with { type: 'json' };
import p4 from '../../engine/profiles/hpe-aruba-networking/ap-735.json' with { type: 'json' };
import p5 from '../../engine/profiles/hpe-aruba-networking/ap-755.json' with { type: 'json' };
import p6 from '../../engine/profiles/juniper/ap45.json' with { type: 'json' };
import p7 from '../../engine/profiles/juniper/ap47.json' with { type: 'json' };
import p8 from '../../engine/profiles/ruckus-networks/r670.json' with { type: 'json' };
import p9 from '../../engine/profiles/ruckus-networks/r770.json' with { type: 'json' };
import p10 from '../../engine/profiles/ubiquiti/u7-pro.json' with { type: 'json' };

const PROFILES = [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10];
const REF = { model: 'REF-AP', watts: 30, poe: '802.3at' }; // as auto-place makes a reference access point
const PD_MAX_AT = 25.5; // W at the device on 802.3at; above it the port must be 802.3bt (IEEE 802.3bt-2018)

const val = (o) => o?.value ?? null;
export const AP_MODELS = PROFILES.map((profile) => ({
  name: `${profile.vendor} ${profile.model}`, profile,
  gains: Object.fromEntries(profile.radios.filter((r) => val(r.antennaGainDbi) != null).map((r) => [r.band, r.antennaGainDbi.value])),
})).sort((a, b) => a.name.localeCompare(b.name));
const BY_NAME = new Map(AP_MODELS.map((m) => [m.name, m]));
export const apModel = (name) => BY_NAME.get(name) ?? null;

const perBand = (p, f) => p.radios.map((r) => `${r.band} GHz ${f(r) ?? 'not published'}`).join(', ');
const unit = (o, u) => (val(o) == null ? null : `${o.value} ${u}`);
const streamsOf = (p) => (p.radios.every((r) => val(r.streams) == null) ? 'not published' : perBand(p, (r) => val(r.streams)));

// Rows for the device drawer: [label, text]. Each gap is named, never filled.
export function modelFacts({ profile: p }) {
  const avg = p.radios.some((r) => val(r.averageGainDbi) != null);
  return [
    ['Peak antenna gain', perBand(p, (r) => unit(r.antennaGainDbi, 'dBi'))],
    ...(avg ? [['Average-pattern gain, not used', perBand(p, (r) => unit(r.averageGainDbi, 'dBi'))]] : []),
    ['Highest transmit power, not used', perBand(p, (r) => unit(r.maxTxDbm, 'dBm'))],
    ['Streams', streamsOf(p)],
    ['Widest channel', perBand(p, (r) => unit(r.maxWidthMHz, 'MHz'))],
    ['Highest power draw', val(p.power.maxDrawW) == null ? `not published, ${REF.watts} W assumed` : `${p.power.maxDrawW.value} W`],
    ['PoE', val(p.power.poeIn) ?? 'not published'],
  ];
}
// Descriptions and sources for the bill of materials, keyed by model name like the reference profiles in hardware.js.
export const AP_SPECS = Object.fromEntries(AP_MODELS.map((m) => [m.name, {
  description: `${m.profile.generation}, indoor. ${modelFacts(m).filter(([k]) => !k.endsWith('not used')).map(([k, v]) => `${k}: ${v}`).join('. ')}.`,
  source: m.profile.sources.map((s) => `${s.title}, ${s.url}, read ${s.accessed}`).join('; '), assumed: false,
}]));

export const indoorApIds = (model) => model.devices.filter((d) => d.type === 'ap' && !d.outdoor).map((d) => d.id);

// The design with the named model on the given access points; null goes back to the reference access point. The input is not modified.
export function withApModel(model, ids, name) {
  const m = name == null ? null : apModel(name), want = new Set(ids);
  if (name != null && !m) throw new Error(`${name} is not in the list of access point models`);
  for (const id of want) {
    const d = model.devices.find((x) => x.id === id);
    if (d?.type !== 'ap') throw new Error(`${id} is not an access point in this design`);
    if (d.outdoor) throw new Error(`${id} stands outdoors and the models in the list are indoor ones`);
  }
  const watts = m ? val(m.profile.power.maxDrawW) ?? REF.watts : REF.watts, poe = m && (val(m.profile.power.maxDrawW) ?? 0) > PD_MAX_AT ? '802.3bt' : REF.poe;
  const put = ({ gains, ...d }) => ({ ...d, model: m ? m.name : REF.model, watts, ...(m ? { gains: { ...m.gains } } : {}),
    ...(d.ztp ? { ztp: { ...d.ztp, model: m ? m.name : REF.model, ...(d.ztp.uplink ? { uplink: { ...d.ztp.uplink, poe } } : {}) } } : {}) });
  return { ...model, devices: model.devices.map((d) => (want.has(d.id) ? put(d) : d)) };
}
