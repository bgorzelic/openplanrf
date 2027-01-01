// "Describe your site", the part with one right answer: turns the rooms a description names into a floor layout.
// Reading the sentence is here too, by keywords, so it works with no language model; a connected model may supply the same room list instead
// (intake.js). Sizes and clients are planning assumptions unless the description gives them. Pure, deterministic and DOM-free.
export const MAX_ROOMS = 160, MAX_FLOORS = 10, MAX_FLOOR_M2 = 6000, MAX_W = 100, MAX_D = 60, CORRIDOR_M = 3; // limits keep placement quick and every cable run within reach of a closet
const ROW_MAX = 90; // metres: longest row of rooms before the floor gets another corridor

// id, singular, plural, words, archetype (engine/src/placement.mjs), width, depth in metres, clients (engine default when absent), ground: goes on floor 1
const T = (id, one, many, re, arch, w, d, o = {}) => ({ id, one, many, re, arch, w, d, ...o });
export const ROOM_TYPES = [
  T('classroom', 'Classroom', 'classrooms', 'class ?rooms?', 'classroom', 8, 8),
  T('lab', 'Lab', 'labs', '(?:science |computer )?lab(?:orator(?:y|ies)|s)?', 'classroom', 10, 8),
  T('meeting', 'Meeting room', 'meeting rooms', '(?:meeting|conference|board|huddle) ?rooms?', 'classroom', 6, 5, { clients: 10 }),
  T('open-office', 'Open office', 'open offices', '(?:open[- ]plan|open)(?: office)?(?: areas?| spaces?| floors?)?|bull ?pens?', 'office', 18, 12, { clients: 40 }),
  T('office', 'Office', 'offices', '(?:private |small )?offices?', 'office', 4, 5),
  T('exam', 'Exam room', 'exam rooms', '(?:exam(?:ination)?|consult(?:ing|ation)?|treatment) rooms?', 'ward', 3.5, 4.5),
  T('patient', 'Patient room', 'patient rooms', '(?:patient|in-?patient|ward) (?:bed)?rooms?', 'ward', 5, 5.5),
  T('operating', 'Operating room', 'operating rooms', '(?:operating (?:rooms?|theat(?:er|re)s?)|surgery suites?)', 'other', 7, 7),
  T('waiting', 'Waiting room', 'waiting rooms', 'waiting (?:rooms?|areas?)', 'cafeteria', 10, 8, { clients: 40, ground: true }),
  T('lobby', 'Lobby', 'lobbies', 'lobb(?:y|ies)|receptions?(?: areas?)?|foyers?', 'library', 10, 9, { clients: 20, ground: true }),
  T('guest', 'Guest room', 'guest rooms', '(?:guest|hotel) ?(?:bed)?rooms?', 'hotel_room', 4, 7),
  T('unit', 'Unit', 'units', '(?:apartment |residential )?units|apartments|flats|condos', 'apartment', 10, 10),
  T('dorm', 'Dorm room', 'dorm rooms', 'dorm(?:itory)? rooms?', 'hotel_room', 4, 5),
  T('gym', 'Gym', 'gyms', 'gym(?:nasium)?s?|sports halls?|fitness (?:rooms?|cent(?:er|re)s?)', 'gym', 28, 18, { ground: true }),
  T('cafeteria', 'Cafeteria', 'cafeterias', 'cafeterias?|canteens?|dining (?:halls?|rooms?)|restaurants?|cafes?|break ?rooms?|food courts?', 'cafeteria', 16, 12, { clients: 120, ground: true }),
  T('auditorium', 'Auditorium', 'auditoriums', 'auditoriums?|theat(?:er|re)s?|ballrooms?|assembly halls?|sanctuar(?:y|ies)', 'auditorium', 24, 18, { ground: true }),
  T('library', 'Library', 'libraries', 'librar(?:y|ies)|media cent(?:er|re)s?', 'library', 14, 10, { ground: true }),
  T('shop', 'Shop', 'shops', 'shops?|stores?|retail units?', 'retail', 10, 12, { ground: true }),
  T('warehouse', 'Warehouse hall', 'warehouse halls', '(?:warehouse|storage|high[- ]bay|production|factory)(?: floors?| halls?| areas?| bays?)|warehouses?', 'warehouse', 40, 25, { ground: true, tall: true }),
  T('server', 'Server room', 'server rooms', 'server rooms?|data ?rooms?', 'server_hall', 6, 6),
  T('restroom', 'Restroom', 'restrooms', 'rest ?rooms?|bath ?rooms?|toilets?|washrooms?', 'restroom', 4, 5),
  T('storage', 'Storage room', 'storage rooms', '(?:storage|store|supply|utility) ?(?:rooms?|closets?)', 'storage', 4, 5),
  T('kitchen', 'Kitchen', 'kitchens', 'kitchens?', 'other', 8, 6, { ground: true }),
  T('parking', 'Parking', 'parking areas', '(?:visitor |staff |car )?parking(?: (?:lots?|areas?))?|car parks?', 'parking', 30, 16, { outside: true }),
];
export const typeOf = (id) => ROOM_TYPES.find((t) => t.id === id) ?? null;
const NUM = { a: 1, an: 1, single: 1, double: 2, triple: 3 }; // other number words are digits by the time a pattern looks (plainBrief)
const ORD = { ground: 1, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, top: Infinity };
const N = `(\\d[\\d,]*|${Object.keys(NUM).join('|')})`, num = (s) => (NUM[String(s).toLowerCase()] ?? +String(s).replace(/,/g, ''));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Written numbers as digits, up to the thousands, so the patterns below see one kind: "twenty-five offices" is 25, "a hundred and two" is 102, "two dozen" is 24.
const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const U = UNITS.join('|'), SMALL = `(?:(?:${TENS.join('|')})(?:[ -](?:${U}))?|${TEENS.join('|')}|${U})`, LOW = `(?:${SMALL}|\\d[\\d,]*)`, JOIN = '(?:[ -]and[ -]|[ -])', HUNDRED = `(?:(?:an?|${LOW})[ -]hundred(?:${JOIN}${LOW}\\b)?)`;
const WRITTEN = new RegExp(`\\b(?:(?:an?|${HUNDRED}|${LOW})[ -]thousand(?:${JOIN}(?:${HUNDRED}|${LOW})\\b)?|${HUNDRED}|half a dozen|(?:an?|${LOW})[ -]dozen|${SMALL})\\b(?![ -](?:hundred|thousand|million|dozen))`, 'g');
function valueOf(phrase) {
  if (phrase === 'half a dozen') return 6; let total = 0, part = 0;
  for (const w of phrase.split(/[ -]/)) {
    if (w === 'hundred') part *= 100; else if (w === 'dozen') part *= 12; else if (w === 'thousand') { total += part * 1000; part = 0; }
    else if (w !== 'and') part += /^an?$/.test(w) ? 1 : /^\d/.test(w) ? +w.replace(/,/g, '') : (UNITS.indexOf(w) + 1 || (TEENS.indexOf(w) + 1 ? TEENS.indexOf(w) + 10 : (TENS.indexOf(w) + 2) * 10));
  }
  return total + part;
}
const TYPE_WORDS = ROOM_TYPES.map((t) => t.re).join('|'), SOME = '(?:(?:an?|any) )?(?:(?!and\\b|with\\b|of\\b|or\\b|nor\\b|but\\b|to\\b)[a-z-]+ )?';
// "no gym", "without a kitchen or a library", "doesn't have a lobby": rooms the sentence rules out, taken out before anything is counted
const RULED_OUT = new RegExp(`(?:\\b(?:no|not|without|excluding|except(?: for)?)|n't) (?:(?:have|need|include|want|require) )?${SOME}(?:${TYPE_WORDS})\\b(?:,? (?:or|nor) (?:no )?${SOME}(?:${TYPE_WORDS})\\b)*`, 'g');
export const plainBrief = (text) => String(text ?? '').toLowerCase().replace(/[‐-―]/g, '-').replace(/’/g, "'").replace(/\s+/g, ' ').replace(WRITTEN, valueOf).replace(RULED_OUT, ' ; ');

