// Building layouts for the project templates and the bundled sample sites. Plan metres: x to the right, z down the sheet.
// Every site in this file is invented, except the ballpark: traced from public-domain drawings (see ballpark() below), with an invented network. None is a customer's
// floor plan or a recommendation; client counts are assumptions. The famous buildings, whose rooms are real and whose networks are invented, are in landmarks.js.
//
// A layout returns { rooms, doors, it, closets, name }. rooms: floor, name, archetype, x, z, w, d plus
//   clients   assumed devices, when the room type's default does not fit
//   seating   sloped rows of seats (engine/src/seating.mjs)
//   h         room height when it is not the building's floor height
//   fixture   what stands in the room, when building.js would not guess it from the type and name
//   open      rooms with the same tag have no wall between them
//   shield    lead-lined or panelled walls (see SHIELD_DB in building.js)
//   hall      a room other rooms may open onto, besides corridors
//   porch     a roofed place with no outer wall, such as a veranda; the wall is between it and the rooms behind
// doors: entrances and dock doors by position (building.js adds the ordinary room doors). it: [x, z] of the main IT room on each floor.
// closets: every place floor 1 has network switches, when one is not enough for the cable runs; [x, z, floor] names one on another floor.
//   diamond   where home plate and the foul lines are (ballpark.js)
// look: dressing for the 3D view only (helipad, signs, a roof over the stands, light towers). No calculation reads it.
// dfs: the design uses the 5 GHz channels with radar rules too; stands need them, nine channels are too few for that many antennas in view of each other.
// standTx: transmit power of the antennas over the stands at 5 GHz, dBm, where the usual one is too much.
// aps: access points a designer adds on a floor ({ floor, room, x, z }) after the automatic first pass, where the prediction shows a gap.
import { ROW_M, seatsIn } from '../../engine/src/seating.mjs';
import { iolaniPalace, independenceHall, whiteHouse } from './landmarks.js';
const R = (floor, name, archetype, x, z, w, d, o = {}) => ({ floor, name, archetype, x, z, w, d, ...o });
const pad = (n) => String(n).padStart(2, '0');
// n rooms side by side, numbered from `first`
const row = (f, prefix, arch, n, x0, z, w, d, first = 1, o = {}) => Array.from({ length: n }, (_, i) => R(f, `${prefix} ${f}${pad(first + i)}`, arch, x0 + i * w, z, w, d, o));
// Stairs on one side of the corridor (which runs from z = c0 to c1), an IT room and restrooms on the other, in a strip w wide at x. South rooms end at z1.
const core = (f, x, w, c0, c1, z1, z0 = 0) => [R(f, `Stairs ${f}`, 'stair', x, z0, w, c0 - z0), R(f, `IT room ${f}`, 'mechanical', x, c1, w / 2, z1 - c1), R(f, `Restrooms ${f}`, 'restroom', x + w / 2, c1, w / 2, z1 - c1)];
const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i + 1)).flat();
const shift = (rooms, dx, dz) => rooms.map((r) => ({ ...r, x: r.x + dx, z: r.z + dz }));
// A ring of eight stands round a pitch: four straight ones and four across the corners. front: the rectangle [x0, z0, x1, z1] inside the front rows, its corners
// cut off by `cut` metres. The stands meet on the line that halves each corner, so a row keeps its height all the way round.
const SIDES = ['North-west', 'North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West'];
function ringOf([x0, z0, x1, z1], cut, D) { // eight four-cornered pieces D metres deep; the first two corners of each are its front edge
  const k = D * Math.tan(Math.PI / 8), n = ([x, z]) => [+x.toFixed(3), +z.toFixed(3)];
  const inner = [[x0, z0 + cut], [x0 + cut, z0], [x1 - cut, z0], [x1, z0 + cut], [x1, z1 - cut], [x1 - cut, z1], [x0 + cut, z1], [x0, z1 - cut]], outer = [[-D, -k], [-k, -D], [k, -D], [D, -k], [D, k], [k, D], [-k, D], [-D, k]].map(([dx, dz], i) => [inner[i][0] + dx, inner[i][1] + dz]);
  return inner.map((_, i) => { const j = (i + 1) % 8; return [inner[i], inner[j], outer[j], outer[i]].map(n); });
}
function standRing(f, front, cut, { rows, rowM = ROW_M, riseM, firstM, online, tier = '' }) {
  return ringOf(front, cut, rows * rowM).map((p, i) => { const name = SIDES[i], xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), x = Math.min(...xs), z = Math.min(...zs);
    const r = R(f, `${name} ${tier}stand`, 'stadium', x, z, Math.max(...xs) - x, Math.max(...zs) - z, { polygon: p, h: firstM + rows * riseM + 2.5, fixture: 'stands', seating: { front: [p[0], p[1]], firstM, rowM, riseM, seats: 0, online } }); r.seating.seats = seatsIn({ ...r, box: [x, 0, z, r.w, r.h, r.d] }); return r; });
}
const move = (at, dx, dz) => [at[0] + dx, at[1] + dz];

