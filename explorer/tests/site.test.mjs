import { test } from 'node:test';
import assert from 'node:assert/strict';
import { metersPerPixel, lonLatToTile, tileToLonLat, toLocal, pickZoom, parseOverpass, PROVIDERS } from '../src/site.js';

test('web mercator: ~156543 m/px at z0 on the equator, halves per zoom', () => {
  assert.ok(Math.abs(metersPerPixel(0, 0) - 156543.03) < 0.01); assert.ok(Math.abs(metersPerPixel(0, 1) * 2 - metersPerPixel(0, 0)) < 1e-6);
});
test('tile round trip is exact', () => { const t = lonLatToTile(-122.4193, 37.7793, 18), p = tileToLonLat(t.x, t.y, 18); assert.ok(Math.abs(p.lon + 122.4193) < 1e-9 && Math.abs(p.lat - 37.7793) < 1e-9); });
test('local metres: 0.001 deg of latitude is ~111 m', () => { const o = { lat: 37.7793, lon: -122.4193 }; assert.ok(Math.abs(toLocal(o.lon, o.lat + 0.001, o).n - 111.3) < 0.5); });
test('zoom choice keeps the stitched image within budget', () => { const z = pickZoom(37.78, 150, 2048, 19); assert.ok(300 / metersPerPixel(37.78, z) <= 2048); assert.ok(300 / metersPerPixel(37.78, z + 1) > 2048 || z === 19); });
test('overpass parsing: height tag, levels x 3.2, default; rings in local metres', () => {
  const o = { lat: 10, lon: 10 }, g = [{ lat: 10, lon: 10 }, { lat: 10, lon: 10.0001 }, { lat: 10.0001, lon: 10.0001 }];
  const f = parseOverpass({ elements: [{ type: 'way', id: 1, tags: { height: '12' }, geometry: g }, { type: 'way', id: 2, tags: { 'building:levels': '2' }, geometry: g }, { type: 'way', id: 3, tags: {}, geometry: g }, { type: 'node', id: 4 }] }, o);
  assert.deepEqual(f.map((x) => x.height), [12, 6.4, 6]); assert.equal(f[0].ring[0].e, 0);
});
test('every provider names its attribution; only Google needs a key', () => { for (const p of Object.values(PROVIDERS)) assert.ok(p.attribution.length > 5); assert.deepEqual(Object.entries(PROVIDERS).filter(([, p]) => p.key).map(([k]) => k), ['google']); });