// Makes any room list safe to lay out: known types, whole counts, bounded sizes, floors that exist. Returns { floors, rooms, notes } or null when nothing is left.
export function normaliseProgram(p) {
  const notes = [], asked = Math.round(+p?.floors), floors = clamp(Number.isFinite(asked) ? asked : 1, 1, MAX_FLOORS); if (asked > MAX_FLOORS) notes.push(`Limited to ${MAX_FLOORS} floors.`);
  let rooms = (Array.isArray(p?.rooms) ? p.rooms : []).map((r) => {
    const t = typeOf(r?.type), count = Math.round(+r?.count); if (!t || !(count >= 1)) return null;
    const size = (v, lo, hi) => (Number.isFinite(+v) && +v > 0 ? clamp(+v, lo, hi) : null), w = size(r.w, 2, MAX_W), d = size(r.d, 2, MAX_D); if (w && d && (+r.w > MAX_W || +r.d > MAX_D)) notes.push(`${t.one}: drawn at ${w} x ${d} m, the largest room a draft holds.`);
    const c = Number.isFinite(+r.clients) && r.clients != null && +r.clients >= 0 ? Math.min(5000, Math.round(+r.clients)) : null, fl = Math.round(+r.floor);
    return { type: t.id, count, ...(w && d ? { w, d } : {}), ...(c != null ? { clients: c } : {}), ...(fl >= 1 ? { floor: Math.min(fl, floors) } : {}) };
  }).filter(Boolean);
  const total = rooms.reduce((n, r) => n + r.count, 0); if (!total) return null;
  const area = (ground) => rooms.reduce((n, r) => { const t = typeOf(r.type), g = !!(t.ground || r.floor); return g === ground ? n + r.count * (r.w ?? t.w) * (r.d ?? t.d) : n; }, 0), k = Math.min(1, MAX_ROOMS / total, MAX_FLOOR_M2 / area(true), (MAX_FLOOR_M2 * floors) / area(false));
  if (k < 1) { rooms = rooms.map((r) => ({ ...r, count: Math.max(1, Math.floor(r.count * k)) })); const kept = rooms.reduce((n, r) => n + r.count, 0); if (kept < total) notes.push(`${total} rooms were described; the draft holds ${kept}, in about the same proportions.`); }
  return { floors, rooms, notes };
}