// ---------- the three sample sites ----------
function clinic() {
  const f = 1, care = { open: 'care' }, front = { open: 'front' };
  const inside = [
    ...Array.from({ length: 8 }, (_, i) => R(f, `Exam ${i + 1}`, 'ward', i * 3.5, 0, 3.5, 5)),
    R(f, 'Procedure 1', 'ward', 28, 0, 6, 5), R(f, 'Procedure 2', 'ward', 34, 0, 6, 5), R(f, 'Ambulance entry', 'corridor', 40, 0, 3, 5), R(f, 'Staff lounge', 'office', 43, 0, 5, 5, { fixture: 'tables' }),
    R(f, 'North corridor', 'corridor', 0, 5, 48, 2.4, care),
    R(f, 'Lab', 'office', 0, 7.4, 7, 5), R(f, 'Medication room', 'office', 7, 7.4, 4, 5), R(f, 'Nurse station', 'office', 11, 7.4, 12, 5, care),
    R(f, 'Clean supply', 'storage', 23, 7.4, 4, 5), R(f, 'Soiled utility', 'storage', 27, 7.4, 3, 5), R(f, 'Provider workroom', 'office', 30, 7.4, 9, 5),
    R(f, 'IT room', 'mechanical', 39, 7.4, 3.5, 5), R(f, 'Staff restroom', 'restroom', 42.5, 7.4, 5.5, 5),
    R(f, 'South corridor', 'corridor', 0, 12.4, 48, 2.4, care),
    ...Array.from({ length: 6 }, (_, i) => R(f, `Exam ${i + 9}`, 'ward', i * 3.5, 14.8, 3.5, 5)),
    R(f, 'Check-in hall', 'corridor', 21, 14.8, 2.5, 5, front), R(f, 'Consult room', 'office', 23.5, 14.8, 4.5, 5),
    R(f, 'X-ray', 'other', 28, 14.8, 7, 5, { shield: true, fixture: 'imaging', clients: 4 }), R(f, 'X-ray control', 'office', 35, 14.8, 3, 5), R(f, 'Ultrasound', 'ward', 38, 14.8, 5, 5, { fixture: 'exam' }), R(f, 'Blood draw', 'ward', 43, 14.8, 5, 5, { fixture: 'exam' }),
    R(f, 'Pharmacy', 'office', 0, 19.8, 11, 10.2), R(f, 'Billing', 'office', 11, 19.8, 7, 5), R(f, 'Public restrooms', 'restroom', 11, 24.8, 7, 5.2),
    R(f, 'Reception', 'office', 18, 19.8, 20, 3.2, front), R(f, 'Waiting room', 'cafeteria', 18, 23, 20, 7, { ...front, clients: 60, hall: true }), R(f, 'Community room', 'classroom', 38, 19.8, 10, 10.2, { fixture: 'meeting' }),
  ];
  const [X, Z] = [4, 18];
  return {
    name: 'Community clinic', it: [X + 40.7, Z + 10], closets: [[X + 40.7, Z + 10]], aps: [{ room: 'North corridor', x: X + 3.4, z: Z + 6.2 }, { room: 'South corridor', x: X + 45.6, z: Z + 13.6 }, { room: 'South corridor', x: X + 3.4, z: Z + 13.6 }],
    rooms: [...shift(inside, X, Z),
      R(f, 'Healing garden', 'courtyard', 4, 4, 30, 14), R(f, 'Ambulance bay', 'outdoor', 36, 4, 16, 14, { fixture: 'dock-yard' }),
      R(f, 'Patient drop-off', 'plaza', 14, 48, 38, 8, { fixture: 'crossing' }), R(f, 'Visitor parking', 'parking', 54, 4, 36, 49)],
    doors: [{ at: [28, 30], w: 2.4 }, { at: [41.5, 0], w: 2.2 }, { at: [0, 6.2], w: 1.2 }, { at: [48, 13.6], w: 1.2 }, { at: [4, 30], w: 1.4 }, { at: [11, 22], w: 0.95, kind: 'door' }, { at: [38, 26.5], w: 1.6 }].map((d) => ({ ...d, at: move(d.at, X, Z) })),
  };
}

function yard() {
  const f = 1, o = { h: 3.6 }, hall = { open: 'floor' };
  const inside = [
    R(f, 'Lobby', 'office', 0, 0, 12, 6, { ...o, fixture: 'seating', clients: 10 }), R(f, 'Office corridor', 'corridor', 9.5, 6, 2.5, 42, o),
    R(f, 'Dispatch office', 'office', 0, 6, 9.5, 9, o), R(f, 'Meeting room', 'office', 0, 15, 9.5, 5, o), R(f, 'Manager office', 'office', 0, 20, 9.5, 4, o), R(f, 'Break room', 'cafeteria', 0, 24, 9.5, 9, { ...o, clients: 40 }),
    R(f, 'Restrooms', 'restroom', 0, 33, 9.5, 5, o), R(f, 'Locker room', 'restroom', 0, 38, 9.5, 5, o), R(f, 'IT room', 'mechanical', 0, 43, 9.5, 5, o),
    R(f, 'Racking hall', 'storage', 12, 0, 44, 35, hall), R(f, 'Cold store', 'storage', 12, 35, 17, 13, { shield: true, fixture: 'pallets' }), R(f, 'Pick and pack', 'other', 29, 35, 19, 13, { ...hall, fixture: 'packing', clients: 30 }), R(f, 'Battery charging', 'mechanical', 48, 35, 8, 13, { fixture: 'bench' }),
    R(f, 'Shipping dock', 'storage', 56, 0, 14, 24, hall), R(f, 'Receiving dock', 'storage', 56, 24, 14, 24, hall),
  ];
  const [X, Z] = [4, 4], dock = [...Array(5)].flatMap((_, i) => [3 + i * 4.4, 27 + i * 4.4]);
  return {
    name: 'Distribution centre', it: [X + 5, Z + 45.5], closets: [[X + 5, Z + 45.5], [X + 57, Z + 24], [119, 49]], aps: [{ room: 'Office corridor', x: X + 10.7, z: Z + 45 }, { room: 'Battery charging', x: X + 52, z: Z + 39 }],
    rooms: [...shift(inside, X, Z), R(f, 'Gatehouse', 'office', 118, 48, 6, 5, o),
      R(f, 'Loading apron', 'plaza', 74, 4, 18, 48, { fixture: 'dock-yard' }), R(f, 'Truck staging yard', 'parking', 92, 4, 32, 40, { fixture: 'trailers' }), R(f, 'Vehicle gate', 'outdoor', 92, 46, 25, 9, { fixture: 'gate' }), R(f, 'Staff parking', 'parking', 4, 54, 60, 16)],
    doors: [{ at: [X, Z + 3], w: 2 }, { at: [X + 12, Z + 12], w: 1.8 }, { at: [X + 12, Z + 30], w: 1.8 }, { at: [X + 29, Z + 42], w: 3, kind: 'roll' }, { at: [121, 53], w: 0.95, kind: 'door' }, ...dock.map((z) => ({ at: [X + 70, Z + z], w: 3, kind: 'roll' }))],
  };
}

