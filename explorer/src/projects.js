// Projects: the entry surface in front of the design workspace.
// A project owns one design model. Creating one from a scenario lays out rooms, a closet per floor,
// the core network and addressing, then asks the engine's auto-placement for the APs, cabling and
// reuse groups. Pure and DOM-free: the UI and the tests both call these functions.
import { planBuilding } from './plan3d.js';
import { programPlan } from './program.js';
import { propose, applyProposal } from './autoplace.js';
import { layoutFor } from './layouts.js';
import { dressModel } from './building.js';
import { PRESETS as ANTENNAS } from '../../engine/src/antenna.mjs';
import { placeAps } from '../../engine/src/placement.mjs';

export const SCHEMA = 'openplan-wlan/projects';
export const VERSION = 1;
export const STORE_KEY = 'openplan.projects.v1';
export const OPEN_KEY = 'openplan.open';

// Scenario templates. Every figure below is a planning assumption, not a vendor value.
// Synthetic layouts, except where marked real: none of them is a recommendation.
export const SCENARIOS = [
  { id: 'school', name: 'K-12 school', blurb: 'Classrooms either side of a corridor, one library on the first floor, one closet per floor.', floors: 3 },
  { id: 'office', name: 'Office', blurb: 'Perimeter offices around a central corridor, one closet per floor.', floors: 2 },
  { id: 'warehouse', name: 'Warehouse', blurb: 'One high bay by floor area, with a small office block along one wall.', floors: 1, refine: true }, // refine: the storage hall has no clients, so capacity placement alone leaves it uncovered
  { id: 'school-grounds', name: 'School athletics campus', blurb: 'Synthetic school with a gym, cafeteria and library, a courtyard, practice field, basketball court and parking.', floors: 1, maxFloors: 2 },
  { id: 'distribution-yard', name: 'Distribution yard', blurb: 'Synthetic distribution centre: racking hall, cold store, docks and offices, with a truck yard, vehicle gate and staff parking.', floors: 1 },
  { id: 'clinic-campus', name: 'Community clinic campus', blurb: 'Synthetic clinic: exam rooms, a shielded X-ray room, waiting room and pharmacy, with a patient drop-off, parking and a garden.', floors: 1 },
  { id: 'hospital-campus', name: 'Hospital campus', blurb: 'Synthetic campus: a five-storey ward tower with emergency, imaging and an outpatient clinic on glazed links, a central plant, gardens and visitor parking.', floors: 5, maxFloors: 5 },
  // Famous buildings (landmarks.js, and the ballpark in layouts.js): the rooms follow published plans, everything about the network is invented. fixed: the floor count is the building's own.
  { id: 'white-house', name: 'The White House', blurb: 'The ground floor and State Floor, set out from published room sizes: approximate, not a survey. Private floors and offices are not modelled. The Wi-Fi is invented.', floors: 2, maxFloors: 2, fixed: true, real: true },
  { id: 'independence-hall', name: 'Independence Hall', blurb: 'Philadelphia, both floors and the stair tower, from the Historic American Buildings Survey. Thick brick walls are the hard part. The Wi-Fi is invented.', floors: 2, maxFloors: 2, fixed: true, real: true },
  { id: 'iolani-palace', name: 'ʻIolani Palace', blurb: 'Honolulu: basement, state rooms, upper floor and verandas, from the 1966 Historic American Buildings Survey sheets. The Wi-Fi is invented.', floors: 3, maxFloors: 3, fixed: true, real: true },
  { id: 'ballpark', name: 'Historic ballpark', blurb: 'Rickwood Field in Birmingham, Alabama, opened 1910, traced from public-domain survey drawings of 1993. Sloped stands, aimed antennas under the roof, a full house with a quarter of the seats online (assumed). The Wi-Fi is invented.', floors: 1, maxFloors: 1, fixed: true, real: true },
  // Verticals. Room layouts are synthetic and every client count and density is a labelled assumption (engine/src/placement.mjs DEFAULTS), not a measured figure.
  { id: 'stadium', name: 'Stadium', blurb: 'Eight sloped stands round a football pitch, with aimed antennas above the back rows, a concourse ring, suites and concessions. Predicted for a full house, a quarter of the seats online (assumed).', floors: 1, maxFloors: 1 },
  { id: 'big-stadium', name: 'Big stadium', blurb: 'An invented bowl of about 60,000 seats in two tiers round a football pitch, with aimed antennas behind each tier. Predicted for a full house, a quarter of the seats online (assumed).', floors: 1, maxFloors: 1, fixed: true },
  { id: 'high-rise', name: 'High-rise office tower', blurb: 'Identical open-plan floors around a central core (no AP in the core), a closet pair per floor.', floors: 20, maxFloors: 40 },
  { id: 'apartment', name: 'Apartment complex', blurb: 'Units either side of a corridor, one AP per unit and along the corridor, amenities on the ground floor.', floors: 5, maxFloors: 12 },
  { id: 'hospital', name: 'Hospital or clinic', blurb: 'Patient rooms either side of a corridor (hallway APs shared by neighbouring rooms), imaging, and an emergency waiting area. Imaging walls are counted as lead-lined at an assumed 30 dB.', floors: 4, maxFloors: 10 },
  { id: 'hotel', name: 'Hotel or resort', blurb: 'Guest-room floors off a corridor; ground floor with lobby, ballroom, restaurant and back of house.', floors: 8, maxFloors: 20 },
  { id: 'airport', name: 'Airport or transit hub', blurb: 'Check-in hall, security, a gate pier with eight gate lounges, food court and baggage.', floors: 1, maxFloors: 3 },
  { id: 'mall', name: 'Retail mall', blurb: 'Two anchor stores, in-line shops either side of a concourse, a food court.', floors: 2, maxFloors: 4 },
  { id: 'data-center', name: 'Data center', blurb: 'Two server halls (sparse Wi-Fi for staff and sensors; racks block signal, which is not modelled), NOC, loading dock.', floors: 1, maxFloors: 2, refine: true },
  { id: 'blank', name: 'Blank floor', blurb: 'One open room with no access points placed. Auto-place them in Design, or place them by hand.', floors: 1 },
];

