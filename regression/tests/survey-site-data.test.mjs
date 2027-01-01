// The outdoor survey's map and elevation lookups: what leaves the computer, and what a broken answer does. No network: every answer here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutdoorDataSource, createOutdoorMapSource, fetchOutdoorElevation, fetchOutdoorGeoJson, localMetersToLatLon, outdoorEnrichmentSources, outdoorMapTileUrl } from '../../explorer/src/outdoor-enrichment.js';

const answer = (body, { ok = true, status = 200 } = {}) => { const calls = []; return { calls, fetchImpl: async (url, o) => { calls.push({ url: new URL(url), o }); return { ok, status, json: async () => { if (body instanceof Error) throw body; return body; } }; } }; };
const near = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);

test('plan metres land where they should on the map, turned plans included', () => {
  const at = { lat: 0, lon: 0 }, deg = 180 / (Math.PI * 6_371_008.8), p = localMetersToLatLon(at, 100, 200), turned = localMetersToLatLon(at, 0, 100, 90);
  near(p.lon, 100 * deg, 1e-9); near(p.lat, 200 * deg, 1e-9); near(turned.lon, 100 * deg, 1e-9); near(turned.lat, 0, 1e-9);
  near(localMetersToLatLon({ lat: 60, lon: 10 }, 100, 0).lon - 10, 200 * deg, 1e-7);
  for (const bad of [{ lat: 91, lon: 0 }, { lat: 0, lon: 181 }, null]) assert.throws(() => localMetersToLatLon(bad, 1, 1), /valid site latitude/);
});
test('an elevation lookup sends the site point and nothing else', async () => {
  const { calls, fetchImpl } = answer({ value: '12.5' }), r = await fetchOutdoorElevation(28, -82, { fetchImpl });
  assert.equal(r.elevationM, 12.5); assert.equal(calls.length, 1); assert.equal(calls[0].url.protocol, 'https:'); assert.equal(calls[0].o.body, undefined);
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), { x: '-82', y: '28', units: 'Meters', wkid: '4326', includeDate: 'false', format: 'json' });
});
test('a failed or empty elevation answer is an error, never a height', async () => {
  for (const [body, how, why] of [[{ value: '-1000000' }, {}, /no elevation/], [{}, {}, /no elevation/], [new Error('x'), {}, /invalid JSON/], [{}, { ok: false, status: 503 }, /HTTP 503/]]) await assert.rejects(fetchOutdoorElevation(28, -82, answer(body, how)), why);
  await assert.rejects(fetchOutdoorElevation(95, 0, answer({ value: 1 })), /valid latitude/); await assert.rejects(fetchOutdoorElevation(1, 1, { fetchImpl: async () => { throw new Error('offline'); } }), /failed: offline/);
});
test('no map is contacted by default, and a map source must be https with its credit', () => {
  assert.equal(outdoorEnrichmentSources.maps.default, null); assert.equal(outdoorEnrichmentSources.data.default, null);
  const ok = { id: 'm', name: 'Map', urlTemplate: 'https://tiles.example/{z}/{x}/{y}.png', attribution: 'Credit', maxZoom: 3 }, map = createOutdoorMapSource(ok);
  assert.equal(outdoorMapTileUrl(map, 3, 7, 2), 'https://tiles.example/3/7/2.png'); for (const [z, x, y] of [[4, 0, 0], [3, 8, 0], [3, 0, -1], [1.5, 0, 0]]) assert.throws(() => outdoorMapTileUrl(map, z, x, y), /zoom range/);
  for (const bad of [{ urlTemplate: 'http://tiles.example/{z}/{x}/{y}.png' }, { attribution: '' }, { urlTemplate: 'https://tiles.example/map.png' }]) assert.throws(() => createOutdoorMapSource({ ...ok, ...bad }), /Map source needs/);
});
test('map features are cleaned: bad shapes dropped, long text cut, the query holds only the point and the radius', async () => {
  const source = createOutdoorDataSource({ id: 'd', name: 'Data', endpoint: 'https://data.example/q', attribution: 'Credit', kind: 'geojson' }), point = (c, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties });
  const { calls, fetchImpl } = answer({ type: 'FeatureCollection', features: [point([1, 2], { name: 'x'.repeat(900), nested: { a: 1 }, '<b>': 1 }), point([999, 2]), { type: 'Feature', geometry: { type: 'Script', coordinates: [1, 2] } }] });
  const r = await fetchOutdoorGeoJson(source, 2, 1, { fetchImpl, radiusM: 50 });
  assert.equal(r.features.length, 1); assert.deepEqual(Object.keys(r.features[0].properties), ['name']); assert.equal(r.features[0].properties.name.length, 300); assert.deepEqual([...calls[0].url.searchParams.keys()], ['lat', 'lon', 'radius_m']);
});