function schoolCampus(floors) {
  const inside = each(floors, (f) => {
    const wing = [...row(f, 'Classroom', 'classroom', 6, 0, 0, 8, 8), R(f, f === 1 ? 'Science lab' : `Art studio ${f}`, 'classroom', 48, 0, 16, 8, { fixture: 'bench' }), R(f, `Corridor ${f}`, 'corridor', 0, 8, 64, 3)];
    if (f > 1) return [...wing, ...row(f, 'Classroom', 'classroom', 5, 0, 11, 8, 8, 7), R(f, `Restrooms ${f}`, 'restroom', 40, 11, 6, 8), R(f, `Stairs ${f}`, 'stair', 46, 11, 4, 8), R(f, `IT room ${f}`, 'mechanical', 50, 11, 4, 8), R(f, `Staff room ${f}`, 'office', 54, 11, 10, 8, { fixture: 'meeting' })];
    return [...wing, R(f, 'Main office', 'office', 0, 11, 10, 8), R(f, 'Nurse', 'ward', 10, 11, 5, 8, { fixture: 'exam' }), R(f, 'Entrance lobby', 'corridor', 15, 11, 9, 8, { fixture: 'benches' }), R(f, 'Library', 'library', 24, 11, 16, 8),
      R(f, 'Restrooms 1', 'restroom', 40, 11, 6, 8), floors > 1 ? R(f, 'Stairs 1', 'stair', 46, 11, 4, 8) : R(f, 'Storeroom', 'storage', 46, 11, 4, 8), R(f, 'IT room 1', 'mechanical', 50, 11, 4, 8), R(f, 'Staff room 1', 'office', 54, 11, 10, 8, { fixture: 'meeting' }),
      R(f, 'Cafeteria', 'cafeteria', 64, 0, 20, 13, { clients: 200 }), R(f, 'Kitchen', 'other', 84, 0, 10, 13), R(f, 'Gym lobby', 'corridor', 64, 13, 30, 3), R(f, 'Gym', 'gym', 64, 16, 30, 20, { h: 8 }), R(f, 'Locker room A', 'restroom', 94, 13, 6, 11), R(f, 'Locker room B', 'restroom', 94, 24, 6, 12)];
  });
  const [X, Z] = [4, 4];
  return {
    name: 'Learning building', it: [X + 52, Z + 15], closets: [[X + 52, Z + 15], [X + 1, Z + 13], [109, 51], [148, 51]], aps: [{ room: 'Corridor 1', x: X + 44.6, z: Z + 9.5 }, { room: 'Gym lobby', x: X + 92.6, z: Z + 14.5 }, { room: 'Locker room B', x: X + 97, z: Z + 28 }],
    rooms: [...shift(inside, X, Z), R(1, 'Field house', 'other', 106, 48, 12, 6, { fixture: 'shelving' }), R(1, 'Concessions', 'office', 146, 48, 10, 6, { fixture: 'counter' }),
      R(1, 'Main courtyard', 'courtyard', 4, 23, 64, 17), R(1, 'Visitor parking', 'parking', 4, 42, 64, 17), R(1, 'Basketball court', 'playground', 70, 42, 30, 17), R(1, 'Practice field', 'field', 106, 4, 64, 42)],
    doors: [{ at: [19.5, 19], w: 2.4 }, { at: [0, 9.5], w: 1.8 }, { at: [64, 9.5], w: 1.8 }, { at: [79, 36], w: 1.8 }, { at: [94, 14.5], w: 1.2 }].map((d) => ({ ...d, at: move(d.at, X, Z) })).concat([{ at: [112, 48], w: 2.4, kind: 'roll' }, { at: [151, 48], w: 2.4, kind: 'roll' }]),
  };
}