// Reads counts, floors, people and sizes from the sentence. null when it names no room beyond the building itself, so the caller uses a template.
export function parseProgram(text) {
  const b = ` ${plainBrief(text)} `, fm = new RegExp(`\\b${N}[- ]?(?:floors?|storeys?|stor(?:y|ies)|levels?)\\b`).exec(b), floors = fm ? num(fm[1]) : 1, seen = [], rooms = [], uncounted = [];
  for (const t of ROOM_TYPES) {
    const re = new RegExp(`\\b(?:${N}\\s+(?:(?!floors?\\b|storeys?\\b|stor(?:y|ies)\\b|levels?\\b|with\\b|and\\b|of\\b|hundreds?\\b|thousands?\\b|million\\b|dozens?\\b)(?:\\d+-)?[a-z][a-z-]*\\s+){0,2}?)?(${t.re})\\b(?!\\s*(?:building|block|tower|complex|park)\\b)`, 'g');
    for (let m; (m = re.exec(b)); ) {
      const at = m.index + m[0].length - m[2].length, end = m.index + m[0].length; if (seen.some(([s, e]) => at < e && end > s)) continue;
      const tail = b.slice(end).split(/[,;.](?!\d)|\band\b|\bplus\b|\bwith\b(?! (?:about |up to |around )?\d)/)[0], sizeM = /(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet)?\s*(?:x|by)\s*(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet)\b/.exec(tail);
      const areaIn = new RegExp('(\\d[\\d,]*)\\s*(?:sq(?:uare)?\\.?\\s*(ft|feet|m|metres?|meters?)|(m2|m²|sqft|sqm))').exec(b.slice(Math.max(0, at - 30), at).split(/[,;](?!\d)|\band\b/).pop() + tail);
      const article = /^(?:a|an)$/.test(m[1] ?? ''), plural = /s$|ies$/.test(m[2]) && !/s$/.test(t.one), counted = m[1] != null && !article && !(areaIn && b.slice(m.index).startsWith(areaIn[1])); if (!counted && plural) { seen.push([at, end]); uncounted.push(t.many); continue; } // "with offices": how many is not said, so ask instead of guessing
      if (!counted && !/\b(with|and|plus|has|have|includ\w+)\s+(?:[a-z-]+\s+){0,2}$|[,:]\s*(?:[a-z-]+\s+){0,2}$/.test(b.slice(0, at)) && !(sizeM || areaIn)) continue; // "a warehouse in Tampa" names the building, not a room
      let count = counted ? num(m[1]) : 1; const each = /\b(?:per|on each|on every|each|every) (?:floor|storey|story|level)\b/.test(tail), on = new RegExp(`\\b(?:on|in) (?:the )?(${Object.keys(ORD).join('|')}) (?:floor|storey|story|level)\\b|\\bon (?:floor|level) (\\d+)\\b`).exec(tail), ppl = /\b(?:for|seating|seats|holding|of|with) (?:about |up to |around )?(\d[\d,]*)\b(?=\s*(?:$|people|persons|users|clients|staff|students|guests|patients|seats|desks|visitors|devices))/.exec(tail);
      const r = { type: t.id, count: each ? count * floors : count, said: counted };
      if (sizeM) { const k = /^f/.test(sizeM[4]) ? 0.3048 : 1; r.w = +(sizeM[1] * k).toFixed(1); r.d = +(sizeM[3] * k).toFixed(1); }
      else if (areaIn) { const a = num(areaIn[1]) * (/^f|sqft/.test(areaIn[2] ?? areaIn[3]) ? 0.0929 : 1), ratio = t.w / t.d; r.w = +Math.sqrt(a * ratio).toFixed(1); r.d = +(a / Math.sqrt(a * ratio)).toFixed(1); }
      if (ppl) r.clients = num(ppl[1]); if (on) r.floor = on[2] ? +on[2] : Math.min(ORD[on[1]], floors);
      seen.push([at, end]); rooms.push(r);
    }
  }
  const p = rooms.length ? normaliseProgram({ floors, rooms }) : null;
  if (p) for (const m of new Set(uncounted)) if (!p.rooms.some((r) => typeOf(r.type).many === m)) p.notes.push(`No number was given for ${m}, so none are drawn.`);
  return p;
}

