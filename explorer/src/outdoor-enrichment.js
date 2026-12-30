// Opt-in geospatial enrichment for outdoor work. This module accepts only a site
// coordinate or a map tile coordinate; it never takes survey rows or plan geometry.

const EARTH_RADIUS_M = 6_371_008.8;
const USGS_EPQS = 'https://epqs.nationalmap.gov/v1/json';
const GEO_TYPES = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);

const validLatLon = (lat, lon) => Number.isFinite(lat) && lat >= -90 && lat <= 90
  && Number.isFinite(lon) && lon >= -180 && lon <= 180;

/** Convert local plan metres to geographic coordinates around an explicitly set origin.
 * `bearingDeg` is clockwise rotation of the plan's north axis from true north.
 */
export function localMetersToLatLon(origin, xM, yM, bearingDeg = 0) {
  const lat = Number(origin?.lat), lon = Number(origin?.lon);
  if (!validLatLon(lat, lon) || !Number.isFinite(xM) || !Number.isFinite(yM) || !Number.isFinite(bearingDeg)) {
    throw new Error('A valid site latitude/longitude and finite plan coordinates are required.');
  }
  const b = bearingDeg * Math.PI / 180;
  const east = xM * Math.cos(b) + yM * Math.sin(b);
  const north = -xM * Math.sin(b) + yM * Math.cos(b);
  const latRad = lat * Math.PI / 180;
  const outLat = lat + north / EARTH_RADIUS_M * 180 / Math.PI;
  const outLon = lon + east / (EARTH_RADIUS_M * Math.max(1e-8, Math.cos(latRad))) * 180 / Math.PI;
  return { lat: outLat, lon: outLon };
}

/** Construct a configurable tile source. No tile host is contacted until a caller requests a visible tile. */
export function createOutdoorMapSource({ id, name, urlTemplate, attribution, maxZoom = 19, apiKeyRequired = false }) {
  if (!id || !name || !attribution || !/^https:\/\//i.test(String(urlTemplate || ''))
      || !['{z}', '{x}', '{y}'].every((part) => String(urlTemplate).includes(part))) {
    throw new Error('Map source needs an id, name, HTTPS tile template with {z}/{x}/{y}, and visible attribution.');
  }
  return Object.freeze({ id: String(id), name: String(name), urlTemplate: String(urlTemplate), attribution: String(attribution), maxZoom, apiKeyRequired: Boolean(apiKeyRequired) });
}

/** Metadata for a configurable point-query API. The source itself is user-selected; no provider is called by default. */
export function createOutdoorDataSource({ id, name, endpoint, attribution, kind, region = 'unspecified', requiresApiKey = false }) {
  if (!id || !name || !attribution || !['geojson', 'image'].includes(kind) || !/^https:\/\//i.test(String(endpoint || ''))) {
    throw new Error('Data source needs an id, name, HTTPS endpoint, attribution, and kind (geojson or image).');
  }
  return Object.freeze({ id: String(id), name: String(name), endpoint: String(endpoint), attribution: String(attribution), kind, region: String(region), requiresApiKey: Boolean(requiresApiKey) });
}

function pointQuery(source, lat, lon, radiusM) {
  if (!validLatLon(lat, lon)) throw new Error('Outdoor data lookup needs a valid latitude and longitude.');
  if (!Number.isFinite(radiusM) || radiusM < 1 || radiusM > 5000) throw new Error('Lookup radius must be between 1 and 5000 m.');
  const u = new URL(source.endpoint);
  u.searchParams.set('lat', String(lat)); u.searchParams.set('lon', String(lon)); u.searchParams.set('radius_m', String(Math.round(radiusM)));
  return u;
}

async function fetchResponse(source, lat, lon, radiusM, { fetchImpl, signal, apiKey } = {}) {
  if (source.requiresApiKey && !apiKey) throw new Error(`${source.name} requires an API key.`);
  if (typeof fetchImpl !== 'function') throw new Error('This browser does not provide fetch().');
  const u = pointQuery(source, lat, lon, radiusM);
  if (apiKey) u.searchParams.set('key', apiKey);
  let response;
  try { response = await fetchImpl(u, { signal, headers: { Accept: source.kind === 'geojson' ? 'application/geo+json, application/json' : 'image/png, image/jpeg, image/webp' } }); }
  catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error(`${source.name} request failed: ${err?.message || 'network error'}`);
  }
  if (!response.ok) throw new Error(`${source.name} returned HTTP ${response.status}.`);
  return response;
}

function safeCoordinateTree(value, budget) {
  if (!Array.isArray(value)) throw new Error('GeoJSON contains invalid coordinates.');
  if (typeof value[0] === 'number') {
    if (value.length < 2 || value.length > 3 || !value.every(Number.isFinite) || value[0] < -180 || value[0] > 180 || value[1] < -90 || value[1] > 90) throw new Error('GeoJSON contains an invalid coordinate.');
    if (--budget.left < 0) throw new Error('GeoJSON response has too many coordinates.');
    return value.slice();
  }
  return value.map((part) => safeCoordinateTree(part, budget));
}