// A hospital campus of five blocks joined by glazed links: a ward tower, emergency, imaging, an outpatient clinic and a central plant.
// It is laid out as one design, so an access point in one block is predicted in the others too.
function hospitalCampus(floors) {
  const ward = { open: 'ward' }, link = { fixture: 'none' };
  const inside = each(floors, (f) => {
    const kind = ['', 'Patient room', 'Patient room', 'ICU room', 'Recovery room', 'Patient room', 'Patient room'][f] ?? 'Patient room', tower = [
      R(f, `Tower corridor ${f}`, 'corridor', 44, 27, 40, 4, f > 1 ? ward : { open: 'main' }), R(f, `Tower stairs ${f}`, 'stair', 59, 20, 3, 7), R(f, `Tower elevators ${f}`, 'shaft', 62, 20, 6, 7), R(f, `Tower IT room ${f}`, 'mechanical', 68, 20, 3, 7), R(f, `Clean supply ${f}`, 'storage', 71, 20, 3, 7),
      ...(f > 1 ? [...row(f, kind, 'ward', 3, 44, 20, 5, 7), ...row(f, kind, 'ward', 2, 74, 20, 5, 7, 4), ...row(f, kind, 'ward', 2, 44, 31, 5, 7, 6), R(f, `Nurse station ${f}`, 'office', 54, 31, 15, 7, { ...ward, hall: true }), ...row(f, kind, 'ward', 3, 69, 31, 5, 7, 8)]
        : [R(f, 'Pharmacy', 'office', 44, 20, 15, 7), R(f, 'Admissions', 'office', 74, 20, 10, 7), R(f, 'Cafeteria', 'cafeteria', 44, 31, 10, 7, { clients: 60 }), R(f, 'Main lobby', 'library', 54, 31, 15, 7, { open: 'main', hall: true, clients: 40, fixture: 'seating' }), R(f, 'Chapel', 'office', 69, 31, 6, 7, { fixture: 'seating' }), R(f, 'Patient records', 'office', 75, 31, 9, 7)])];
    const emergency = f > 2 ? [] : [R(f, `Emergency link ${f}`, 'corridor', 60, 38, 4, 6, link), R(f, `Emergency corridor ${f}`, 'corridor', 48, 49.5, 36, 3, { open: 'er' }), ...row(f, f === 1 ? 'Trauma bay' : 'Observation room', 'ward', 3, 48, 44, 4, 5.5), R(f, `Emergency hall ${f}`, 'corridor', 60, 44, 4, 5.5, { open: 'er', ...link }), ...row(f, f === 1 ? 'Exam bay' : 'Observation room', 'ward', 5, 64, 44, 4, 5.5, 4),
      ...(f === 1 ? [R(f, 'Triage', 'ward', 48, 52.5, 6, 5.5, { fixture: 'exam' }), R(f, 'Emergency waiting', 'cafeteria', 54, 52.5, 14, 5.5, { clients: 50, hall: true, fixture: 'seating' }), R(f, 'Ambulance entry', 'corridor', 68, 52.5, 6, 5.5, { open: 'er', ...link }), R(f, 'Emergency IT room', 'mechanical', 74, 52.5, 3, 5.5), R(f, 'Emergency stairs 1', 'stair', 77, 52.5, 3, 5.5), R(f, 'Emergency restroom', 'restroom', 80, 52.5, 4, 5.5)]
        : [...row(f, 'Observation room', 'ward', 6, 48, 52.5, 4, 5.5, 9), R(f, 'Emergency IT room 2', 'mechanical', 72, 52.5, 5, 5.5), R(f, 'Emergency stairs 2', 'stair', 77, 52.5, 3, 5.5), R(f, 'Staff room 2', 'office', 80, 52.5, 4, 5.5)])];
    const imaging = f > 2 ? [] : [R(f, `Imaging link ${f}`, 'corridor', 30, 27, 14, 3, link), R(f, `Imaging corridor ${f}`, 'corridor', 8, 27, 22, 3), ...row(f, f === 1 ? 'CT room' : 'MRI room', 'other', 3, 8, 20, 6, 7, 1, { shield: true, fixture: 'imaging', clients: 3 }), R(f, `Imaging stairs ${f}`, 'stair', 26, 20, 4, 7), R(f, `Imaging control ${f}`, 'office', 8, 30, 9, 6), R(f, `Reading room ${f}`, 'office', 17, 30, 9, 6), R(f, `Imaging IT room ${f}`, 'mechanical', 26, 30, 4, 6)];
    const clinicBlock = f > 3 ? [] : [...(f < 3 ? [R(f, `Clinic link ${f}`, 'corridor', 84, 27, 16, 3, link)] : []), R(f, `Clinic corridor ${f}`, 'corridor', 100, 27, 24, 3, { open: 'clinic' }), ...row(f, 'Clinic exam', 'ward', 6, 100, 20, 4, 7, 1, { fixture: 'exam' }),
      ...(f === 1 ? [R(f, 'Clinic reception', 'office', 100, 30, 16, 7, { open: 'clinic', hall: true, clients: 40, fixture: 'seating' })] : row(f, 'Clinic exam', 'ward', 4, 100, 30, 4, 7, 7, { fixture: 'exam' })), R(f, `Clinic stairs ${f}`, 'stair', 116, 30, 4, 7), R(f, `Clinic IT room ${f}`, 'mechanical', 120, 30, 4, 7)];
    return [...tower, ...emergency, ...imaging, ...clinicBlock];
  });
  return {
    name: 'Hospital campus', it: [69.5, 23.5], aps: [{ room: 'Central plant', x: 16, z: 52 }, ...each(floors, (floor) => [{ floor, room: `Tower elevators ${floor}`, x: 65, z: 26 }]), ...each(Math.min(floors, 3), (floor) => [{ floor, room: `Clinic IT room ${floor}`, x: 121, z: 31 }]), ...each(Math.min(floors, 2), (floor) => [{ floor, room: `Imaging stairs ${floor}`, x: 28, z: 25 }, { floor, room: `Emergency stairs ${floor}`, x: 78.5, z: 54 }])], closets: [[69.5, 23.5], [75.5, 55], [28, 33], [122, 33.5], ...Array.from({ length: Math.max(0, floors - 1) }, (_, i) => i + 2).flatMap((f) => [[69.5, 23.5, f], ...(f < 3 ? [[74, 55, f], [28, 33, f]] : []), ...(f < 4 ? [[122, 33.5, f]] : [])])],
    rooms: [...inside, R(1, 'Central plant', 'mechanical', 8, 46, 16, 12, { fixture: 'bench', h: 6 }),
      R(1, 'Healing garden', 'courtyard', 32, 4, 52, 14), R(1, 'Garden court', 'courtyard', 28, 40, 18, 28), R(1, 'Ambulance bay', 'outdoor', 48, 60, 36, 10, { fixture: 'dock-yard' }), R(1, 'Clinic drop-off', 'plaza', 100, 39, 24, 7, { fixture: 'crossing' }), R(1, 'Visitor parking', 'parking', 90, 48, 36, 22)],
    doors: [{ at: [61, 58], w: 3 }, { at: [71, 58], w: 2.4 }, { at: [108, 37], w: 2.4 }, { at: [16, 58], w: 2.4, kind: 'roll' }],
    masts: true, // outdoor access points stand on masts and use the engine's mast antenna pattern
    // For the 3D view only. at: x, height (above the storey named by floor, else above the ground), z
    look: { helipad: [73, 29], signs: [{ text: 'HOSPITAL', at: [58, 2, 38.1], h: 2.3, floor: 9 }, { text: 'EMERGENCY', at: [71, 3.72, 61.75], h: 0.95, red: true }, { text: 'CLINIC', at: [108, 3.95, 40.75], h: 0.95 }] },
  };
}

