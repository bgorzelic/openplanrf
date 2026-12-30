// Three famous buildings as project templates. Unlike the layouts in layouts.js, the rooms are real: they follow published plans of the building.
// Everything about the network is invented: access points, switches, IT rooms, channels, client counts. None of it describes equipment in the real building.
// Plan metres, as in layouts.js. Room edges are wall centre lines. A building has one storey height here, so real storeys of different heights are averaged.
//
// ʻIolani Palace, Honolulu (1882). Historic American Buildings Survey HI-1, measured 1966 for the National Park Service: plans on sheets 2 to 4, elevations on 6 to 9.
//   Public domain (work of the US government). Overall 139'7" x 99'3"; printed room sizes are followed to about 0.3 m. Rooms carry the names on the sheets; small rooms are joined.
// Independence Hall, Philadelphia (1753). Dimensions from Historic American Buildings Survey PA-1430. The steeple and the roof are drawn by eye. The wings and arcades are left out.
// The White House, Washington (1792 to 1829). No measured plan is used: the rooms are set out from published room sizes (Entrance Hall 31 x 44 ft, Cross Hall 18 x 80, Blue Room 30 x 40,
//   Green Room 28 x 22.5, State Dining Room 48 x 36) inside the published outline of the house. Only the rooms on the public tour are named. The private floors, the offices and
//   the rest of the ground floor are left out, not drawn as empty rooms, and nothing here says anything about security. Oval rooms are planned as rectangles.
//
// porch: a roofed place with no outer wall (building.js). masonry: inside walls are brick, not plasterboard. fixed: the building has the floors it has.
const R = (floor, name, archetype, x, z, w, d, o = {}) => ({ floor, name, archetype, x, z, w, d, ...o });
// A room given by its edges: left, top, right, bottom
const E = (f, name, arch, x0, z0, x1, z1, o) => R(f, name, arch, x0, z0, +(x1 - x0).toFixed(2), +(z1 - z0).toFixed(2), o);
const IT = 'IT room (invented)', hall = { open: 'hall', hall: true, fixture: 'none' }, lanai = { porch: true, hall: true, fixture: 'none' };

