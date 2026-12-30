// Real-world site context: satellite or map imagery on the ground plane and extruded building footprints, from third-party services.
// Off by default. Network calls happen only when the user loads a site. Keys (Google) are passed in at runtime by the caller and never stored here.
// Providers and their terms: Esri World Imagery and OpenStreetMap require on-screen attribution; Google Maps Platform requires a key, its logo/attribution,
// and forbids caching or extracting imagery beyond what its terms allow. The Overpass API serves OpenStreetMap data under the ODbL (credit OSM contributors).

export const PROVIDERS = {
  esri: { label: 'Esri World Imagery (satellite)', key: false, maxZ: 19, url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, attribution: 'Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community' },
  osm: { label: 'OpenStreetMap (map)', key: false, maxZ: 19, url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, attribution: '© OpenStreetMap contributors' },
  google: { label: 'Google satellite (Static Maps, needs key)', key: true, maxZ: 21, attribution: 'Imagery © Google' },
};
export const OVERPASS = 'https://overpass-api.de/api/interpreter';
const R = 6378137;

// Web Mercator helpers (EPSG:3857), standard slippy-map tiling
export const metersPerPixel = (lat, z) => (2 * Math.PI * R * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** z);
export function lonLatToTile(lon, lat, z) {
  const n = 2 ** z, x = ((lon + 180) / 360) * n, r = (lat * Math.PI) / 180;
  return { x, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n };
}
export function tileToLonLat(x, y, z) { const n = 2 ** z, lon = (x / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI; return { lon, lat }; }
// Local east/north metres around an origin (equirectangular; error well under 1% across a few hundred metres)
export function toLocal(lon, lat, o) { const k = Math.PI / 180; return { e: (lon - o.lon) * k * R * Math.cos(o.lat * k), n: (lat - o.lat) * k * R }; }
// Pick the deepest zoom whose stitched image stays within maxPx for the requested radius
export function pickZoom(lat, radiusM, maxPx = 2048, maxZ = 19) { for (let z = maxZ; z > 0; z--) if ((2 * radiusM) / metersPerPixel(lat, z) <= maxPx) return z; return 1; }

const loadImg = (src) => new Promise((ok, bad) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => bad(new Error(`image failed: ${src.replace(/key=[^&]+/, 'key=***')}`)); i.src = src; });

// Stitch tiles into a canvas centred on the site; returns the canvas and its size in metres
export async function loadImagery({ lat, lon, radiusM = 150, provider = 'esri', apiKey = '' }) {
  const P = PROVIDERS[provider]; if (!P) throw new Error(`unknown provider ${provider}`);
  if (provider === 'google') {
    if (!apiKey) throw new Error('Google needs an API key');
    const z = Math.min(20, pickZoom(lat, radiusM, 1280, 20)), px = Math.min(640, Math.ceil(radiusM / metersPerPixel(lat, z)));
    const img = await loadImg(`https://maps.googleapis.com/maps/api/staticmap?center=${lat},${lon}&zoom=${z}&size=${px * 2}x${px * 2}&scale=1&maptype=satellite&key=${encodeURIComponent(apiKey)}`);
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
    return { canvas: c, sizeM: img.width * metersPerPixel(lat, z), attribution: P.attribution, zoom: z };
  }
  const z = pickZoom(lat, radiusM, 2048, P.maxZ), mpp = metersPerPixel(lat, z), c0 = lonLatToTile(lon, lat, z), half = radiusM / mpp / 256;
  const x0 = Math.floor(c0.x - half), x1 = Math.floor(c0.x + half), y0 = Math.floor(c0.y - half), y1 = Math.floor(c0.y + half);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 100) throw new Error('site radius too large for the tile budget');
  const sizePx = Math.round((2 * radiusM) / mpp), c = document.createElement('canvas'); c.width = c.height = sizePx; const g = c.getContext('2d');
  const ox = (c0.x - half) * 256, oy = (c0.y - half) * 256, jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(loadImg(P.url(z, x, y)).then((im) => g.drawImage(im, x * 256 - ox, y * 256 - oy)));
  const res = await Promise.allSettled(jobs), failed = res.filter((r) => r.status === 'rejected').length;
  return { canvas: c, sizeM: 2 * radiusM, attribution: P.attribution, zoom: z, failedTiles: failed };
}

// Building footprints from OpenStreetMap via Overpass; heights from tags (height, building:levels x 3.2 m) or a default
export function parseOverpass(json, origin, defaultH = 6) {
  return (json.elements || []).filter((e) => e.type === 'way' && e.geometry?.length > 2).map((e) => {
    const t = e.tags || {}, h = parseFloat(t.height) || (parseFloat(t['building:levels']) ? parseFloat(t['building:levels']) * 3.2 : defaultH);
    return { id: e.id, name: t.name || '', height: h, ring: e.geometry.map((p) => toLocal(p.lon, p.lat, origin)), heightSource: t.height ? 'height tag' : t['building:levels'] ? 'levels x 3.2 m' : 'default' };
  });
}
export async function loadFootprints({ lat, lon, radiusM = 150 }) {
  const q = `[out:json][timeout:20];way["building"](around:${Math.round(radiusM)},${lat},${lon});out geom;`;
  const r = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  if (!r.ok) throw new Error(`Overpass ${r.status}`);
  return parseOverpass(await r.json(), { lat, lon });
}

// Build a three.js group: imagery plane (east = +x, north = -z, matching a plan where z grows southwards) and translucent extruded footprints
export function buildSiteGroup(THREE, { imagery, footprints = [], rotationDeg = 0, offset = [0, 0], y = -0.2 }) {
  const g = new THREE.Group(); g.name = 'site';
  if (imagery) {
    const tex = new THREE.CanvasTexture(imagery.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(imagery.sizeM, imagery.sizeM), new THREE.MeshBasicMaterial({ map: tex }));
    plane.rotation.x = -Math.PI / 2; plane.position.y = y; plane.renderOrder = -1; g.add(plane);
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x9FC4D0, transparent: true, opacity: 0.35, roughness: 0.9, depthWrite: false });
  const edge = new THREE.LineBasicMaterial({ color: 0xC2410C, transparent: true, opacity: 0.8 });
  for (const f of footprints) {
    const s = new THREE.Shape(f.ring.map((p) => new THREE.Vector2(p.e, p.n)));
    const geo = new THREE.ExtrudeGeometry(s, { depth: f.height, bevelEnabled: false }); geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat); m.position.y = y + 0.01; m.userData.site = f; g.add(m);
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge); l.position.copy(m.position); g.add(l);
  }
  g.rotation.y = (rotationDeg * Math.PI) / 180; g.position.set(offset[0], 0, offset[1]);
  return g;
}