// ---------- a real ballpark ----------
// Rickwood Field, Birmingham, Alabama, opened in 1910, as measured and drawn in 1993: Historic American Buildings Survey AL-897, 22 sheets by the Birmingham
// District Recording Project, National Park Service. Works of the US government, in the public domain:
// https://commons.wikimedia.org/wiki/Category:Rickwood_Field, accessed 2026-12-26.
// Plan: traced from sheet 2 (site plan, 1:360) at 4.724 pixels to the metre, which puts the foul lines within 1% of 325 and 332 ft; corners are good to about
// half a metre. Heights: sheets 20 to 22 (sections). Row depth and step are scaled from them and rounded, so a seat may be 0.3 m off.
// Simplified: the entry building is squared off and one storey, and the rooms and ramps under the seats, the dugouts and the press box are left out.
// INVENTED: every access point, switch, network room and the share of seats online. Nothing here describes the ballpark's own network.
function ballpark() {
  const f = 1, P = ([x, y]) => [+((x - 700) / 4.724).toFixed(2), +((y - 550) / 4.724).toFixed(2)], on = (a, b, t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], online = 0.25;
  const poly = (name, arch, p, o = {}) => { const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), x = Math.min(...xs), z = Math.min(...zs); return R(f, name, arch, x, z, +(Math.max(...xs) - x).toFixed(2), +(Math.max(...zs) - z).toFixed(2), { polygon: p, ...o }); };
  const rect = (name, arch, x0, z0, x1, z1, o) => { const [a, b] = [P([x0, z0]), P([x1, z1])]; return R(f, name, arch, a[0], a[1], +(b[0] - a[0]).toFixed(2), +(b[1] - a[1]).toFixed(2), o); };
  const stand = (name, p, seating, h) => { const r = poly(name, 'stadium', p.map((q) => q.map((v) => +v.toFixed(2))), { h, fixture: 'stands' }); r.seating = { front: [r.polygon[0], r.polygon[1]], ...seating, seats: 0, online }; r.seating.seats = seatsIn({ ...r, box: [r.x, 0, r.z, r.w, r.h, r.d] }); return r; };
  // The roof's two edges, from the left field end round home plate to right field. The grandstand is what lies under it.
  const front = [[1233, 787], [1074, 712], [919, 695], [890, 717], [871, 873], [905, 1045], [930, 1290], [955, 1311], [1040, 1311]].map(P), back = [[1270, 707], [1110, 632], [894, 603], [810, 669], [788, 887], [820, 1057], [847, 1335], [922, 1400], [1040, 1400]].map(P), eaveM = 8.65, ridgeM = 10.5, hang = 8.3;
  // Grandstand: a 3.1 m walk 1.85 m up, 15 rows, and a deck 6.2 m up behind them.
  const upper = ['Third base pavilion', 'Third base grandstand', 'Home plate grandstand', 'First base grandstand', 'First base pavilion', 'Right field line pavilion', 'Right field corner', 'Right field pavilion'].map((n, i) => stand(n, [front[i], front[i + 1], back[i + 1], back[i]], { firstM: 1.85, aisleM: 3.1, rowM: 0.87, riseM: 0.27, rows: 15, mountM: +(hang - 1.85 - 15 * 0.27).toFixed(2) }, eaveM));
  // Box seats in front of it, in the open: eight rows round home plate, five along the lines, their last row level with the walk.
  const boxes = [['Third base outer boxes', [1223, 809], [1064, 734], front[1], front[0], 5], ['Third base boxes', [1055, 744], [948, 731], front[2], P([1059, 710.4]), 8], ['Home plate boxes', [948, 731], [921, 751], front[3], front[2], 8], ['First base boxes', [921, 751], [908, 857], P([873.3, 854]), front[3], 8], ['First base outer boxes', [895, 868], [929, 1040], front[5], front[4], 5], ['Right field line boxes', [929, 1042], [951, 1288], front[6], front[5], 5]]
    .map(([n, a, b, c, d, rows]) => stand(n, [P(a), P(b), c, d], { firstM: +(1.85 - (rows - 1) * 0.25).toFixed(2), rowM: 0.88, riseM: 0.25, rows, mountM: +(hang - 1.85).toFixed(2) }, 4));
  const it = P([775.5, 741]), low = { h: 3 };
  return {
    name: 'Rickwood Field (1910), as drawn in 1993', dfs: true, it, closets: [it, ...[[1140, 680], [1484, 752], [835, 1010], [935, 1365]].map(P)], // the others are cabinets: under the back of the stands, where the deck is 6 m up, and in the shed
    rooms: [...upper, ...boxes,
      poly('Playing field', 'field', [[1223, 809], [1461, 846], [1486, 1005], [1475, 1120], [1450, 1203], [1336, 1296], [1040, 1314], [1040, 1311], [955, 1311], [930, 1290], [951, 1288], [929, 1042], [929, 1040], [895, 868], [871, 873], [873.3, 854], [908, 857], [921, 751], [948, 731], [1055, 744], [1059, 710.4], [1074, 712], [1064, 734]].map(P), { clients: 0, fixture: 'diamond', diamond: { home: P([1007, 836]), left: P([1467, 877]), right: P([963, 1310]) } }),
      rect('Team shop', 'retail', 742, 564, 768, 590, { ...low, clients: 20 }), rect('Ticket office', 'office', 768, 564, 818, 590, low), rect('Club office', 'office', 742, 590, 768, 640, low),
      poly('Entrance court', 'plaza', [[768, 590], [818, 590], [838, 575], [874, 618], [810, 668], [786, 667], [786, 650], [768, 650], [768, 640]].map(P), { clients: 40 }),
      rect('Restaurant', 'cafeteria', 725, 650, 786, 725, { h: 4, hall: true, clients: 80 }), rect('Kitchen', 'other', 725, 725, 765, 757, { h: 4 }), rect('IT room (invented)', 'mechanical', 765, 725, 786, 757, { h: 4 }),
      rect('Batting practice shed', 'gym', 1367, 745, 1490, 824, { h: 5, clients: 15, fixture: 'none' }), rect('Workshop', 'other', 1180, 1352, 1250, 1400, { h: 4, clients: 4, fixture: 'bench' }),
      poly('Parking', 'parking', [[1160, 565], [1580, 570], [1580, 738], [1340, 738], [1275, 700], [1122, 632]].map(P), { clients: 0 })],
    doors: [{ at: P([755, 564]), w: 1.8 }, { at: P([800, 590]), w: 1.8 }, { at: P([768, 625]), w: 1.2 }, { at: P([725, 690]), w: 1.8 }, { at: P([1430, 745]), w: 3, kind: 'roll' }, { at: P([1210, 1352]), w: 3, kind: 'roll' }],
    look: { roof: { front, back, eaveM, ridgeM }, fence: { h: 3, line: [[1223, 809], [1461, 846], [1486, 1005], [1475, 1120], [1450, 1203], [1336, 1296], [1040, 1314]].map(P) }, // the 3 m is an assumption; drawing only
       lights: [...[[1095, 700, 1.9], [1213, 757, 1.9], [893, 890, 0], [928, 1030, 0], [945, 1220, 0]].map(([x, z, face]) => ({ at: P([x, z]), base: eaveM, top: 24.6, face })), ...[[1512, 853, 2.8], [1473, 1198, 3.8], [1236, 1322, 4.5]].map(([x, z, face]) => ({ at: P([x, z]), base: 0, top: 24.6, face }))] },
  };
}