const floorH = { school: 4, office: 4, warehouse: 6, 'school-grounds': 4, 'distribution-yard': 9, 'clinic-campus': 4, 'hospital-campus': 4, blank: 4, stadium: 8, ballpark: 4, 'big-stadium': 5, 'high-rise': 4, apartment: 3.2, hospital: 4, hotel: 3.2, airport: 8, mall: 5, 'data-center': 5, 'white-house': 5.2, 'independence-hall': 6.46, 'iolani-palace': 5.2 };

// Synthetic, vendor-neutral network data. The hardware is REF-*; the SSIDs and VLANs are examples.
const VLANS = [[10, 'Staff'], [20, 'Student'], [30, 'IoT-displays'], [33, 'IoT-printers'], [40, 'Guest'], [99, 'Mgmt']];
const SSIDS = [
  { name: 'Corp', vlan_by_group: { staff: 10, student: 20 }, auth: '802.1X', security: 'WPA3-Enterprise', bands: ['5', '6'], isolation: 'per-role' },
  { name: 'IoT', vlan: 30, auth: 'iPSK', bands: ['2.4', '5'], isolation: 'none' },
  { name: 'Guest', vlan: 40, auth: 'portal', bands: ['5'], isolation: 'ssid-wide' },
];
const RADIO = {
  classroom: { '2.4': { width: 20, tx: 2 }, '5': { width: 20, tx: 8 }, '6': { width: 40, tx: 8 } },
  large_room: { '2.4': { width: 20, tx: 0 }, '5': { width: 20, tx: 6 }, '6': { width: 40, tx: 6 } },
};
// Aimed antennas over a stand send at 13 dBm, one less than the engine assumes a phone answers with. With a 17 dBi antenna that is 30 dBm EIRP, the US limit on the channels with radar
// rules (47 CFR 15.407); a 20 dBi one fits only on channels 36 to 48 and 149 to 165, where the limit is 36. The us-power check in rules.js watches it. Other countries allow less. The 2.4 and 6 GHz figures are the classroom's.
const STAND_RADIO = { aimed: true, ...RADIO.classroom, '5': { width: 20, tx: 13 } };
const POLICY = {
  roles: ['staff', 'student', 'iot-displays', 'iot-printers', 'guest'],
  allow: [['staff', 'iot-displays', 'casting via per-room discovery gateway'], ['staff', 'iot-printers', 'print server'],
    ['student', 'iot-printers', 'print server'], ['staff', 'internet', ''], ['student', 'internet', ''], ['guest', 'internet', '']],
  radius: { servers: ['N-CORE-01', 'N-CORE-02'] },
  casting: { gateway: 'per-room', serves: ['staff'] },
};

// The floors a scenario is built with when this many are asked for.
export const scenarioFloors = (def, floors) => (def.fixed ? def.floors : Math.max(1, Math.min(def.maxFloors ?? 8, Number.isFinite(+floors) ? Math.round(+floors) : def.floors)));
export function scenarioPlan(scenario, floors = 1) {
  const def = SCENARIOS.find((s) => s.id === scenario) || SCENARIOS[0], n = scenarioFloors(def, floors);
  const h = floorH[def.id] ?? 4, L = layoutFor(def.id, n);
  // A blank floor starts with no access points: placing them is an explicit step in Design.
  return {
    scenario: def.id, floors: n, floorHeight: h, autoPlace: def.id !== 'blank', refine: !!def.refine,
    campus: { id: 1, name: L.name ? def.name : 'Project site' },
    building: { name: L.name ?? 'Main building', pos: [0, 0], ...(L.look ? { look: L.look } : {}) },
    dress: def.id !== 'blank', doors: L.doors, it: L.it, closets: L.closets, aps: L.aps, masts: L.masts, dfs: L.dfs, standTx: L.standTx, masonry: L.masonry,
    rooms: L.rooms,
  };
}

