//! Synthetic floor-plan generator, revision `gen-office/1`: a seed and a few sizes in, an `openplan.rf-scene/1` document out.
//!
//! Deterministic code, not a model: the same parameters give the same bytes on every platform. All geometry is integer
//! arithmetic on a 0.1 m lattice (AP positions on a 1 mm lattice) and is printed as exact decimals; no floating point and no
//! system randomness is involved. The scenes are invented. They exist to exercise the kernel on many layouts, not to resemble
//! any real building.
//!
//! Layout per floor: a concrete shell, one corridor along x at mid-depth, rooms on both sides separated by partitions
//! (some concrete), each room fronting the corridor with a plasterboard or glass wall and, when wide enough, one door
//! (open, or with a leaf). Floors are laid out independently. Upper floors sit on a slab; some buildings leave an atrium
//! at the east end where the slab is absent. APs go round-robin over floors, each in its own room while rooms last.
//! Door leaves never lose more than their host wall, so limiting openings to their height can only weaken a link.

pub const GENERATOR_REVISION: &str = "gen-office/1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GenParams {
    pub seed: u64,
    pub floors: u32,
    pub width_m: u32,
    pub depth_m: u32,
    pub aps: u32,
}

impl Default for GenParams {
    fn default() -> Self {
        GenParams { seed: 1, floors: 2, width_m: 40, depth_m: 24, aps: 5 }
    }
}

/// SplitMix64: small, well distributed, and identical everywhere.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    /// Uniform in [lo, hi], both included.
    fn range(&mut self, lo: i64, hi: i64) -> i64 {
        lo + ((u128::from(self.next()) * (hi - lo + 1) as u128) >> 64) as i64
    }
    fn chance(&mut self, percent: i64) -> bool {
        self.range(0, 99) < percent
    }
}

/// Decimetres as an exact decimal: 123 -> "12.3", 120 -> "12".
fn dm(v: i64) -> String {
    if v % 10 == 0 {
        format!("{}", v / 10)
    } else {
        format!("{}.{}", v / 10, v % 10)
    }
}
/// Millimetres as an exact decimal with three places.
fn mm(v: i64) -> String {
    format!("{}.{:03}", v / 1000, v % 1000)
}

struct Room {
    id: String,
    floor: u32,
    /// Decimetres: x0, y0, x1, y1.
    b: [i64; 4],
}

const MATERIALS: &str = r#"  "materials": {
    "plasterboard": { "loss_db_ref": 3.5, "ref_mhz": 5500, "freq_exponent": 0.9395, "openplan_material": "plasterboard",
      "basis": "Assumption: Openplan's default partition loss (explorer/src/rf.js DEFAULT_RF.wallDb). Exponent: ITU-R P.2040-4 Table 3 conductivity exponent d, as in engine/src/materials.mjs." },
    "concrete": { "loss_db_ref": 9, "ref_mhz": 5500, "freq_exponent": 0.7822, "openplan_material": "concrete",
      "basis": "Assumption: Openplan's uncalibrated block-wall default (engine/src/calibrate.mjs DEFAULTS.wall.block). Exponent: P.2040-4 Table 3." },
    "glass": { "loss_db_ref": 2, "ref_mhz": 5500, "freq_exponent": 1.3394, "openplan_material": "glass",
      "basis": "Assumption: Openplan's uncalibrated glass default (calibrate.mjs DEFAULTS.wall.glass). Exponent: P.2040-4 Table 3." },
    "wood": { "loss_db_ref": 3, "ref_mhz": 5500, "freq_exponent": 1.0718, "openplan_material": "wood",
      "basis": "Assumption: Openplan's uncalibrated door default (calibrate.mjs DEFAULTS.wall.door). Exponent: P.2040-4 Table 3." },
    "floor_slab": { "loss_db_ref": 13, "ref_mhz": 5500, "freq_exponent": 0,
      "basis": "Assumption: Openplan's per-floor loss, one figure for every band (explorer/src/rf.js DEFAULT_RF.floorDb)." }
  },
"#;

const MIN_ROOM_DM: i64 = 30;
const MAX_ROOM_DM: i64 = 90;
const DOOR_DM: i64 = 9;
const DOOR_HEAD_M: &str = "2.1";