// A big stadium, invented: about 60,000 seats in two tiers round a 105 x 68 m pitch, with an open walkway between them and a building on the west side.
// The walkway has no access points of its own: whoever stands there is counted in a seat, and masts there would be heard by half the stadium.
// Every size is an assumption but the row depth and seat width (FIFA's least, seating.mjs). The upper tier stands behind the walkway, not over it, because
// rooms on one floor cannot overlap; a real one would be closer in.
function bigStadium() {
  const f = 1, X = 100, Z = 70, pitch = [X, Z, X + 111.2, Z + 71.2], out = ([a, b, c, d], cut, m) => [[a - m, b - m, c + m, d + m], cut + m * (1 - Math.tan(Math.PI / 8))], online = 0.25;
  const LOW = 36 * ROW_M, WALK = 7, [walkIn, walkCut] = out(pitch, 3, LOW), [upIn, upCut] = out(pitch, 3, LOW + WALK), UP = 24 * ROW_M, [[ox0, oz0, ox1, oz1]] = out(pitch, 3, LOW + WALK + UP);
  const walk = ringOf(walkIn, walkCut, WALK).map((p, i) => { const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), x = Math.min(...xs), z = Math.min(...zs); return R(f, `${SIDES[i]} walkway`, 'plaza', x, z, Math.max(...xs) - x, Math.max(...zs) - z, { polygon: p, clients: 0, fixture: 'none' }); });
  const [px0, pz0, px1, pz1] = pitch, wx = +(ox0 - 34).toFixed(2), wz = (oz0 + oz1) / 2 - 60, low = { h: 5 };
  const along = (p, k) => [p[2][0] + (p[3][0] - p[2][0]) * k, p[2][1] + (p[3][1] - p[2][1]) * k], ring = ringOf(upIn, upCut, UP).flatMap((p) => (Math.hypot(p[2][0] - p[3][0], p[2][1] - p[3][1]) > 70 ? [0.22, 0.78] : [0.5]).map((k) => along(p, k))), inner = ringOf(walkIn, walkCut, WALK).map((p) => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2]);
  const eaves = (D) => { const r = ringOf(upIn, upCut, D).map((p) => p[3]); return [...r, r[0]]; }, corner = [[ox0 + 6, oz0 + 6], [ox1 - 6, oz0 + 6], [ox1 - 6, oz1 - 6], [ox0 + 6, oz1 - 6]], mid = [(ox0 + ox1) / 2, (oz0 + oz1) / 2];
  return { look: { roof: { front: eaves(3), back: eaves(UP + 2), eaveM: 36, ridgeM: 38.5, postM: 14, rows: [0.97] }, lights: corner.map((at) => ({ at, base: 0, top: 54, face: Math.atan2(mid[1] - at[1], mid[0] - at[0]) })) }, // drawing only, as the sizes of the roof and towers are
    dfs: true, standTx: 8, it: [wx + 3, wz + 3], closets: [[wx + 3, wz + 3], ...ring, ...inner], // cabinets under the back of both tiers, two on a long side so no run nears 90 m
    aps: [{ room: 'Store', x: wx + 25, z: wz + 4 }, { room: 'IT room', x: wx + 3, z: wz + 5 }],
    rooms: [...standRing(f, pitch, 3, { rows: 36, riseM: 0.35, firstM: 1, online, tier: 'lower ' }), ...walk, ...standRing(f, upIn, upCut, { rows: 24, riseM: 0.55, firstM: 15, online, tier: 'upper ' }),
      R(f, 'Pitch', 'field', px0, pz0, 111.2, 71.2, { clients: 0, polygon: [[px0, pz0 + 3], [px0 + 3, pz0], [px1 - 3, pz0], [px1, pz0 + 3], [px1, pz1 - 3], [px1 - 3, pz1], [px0 + 3, pz1], [px0, pz1 - 3]] }),
      R(f, 'IT room', 'mechanical', wx, wz, 6, 8, low), R(f, 'Control room', 'office', wx + 6, wz, 14, 8, low), R(f, 'Store', 'storage', wx + 20, wz, 10, 8, low), R(f, 'West hall', 'concourse', wx + 18, wz + 8, 12, 112, { ...low, clients: 500, fixture: 'benches' }),
      ...Array.from({ length: 7 }, (_, i) => R(f, i % 2 ? `Shop ${(i + 1) / 2}` : `Food hall ${i / 2 + 1}`, i % 2 ? 'retail' : 'cafeteria', wx, wz + 8 + i * 16, 18, 16, { ...low, clients: i % 2 ? 40 : 150 }))],
    doors: [...[24, 64, 104].map((d) => ({ at: [wx + 30, wz + d], w: 6 })), { at: [wx + 13, wz], w: 1.8 }] };
}