// A language model's room list, kept only as far as the sentence supports it: a count, size or head count whose number is not in the text is dropped.
export function groundProgram(p, text) {
  const b = plainBrief(text), said = new Set([...b.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => num(m[0]))); for (const w of b.match(/[a-z]+/g) ?? []) if (NUM[w] && !/^an?$/.test(w)) said.add(NUM[w]);
  const floors = said.has(Math.round(+p?.floors)) ? Math.round(+p.floors) : 1, metric = !/\b(?:ft|feet|foot|sq ?ft)\b/.test(b);
  const rooms = (Array.isArray(p?.rooms) ? p.rooms : []).filter((r) => { const n = Math.round(+r?.count), t = typeOf(r?.type); return t && (said.has(n) || said.has(n / floors) || (n === 1 && new RegExp(`\\b(?:${t.re})\\b`).test(b))); })
    .map(({ type, count, w, d, clients, floor }) => ({ type, count, ...(metric && said.has(+w) && said.has(+d) ? { w, d } : {}), ...(said.has(+clients) ? { clients } : {}), ...(floor ? { floor } : {}) }));
  return rooms.length ? normaliseProgram({ floors, rooms }) : null;
}

// Which floor each room is on: named floors first, big shared rooms on the ground, the rest spread evenly by area.
function byFloor(p) {
  const out = Array.from({ length: p.floors }, () => []), area = out.map(() => 0), put = (f, r) => { out[f].push(r); area[f] += r.w * r.d; };
  const each = (r, fn) => { const t = typeOf(r.type); for (let i = 0; i < r.count; i++) fn({ t, w: r.w ?? t.w, d: r.d ?? t.d, clients: r.clients ?? t.clients }, i); };
  p = { ...p, rooms: p.rooms.filter((r) => !typeOf(r.type).outside) };
  for (const r of p.rooms) if (r.floor) each(r, (q) => put(r.floor - 1, q));
  for (const r of p.rooms) if (!r.floor && typeOf(r.type).ground) each(r, (q) => put(0, q));
  for (const r of p.rooms) if (!r.floor && !typeOf(r.type).ground) { // the same type stays together: whole groups per floor, extra ones to the emptiest floors
    const base = Math.floor(r.count / p.floors), extra = area.map((a, f) => [a, f]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, r.count % p.floors).map((x) => x[1]);
    for (let f = 0; f < p.floors; f++) each({ ...r, count: base + (extra.includes(f) ? 1 : 0) }, (q) => put(f, q));
  }
  return out;
}

