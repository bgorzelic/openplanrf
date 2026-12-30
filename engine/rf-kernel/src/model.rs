//! Direct-path multi-wall link model, revision `mw-direct/1`.
//!
//!   L = L_dist(d, f) + L_c + sum(wall crossings) + sum(slab crossings)          RSSI = P_tx + G_tx - L
//!
//! L_dist is free space, 20 log10(4 pi d f / c), or log-distance, L0 + 10 n log10(d / d0), with L0 the free-space loss at d0
//! unless one is given. Crossings come from intersecting the straight 3D segment AP -> receiver with every wall rectangle and
//! slab polygon. No reflection, diffraction, incidence-angle term, receive antenna gain or shadowing. Uncalibrated.
//!
//! Contact rules (one place, so SIMD or BVH versions can be tested against them):
//!   * a ray parallel to a wall, including one running along it, does not cross it;
//!   * the ends of the ray are excluded, the ends of a wall are included;
//!   * hits at the same point of the ray that are all wall ends (a corner) count once, with the largest loss;
//!   * a wall end that touches the middle of another wall (a T junction) adds nothing to that wall's crossing;
//!   * a crossing inside an opening takes the opening's loss (0 for an open aperture) instead of the wall's.

use crate::scene::Scene;

pub const MODEL_REVISION: &str = "mw-direct/1";
pub const SPEED_OF_LIGHT_M_S: f64 = 299_792_458.0;

/// Openplan's 1 m reference loss per band (engine/src/calibrate.mjs FSPL1) and its path-loss exponent (engine/src/rf.mjs).
/// Kept only to reproduce the existing predictor. Note the 6 GHz entry: free space at Openplan's own 6.5 GHz is 48.71 dB.
pub const OPENPLAN_FSPL1_DB: [(&str, f64); 3] = [("2.4", 40.2), ("5", 47.3), ("6", 48.2)];
pub const OPENPLAN_EXPONENT: f64 = 3.0;
/// The frequency Openplan uses for each band when it scales wall loss (engine/src/rf.mjs BAND_GHZ).
pub const OPENPLAN_BAND_MHZ: [(&str, f64); 3] = [("2.4", 2440.0), ("5", 5500.0), ("6", 6500.0)];

pub fn fspl_db(d_m: f64, f_mhz: f64) -> f64 {
    20.0 * (4.0 * std::f64::consts::PI * d_m * f_mhz * 1e6 / SPEED_OF_LIGHT_M_S).log10()
}

