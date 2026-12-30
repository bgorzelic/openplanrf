// Room names from a PDF text layer (pdf.js getTextContent) and archetypes inferred from names. Pure, no DOM.
import { pointInPolygon } from './detect.mjs';

// Centre of a pdf.js text item in rendered-page pixels. item.transform maps text space to PDF user space;
// viewportTransform (pdf.js viewport.transform) maps user space to canvas pixels and already includes the page /Rotate and scale.
export function textItemCentre(item, viewportTransform) {
  const [a, b, c, d, e, f] = item.transform, na = Math.hypot(a, b) || 1, nd = Math.hypot(c, d) || 1;
  const ux = (e + (a / na) * (item.width / 2) + (c / nd) * (item.height / 2)), uy = (f + (b / na) * (item.width / 2) + (d / nd) * (item.height / 2));
  const [A, B, C, D, E, F] = viewportTransform;
  return [A * ux + C * uy + E, B * ux + D * uy + F];
}

// Rendered-page pixels -> working-image pixels: the importer's extra clockwise rotation (about the canvas centre), then crop.
export function baseToImage([x, y], { baseW, baseH, rotation = 0, crop = null }) {
  const rot = ((rotation % 360) + 360) % 360, rw = rot % 180 ? baseH : baseW, rh = rot % 180 ? baseW : baseH;
  const th = (rot * Math.PI) / 180, cx = x - baseW / 2, cy = y - baseH / 2;
  let px = cx * Math.cos(th) - cy * Math.sin(th) + rw / 2, py = cx * Math.sin(th) + cy * Math.cos(th) + rh / 2;
  if (crop) { px -= crop.x; py -= crop.y; }
  return [Math.round(px * 100) / 100, Math.round(py * 100) / 100];
}

// Keyword map, first match wins. Teaching spaces with a subject name (band, choral, art...) count as classrooms.
const ARCHETYPE_WORDS = [
  ['auditorium', /\b(auditorium|theat(er|re)|stage|performing)\b/i],
  ['gym', /\b(gym|gymnasium|fieldhouse|athletic)\b/i],
  ['cafeteria', /\b(cafeteria|cafe|dining|kitchen|lunch)\b/i],
  ['library', /\b(library|media cent(er|re)|learning commons)\b/i],
  ['corridor', /\b(corridor|hall(way)?|lobby|commons|vestibule|entry)\b/i],
  ['storage', /\b(storage|stor\.?|closet|janitor|custodial)\b/i],
  ['office', /\b(office|workroom|admin(istration)?|nurse|principal|conference|staff)\b/i],
  ['classroom', /\b(classroom|class|lab|studio|band|choral|choir|strings|orchestra|music|art|ceramics|shop|photography|science)\b/i],
];
export const inferArchetype = (name) => ARCHETYPE_WORDS.find(([, re]) => re.test(name || ''))?.[0] ?? null;

const ROOM_WORD = /\b(classroom|room|band|choral|choir|strings|library|office|corridor|storage|stor\.?|restroom|rr|workroom|lab|studio|gym|cafeteria|auditorium|kitchen|lobby|commons|mechanical|shop|ceramics|photography|dark)\b/i;
const ROOM_NUMBER = /^[A-Z]?\d{2,4}[A-Z]?$/;
export const isNameLike = (s) => ROOM_NUMBER.test(s.trim()) || ROOM_WORD.test(s);

// Name each room from the text items whose centre lies inside its polygon. items: [{str, x, y, box?}] in image pixels.
// The strongest label in the room (a room-type word, else a room number) is the seed; lines stacked around it (within about
// 2.6 line heights vertically and 4 horizontally) join it, so "Photo" + "Lab" or "Classroom" + "241" combine, while a stray
// "RR" elsewhere in the same outline does not. Returns one entry per room: {name, archetype, words, items} or null.
const STRONG = /\b(classroom|band|choral|choir|strings|orchestra|library|office|gym|gymnasium|cafeteria|auditorium|lab|shop|studio|ceramics|photography|storage|lobby|commons|kitchen|corridor|workroom|music|art|science)\b/i;
const strength = (s) => (STRONG.test(s) ? 3 : ROOM_NUMBER.test(s.trim()) ? 2 : 1);
export function nameRoomsFromText(rooms, items) {
  return rooms.map((room) => {
    const inside = items.filter((t) => t.str.trim() && pointInPolygon(t.x, t.y, room.polygon));
    const seeds = inside.filter((t) => isNameLike(t.str));
    if (!seeds.length) return null;
    const seed = seeds.reduce((b, t) => (strength(t.str) > strength(b.str) ? t : b));
    const h = seed.box ? Math.max(6, seed.box[3]) : 12, reachX = Math.max(4 * h, (seed.box?.[2] ?? 0) / 2 + 2 * h);
    const used = inside.filter((t) => t === seed || (Math.abs(t.y - seed.y) <= 2.6 * h && Math.abs(t.x - seed.x) <= reachX
      && (isNameLike(t.str) || /^[A-Za-z][A-Za-z.\/-]{2,}$/.test(t.str.trim())) && !/^(rr|r)$/i.test(t.str.trim())));
    used.sort((p, q) => p.y - q.y || p.x - q.x); // reading order
    const words = used.filter((t) => !ROOM_NUMBER.test(t.str.trim())).map((t) => t.str.trim());
    const number = used.find((t) => ROOM_NUMBER.test(t.str.trim()))?.str.trim();
    const name = [...new Set(words)].join(' ') + (number ? `${words.length ? ' ' : ''}${number}` : '');
    return { name, archetype: inferArchetype(name), words: used.map((t) => t.str.trim()), items: used };
  });
}