export function iolaniPalace() {
  const [W0, W1, X0, X1, X2, X3, Z0, Z1] = [0.3, 42.25, 3.84, 13.7, 16.82, 25.73, 3.86, 26.39], XR = 38.71, ZE = 29.95, [C0, C1] = [13.0, 17.25]; // the basement corridor
  const corners = (f, name) => [[W0, W0], [XR, W0], [W0, Z1], [XR, Z1]].map(([x, z], i) => E(f, `${name} ${f}${'ABCD'[i]}`, 'office', x, z, i % 2 ? W1 : X0, i > 1 ? ZE : Z0));
  const around = (f) => [E(f, `Front lanai ${f}`, 'corridor', X0, Z1, XR, ZE, lanai), E(f, `Rear lanai ${f}`, 'corridor', X0, W0, XR, Z0, lanai), E(f, `West lanai ${f}`, 'corridor', W0, Z0, X0, Z1, lanai), E(f, `East lanai ${f}`, 'corridor', XR, Z0, W1, Z1, lanai)];
  const b = [
    E(1, 'Basement corridor', 'corridor', W0, C0, W1, C1, { open: 'hall' }), E(1, 'Basement hall', 'corridor', X2, 6.5, X3, C0, { open: 'hall', fixture: 'none' }), E(1, 'Basement stairs', 'stair', 19.4, C1, 23.2, 22.6), E(1, 'Press room', 'office', X2, C1, 19.4, 26.39), E(1, 'Press room 2', 'office', 23.2, C1, X3, 26.39), E(1, 'Janitor', 'storage', 19.4, 22.6, 23.2, 26.39),
    E(1, 'Rear restrooms', 'restroom', X2, W0, X3, 6.5), E(1, 'Front restrooms', 'restroom', X2, 26.39, X3, ZE),
    E(1, 'West store', 'storage', W0, 4.1, 4.2, C0), E(1, 'Records office', 'office', 4.2, 4.1, 10.3, C0), E(1, 'File room', 'office', 10.3, 4.1, 14.2, C0), E(1, IT, 'mechanical', 14.2, 4.1, X2, C0),
    E(1, 'North office 1', 'office', W0, W0, 7, 4.1), E(1, 'North office 2', 'office', 7, W0, X2, 4.1),
    E(1, 'Basement office 1', 'office', X3, 4.1, 29, C0), E(1, 'Basement office 2', 'office', 29, 4.1, 32.2, C0), E(1, 'Basement office 3', 'office', 32.2, 4.1, 35.4, C0), E(1, 'East store', 'storage', 35.4, 4.1, 38.4, C0), E(1, 'Side entry', 'corridor', 38.4, 4.1, W1, C0, { open: 'hall', fixture: 'none' }), E(1, 'Rear office 1', 'office', X3, W0, 34, 4.1), E(1, 'Rear office 2', 'office', 34, W0, W1, 4.1),
    E(1, 'West office', 'office', W0, C1, 4.2, 26.39), E(1, 'Basement office 4', 'office', 4.2, C1, 10.3, 26.39), E(1, 'Store room 1', 'storage', 10.3, C1, 13.5, 26.39), E(1, 'Work room', 'office', 13.5, C1, X2, 26.39), E(1, 'Front office 1', 'office', W0, 26.39, 10.3, ZE), E(1, 'Front office 2', 'office', 10.3, 26.39, X2, ZE),
    E(1, 'Basement office 5', 'office', X3, C1, 29, 26.39), E(1, 'Store room 2', 'storage', 29, C1, 35.4, 26.39), E(1, 'Basement office 6', 'office', 35.4, C1, 38.4, 26.39), E(1, 'East office', 'office', 38.4, C1, W1, 26.39), E(1, "Women's lounge", 'office', X3, 26.39, 34, ZE), E(1, 'Front office 3', 'office', 34, 26.39, W1, ZE),
  ];
  const first = [...corners(2, 'Corner room'), ...around(2),
    E(2, 'Dining Room', 'office', X0, Z0, X1, 18.9, { fixture: 'meeting', clients: 60 }), E(2, 'Blue Room', 'office', X0, 18.9, X1, Z1, { fixture: 'parlour', clients: 30 }),
    E(2, 'Restrooms 2', 'restroom', X1, Z0, X2, 7.6), E(2, 'Pantry', 'storage', X1, 7.6, X2, 11.4), E(2, IT, 'mechanical', X1, 11.4, X2, 15), E(2, 'Service passage', 'corridor', X1, 15, X2, 18.9), E(2, 'Elevator 2', 'shaft', X1, 18.9, X2, 21.9), E(2, 'Cloak room', 'storage', X1, 21.9, X2, Z1),
    E(2, 'Central Hall', 'corridor', X2, 15.4, X3, Z1, hall), E(2, 'Grand stair 2', 'stair', 19.7, 6.6, 22.9, 15.4, { open: 'hall' }), E(2, 'Hall west of the stair', 'stair', X2, 6.6, 19.7, 15.4, hall), E(2, 'Hall east of the stair', 'stair', 22.9, 6.6, X3, 15.4, hall), E(2, 'Rear hall', 'corridor', X2, Z0, X3, 6.6, hall),
    E(2, 'Throne Room', 'auditorium', X3, Z0, XR, Z1, { fixture: 'throne', clients: 150 })];
  const second = [...corners(3, 'Corner office'), ...around(3),
    E(3, "Governor's office", 'office', X0, Z0, X1, 12, { fixture: 'parlour' }), E(3, 'Administrative offices', 'office', X0, 12, 8.3, 19), E(3, 'Reception room', 'office', 8.3, 12, X1, 19, { fixture: 'seating' }), E(3, 'Offices', 'office', X0, 19, X1, Z1),
    E(3, 'Restrooms 3', 'restroom', X1, Z0, X2, 7.4), E(3, 'Work area', 'office', X1, 7.4, X2, 13.4), E(3, 'West passage', 'corridor', X1, 13.4, X2, 15.6), E(3, 'Attic stair', 'stair', X1, 15.6, X2, 19), E(3, 'Elevator 3', 'shaft', X1, 19, X2, 22), E(3, IT, 'mechanical', X1, 22, X2, Z1),
    E(3, 'Upper Central Hall', 'library', X2, 10.4, X3, Z1, { ...hall, clients: 40, fixture: 'parlour' }), E(3, 'Grand stair 3', 'stair', X2, Z0, X3, 10.4, { open: 'hall' }),
    E(3, 'Offices east', 'office', X3, Z0, 32, 12), E(3, 'Corner office suite', 'office', 32, Z0, XR, 8.6), E(3, 'Supply', 'storage', 32, 8.6, XR, 12), E(3, 'Supplies', 'storage', X3, 12, 29, 15), E(3, 'East passage', 'corridor', X3, 15, 29, 16.6), E(3, 'Washroom', 'restroom', X3, 16.6, 29, 19), E(3, 'Secretarial staff', 'office', 29, 12, XR, 19),
    E(3, "Lieutenant Governor's office", 'office', X3, 19, 35, Z1, { fixture: 'parlour' }), E(3, 'Administrative assistant', 'office', 35, 19, XR, Z1)];
  const m = (X2 + X3) / 2, up = [2, 3].flatMap((floor) => [{ floor, at: [m, Z1], w: 1.8 }, { floor, at: [m, Z0], w: 1.8 }, ...(floor === 2 ? [-2.7, 2.7].flatMap((d) => [{ floor, at: [m + d, Z1], w: 1.2 }, { floor, at: [m + d, Z0], w: 1.2 }]) : [])]);
  return {
    name: 'ʻIolani Palace', masonry: true, it: [15.5, 8.5], closets: [[15.2, 8.5], [15, 13.2, 2], [15, 24.2, 3]], rooms: [...b, ...first, ...second], aps: [{ room: 'Basement stairs', x: 21.3, z: 21.5 }, { floor: 2, room: 'Cloak room', x: 15.2, z: 24.6 }, { floor: 3, room: 'Attic stair', x: 15.2, z: 17.2 }, { room: 'Front restrooms', x: 21.3, z: 28.2 }, { room: 'Rear restrooms', x: 21.3, z: 3.4 }, { room: "Women's lounge", x: 29.9, z: 28.2 }, { room: 'Basement office 3', x: 33.8, z: 8.5 }, { floor: 2, room: 'Pantry', x: 15.2, z: 9.5 }],
    doors: [{ at: [W0, 15.1], w: 1.8 }, { at: [W1, 15.1], w: 1.8 }, ...up, ...[7, 11, 16, 21].map((z) => ({ floor: 2, at: [X3, z], w: 1.4 })), { floor: 2, at: [8.8, 18.9], w: 3.4 }],
    look: { landmark: 'iolani-palace' },
  };
}