/// Band key for a carrier frequency. Wi-Fi allocations only; anything else is an error, not a guess.
pub fn band_of(f_mhz: f64) -> Result<&'static str, String> {
    if (2400.0..=2500.0).contains(&f_mhz) {
        Ok("2.4")
    } else if (5150.0..=5895.0).contains(&f_mhz) {
        Ok("5")
    } else if (5925.0..=7125.0).contains(&f_mhz) {
        Ok("6")
    } else {
        Err(format!("{f_mhz} MHz is outside the 2.4, 5 and 6 GHz Wi-Fi bands"))
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PathModel {
    FreeSpace,
    /// `l0_db`: loss at `d0_m`; None anchors it to free space at the job's frequency.
    LogDistance {
        l0_db: Option<f64>,
        d0_m: f64,
        n: f64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Options {
    pub path: PathModel,
    /// Distances below this are evaluated at this distance. A numerical convention for the near field, not physics.
    pub min_distance_m: f64,
    /// true: an opening applies only between its sill and head. false: it applies at any height (a plan-view gap).
    pub openings_3d: bool,
    /// L_c: fitted offset in dB, added to the loss. 0 until a survey fits it.
    pub offset_db: f64,
}

impl Options {
    pub fn free_space() -> Options {
        Options { path: PathModel::FreeSpace, min_distance_m: 1.0, openings_3d: true, offset_db: 0.0 }
    }
    pub fn log_distance(n: f64) -> Options {
        Options { path: PathModel::LogDistance { l0_db: None, d0_m: 1.0, n }, ..Options::free_space() }
    }
    /// The existing Openplan predictor's assumptions: its 1 m table, exponent 3 and plan-view openings.
    pub fn openplan_baseline(band: &str) -> Result<Options, String> {
        let l0 = OPENPLAN_FSPL1_DB.iter().find(|(b, _)| *b == band).ok_or_else(|| format!("no Openplan baseline for band {band}"))?.1;
        Ok(Options {
            path: PathModel::LogDistance { l0_db: Some(l0), d0_m: 1.0, n: OPENPLAN_EXPONENT },
            min_distance_m: 1.0,
            openings_3d: false,
            offset_db: 0.0,
        })
    }
    pub fn distance_loss_db(&self, d_m: f64, f_mhz: f64) -> f64 {
        let d = d_m.max(self.min_distance_m);
        match self.path {
            PathModel::FreeSpace => fspl_db(d, f_mhz),
            PathModel::LogDistance { l0_db, d0_m, n } => l0_db.unwrap_or_else(|| fspl_db(d0_m, f_mhz)) + 10.0 * n * (d / d0_m).log10(),
        }
    }
}

/// What the straight segment between two points passes through.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Obstruction {
    pub wall_db: f64,
    pub slab_db: f64,
    /// Wall crossings charged at the wall's own material (after corner merging).
    pub walls: u32,
    /// Crossings that fell inside an opening (open or with a leaf).
    pub openings: u32,
    pub slabs: u32,
    /// Points where the ray met a wall end (corner, T junction or free end) or the edge of an opening (a door jamb).
    /// Where this is non-zero the result depends on the contact rules above rather than on the geometry alone, so
    /// cross-model parity leaves those cells out and reports how many it left out.
    pub end_contacts: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Link {
    pub distance_m: f64,
    pub distance_loss_db: f64,
    pub obstruction: Obstruction,
    pub loss_db: f64,
}

const EPS_RAY: f64 = 1e-12; // ray parameter: ends excluded
const EPS_WALL: f64 = 1e-9; // wall parameter and metres: ends included
const EPS_PARALLEL: f64 = 1e-12; // |sin| of the angle between ray and wall in plan

struct Hit {
    t: f64,
    loss: f64,
    end: bool,
    jamb: bool,
    opening: bool,
}

fn in_polygon(p: [f64; 2], poly: &[[f64; 2]]) -> bool {
    let mut inside = false;
    let mut j = poly.len() - 1;
    for i in 0..poly.len() {
        let (a, b) = (poly[i], poly[j]);
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            inside = !inside;
        }
        j = i;
    }
    inside
}

pub fn obstruction(scene: &Scene, f_mhz: f64, tx: [f64; 3], rx: [f64; 3], opts: &Options) -> Obstruction {
    let d = [rx[0] - tx[0], rx[1] - tx[1], rx[2] - tx[2]];
    let plan_len = d[0].hypot(d[1]);
    let mut hits: Vec<Hit> = Vec::new();
    if plan_len > 0.0 {
        for w in &scene.walls {
            let e = [w.b[0] - w.a[0], w.b[1] - w.a[1]];
            let wall_len = e[0].hypot(e[1]);
            let den = d[0] * e[1] - d[1] * e[0];
            if den.abs() <= EPS_PARALLEL * plan_len * wall_len {
                continue;
            }
            let (ax, ay) = (w.a[0] - tx[0], w.a[1] - tx[1]);
            let t = (ax * e[1] - ay * e[0]) / den;
            let u = (ax * d[1] - ay * d[0]) / den;
            if t <= EPS_RAY || t >= 1.0 - EPS_RAY || !(-EPS_WALL..=1.0 + EPS_WALL).contains(&u) {
                continue;
            }
            let z = tx[2] + t * d[2];
            if z < w.z0 - EPS_WALL || z > w.z1 + EPS_WALL {
                continue;
            }
            let s = u.clamp(0.0, 1.0) * wall_len;
            let cut = w
                .openings
                .iter()
                .find(|o| s >= o.from_m - EPS_WALL && s <= o.to_m + EPS_WALL && (!opts.openings_3d || (z >= o.z0 - EPS_WALL && z <= o.z1 + EPS_WALL)));
            let (loss, opening) = match cut {
                Some(o) => (o.material.map_or(0.0, |m| scene.materials[m].loss_db(f_mhz)), true),
                None => (scene.materials[w.material].loss_db(f_mhz), false),
            };
            let jamb = w.openings.iter().any(|o| (s - o.from_m).abs() <= EPS_WALL || (s - o.to_m).abs() <= EPS_WALL);
            hits.push(Hit { t, loss, end: u <= EPS_WALL || u >= 1.0 - EPS_WALL, jamb, opening });
        }
    }
    hits.sort_by(|a, b| a.t.total_cmp(&b.t)); // stable: equal t keeps wall order

    let mut out = Obstruction::default();
    fn charge(out: &mut Obstruction, h: &Hit) {
        out.wall_db += h.loss;
        if h.opening {
            out.openings += 1
        } else {
            out.walls += 1
        }
    }
    let mut i = 0;
    while i < hits.len() {
        let mut j = i + 1;
        while j < hits.len() && (hits[j].t - hits[i].t) * plan_len < EPS_WALL {
            j += 1;
        }
        let group = &hits[i..j];
        let through = group.iter().filter(|h| !h.end).count();
        out.end_contacts += u32::from(through < group.len() || group.iter().any(|h| h.jamb));
        if through > 0 {
            group.iter().filter(|h| !h.end).for_each(|h| charge(&mut out, h)); // T junction: abutting wall ends add nothing
        } else if let Some(h) = group.iter().fold(None::<&Hit>, |best, h| if best.is_some_and(|b| b.loss >= h.loss) { best } else { Some(h) }) {
            charge(&mut out, h); // corner: once, largest loss
        }
        i = j;
    }

    for s in &scene.slabs {
        if (tx[2] - s.z_m) * (rx[2] - s.z_m) < 0.0 {
            let t = (s.z_m - tx[2]) / d[2];
            if in_polygon([tx[0] + t * d[0], tx[1] + t * d[1]], &s.polygon) {
                out.slab_db += scene.materials[s.material].loss_db(f_mhz);
                out.slabs += 1;
            }
        }
    }
    out
}

pub fn link(scene: &Scene, f_mhz: f64, tx: [f64; 3], rx: [f64; 3], opts: &Options) -> Link {
    let distance_m = ((rx[0] - tx[0]).powi(2) + (rx[1] - tx[1]).powi(2) + (rx[2] - tx[2]).powi(2)).sqrt();
    let distance_loss_db = opts.distance_loss_db(distance_m, f_mhz);
    let o = obstruction(scene, f_mhz, tx, rx, opts);
    Link { distance_m, distance_loss_db, obstruction: o, loss_db: distance_loss_db + opts.offset_db + o.wall_db + o.slab_db }
}