// Rooms on one floor in rows either side of corridors, all touching one, none overlapping.
function floorRooms(list, f, label) {
  const by = [...list].sort((a, b) => a.d - b.d || a.t.id.localeCompare(b.t.id)), area = list.reduce((n, r) => n + r.w * r.d, 0), widest = Math.max(...list.map((r) => r.w)), deep = Math.max(...list.map((r) => r.d));
  const W = Math.max(widest, clamp(Math.sqrt(area * 2.2), 16, ROW_MAX)), rows = []; let row = null;
  if (list.length === 1) return [{ ...at(list[0], 0, 0), floor: f, name: label(list[0], f) }];
  const total = list.reduce((n, r) => n + r.w, 0), even = Math.max(widest, total / Math.max(2, 2 * Math.ceil(total / W / 2))); // an even number of rows, about the same length
  for (const r of by) { if (!row || (row.w + r.w / 2 > even && rows.length < 60)) { row = { rooms: [], w: 0, d: 0 }; rows.push(row); } row.rooms.push(r); row.w += r.w; row.d = Math.max(row.d, r.d); }
  const out = []; let z = 0, k = 0;
  for (let i = 0; i < rows.length; i += 2) {
    const a = rows[i], c = rows[i + 1], zc = z + a.d, len = Math.max(a.w, c?.w ?? 0); k++;
    let x = 0; for (const r of a.rooms) { out.push({ ...at(r, x, zc - r.d), floor: f, name: label(r, f) }); x += r.w; }
    out.push({ floor: f, name: `Corridor ${f}${rows.length > 2 ? String.fromCharCode(64 + k) : ''}`, archetype: 'corridor', x: 0, z: cm(zc), w: cm(len), d: CORRIDOR_M });
    x = 0; for (const r of c?.rooms ?? []) { out.push({ ...at(r, x, zc + CORRIDOR_M), floor: f, name: label(r, f) }); x += r.w; }
    z = zc + CORRIDOR_M + (c?.d ?? 0);
  }
  return out;
}
const cm = (v) => Math.round(v * 100) / 100;
const at = (r, x, z) => ({ archetype: r.t.arch, x: cm(x), z: cm(z), w: r.w, d: r.d, ...(r.clients != null ? { clients: r.clients } : {}) });