export function independenceHall() { // north is at the bottom of the sheet: Chestnut Street in front, the tower and the square behind
  const [X0, X1, X2, X3, T0, T1] = [-16.3, -3.36, 3.36, 16.3, -4.54, 4.54].map((x) => +(x + 22).toFixed(2)), [Z0, Z1, Z2, Z3] = [30, 39.2, 45.45, 51.85];
  const tower = (f) => [E(f, `Tower stairhall ${f}`, 'stair', T0, Z0 + 3, T1, Z1), E(f, `Tower lobby ${f}`, 'corridor', T0, Z0, 23.6, Z0 + 3, { fixture: 'none' }), E(f, f === 1 ? IT : `${IT} 2`, 'mechanical', 23.6, Z0, T1, Z0 + 3)];
  return {
    name: 'Independence Hall', masonry: true, it: [24.6, 31.4], closets: [[24.6, 31.4], [24.6, 31.4, 2]], aps: [{ room: 'Tower stairhall 1', x: 24.5, z: 36 }, { floor: 2, room: 'Tower stairhall 2', x: 19.5, z: 36 }, { floor: 2, room: 'IT room (invented) 2', x: 24.6, z: 32.5 }],
    rooms: [...tower(1), E(1, 'Assembly Room', 'auditorium', X0, Z1, X1, Z3, { fixture: 'assembly', clients: 80 }), E(1, 'Central Hall', 'corridor', X1, Z1, X2, Z3, { fixture: 'none' }), E(1, 'Supreme Court Room', 'auditorium', X2, Z1, X3, Z3, { fixture: 'assembly', clients: 80 }),
      ...tower(2), E(2, 'Long Gallery', 'library', X0, Z2, X3, Z3, { clients: 100, hall: true, fixture: 'parlour' }), E(2, 'Committee of the Assembly Chamber', 'office', X0, Z1, X1, Z2, { fixture: 'meeting' }), E(2, 'Upper lobby', 'corridor', X1, Z1, X2, Z2, { fixture: 'none' }), E(2, "Governor's Council Chamber", 'office', X2, Z1, X3, Z2, { fixture: 'meeting' }),
      R(1, 'Independence Square', 'courtyard', 4, 4, 36, 22)],
    doors: [{ at: [22, Z3], w: 1.8 }, { at: [20, Z0], w: 1.8 }, ...[1, 2].map((floor) => ({ floor, at: [22, Z1], w: 2.4, kind: 'open' })), { at: [X1, 45.5], w: 2.4 }, { at: [X2, 45.5], w: 2.4, kind: 'open' }, { floor: 2, at: [22, Z2], w: 2.4, kind: 'open' }],
    look: { landmark: 'independence-hall' },
  };
}