// Actual numbers for one scenario at a floor count, from the same build a new project gets (synthetic layout, engine first pass).
export function scenarioSummary(scenario, floors) {
  const plan = scenarioPlan(scenario, floors), m = buildModel(plan), ground = m.rooms.filter((r) => r.floor === 1);
  const xs = ground.flatMap((r) => [r.box[0], r.box[0] + r.box[3]]), zs = ground.flatMap((r) => [r.box[2], r.box[2] + r.box[5]]);
  return {
    scenario: plan.scenario, floors: plan.floors, rooms: m.rooms.length, roomsPerFloor: ground.length,
    aps: m.devices.filter((d) => d.type === 'ap').length, closets: m.devices.filter((d) => d.type === 'access-switch').length,
    footprint: { widthM: Math.max(...xs) - Math.min(...xs), depthM: Math.max(...zs) - Math.min(...zs) },
  };
}

const clone = (v) => structuredClone(v);

// Model skeleton plus APs, cabling and reuse groups from the engine. Deterministic for a given plan.
export function buildModel(plan) {
  const { floors, floorHeight: fh, campus, building, rooms } = plan;
  const model = {
    campuses: { N: { id: campus.id, name: campus.name, buildings: { A: { name: building.name, pos: building.pos, floor_h: fh, floors, ...(building.look ? { look: building.look } : {}) } } } },
    rooms: rooms.map((r) => ({
      campus: 'N', building: 'A', floor: r.floor, name: r.name, archetype: r.archetype,
      box: r.box ? [...r.box] : [r.x, (r.floor - 1) * fh, r.z, r.w, r.h ?? fh, r.d],
      ...Object.fromEntries(['fixture', 'open', 'shield', 'hall', 'door', 'porch'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])),
      ...(r.seating ? { seating: clone(r.seating) } : {}),
      ...(r.polygon ? { polygon: clone(r.polygon) } : {}),
      ...(r.diamond ? { diamond: clone(r.diamond) } : {}),
      ...(r.rectangular !== undefined ? { rectangular: r.rectangular } : {}),
      ...(r.clients !== undefined ? { clients: r.clients } : {}),
      ...(r.areaM2 !== undefined ? { areaM2: r.areaM2 } : {}),
    })),
    ...(plan.walls?.length ? { walls: plan.walls.map((w) => ({ ...clone(w), campus: w.campus ?? 'N', building: w.building ?? 'A', floor: w.floor ?? 1 })) } : {}),
    ...(plan.dfs ? { dfs: true } : {}),
    devices: [], links: [],
    vlans: VLANS.map(([id, name]) => ({ id, name })),
    ssids: clone(SSIDS), subnets: [], radio: clone(rooms.some((r) => r.seating) ? { ...RADIO, stand: { ...STAND_RADIO, '5': { ...STAND_RADIO['5'], tx: plan.standTx ?? STAND_RADIO['5'].tx } } } : RADIO), policy: clone(POLICY),
  };
  if (plan.source) model.import = { source: clone(plan.source), notes: [...(plan.importNotes ?? [])] };
  if (plan.dress) dressModel(model, plan.doors, { masonry: plan.masonry }); // walls, doors and room contents, for generated sites only
  const add = (d) => { model.devices.push(d); return d; };
  const link = (a, b, kind) => model.links.push({ a: a.id, b: b.id, kind });

  // Address plan: one subnet per VLAN for the building. 10.1.<vlan index>.0/24.
  model.subnets = VLANS.map(([v], i) => ({ campus: 'N', building: 'A', vlan: v, cidr: `10.1.${i}.0/24` }));
  const mgmt = model.subnets.find((s) => s.vlan === 99);
  let host = 10, serial = 0;
  const ip = () => `${mgmt.cidr.split('.').slice(0, 3).join('.')}.${host++}`;
  const sn = () => `SN-MOCK-${String(++serial).padStart(4, '0')}`;

  const main = plan.it, at = (y, dx, dz, other) => (main ? [main[0] + dx, y, main[1] + dz] : other); // the main IT room, where the layout has one
  const isp = add({ id: 'N-ISP-A', type: 'isp', model: 'circuit', campus: 'N', pos: [-20, 0, -14] });
  const fw = add({ id: 'N-FW-01', type: 'firewall', model: 'REF-FW', campus: 'N', building: 'A', floor: 1, pos: at(0.6, 0, -0.8, [-8, 1, -5]), vpn_role: 'hub' });
  const core = add({ id: 'N-CORE-01', type: 'core-switch', model: 'REF-CORE-48', campus: 'N', building: 'A', floor: 1, pos: at(1.2, 0, 0, [-8, 2.2, -1]), ports: 48 });
  const core2 = add({ id: 'N-CORE-02', type: 'core-switch', model: 'REF-CORE-48', campus: 'N', building: 'A', floor: 1, pos: at(1.8, 0, 0, [-8, 2.2, 1]), ports: 48 });

  // Closets: one per floor mounted on the wall beside the plan, or more where the floor needs them. A pre-pass counts the APs each floor will get
  // (18 usable ports per closet after the six spare ports, plus headroom for refinement) and spreads the closets over the floor's footprint so no run nears 90 m.
  const pre = placeAps(model.rooms, { floorHeightM: fh }), all = [...pre.aps, ...(plan.aps ?? []).map((a) => ({ floor: a.floor ?? 1, x: a.x, y: a.z }))];
  const perFloor = {}; for (const a of all) perFloor[a.floor] = (perFloor[a.floor] ?? 0) + 1;
  const switches = [];
  for (let f = 1; f <= floors; f++) {
    const mine = model.rooms.filter((r) => r.floor === f), y = (f - 1) * fh + 2.2;
    const x0 = Math.min(...mine.map((r) => r.box[0])), z0 = Math.min(...mine.map((r) => r.box[2])), W = Math.max(...mine.map((r) => r.box[0] + r.box[3])) - x0, D = Math.max(...mine.map((r) => r.box[2] + r.box[5])) - z0;
    // ports decide the count; so does distance: a single wall closet beside the plan is only used when the far corner stays inside the run limit (about 78 m of the 90 m rule)
    const far = (x0 + W + 4) + (z0 + D + 3) + 4, k = Math.max(1, Math.ceil(((perFloor[f] ?? 0) * (plan.refine ? 1.4 : 1.15)) / 18), far > 78 ? 2 : 1);
    const rows = Math.max(1, Math.round(Math.sqrt((k * D) / (W || 1)))), cols = Math.ceil(k / rows);
    // A layout with IT rooms puts its switches there: enough in each for the APs nearest to it. A closet is [x, z, floor], floor 1 when left out.
    const own = (plan.closets ?? []).filter((c) => (c[2] ?? 1) === f), rooms = own.length ? own : k === 1 && main ? [main] : null, near = (a) => rooms.reduce((b, c, i) => (Math.abs(c[0] - a.x) + Math.abs(c[1] - a.y) < Math.abs(rooms[b][0] - a.x) + Math.abs(rooms[b][1] - a.y) ? i : b), 0);
    const racks = rooms?.flatMap((c, i) => Array.from({ length: Math.max(1, Math.ceil((all.filter((a) => a.floor === f && near(a) === i).length * 1.15) / 18)) }, (_, j) => [c[0] + 0.9, y - 0.45 * j, c[1]]));
    for (let i = 0; i < (racks?.length ?? k); i++) {
      const c = i % cols, r = Math.floor(i / cols), pos = racks ? racks[i] : k === 1 ? [-4, y, -3] : [x0 + ((c + 0.5) * W) / cols, y, z0 + ((r + 0.5) * D) / rows];
      switches.push(add({ id: `N-A${f}-SW-${String(i + 1).padStart(2, '0')}`, type: 'access-switch', model: 'REF-ACCESS-24', campus: 'N', building: 'A', floor: f, pos, watts_budget: 720, ports: 24, extra_poe_ports: 0, uplinks: 2 }));
    }
  }

  link(isp, fw, 'wan'); link(fw, core, 'fiber'); link(fw, core2, 'fiber');
  for (const sw of switches) { link(sw, core, 'fiber'); link(sw, core2, 'fiber'); }

  // Infrastructure addressing and zero-touch records (APs get theirs from applyProposal below)
  for (const d of [fw, core, core2, ...switches]) {
    d.mgmt_ip = ip(); d.serial = sn(); d.state = 'draft';
  }
  const vlansForFw = model.subnets.map((s) => ({ vlan: s.vlan, cidr: s.cidr }));
  fw.ztp = { kind: 'firewall', label: fw.id, model: fw.model, serial: fw.serial, mgmt_ip: fw.mgmt_ip, vlan_gateways: vlansForFw, ha: 'single', autovpn: 'hub' };
  core.ztp = { kind: 'core-switch', label: core.id, model: core.model, serial: core.serial, mgmt_ip: core.mgmt_ip };
  core2.ztp = { kind: 'core-switch', label: core2.id, model: core2.model, serial: core2.serial, mgmt_ip: core2.mgmt_ip };
  for (const sw of switches) {
    sw.ztp = {
      kind: 'switch', label: sw.id, model: sw.model, serial: sw.serial, mgmt_ip: sw.mgmt_ip,
      ports: [], uplinks: [1, 2].map((i) => ({ port: `SFP28-${i}`, mode: 'trunk', allowed_vlans: 'all' })),
    };
  }

  if (plan.autoPlace === false) return model;
  const proposal = propose(model, { ...(plan.refine ? { refine: true } : {}), ...(plan.aps ? { extra: plan.aps } : {}) }); // refine adds APs where the coverage grid falls short of the requirement
  const built = applyProposal(model, proposal); if (plan.masts) for (const d of built.devices) if (d.type === 'ap' && d.outdoor && !d.antenna) d.antenna = { ...ANTENNAS['omni-mast'] };
  return built;
}