// The switches need a room: every floor with more than one room gets a small IT room, unless a server room was described there.
const IT_ROOM = { id: 'it', one: 'IT room', arch: 'mechanical', w: 3, d: 4 };
function racksAt(rooms) { const r = rooms.find((q) => /^IT room/.test(q.name)) ?? rooms.find((q) => q.archetype === 'server_hall'); return r ? [cm(r.x + r.w / 2), cm(r.z + r.d / 2), r.floor] : [cm(rooms[0].x + 1), cm(rooms[0].z + 1), rooms[0].floor]; }
// A corner further from the racks than a cable may run gets a wall cabinet of its own (a run is limited to 90 m with its slack and drops).
const REACH_M = 70;
export function farCabinet(rooms, [x, z, f]) {
  const far = rooms.flatMap((r) => [[r.x + 1, r.z + 1], [r.x + r.w - 1, r.z + 1], [r.x + 1, r.z + r.d - 1], [r.x + r.w - 1, r.z + r.d - 1]]).map((c) => [Math.abs(c[0] - x) + Math.abs(c[1] - z), c]).sort((a, b) => b[0] - a[0])[0];
  return far[0] > REACH_M ? [[cm(far[1][0]), cm(far[1][1]), f]] : [];
}
// The way in: the end of the first ground-floor corridor, or the front wall of a building with one room.
function entrance(rooms) {
  const g = rooms.filter((r) => r.floor === 1), c = g.find((r) => r.archetype === 'corridor'), r = c ?? g[0];
  return [{ at: c ? [r.x, r.z + r.d / 2] : [r.x + r.w / 2, r.z + r.d], w: 1.8 }];
}
// Parking and the like stand in front of the building, side by side, clear of every storey.
function outsideAreas(p, rooms, label) {
  const z = cm(Math.max(...rooms.map((r) => r.z + r.d)) + 6), out = []; let x = 0;
  for (const r of p.rooms) { const t = typeOf(r.type); if (!t.outside) continue; for (let i = 0; i < r.count; i++) { const q = { t, w: r.w ?? t.w, d: r.d ?? t.d, clients: r.clients ?? t.clients }; out.push({ ...at(q, x, z), floor: 1, name: label(q, 1) }); x += q.w + 4; } }
  return out;
}

// The plan buildModel() takes. The same program always gives the same plan.
export function programPlan(program) {
  const p = normaliseProgram(program); if (!p) throw new Error('No rooms were described.');
  const count = new Map(); for (const r of p.rooms) count.set(r.type, (count.get(r.type) ?? 0) + r.count); const used = new Map();
  const label = (r, f) => { if (r.t === IT_ROOM) return `${IT_ROOM.one} ${f}`; if (count.get(r.t.id) === 1) return r.t.one; const k = `${r.t.id}|${f}`, n = (used.get(k) ?? 0) + 1; used.set(k, n); return `${r.t.one} ${f}${String(n).padStart(2, '0')}`; };
  const floors = byFloor(p).filter((l) => l.length).map((l) => (l.length < 2 || l.some((r) => r.t.id === 'server') ? l : [...l, { t: IT_ROOM, w: IT_ROOM.w, d: IT_ROOM.d }])), tall = p.rooms.some((r) => typeOf(r.type).tall), rooms = floors.flatMap((l, i) => floorRooms(l, i + 1, label));
  if (!rooms.length) throw new Error('Describe at least one room inside the building.');
  const doors = entrance(rooms), closets = floors.flatMap((_, i) => { const on = rooms.filter((r) => r.floor === i + 1), main = racksAt(on); return [main, ...farCabinet(on, main)]; }), outside = outsideAreas(p, rooms, label);
  const small = rooms.length <= 60 && rooms.reduce((n, r) => n + r.w * r.d, 0) <= 2500; // adding APs until every room is covered takes 20 s or more on a large site; there the coverage check and its fix do it after the project opens
  return { scenario: 'described', floors: floors.length, floorHeight: tall ? 6 : 4, autoPlace: true, refine: small, campus: { id: 1, name: 'Project site' }, building: { name: 'Main building', pos: [0, 0] }, dress: true, doors, it: closets[0].slice(0, 2), closets, rooms: [...rooms, ...outside] };
}


// One line per room type for the draft: "24 classrooms, 8 x 8 m each (assumed)".
export const describeRoom = (r) => { const t = typeOf(r.type); return `${r.w ? `${r.w} x ${r.d} m, from your description` : `${t.w} x ${t.d} m each, assumed`}${r.clients != null ? `, ${r.clients} people` : ''}${r.floor ? `, floor ${r.floor}` : ''}`; };