export function whiteHouse() { // north is at the top of the sheet; the South Portico faces the viewer
  const [X0, X1, X2, X3, X4, X5] = [0.3, 12.6, 20.5, 30.7, 38.6, 50.9], [H0, H1] = [18.65, 32.55], [Z0, Z1, Z2, Z3, ZB] = [0.3, 10.7, 16.7, 25.75, 28.9];
  const g = [E(1, 'Ground Floor Corridor', 'corridor', X1, Z1, X5, Z2), E(1, 'Library', 'library', X4, Z0, X5, Z1, { clients: 20 }), E(1, 'Map Room', 'office', X1, Z2, X2, Z3, { fixture: 'parlour' }), E(1, 'Diplomatic Reception Room', 'office', X2, Z2, X3, ZB, { fixture: 'parlour', clients: 30, hall: true }), E(1, 'China Room', 'office', X3, Z2, X4, Z3, { fixture: 'parlour' }), E(1, 'Vermeil Room', 'office', X4, Z2, X5, Z3, { fixture: 'parlour' }),
    E(1, 'Stairs', 'stair', H1, Z0, X4, 7.4), E(1, IT, 'mechanical', H1, 7.4, X4, Z1)];
  const s = [E(2, 'Entrance Hall', 'corridor', H0, Z0, H1, Z1, { ...hall, clients: 40 }), E(2, 'Cross Hall', 'corridor', X1, Z1, X4, Z2, hall), E(2, 'East Room', 'auditorium', X4, Z0, X5, Z3, { fixture: 'ballroom', clients: 200 }), E(2, 'Green Room', 'office', X3, Z2, X4, Z3, { fixture: 'parlour' }), E(2, 'Blue Room', 'office', X2, Z2, X3, ZB, { fixture: 'parlour', clients: 40 }), E(2, 'Red Room', 'office', X1, Z2, X2, Z3, { fixture: 'parlour' }),
    E(2, 'State Dining Room', 'cafeteria', X0, Z1 - 0.1, X1, Z3, { clients: 140, fixture: 'banquet' }), E(2, 'Pantry', 'storage', X0, Z0, 5.3, Z1 - 0.1), E(2, 'Family Dining Room', 'office', 5.3, Z0, X1, Z1 - 0.1, { fixture: 'meeting', clients: 20 }), E(2, 'Service passage', 'corridor', X1, Z0, H0, Z1), E(2, 'Grand Staircase', 'stair', H1, Z0, X4, 7.4), E(2, `${IT} 2`, 'mechanical', H1, 7.4, X4, Z1), E(2, 'North Portico', 'corridor', 19, -6.4, 32.2, Z0, { porch: true, hall: true, fixture: 'none' })];
  return {
    name: 'The White House', masonry: true, it: [35, 9], closets: [[34.6, 9], [34.6, 9, 2]], rooms: [...g, ...s], aps: [{ room: 'Stairs', x: 37, z: 5.5 }, { floor: 2, room: 'Grand Staircase', x: 34, z: 5.5 }, { floor: 2, room: 'Pantry', x: 2.8, z: 5.5 }],
    doors: [{ at: [25.6, ZB], w: 1.8 }, { floor: 2, at: [25.6, Z0], w: 2.4 }, { floor: 2, at: [X4, 13.7], w: 2.4 }, { floor: 2, at: [X1, 13.7], w: 1.8 }, { floor: 2, at: [X2, 21], w: 1.4 }, { floor: 2, at: [X3, 21], w: 1.4 }, { floor: 2, at: [X4, 21], w: 1.4 }, { floor: 2, at: [X1, 21], w: 1.4 }],
    look: { landmark: 'white-house' },
  };
}