export function emptyStore() { return { schema: SCHEMA, version: VERSION, projects: [] }; }

// What browser storage holds, told apart: nothing yet, a good store, or a damaged one. `store` always has the projects that can be read.
const arrays = (m, ks) => ks.every((k) => Array.isArray(m[k]));
const usableModel = (m) => !!m && typeof m === 'object' && !!m.campuses && arrays(m, ['rooms', 'devices', 'links', 'ssids']);
export const usableProject = (p) => !!p && typeof p === 'object' && typeof p.id === 'string' && !!p.id && typeof p.name === 'string'
  && typeof p.scenario === 'string' && !!p.scenario && (p.model == null ? !!p.demo : usableModel(p.model))
  && (p.baseline == null || usableModel(p.baseline));
export function inspectStore(storage) {
  let raw = null, s = null;
  try { raw = storage?.getItem(STORE_KEY) ?? null; } catch { /* storage denied: nothing stored as far as this page can tell */ }
  if (!raw) return { state: 'empty', store: emptyStore(), raw };
  const damaged = (reason, store = emptyStore()) => ({ state: 'damaged', store, raw, reason });
  try { s = JSON.parse(raw); } catch { return damaged('the saved data is cut short or not valid'); }
  if (s?.schema !== SCHEMA || !Array.isArray(s.projects)) return damaged('the saved data is not a project list');
  const good = s.projects.filter(usableProject), bad = s.projects.length - good.length, store = { ...s, projects: good };
  if (s.version > VERSION) return damaged('the saved data is from a newer version of OpenplanRF', { ...store, version: VERSION });
  return bad ? damaged(`${bad} ${bad === 1 ? 'project' : 'projects'} could not be read`, store) : { state: 'ok', store: s, raw };
}
export function readStore(storage) { return inspectStore(storage).store; }

