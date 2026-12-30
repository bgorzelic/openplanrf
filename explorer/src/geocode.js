// Address search for site context. Off by default; the caller runs it only on an explicit Search press, never as type-ahead.
// Provider: OpenStreetMap Nominatim (CORS open; tested 2026-11-06). Its public instance is shared, 1 request/s across all users, and forbids
// autocomplete and bulk use, so this module throttles itself and exposes no incremental interface. Results are (c) OpenStreetMap contributors (ODbL).
// Pure parts (URL, parse) are tested without a network; geocode() takes the fetch function so tests never touch one.

export const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
export const GEOCODE_ATTRIBUTION = '© OpenStreetMap contributors';
export const MIN_QUERY = 3, MAX_RESULTS = 5, MIN_INTERVAL_MS = 1100;

export function geocodeUrl(query) {
  const q = String(query ?? '').trim();
  if (q.length < MIN_QUERY) throw new Error(`Type at least ${MIN_QUERY} characters of an address`);
  return `${NOMINATIM}?${new URLSearchParams({ q, format: 'jsonv2', limit: String(MAX_RESULTS), addressdetails: '0' })}`;
}

// Keep only results with usable coordinates; the label is the provider's display name, never rewritten.
export function parseGeocode(json) {
  if (!Array.isArray(json)) return [];
  return json.flatMap((r) => {
    const lat = Number(r?.lat), lon = Number(r?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    return [{ label: String(r.display_name ?? ''), lat, lon, kind: String(r.type ?? '') }];
  });
}

let last = 0;
export async function geocode(query, { fetchFn = fetch, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const url = geocodeUrl(query), wait = last + MIN_INTERVAL_MS - now();
  if (wait > 0) await sleep(wait);
  last = now();
  let res;
  try { res = await fetchFn(url, { headers: { accept: 'application/json' } }); } catch { throw new Error('Address search needs a network connection. The rest of OpenplanRF works offline.'); }
  if (res.status === 429) throw new Error('The address service is busy. Wait a moment and search again.');
  if (!res.ok) throw new Error(`Address search failed (${res.status})`);
  return { results: parseGeocode(await res.json()), attribution: GEOCODE_ATTRIBUTION };
}