// ---------- building templates ----------
const T = {
  school: (n) => ({ aps: each(n, (floor) => [{ floor, room: `Corridor ${floor}`, x: 35, z: 9.8 }]), it: [32.6, 13.5], doors: [{ at: [0, 9.5], w: 1.8 }, { at: [38, 9.5], w: 1.8 }], rooms: each(n, (f) => [
    ...[0, 1].flatMap((r) => Array.from({ length: 4 }, (_, c) => { const lib = f === 1 && r === 0 && c === 3; return R(f, lib ? 'Library 104' : `Classroom ${f}0${r * 4 + c + 1}`, lib ? 'library' : 'classroom', c * 8, r ? 11 : 0, 8, 8); })), // one first-floor room is a library
    R(f, `Corridor ${f}`, 'corridor', 0, 8, 38, 3), ...core(f, 32, 6, 8, 11, 19)]) }),

  office: (n) => ({ it: [24.6, 10], doors: [{ at: [30, 6.2], w: 1.8 }], rooms: each(n, (f) => [
    ...Array.from({ length: 4 }, (_, c) => R(f, `Office ${f}0${c + 1}`, 'office', c * 6, 0, 6, 5)), R(f, `Corridor ${f}`, 'corridor', 0, 5, 30, 2.5),
    R(f, `Open office ${f}`, 'office', 0, 7.5, 14, 8, { clients: 24 }), R(f, `Meeting room ${f}`, 'office', 14, 7.5, 6, 8, { clients: 10 }), R(f, `Kitchen ${f}`, 'office', 20, 7.5, 4, 8), ...core(f, 24, 6, 5, 7.5, 15.5)]) }),

  warehouse: (n) => ({ it: [34.5, 2.5], doors: [{ at: [4, 0], w: 1.8 }, ...[4, 11, 18, 25, 32].map((x) => ({ at: [x, 31], w: 3, kind: 'roll' }))], rooms: each(n, (f) => [
    R(f, `High bay ${f}`, 'warehouse', 0, 7, 36, 24), R(f, `Office corridor ${f}`, 'corridor', 0, 5, 36, 2, { h: 3.6 }),
    ...Array.from({ length: 3 }, (_, c) => R(f, `Office ${f}0${c + 1}`, 'office', c * 9, 0, 9, 5, { h: 3.6 })), R(f, `Restrooms ${f}`, 'restroom', 27, 0, 6, 5, { h: 3.6 }), R(f, `IT room ${f}`, 'mechanical', 33, 0, 3, 5, { h: 3.6 })]) }),

  stadium: () => { const f = 1; return { dfs: true, closets: [[4, 2], [82, 10], [158, 2], [2, 68], [161, 68], [2, 126], [82, 126], [161, 126]], aps: [{ room: 'Stairs NW', x: 8, z: 5 }, { room: 'Stairs NE', x: 156, z: 5 }], rooms: [
    ...Array.from({ length: 8 }, (_, i) => R(f, `Suite ${i + 1}`, 'office', 12 + i * 17.5, 0, 17.5, 8, { fixture: 'seating' })), R(f, 'Stairs NW', 'stair', 0, 0, 12, 8), R(f, 'Stairs NE', 'stair', 152, 0, 12, 8),
    R(f, 'North concourse', 'concourse', 0, 8, 164, 10, { clients: 600, fixture: 'benches' }), R(f, 'West concourse', 'concourse', 0, 18, 12, 100, { clients: 350, fixture: 'benches' }), R(f, 'East concourse', 'concourse', 152, 18, 12, 100, { clients: 350, fixture: 'benches' }), R(f, 'South concourse', 'concourse', 0, 118, 164, 10, { clients: 600, fixture: 'benches' }),
    // Pitch 105 x 68 m; 18 rows of 0.8 m (FIFA's least depth). The 0.4 m step, the 1 m first row and a quarter of the seats online are assumptions.
    ...standRing(f, [26.4, 32.4, 137.6, 103.6], 3, { rows: 18, riseM: 0.4, firstM: 1, online: 0.25 }),
    R(f, 'Pitch', 'field', 26.4, 32.4, 111.2, 71.2, { clients: 0, polygon: [[26.4, 35.4], [29.4, 32.4], [134.6, 32.4], [137.6, 35.4], [137.6, 100.6], [134.6, 103.6], [29.4, 103.6], [26.4, 100.6]] }), ...Array.from({ length: 6 }, (_, i) => R(f, `Concession ${i + 1}`, 'cafeteria', i * (164 / 6), 128, 164 / 6, 12, { clients: 150 }))],
    doors: [...[40, 82, 124].map((x) => ({ at: [x, 18], w: 5, kind: 'open' })), ...[40, 82, 124].map((x) => ({ at: [x, 118], w: 5, kind: 'open' })), { at: [0, 68], w: 6 }, { at: [164, 68], w: 6 }] }; },

  'high-rise': (n) => ({ doors: [{ at: [28, 40], w: 3 }], rooms: each(n, (f) => { const o = { open: 'plate' }; return [
    R(f, `Elevators ${f}`, 'shaft', 20, 14, 8, 6), R(f, `Core stairs ${f}`, 'stair', 28, 14, 8, 6), R(f, `Core restrooms ${f}`, 'restroom', 20, 20, 8, 6), R(f, `Core IT room ${f}`, 'mechanical', 28, 20, 8, 6),
    R(f, `North office ${f}`, 'office', 0, 0, 56, 14, o), R(f, `South office ${f}`, 'office', 0, 26, 56, 14, o), R(f, `West office ${f}`, 'office', 0, 14, 20, 12, o), R(f, `East office ${f}`, 'office', 36, 14, 20, 12, o)]; }) }),

  apartment: (n) => ({ doors: [{ at: [0, 11.5], w: 1.8 }, { at: [66, 11.5], w: 1.2 }], rooms: each(n, (f) => [
    R(f, `Corridor ${f}`, 'corridor', 0, 10, 66, 3), R(f, `Stairs ${f}`, 'stair', 60, 0, 6, 5), R(f, `Elevators ${f}`, 'shaft', 60, 5, 6, 5), R(f, `IT room ${f}`, 'mechanical', 60, 13, 6, 4), R(f, `Laundry ${f}`, 'storage', 60, 17, 6, 6),
    ...(f === 1 ? [R(f, 'Fitness room', 'gym', 0, 0, 20, 10, { clients: 25, fixture: 'none' }), R(f, 'Clubhouse', 'cafeteria', 20, 0, 20, 10, { clients: 40 }), ...row(f, 'Unit', 'apartment', 2, 40, 0, 10, 10)] : row(f, 'Unit', 'apartment', 6, 0, 0, 10, 10)),
    ...row(f, 'Unit', 'apartment', 6, 0, 13, 10, 10, f === 1 ? 3 : 7)]) }),

  hospital: (n) => ({ aps: each(n, (floor) => [{ floor, room: `Corridor ${floor}`, x: 57, z: 7.8 }, { floor, room: `Patient room ${floor}13`, x: 3.5, z: 12.2 }]), doors: [{ at: [0, 7.5], w: 1.8 }, { at: [75, 12], w: 3 }], rooms: each(n, (f) => [
    R(f, `Corridor ${f}`, 'corridor', 0, 5.5, 60, 4, { open: 'ward' }), ...row(f, 'Patient room', 'ward', 12, 0, 0, 5, 5.5),
    ...row(f, 'Patient room', 'ward', 5, 0, 9.5, 5, 5.5, 13), R(f, `Nurse station ${f}`, 'office', 25, 9.5, 10, 5.5, { open: 'ward' }), ...row(f, 'Patient room', 'ward', 2, 35, 9.5, 5, 5.5, 18),
    R(f, `Clean supply ${f}`, 'storage', 45, 9.5, 5, 5.5), R(f, `Stairs ${f}`, 'stair', 50, 9.5, 3, 5.5), R(f, `Elevators ${f}`, 'shaft', 53, 9.5, 4, 5.5), R(f, `IT room ${f}`, 'mechanical', 57, 9.5, 3, 5.5),
    ...(f === 1 ? [R(f, 'Emergency waiting', 'cafeteria', 60, 0, 15, 15, { clients: 60 })] : [R(f, `Imaging ${f}`, 'other', 60, 0, 15, 9, { shield: true, fixture: 'imaging' }), R(f, `Imaging control ${f}`, 'office', 60, 9, 15, 6)])]) }),

  hotel: (n) => ({ aps: each(n - 1, (i) => [{ floor: i + 1, room: `Corridor ${i + 1}`, x: 64.5, z: 8.5 }, { floor: i + 1, room: `Corridor ${i + 1}`, x: 1.5, z: 8.5 }]), doors: [{ at: [12, 17], w: 3.6 }, { at: [39, 17], w: 2.4 }, { at: [82, 12], w: 2.4, kind: 'roll' }], rooms: each(n, (f) => (f === 1
    ? [R(f, 'Lobby', 'library', 0, 0, 24, 17, { clients: 60, hall: true, fixture: 'seating' }), R(f, 'Ballroom', 'auditorium', 24, 0, 30, 17, { clients: 300 }), R(f, 'Restaurant', 'cafeteria', 54, 0, 16, 17, { clients: 80 }), R(f, 'Kitchen', 'other', 70, 0, 12, 7), R(f, 'Back of house', 'storage', 70, 7, 12, 10, { fixture: 'pallets' })]
    : [R(f, `Corridor ${f}`, 'corridor', 0, 7, 67, 3), ...row(f, 'Guest room', 'hotel_room', 15, 0, 0, 4, 7), ...row(f, 'Guest room', 'hotel_room', 15, 0, 10, 4, 7, 16), R(f, `Elevators ${f}`, 'shaft', 60, 0, 7, 3), R(f, `Stairs ${f}`, 'stair', 60, 3, 7, 4), R(f, `IT room ${f}`, 'mechanical', 60, 10, 7, 3), R(f, `Linen ${f}`, 'storage', 60, 13, 7, 4)])) }),

  airport: (n) => ({ aps: each(n, (floor) => [{ floor, room: `Restrooms ${floor}`, x: 107.5, z: 7 }]), doors: [...[20, 50, 80].map((x) => ({ at: [x, 0], w: 5 })), { at: [107.5, 10], w: 1.2 }, { at: [20, 35], w: 8, kind: 'open' }], rooms: each(n, (f) => [
    R(f, `Check-in hall ${f}`, 'concourse', 0, 0, 100, 35, { clients: 1500, fixture: 'packing' }), R(f, `Security ${f}`, 'corridor', 100, 10, 15, 15, { fixture: 'packing' }), R(f, `Restrooms ${f}`, 'restroom', 100, 0, 15, 10), R(f, `Airport office ${f}`, 'office', 100, 25, 15, 10),
    R(f, `Gate pier ${f}`, 'concourse', 115, 0, 160, 24, { clients: 1200, open: 'pier', fixture: 'benches' }), ...Array.from({ length: 8 }, (_, i) => R(f, `Gate ${f}${String.fromCharCode(65 + i)}`, 'gate', 115 + i * 20, 24, 20, 25, { clients: 120, open: 'pier' })),
    R(f, `Food court ${f}`, 'cafeteria', 0, 35, 40, 20, { clients: 300 }), R(f, `Baggage ${f}`, 'storage', 40, 35, 60, 20)]) }),

  mall: (n) => ({ aps: each(n, (floor) => [{ floor, room: `Restroom hall ${floor}`, x: 156, z: 43.5 }, { floor, room: `IT room ${floor}`, x: 168, z: 48 }]), doors: [{ at: [0, 35], w: 5 }, { at: [200, 35], w: 5 }], rooms: each(n, (f) => [
    R(f, `Concourse ${f}`, 'concourse', 0, 28, 200, 14, { clients: 300, fixture: 'benches' }), R(f, `Anchor ${f}A`, 'retail', 0, 0, 40, 28, { clients: 120 }), R(f, `Anchor ${f}B`, 'retail', 160, 0, 40, 28, { clients: 120 }), R(f, `Service passage ${f}`, 'corridor', 40, 12, 120, 4),
    ...row(f, 'Shop', 'retail', 10, 40, 0, 12, 12), ...row(f, 'Shop', 'retail', 10, 40, 16, 12, 12, 11), R(f, `Food court ${f}`, 'cafeteria', 70, 42, 60, 28, { clients: 400 }), R(f, `Service ${f}`, 'storage', 0, 42, 70, 28, { fixture: 'pallets' }),
    R(f, `Restroom hall ${f}`, 'corridor', 130, 42, 44, 3), R(f, `Restrooms ${f}`, 'restroom', 130, 45, 20, 9), R(f, `Stairs ${f}`, 'stair', 150, 45, 10, 9), R(f, `Elevators ${f}`, 'shaft', 160, 45, 6, 9), R(f, `IT room ${f}`, 'mechanical', 166, 45, 8, 9)]) }),

  'data-center': (n) => ({ doors: [{ at: [80, 10], w: 1.8 }, ...[32, 42, 52].map((z) => ({ at: [80, z], w: 3, kind: 'roll' }))], rooms: each(n, (f) => [
    R(f, `Server hall ${f}A`, 'server_hall', 0, 0, 60, 30), R(f, `Server hall ${f}B`, 'server_hall', 0, 34, 60, 30), R(f, `Aisle ${f}`, 'corridor', 0, 30, 60, 4), R(f, `NOC ${f}`, 'office', 60, 0, 20, 20), R(f, `Security lobby ${f}`, 'corridor', 60, 20, 20, 14, { fixture: 'counter' }), R(f, `Loading dock ${f}`, 'storage', 60, 34, 20, 30)]) }),

  blank: (n) => ({ rooms: each(n, (f) => R(f, `Level ${f}`, 'other', 0, 0, 24, 16)) }),
  'school-grounds': schoolCampus, 'distribution-yard': yard, 'clinic-campus': clinic, 'hospital-campus': hospitalCampus, ballpark, 'big-stadium': bigStadium,
  'iolani-palace': iolaniPalace, 'independence-hall': independenceHall, 'white-house': whiteHouse,
};

export function layoutFor(scenario, floors = 1) { return { doors: [], ...(T[scenario] ?? T.school)(floors) }; }