// Damaged data is copied aside byte for byte before anything replaces it. `key` is null when there was no room for the copy.
export const DAMAGED_PREFIX = 'openplan.projects.damaged.';
export function damagedCopies(storage) {
  const out = [];
  try { for (let i = 0; i < storage.length; i++) { const key = storage.key(i); if (key?.startsWith(DAMAGED_PREFIX)) out.push({ key, raw: storage.getItem(key) }); } } catch { /* storage denied */ }
  return out;
}
export function preserveDamaged(storage, now = Date.now()) {
  const { state, raw, reason } = inspectStore(storage);
  if (state !== 'damaged') return null;
  const had = damagedCopies(storage).find((c) => c.raw === raw);
  if (had) return { key: had.key, raw, reason };
  const key = DAMAGED_PREFIX + now.toString(36);
  try { storage.setItem(key, raw); if (storage.getItem(key) === raw) return { key, raw, reason }; } catch { /* no room */ }
  return { key: null, raw, reason };
}
export function writeStore(storage, store) {
  if (preserveDamaged(storage)?.key === null) throw new Error('The saved projects are damaged and there is no room to keep a copy, so they were not replaced.');
  storage.setItem(STORE_KEY, JSON.stringify(store)); return store;
}
// A change to the project list starts from what is stored now, not from what this page read earlier: another tab may have written since.
export function updateStore(storage, change) { const store = readStore(storage); change(store); return writeStore(storage, store); }
// The open project. `tab` is session storage: each tab remembers its own ('' for the project list), so a reload does not switch to what another tab opened.
// `storage` holds the last one opened anywhere, which is what a new tab starts with.
export function getOpenId(storage, tab = null) {
  try { const mine = tab?.getItem(OPEN_KEY); if (mine != null) return mine || null; } catch { /* session storage denied */ }
  try { return storage.getItem(OPEN_KEY) || null; } catch { return null; }
}
const pinOpenId = (tab, id) => { try { tab?.setItem(OPEN_KEY, id ?? ''); } catch { try { tab.removeItem(OPEN_KEY); } catch { /* session storage denied */ } } };
export function setOpenId(storage, id, tab = null) { if (id) storage.setItem(OPEN_KEY, id); else storage.removeItem(OPEN_KEY); pinOpenId(tab, id); }

