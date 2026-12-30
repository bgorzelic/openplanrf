// Signal volume, pure parts: the heights to predict at, the masked field at each height, and the bytes the 3D texture takes. DOM-free; node and browser.
// Every slice is heatmap() at one receiver height, so the volume and the floor heat map come from the same prediction. Values between two
// slices, or between two cells, are interpolated for display; they are not predicted.
import { layerOf, requirementOf } from './heatmap.js';
import { lookOf } from './looks.js';

export const SLICE_GAP = { floor: 0.3, ceiling: 0.2 }; // metres kept clear of the floor and the ceiling: no slice sits inside a slab
// Receiver heights (m above the floor) spread evenly through a storey, about one a metre: 3 at least, 8 at most.
export function sliceHeights(ceiling) {
  const lo = SLICE_GAP.floor, hi = Math.max(lo + 0.4, ceiling - SLICE_GAP.ceiling), n = Math.max(3, Math.min(8, Math.round(hi - lo) + 1));
  return Array.from({ length: n }, (_, i) => +(lo + ((hi - lo) * i) / (n - 1)).toFixed(3));
}
// The layers a volume can show. Counts, channel numbers and pass/fail do not interpolate: halfway between channel 36 and 44 is not channel 40.
export const volumeLayer = (id) => { const l = layerOf(id); return l.id === id && l.kind === 'seq' ? l : null; };

// One layer at one height, NaN where nothing is predicted: outside every room, above that cell's own ceiling, or in a room whose floor is
// not at the storey's level (its receiver would be drawn at the wrong height).
export function maskedSlice(res, band, id, height, floorY) {
  const V = res.bands[band][id], out = new Float32Array(res.nc).fill(NaN);
  for (let c = 0; c < res.nc; c++) { const r = res.rooms[res.room[c]]; if (r && Math.abs(r.box[1] - floorY) < 0.05 && height <= r.box[4] && Number.isFinite(V[c])) out[c] = V[c]; }
  return out;
}
// How a layer maps to 0..1 and to colour. Layers with a requirement step in 5 dB either side of it (it lands at 0.5), in the look's volume colours:
// fog needs stronger tints than a flat fill. The others use the continuous ramp over the layer's domain.
export function volumeScale(res, band, id, look = 'light') {
  const l = layerOf(id), req = requirementOf(l, res.opts.req), K = lookOf(look);
  if (req != null) return { lo: req - 20, hi: req + 20, stepped: true, colors: [...K.volume, K.volume.at(-1)] };
  const [lo, hi] = l.domain ?? [0, Math.round(res.bands[band].maxRate)];
  return { lo, hi, stepped: false, colors: K.ramp };
}
// Two bytes a voxel, x fastest, then z, then height: the value premultiplied by the mask, and the mask. The shader divides one by the other, so
// linear filtering next to an unmodelled cell fades the field out without pulling its value down.
export function packVolume(slices, { lo, hi }) {
  const nc = slices[0].length, data = new Uint8Array(nc * slices.length * 2);
  slices.forEach((s, k) => { for (let c = 0; c < nc; c++) { const v = s[c]; if (!Number.isFinite(v)) continue; const o = 2 * (k * nc + c); data[o] = Math.round(255 * Math.min(1, Math.max(0, (v - lo) / (hi - lo)))); data[o + 1] = 255; } });
  return data;
}
