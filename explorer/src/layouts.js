// Building layouts for the project templates and the bundled sample sites. Plan metres: x to the right, z down the sheet.
// Every site in this file is invented. None is a real building, a customer's floor plan or a recommendation; client counts are assumptions.
// The famous buildings, whose rooms are real and whose networks are invented, are in landmarks.js.
//
// A layout returns { rooms, doors, it, closets, name }. rooms: floor, name, archetype, x, z, w, d plus
//   clients   assumed devices, when the room type's default does not fit
//   h         room height when it is not the building's floor height
//   fixture   what stands in the room, when building.js would not guess it from the type and name
//   open      rooms with the same tag have no wall between them
//   shield    lead-lined or panelled walls (see SHIELD_DB in building.js)
//   hall      a room other rooms may open onto, besides corridors
//   porch     a roofed place with no outer wall, such as a veranda; the wall is between it and the rooms behind
// doors: entrances and dock doors by position (building.js adds the ordinary room doors). it: [x, z] of the main IT room on each floor.
// closets: every place floor 1 has network switches, when one is not enough for the cable runs; [x, z, floor] names one on another floor.
// look: dressing for the 3D view only (helipad, signs). No calculation reads it.
// aps: access points a designer adds on a floor ({ floor, room, x, z }) after the automatic first pass, where the prediction shows a gap.
import { iolaniPalace, independenceHall, whiteHouse } from './landmarks.js';
const R = (floor, name, archetype, x, z, w, d, o = {}) => ({ floor, name, archetype, x, z, w, d, ...o });
const pad = (n) => String(n).padStart(2, '0');
// n rooms side by side, numbered from `first`
const row = (f, prefix, arch, n, x0, z, w, d, first = 1, o = {}) => Array.from({ length: n }, (_, i) => R(f, `${prefix} ${f}${pad(first + i)}`, arch, x0 + i * w, z, w, d, o));
// Stairs on one side of the corridor (which runs from z = c0 to c1), an IT room and restrooms on the other, in a strip w wide at x. South rooms end at z1.
const core = (f, x, w, c0, c1, z1, z0 = 0) => [R(f, `Stairs ${f}`, 'stair', x, z0, w, c0 - z0), R(f, `IT room ${f}`, 'mechanical', x, c1, w / 2, z1 - c1), R(f, `Restrooms ${f}`, 'restroom', x + w / 2, c1, w / 2, z1 - c1)];
const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i + 1)).flat();
const shift = (rooms, dx, dz) => rooms.map((r) => ({ ...r, x: r.x + dx, z: r.z + dz }));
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

  stadium: () => { const f = 1; return { closets: [[4, 2], [82, 10], [158, 2], [2, 68], [161, 68], [2, 126], [82, 126], [161, 126]], aps: [{ room: 'Stairs NW', x: 8, z: 5 }, { room: 'Stairs NE', x: 156, z: 5 }], rooms: [
    ...Array.from({ length: 8 }, (_, i) => R(f, `Suite ${i + 1}`, 'office', 12 + i * 17.5, 0, 17.5, 8, { fixture: 'seating' })), R(f, 'Stairs NW', 'stair', 0, 0, 12, 8), R(f, 'Stairs NE', 'stair', 152, 0, 12, 8),
    R(f, 'North concourse', 'concourse', 0, 8, 164, 10, { clients: 600, fixture: 'benches' }), R(f, 'West concourse', 'concourse', 0, 18, 12, 100, { clients: 350, fixture: 'benches' }), R(f, 'East concourse', 'concourse', 152, 18, 12, 100, { clients: 350, fixture: 'benches' }), R(f, 'South concourse', 'concourse', 0, 118, 164, 10, { clients: 600, fixture: 'benches' }),
    R(f, 'Bowl', 'stadium', 12, 18, 140, 100, { clients: 3000 }), ...Array.from({ length: 6 }, (_, i) => R(f, `Concession ${i + 1}`, 'cafeteria', i * (164 / 6), 128, 164 / 6, 12, { clients: 150 }))],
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
  'school-grounds': schoolCampus, 'distribution-yard': yard, 'clinic-campus': clinic, 'hospital-campus': hospitalCampus,
  'iolani-palace': iolaniPalace, 'independence-hall': independenceHall, 'white-house': whiteHouse,
};

export function layoutFor(scenario, floors = 1) { return { doors: [], ...(T[scenario] ?? T.school)(floors) }; }