// Storage for the project list screen: a value the browser refuses is kept in memory, so the screen still works. A refused project list counts only while the
// stored one is unchanged: once another tab has saved, the old list would wipe out that work. `held` keeps every list write off a damaged store that could not be copied.
export function keepRefused(storage, { held = false } = {}) {
  const mem = new Map(), stored = (k) => { try { return storage.getItem(k); } catch { return null; } }; let was = null; // was: the stored list at the time a newer one was refused
  const pending = (k) => { if (k === STORE_KEY && mem.has(k) && stored(k) !== was) mem.delete(k); return mem.has(k); };
  return {
    pending, get length() { return storage.length; }, key: (i) => storage.key(i),
    getItem: (k) => (pending(k) ? mem.get(k) : stored(k)),
    setItem: (k, v) => {
      if (!(held && k === STORE_KEY)) try { storage.setItem(k, v); mem.delete(k); return; } catch { /* kept in memory below */ }
      if (k === STORE_KEY) was = stored(k); mem.set(k, String(v));
    },
    removeItem: (k) => { mem.delete(k); try { storage.removeItem(k); } catch { /* storage denied */ } },
  };
}

// What the project list says when the workspace could not start. The list itself needs no 3D and no design.
export function openFailure(error, project = null) {
  if (/webgl/i.test(error?.message ?? '')) return 'Designs cannot be opened in this browser, because it has no 3D graphics (WebGL is off or not available). Turn WebGL on or use another browser. Your projects are listed here, and you can back them up.';
  return project ? `“${project.name}” could not be opened. Nothing was changed or deleted. Save it to a file from its card before you try anything else. Your other projects can still be opened.` : 'The design workspace could not start. Your projects are listed here, and you can back them up. Reload the page to try again.';
}

// What the workspace starts with, as globals app.js reads: the open project, its model, and what Reset returns to (its generated baseline, or the
// bundled demo). With no project open that is the build's demo campus, with the projects screen on top of it.
export function bootProject(storage, baseModel, tab = null) {
  const id = getOpenId(storage, tab), p = id ? readStore(storage).projects.find((x) => x.id === id) : null; pinOpenId(tab, p?.id);
  return { __PROJECT__: p ? { id: p.id, name: p.name, demo: !!p.demo, rev: p.modelRev ?? null } : null, __MODEL__: p?.model ?? baseModel, __RESET_MODEL__: p ? p.baseline ?? (p.demo ? baseModel : null) : null };
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
export function newId(name = 'project', now = Date.now()) { return `p-${slug(name)}-${now.toString(36)}`; }

export function createProject({ name, scenario, floors, now = Date.now(), id } = {}, base = null) {
  const def = SCENARIOS.find((s) => s.id === scenario) || SCENARIOS[0];
  const clean = String(name ?? '').trim() || def.name;
  const plan = scenarioPlan(def.id, floors ?? def.floors);
  const model = buildModel(plan);
  return {
    id: id ?? newId(clean, now), name: clean, scenario: def.id, floors: plan.floors,
    createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), model, baseline: clone(model),
  };
}

// From a described room list (program.js). Same shape as any other project; the program is kept so the layout can be explained later.
export function createDescribedProject({ name, program, now = Date.now(), id } = {}) {
  const plan = programPlan(program), model = buildModel(plan), clean = String(name ?? '').trim() || 'Described site';
  return {
    id: id ?? newId(clean, now), name: clean, scenario: 'described', floors: plan.floors,
    createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), model, baseline: clone(model),
  };
}

// design.rooms[].type says what each room is for (see plan3d.js); without it a room keeps the archetype it came with. floors repeats the one plan.
export function createImportedProject({ name, design, floors = 1, now = Date.now(), id } = {}) {
  if (design?.schema !== 'openplan-wlan/designer-rooms' || !Array.isArray(design.rooms) || !design.rooms.length) {
    throw new Error('Detect at least one room before creating the project.');
  }
  const clean = String(name ?? '').trim() || 'Imported floor plan';
  const base = scenarioPlan('blank', 1), made = planBuilding(design, { floors });
  const plan = {
    ...base, autoPlace: true,
    floors: made.floors,
    floorHeight: design.floorHeightM ?? base.floorHeight,
    rooms: made.rooms, walls: made.walls, doors: made.doors, it: made.it, closets: made.closets,
    source: design.source ?? { name: null },
    importNotes: [...(design.notes ?? []), ...made.notes],
  };
  const model = buildModel(plan);
  if (made.doors.length) model.doors = made.doors.map((d) => ({ ...d, campus: 'N', building: 'A' }));
  return {
    id: id ?? newId(clean, now), name: clean, scenario: 'import', floors: made.floors,
    createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), model, baseline: clone(model),
  };
}

// The bundled demo stays a project without a stored model: it is resolved from the build at load time.
// First visit (nothing stored yet): open the bundled demo at once, so the first thing seen is a design, not a grid with one card.
// Someone who pressed "All projects" has stored projects by then and gets the grid they asked for.