pub fn generate(p: &GenParams) -> Result<String, String> {
    if !(1..=6).contains(&p.floors) || !(12..=200).contains(&p.width_m) || !(10..=100).contains(&p.depth_m) || !(1..=64).contains(&p.aps) {
        return Err("generator limits: floors 1..6, width 12..200 m, depth 10..100 m, aps 1..64".into());
    }
    let mut rng = Rng(p.seed);
    let (w, d) = (i64::from(p.width_m) * 10, i64::from(p.depth_m) * 10);
    let height = [30, 35, 40][rng.range(0, 2) as usize];
    let corridor = [20, 24, 30][rng.range(0, 2) as usize];
    let (cy0, cy1) = ((d - corridor) / 2, (d - corridor) / 2 + corridor);
    // The atrium is decided even for one floor, so the layout stream does not depend on the floor count's first draw.
    let atrium = if rng.chance(20) { rng.range(40, 80).min(w / 3) } else { 0 };

    let mut walls: Vec<String> = Vec::new();
    let mut rooms: Vec<Room> = Vec::new();
    for f in 1..=p.floors {
        let wall = |id: String, a: (i64, i64), b: (i64, i64), mat: &str, opening: Option<String>| {
            let tail = opening.map_or(String::new(), |o| format!(", \"openings\": [{o}]"));
            format!(
                "    {{ \"id\": \"{id}\", \"floor\": {f}, \"a\": [{}, {}], \"b\": [{}, {}], \"material\": \"{mat}\"{tail} }}",
                dm(a.0),
                dm(a.1),
                dm(b.0),
                dm(b.1)
            )
        };
        walls.push(wall(format!("f{f}-ext-s"), (0, 0), (w, 0), "concrete", None));
        walls.push(wall(format!("f{f}-ext-e"), (w, 0), (w, d), "concrete", None));
        walls.push(wall(format!("f{f}-ext-n"), (w, d), (0, d), "concrete", None));
        walls.push(wall(format!("f{f}-ext-w"), (0, d), (0, 0), "concrete", None));
        rooms.push(Room { id: format!("f{f}-corridor"), floor: f, b: [0, cy0, w, cy1] });
        for (side, y_front, y0, y1) in [("s", cy0, 0, cy0), ("n", cy1, cy1, d)] {
            let (mut x, mut i) = (0i64, 0);
            while x < w {
                let mut x1 = x + rng.range(MIN_ROOM_DM, MAX_ROOM_DM);
                if w - x1 < MIN_ROOM_DM {
                    x1 = w;
                }
                let front = if rng.chance(15) { "glass" } else { "plasterboard" };
                let len = x1 - x;
                let door = (len >= 16).then(|| {
                    let from = rng.range(3, len - DOOR_DM - 3);
                    let leaf = if rng.chance(50) { "null".to_string() } else { format!("\"{}\"", if front == "glass" { "glass" } else { "wood" }) };
                    format!(
                        "{{ \"id\": \"f{f}-{side}{i}-door\", \"from_m\": {}, \"to_m\": {}, \"sill_m\": 0, \"head_m\": {DOOR_HEAD_M}, \"material\": {leaf} }}",
                        dm(from),
                        dm(from + DOOR_DM)
                    )
                });
                walls.push(wall(format!("f{f}-{side}{i}-front"), (x, y_front), (x1, y_front), front, door));
                if x1 < w {
                    let mat = if rng.chance(20) { "concrete" } else { "plasterboard" };
                    walls.push(wall(format!("f{f}-{side}{i}-div"), (x1, y0), (x1, y1), mat, None));
                }
                rooms.push(Room { id: format!("f{f}-{side}{i}"), floor: f, b: [x, y0, x1, y1] });
                x = x1;
                i += 1;
            }
        }
    }

    // APs: floors round-robin; on each floor take unused rooms first, in a seeded order.
    let mut aps: Vec<String> = Vec::new();
    let mut used = vec![false; rooms.len()];
    for k in 0..p.aps {
        let f = k % p.floors + 1;
        let mut pool: Vec<usize> = (0..rooms.len()).filter(|&r| rooms[r].floor == f && !used[r]).collect();
        if pool.is_empty() {
            pool = (0..rooms.len()).filter(|&r| rooms[r].floor == f).collect();
        }
        let r = pool[rng.range(0, pool.len() as i64 - 1) as usize];
        used[r] = true;
        let [x0, y0, x1, y1] = rooms[r].b;
        // On a 10 mm lattice offset by 3 mm, at least 0.3 m clear of every wall of the room (lo, hi in decimetres,
        // positions in millimetres): rays to the 0.5 m cell centres then rarely pass exactly through a wall end.
        let pick = |rng: &mut Rng, lo: i64, hi: i64| rng.range((lo * 100 + 300) / 10, (hi * 100 - 300) / 10 - 1) * 10 + 3;
        let (x, y) = (pick(&mut rng, x0, x1), pick(&mut rng, y0, y1));
        aps.push(format!(
            "    {{ \"id\": \"AP-{}\", \"floor\": {f}, \"room\": \"{}\", \"pos\": [{}, {}], \"height_m\": {}, \"antenna\": \"omni\", \"tx_dbm\": {{ \"2.4\": 2, \"5\": 8, \"6\": 8 }}, \"gain_dbi\": {{ \"2.4\": 4.7, \"5\": 5.3, \"6\": 5.3 }} }}",
            k + 1,
            rooms[r].id,
            mm(x),
            mm(y),
            dm(height - 3)
        ));
    }

    let floors: Vec<String> =
        (1..=p.floors).map(|f| format!("    {{ \"id\": {f}, \"elevation_m\": {}, \"height_m\": {} }}", dm(i64::from(f - 1) * height), dm(height))).collect();
    let slabs: Vec<String> = (2..=p.floors)
        .map(|f| {
            let x1 = dm(w - atrium);
            format!(
                "    {{ \"id\": \"slab-f{f}\", \"elevation_m\": {}, \"material\": \"floor_slab\", \"polygon\": [[0, 0], [{x1}, 0], [{x1}, {}], [0, {}]] }}",
                dm(i64::from(f - 1) * height),
                dm(d),
                dm(d)
            )
        })
        .collect();
    let room_lines: Vec<String> = rooms
        .iter()
        .map(|r| format!("    {{ \"id\": \"{}\", \"floor\": {}, \"box\": [{}, {}, {}, {}] }}", r.id, r.floor, dm(r.b[0]), dm(r.b[1]), dm(r.b[2]), dm(r.b[3])))
        .collect();

    let mut o = String::new();
    o.push_str("{\n  \"schema\": \"openplan.rf-scene/1\",\n");
    o.push_str(&format!("  \"name\": \"gen-office-s{}-f{}-{}x{}-a{}\",\n", p.seed, p.floors, p.width_m, p.depth_m, p.aps));
    o.push_str(&format!("  \"revision\": \"{GENERATOR_REVISION}\",\n  \"synthetic\": true,\n"));
    o.push_str(&format!(
        "  \"generator\": {{ \"revision\": \"{GENERATOR_REVISION}\", \"seed\": {}, \"floors\": {}, \"width_m\": {}, \"depth_m\": {}, \"aps\": {}, \"atrium_m\": {} }},\n",
        p.seed,
        p.floors,
        p.width_m,
        p.depth_m,
        p.aps,
        dm(atrium)
    ));
    o.push_str("  \"notes\": [\n    \"Generated synthetic office. Not derived from any real building, customer plan or survey.\",\n");
    o.push_str("    \"Frame: building-local metres; x east, y north, z up from the floor 1 slab. box = [x0, y0, x1, y1].\"\n  ],\n");
    o.push_str(&format!("  \"bounds\": {{ \"x0\": 0, \"y0\": 0, \"x1\": {}, \"y1\": {} }},\n", p.width_m, p.depth_m));
    o.push_str(&format!("  \"floors\": [\n{}\n  ],\n", floors.join(",\n")));
    o.push_str(MATERIALS);
    o.push_str(&format!("  \"walls\": [\n{}\n  ],\n", walls.join(",\n")));
    o.push_str(&format!("  \"slabs\": [{}],\n", if slabs.is_empty() { String::new() } else { format!("\n{}\n  ", slabs.join(",\n")) }));
    o.push_str(&format!("  \"rooms\": [\n{}\n  ],\n", room_lines.join(",\n")));
    o.push_str(&format!("  \"aps\": [\n{}\n  ],\n", aps.join(",\n")));
    o.push_str("  \"radio_basis\": \"Tx: Openplan demo classroom profile. Gain: Openplan's reference AP peak gain, a typical-value assumption.\"\n}\n");
    Ok(o)
}
