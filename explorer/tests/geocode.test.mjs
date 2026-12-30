import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geocodeUrl, parseGeocode, geocode, NOMINATIM, MIN_INTERVAL_MS, GEOCODE_ATTRIBUTION } from '../src/geocode.js';

// Synthetic response in Nominatim's jsonv2 shape; not a captured result.
const fixture = [
  { lat: '28.5', lon: '-82.4', display_name: 'Example Street, Exampleville', type: 'road' },
  { lat: 'nope', lon: '-82.4', display_name: 'bad latitude' },
  { lat: '95', lon: '10', display_name: 'latitude out of range' },
  { lat: '10', lon: '181', display_name: 'longitude out of range' },
  null,
];
const ok = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('url: bounded search with fixed parameters, rejects short queries', () => {
  const u = new URL(geocodeUrl('  12 Example St  '));
  assert.equal(u.origin + u.pathname, NOMINATIM);
  assert.equal(u.searchParams.get('q'), '12 Example St'); assert.equal(u.searchParams.get('limit'), '5'); assert.equal(u.searchParams.get('format'), 'jsonv2');
  assert.throws(() => geocodeUrl('ab'), /at least 3/); assert.throws(() => geocodeUrl(undefined), /at least 3/);
});
test('parse: keeps valid coordinates as numbers, drops malformed and out-of-range rows, tolerates non-arrays', () => {
  assert.deepEqual(parseGeocode(fixture), [{ label: 'Example Street, Exampleville', lat: 28.5, lon: -82.4, kind: 'road' }]);
  assert.deepEqual(parseGeocode({ error: 'x' }), []); assert.deepEqual(parseGeocode(null), []);
});
test('geocode: returns results with attribution; the injected fetch is the only network', async () => {
  let t = 1e9, calls = [];
  const fetchFn = async (url) => { calls.push(url); return ok(fixture); };
  const r = await geocode('12 Example St', { fetchFn, now: () => t, sleep: async (ms) => { t += ms; } });
  assert.equal(r.results.length, 1); assert.equal(r.attribution, GEOCODE_ATTRIBUTION); assert.equal(calls.length, 1);
});
test('geocode: back-to-back searches wait out the shared 1 request/s limit', async () => {
  let t = 2e9, waited = [];
  const deps = { fetchFn: async () => ok([]), now: () => t, sleep: async (ms) => { waited.push(ms); t += ms; } };
  await geocode('first query', deps); t += 100; await geocode('second query', deps);
  assert.equal(waited.length, 1); assert.ok(waited[0] > 0 && waited[0] <= MIN_INTERVAL_MS);
});
test('geocode: offline, busy and error responses become plain messages', async () => {
  const base = { now: () => 3e9 + Math.random() * 1e6, sleep: async () => {} };
  await assert.rejects(geocode('some address', { ...base, fetchFn: async () => { throw new TypeError('fetch failed'); } }), /network connection/);
  await assert.rejects(geocode('some address', { ...base, fetchFn: async () => ok([], 429) }), /busy/);
  await assert.rejects(geocode('some address', { ...base, fetchFn: async () => ok([], 500) }), /failed \(500\)/);
});
