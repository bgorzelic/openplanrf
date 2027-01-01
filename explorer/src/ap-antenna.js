// Antenna pattern files on access points. A file is measured at one frequency, so it counts on one band; the other bands stay even in every direction.
// The file's numbers are kept in the design itself, in this browser and in its backups. None ship with the planner: makers' terms bar passing them on.
// Pure functions, no DOM.
const BANDS = ['2.4', '5', '6'], isAp = (d) => d?.type === 'ap', mod = (a) => ((a % 360) + 360) % 360;

const change = (model, ids, put) => {
  const want = new Set(ids); for (const id of want) if (!isAp(model.devices.find((d) => d.id === id))) throw new Error(`${id} is not an access point in this design`);
  return { ...model, devices: model.devices.map((d) => (want.has(d.id) ? put(d) : d)) };
};
// The design with a parsed pattern (antenna.mjs parsePattern) on one band of the given access points; null takes that band's file off.
export function withPattern(model, ids, band, pattern) {
  if (!BANDS.includes(band)) throw new Error(`${band} is not a band the planner predicts`);
  return change(model, ids, ({ antenna, ...d }) => {
    if (antenna && !antenna.byBand) throw new Error(`${d.id} already has an antenna with its own aim, so a file cannot be added to it`);
    const byBand = { ...antenna?.byBand }; if (pattern) byBand[band] = pattern; else delete byBand[band];
    return Object.keys(byBand).length ? { ...d, antenna: { azimuthDeg: 0, tiltDeg: 0, ...antenna, byBand } } : d;
  });
}
export function withAim(model, ids, { azimuthDeg, tiltDeg }) {
  if (![azimuthDeg, tiltDeg].every(Number.isFinite)) throw new Error('The direction and tilt must each be a number of degrees');
  return change(model, ids, (d) => { if (!d.antenna?.byBand) throw new Error(`${d.id} has no pattern file to aim`); return { ...d, antenna: { ...d.antenna, azimuthDeg: mod(azimuthDeg), tiltDeg } }; });
}
// Access points of the same model and place (indoors or out) as this one, itself included, that can take the same files.
export function sameModelIds(model, id) {
  const a = model.devices.find((d) => d.id === id); return model.devices.filter((d) => isAp(d) && d.model === a.model && !!d.outdoor === !!a.outdoor && (!d.antenna || d.antenna.byBand)).map((d) => d.id);
}
// One line per band that has a file, or null.
export function patternSummary(d) {
  const b = d.antenna?.byBand; if (!b) return null;
  return BANDS.filter((k) => b[k]).map((k) => { const p = b[k], n = Math.round(p.peakDownDeg); return `${k} GHz: ${p.name || 'unnamed file'}, peak ${p.gainDbi} dBi, strongest ${n ? `${Math.abs(n)}° ${n > 0 ? 'below' : 'above'} the horizon` : 'at the horizon'}`; });
}