export function demoProject(baseModel, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  return { id: 'demo', name: 'Demo campus', scenario: 'demo', floors: 2, demo: true, createdAt: nowIso, updatedAt: nowIso, model: null };
}

// ---------- bundled samples ----------
// Raise SAMPLE_VERSION when the sample layouts change, so browsers that hold an older copy get the new one.
export const SAMPLE_VERSION = 3;
export const SAMPLES = [
  ['example-school-grounds', 'School athletics campus', 'school-grounds'],
  ['example-distribution-yard', 'Distribution yard', 'distribution-yard'],
  ['example-clinic-campus', 'Community clinic campus', 'clinic-campus'],
];
// Work kept beside a project under its own key: bill of materials edits, calibration readings, an outdoor survey.
const SIDE_KEYS = ['bomEdits', 'calibration', 'outdoorSurvey', 'rfSettings'];
const hasSideData = (get, id) => SIDE_KEYS.some((k) => { const v = get(`openplan.${k}.${id}`); return v && !['null', '{}', '[]', '""'].includes(v); });

// Adds the samples on a first visit and brings older copies up to date. Nobody's work is replaced:
//   untouched copy  swapped for the new version in place, keeping its name and creation date
//   edited copy     left exactly as it is, and the new version is added beside it as "<name> (new version)"
//   deleted copy    stays deleted
//   the open one    left until the next visit to the project list, so a design never changes under someone
// The demo campus stores no model until it is edited, so an untouched one is already current. Returns true when the store changed.
export function updateSamples(store, { baseModel = null, get = () => null, openId = null, now = Date.now(), firstRun = false } = {}) {
  const had = store.examplesSeeded ? 1 : 0, seen = { ...store.sampleVersions }, find = (id) => store.projects.find((p) => p.id === id), before = JSON.stringify(seen);
  for (const [id, name, scenario] of SAMPLES) {
    const version = seen[id] ?? had, old = find(id); if (version >= SAMPLE_VERSION || (old && id === openId)) continue;
    const fresh = (over) => Object.assign(createProject({ id, name, scenario, floors: 1, now }, baseModel), { example: true }, over), nextId = `${id}-v${SAMPLE_VERSION}`;
    if (!old) { if (version === 0) upsertProject(store, fresh()); } else if (old.baseline && JSON.stringify(old.model) === JSON.stringify(old.baseline) && !hasSideData(get, id)) upsertProject(store, fresh({ name: old.name, createdAt: old.createdAt }));
    else if (!find(nextId)) upsertProject(store, fresh({ id: nextId, name: `${name} (new version)` }));
    seen[id] = SAMPLE_VERSION;
  }
  if ((seen.demo ?? (firstRun ? SAMPLE_VERSION : 1)) < SAMPLE_VERSION && openId !== 'demo') {
    const nextId = `demo-v${SAMPLE_VERSION}`; if (find('demo')?.model && !find(nextId)) upsertProject(store, { ...demoProject(baseModel, now), id: nextId, name: 'Demo campus (new version)' });
    seen.demo = SAMPLE_VERSION;
  } else if (firstRun) seen.demo = SAMPLE_VERSION;
  const changed = !store.examplesSeeded || JSON.stringify(seen) !== before;
  store.examplesSeeded = true; store.sampleVersions = seen; return changed;
}