function safeProperties(properties) {
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return {};
  return Object.fromEntries(Object.entries(properties).slice(0, 32).flatMap(([key, value]) => {
    if (!/^[\w .:-]{1,80}$/.test(key)) return [];
    if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) return [[key, typeof value === 'string' ? value.slice(0, 300) : value]];
    return [];
  }));
}

/** Fetch and validate GeoJSON around one explicit site point. Survey rows and plan geometry are never accepted by this API. */
export async function fetchOutdoorGeoJson(source, lat, lon, { radiusM = 500, fetchImpl = globalThis.fetch, signal, apiKey } = {}) {
  if (source?.kind !== 'geojson') throw new Error('Selected data source is not a GeoJSON provider.');
  const response = await fetchResponse(source, lat, lon, radiusM, { fetchImpl, signal, apiKey });
  let body;
  try { body = await response.json(); } catch { throw new Error(`${source.name} returned invalid JSON.`); }
  if (body?.type !== 'FeatureCollection' || !Array.isArray(body.features)) throw new Error(`${source.name} did not return a GeoJSON FeatureCollection.`);
  if (body.features.length > 2000) throw new Error(`${source.name} returned too many features for this view.`);
  const budget = { left: 100_000 };
  const features = body.features.flatMap((feature) => {
    const geometry = feature?.geometry;
    if (!geometry || !GEO_TYPES.has(geometry.type)) return [];
    try { return [{ type: 'Feature', geometry: { type: geometry.type, coordinates: safeCoordinateTree(geometry.coordinates, budget) }, properties: safeProperties(feature.properties) }]; }
    catch { return []; }
  });
  return { type: 'FeatureCollection', features, source: { id: source.id, name: source.name, attribution: source.attribution }, query: { lat, lon, radiusM }, retrievedAt: new Date().toISOString() };
}

/** Fetch an image enrichment around one explicit site point. Only raster image content is returned. */
export async function fetchOutdoorImage(source, lat, lon, { radiusM = 500, fetchImpl = globalThis.fetch, signal, apiKey, maxBytes = 8_000_000 } = {}) {
  if (source?.kind !== 'image') throw new Error('Selected data source is not an image provider.');
  const response = await fetchResponse(source, lat, lon, radiusM, { fetchImpl, signal, apiKey });
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) throw new Error(`${source.name} did not return a supported raster image.`);
  const blob = await response.blob();
  if (blob.size > maxBytes) throw new Error(`${source.name} image exceeds the ${maxBytes} byte limit.`);
  return { blob, contentType: type, source: { id: source.id, name: source.name, attribution: source.attribution }, query: { lat, lon, radiusM }, retrievedAt: new Date().toISOString() };
}

/** URL for one requested map tile. Applications must render `source.attribution` visibly with the map. */
export function outdoorMapTileUrl(source, z, x, y, apiKey) {
  if (!source || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)
      || z < 0 || z > source.maxZoom || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
    throw new Error('Map tile coordinate is outside the source zoom range.');
  }
  if (source.apiKeyRequired && !apiKey) throw new Error(`${source.name} requires an API key.`);
  const url = source.urlTemplate.replaceAll('{z}', z).replaceAll('{x}', x).replaceAll('{y}', y);
  return apiKey ? url.replaceAll('{key}', encodeURIComponent(apiKey)) : url;
}

/** Fetch one site elevation from the USGS public endpoint (United States only).
 * Only the requested lat/lon are sent. Returns source, units, and query coordinate for report provenance.
 */
export async function fetchOutdoorElevation(lat, lon, { fetchImpl = globalThis.fetch, signal, endpoint = USGS_EPQS } = {}) {
  if (!validLatLon(lat, lon)) throw new Error('Elevation lookup needs a valid latitude and longitude.');
  if (typeof fetchImpl !== 'function') throw new Error('This browser does not provide fetch().');
  const u = new URL(endpoint);
  u.search = new URLSearchParams({ x: String(lon), y: String(lat), units: 'Meters', wkid: '4326', includeDate: 'false', format: 'json' }).toString();
  let response;
  try { response = await fetchImpl(u, { signal, headers: { Accept: 'application/json' } }); }
  catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error(`USGS elevation lookup failed: ${err?.message || 'network error'}`);
  }
  if (!response.ok) throw new Error(`USGS elevation lookup returned HTTP ${response.status}.`);
  let body;
  try { body = await response.json(); } catch { throw new Error('USGS elevation lookup returned invalid JSON.'); }
  const raw = body?.value ?? body?.USGS_Elevation_Point_Query_Service?.Elevation_Query?.Elevation;
  const elevationM = Number(raw);
  if (!Number.isFinite(elevationM) || elevationM <= -100000) throw new Error('USGS has no elevation value for this coordinate.');
  return { elevationM, lat, lon, source: 'USGS 3DEP Elevation Point Query Service', retrievedAt: new Date().toISOString() };
}

export const outdoorEnrichmentSources = Object.freeze({
  elevation: Object.freeze({ id: 'usgs-3dep-epqs', name: 'USGS 3DEP EPQS', region: 'United States', requiresApiKey: false }),
  maps: Object.freeze({ default: null, note: 'Choose a tile provider and show its required attribution; no map service is contacted by default.' }),
  data: Object.freeze({ default: null, note: 'GeoJSON/image providers are explicit opt-in sources; requests contain only the selected site point and radius.' }),
});
