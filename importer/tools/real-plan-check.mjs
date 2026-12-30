// Run the detector on a binary PPM (P6), e.g. from `pdftoppm -r 150 -singlefile plan.pdf out` and print what it finds.
// Usage: node tools/real-plan-check.mjs <in.ppm> <dpi> [metresPerPixel] [overlay-out.ppm]
// The overlay (optional) is written where you ask; keep it outside the repo if the plan is private.
import { readFileSync, writeFileSync } from 'node:fs';
import { defaultParams, detectWalls, barrierMask, detectRooms } from '../src/detect.mjs';

function readPpm(buf) {
  let pos = 0;
  const token = () => {
    while (/\s/.test(String.fromCharCode(buf[pos])) || buf[pos] === 35) { if (buf[pos] === 35) while (buf[pos] !== 10) pos++; pos++; }
    let s = ''; while (!/\s/.test(String.fromCharCode(buf[pos]))) s += String.fromCharCode(buf[pos++]);
    return s;
  };
  if (token() !== 'P6') throw new Error('not a binary PPM');
  const width = +token(), height = +token(); token(); pos++;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) { data[i * 4] = buf[pos + i * 3]; data[i * 4 + 1] = buf[pos + i * 3 + 1]; data[i * 4 + 2] = buf[pos + i * 3 + 2]; data[i * 4 + 3] = 255; }
  return { width, height, data };
}

const [, , file, dpiArg = '150', mppArg, outFile] = process.argv;
const img = readPpm(readFileSync(file)), dpi = +dpiArg, mpp = mppArg ? +mppArg : null, p = defaultParams(dpi);
let t = Date.now();
const det = detectWalls(img, p);
const tw = Date.now() - t;
const h = det.walls.filter((w) => w.a[1] === w.b[1]).length;
t = Date.now();
const barrier = barrierMask(det.walls, det.residual, img.width, img.height);
const gapPx = mpp ? p.doorGapM / mpp : p.doorGapPx, minAreaPx = mpp ? p.minRoomAreaM2 / (mpp * mpp) : p.minRoomAreaPx;
const rooms = detectRooms(barrier, img.width, img.height, { gapPx, minAreaPx });
const tr = Date.now() - t;
console.log(JSON.stringify({ size: [img.width, img.height], dpi, params: p, walls: det.walls.length, horizontal: h, vertical: det.walls.length - h, maskPx: det.stats.maskPx, rasterPx: det.stats.residualPx, rasterShare: +(det.stats.residualPx / det.stats.maskPx).toFixed(3), msWalls: tw, gapPx: +gapPx.toFixed(1), minAreaPx: Math.round(minAreaPx), rooms: rooms.length, msRooms: tr }));
for (const r of rooms) console.log('room', r.bbox.map(Math.round).join(','), Math.round(r.areaPx), mpp ? `${(r.areaPx * mpp * mpp).toFixed(1)} m2` : 'px2', `${r.polygon.length} pts`);

if (outFile) {
  // Plan faded, raster walls dark blue, vector walls indigo, rooms tinted per region with outline.
  const { width: w, height: hh } = img, out = Buffer.alloc(w * hh * 3);
  for (let i = 0; i < w * hh; i++) { const g = 255 - (255 - img.data[i * 4]) * 0.35; out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = g; }
  const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < hh) { const i = (y * w + x) * 3; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; } };
  const pal = [[230, 159, 0], [86, 180, 233], [0, 158, 115], [240, 228, 66], [0, 114, 178], [213, 94, 0], [204, 121, 167]];
  rooms.forEach((r, k) => { const c = pal[k % pal.length]; for (let i = 0; i < r.polygon.length; i++) { const [x0, y0] = r.polygon[i], [x1, y1] = r.polygon[(i + 1) % r.polygon.length], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let s = 0; s <= n; s++) for (let d = -1; d <= 1; d++) put(Math.round(x0 + ((x1 - x0) * s) / n) + d, Math.round(y0 + ((y1 - y0) * s) / n), c); } });
  for (let i = 0; i < w * hh; i++) if (det.residual[i]) { out[i * 3] = 50; out[i * 3 + 1] = 58; out[i * 3 + 2] = 138; }
  for (const wl of det.walls) { const n = Math.ceil(Math.hypot(wl.b[0] - wl.a[0], wl.b[1] - wl.a[1])); for (let s = 0; s <= n; s++) for (let d = -1; d <= 1; d++) { const x = Math.round(wl.a[0] + ((wl.b[0] - wl.a[0]) * s) / n), y = Math.round(wl.a[1] + ((wl.b[1] - wl.a[1]) * s) / n); put(wl.a[1] === wl.b[1] ? x : x + d, wl.a[1] === wl.b[1] ? y + d : y, [196, 55, 44]); } }
  writeFileSync(outFile, Buffer.concat([Buffer.from(`P6\n${w} ${hh}\n255\n`), out]));
}