// A link from another page can open one of the bundled sites: #open=clinic-campus&step=chk (a template id from SCENARIOS, or demo; step is a pane, or 3d).
// The visitor's own copy opens when there is one, edits included; nothing that is saved is replaced. Returns true when a project was opened.
export const LINK_STEPS = ['flr', 'des', 'cov', 'chk', 'bom', '3d'];
export function openFromLink(storage, baseModel, hash, tab = null, now = Date.now()) {
  const q = new URLSearchParams(String(hash ?? '').replace(/^#/, '')), scenario = q.get('open'), def = scenario !== 'blank' && SCENARIOS.find((s) => s.id === scenario), id = scenario === 'demo' ? 'demo' : `example-${scenario}`;
  if (!def && scenario !== 'demo') return false;
  if (preserveDamaged(storage, now)) return false; // the project list explains what happened to the saved projects first
  const store = readStore(storage), firstRun = !store.projects.length;
  if (firstRun || (scenario === 'demo' && !store.projects.some((p) => p.id === id))) upsertProject(store, demoProject(baseModel, now));
  updateSamples(store, { baseModel, get: (k) => storage.getItem(k), openId: getOpenId(storage, tab), now, firstRun });
  if (!store.projects.some((p) => p.id === id)) upsertProject(store, Object.assign(createProject({ id, name: def.name, scenario, now }, baseModel), { example: true }));
  writeStore(storage, store); setOpenId(storage, id, tab);
  if (LINK_STEPS.includes(q.get('step'))) try { tab?.setItem('openplan.step', q.get('step')); } catch { /* the design then opens on Coverage */ }
  return true;
}

export function resolveModel(project, baseModel) { return project?.model ?? baseModel; }

export function upsertProject(store, project) {
  const i = store.projects.findIndex((p) => p.id === project.id);
  if (i < 0) store.projects.unshift(project); else store.projects[i] = project;
  return store;
}
export function saveProjectForOpen(storage, store, project, { allowUnopened = false, tab = null } = {}) {
  upsertProject(store, project);
  let previous, previousOpen, committed = false, saved = false;
  try {
    // Creation reloads into the bootstrap's real localStorage, so an in-memory fallback is not enough.
    previous = storage.getItem(STORE_KEY); previousOpen = storage.getItem(OPEN_KEY);
    writeStore(storage, store); committed = true;
    saved = readStore(storage).projects.some((p) => p.id === project.id && p.model);
    if (!saved) throw new Error('Project record was not saved');
    setOpenId(storage, project.id);
    if (saved && getOpenId(storage) === project.id) { pinOpenId(tab, project.id); return store; }
  } catch { /* report one useful error below */ }
  // A copy's sidecars have already been written. Keep a confirmed project record even if its optional navigation pointer fails.
  if (saved && allowUnopened) return store;
  if (committed) {
    try {
      if (previous == null) storage.removeItem(STORE_KEY); else storage.setItem(STORE_KEY, previous);
      if (getOpenId(storage) !== previousOpen) setOpenId(storage, previousOpen);
    } catch { throw Object.assign(new Error('Browser storage could not confirm the save or restore the previous value. Reopen Projects before retrying.'), { code: 'save-uncertain' }); }
  }
  throw new Error('The project could not be saved in browser storage. Allow site data or free some storage, then try again.');
}
// Design edits autosave into the project's own record (one setItem, so the store is never half-written). Input is cloned; the
// caller keeps its model. Throws a message the user can act on when the project is gone or storage refuses the write.
// `seen` is the modelRev the caller loaded or last saved (null when it had none): if another tab has saved the design since, nothing is written.
const staleError = () => Object.assign(new Error('This design was changed in another tab, so changes made here are not saved.'), { code: 'stale' });
export function isStale(storage, projectId, seen) { const p = readStore(storage).projects.find((x) => x.id === projectId); return !p || (p.modelRev ?? null) !== seen; }
// What one tab knows of an open project: the edits kept beside it, as last read or written here, and the design version the caller holds. ok() is
// asked right before each write, so a tab that missed another tab's change stops there, whether or not the browser has told it yet.
export function projectGuard(storage, id, prefixes) {
  const read = () => prefixes.map((p) => storage.getItem(p + id)); let seen = read();
  return { ok: (rev) => read().every((v, i) => v === seen[i]) && (rev === undefined || !isStale(storage, id, rev)), wrote: () => { seen = read(); } };
}
export function saveProjectModel(storage, projectId, model, now = Date.now(), seen = undefined) {
  let raw;
  try { raw = storage.getItem(STORE_KEY); } catch { throw new Error('Browser storage is not available here, so this change is not saved. Allow site data for this page and reload.'); }
  const store = readStore({ getItem: () => raw }), i = store.projects.findIndex((p) => p.id === projectId);
  if (i < 0) throw new Error(`No project "${projectId}" in browser storage. It may have been deleted in another tab.`);
  if (seen !== undefined && (store.projects[i].modelRev ?? null) !== seen) throw staleError();
  const saved = { ...store.projects[i], model: structuredClone(model), modelRev: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`, updatedAt: new Date(now).toISOString() };
  store.projects[i] = saved;
  try { writeStore(storage, store); } catch { throw new Error('Browser storage is full or blocked, so this change is not saved. Delete a project or free some space, then try again.'); }
  return saved;
}
export function removeProject(store, id) { store.projects = store.projects.filter((p) => p.id !== id); return store; }
export function renameProject(project, name, now = Date.now()) {
  const clean = String(name ?? '').trim();
  if (!clean) return project;
  return { ...project, name: clean, updatedAt: new Date(now).toISOString() };
}
export function duplicateProject(project, now = Date.now(), id) {
  const copy = clone(project);
  copy.id = id ?? newId(`${project.name} copy`, now);
  copy.name = `${project.name} copy`;
  copy.createdAt = copy.updatedAt = new Date(now).toISOString();
  return copy;
}

export function projectStats(project, baseModel) {
  const m = resolveModel(project, baseModel);
  if (!m) return { floors: project?.floors ?? 0, rooms: 0, aps: 0, switches: 0 };
  return {
    floors: new Set(m.rooms.map((r) => `${r.campus}-${r.building}-${r.floor}`)).size,
    rooms: m.rooms.length,
    aps: m.devices.filter((d) => d.type === 'ap').length,
    switches: m.devices.filter((d) => d.type === 'access-switch').length,
  };
}
