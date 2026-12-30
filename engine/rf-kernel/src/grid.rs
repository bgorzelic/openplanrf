//! Per-AP RSSI grid for one floor, receiver height and frequency, and its JSON export.
//! Single-threaded and order-fixed: the same scene and request always produce the same bytes.

use crate::json::{fixed, quote};
use crate::model::{self, band_of, Options, PathModel, MODEL_REVISION};
use crate::scene::Scene;

pub const GRID_SCHEMA: &str = "openplan.rf-grid/1";

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Request {
    pub f_mhz: f64,
    /// Floor id the receiver stands on.
    pub rx_floor: i64,
    /// Receiver height above that floor, metres.
    pub rx_height_m: f64,
    pub cell_m: f64,
    pub opts: Options,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ApLayer {
    pub id: String,
    pub floor: i64,
    pub eirp_dbm: f64,
    /// Row-major, y outer: index = j * nx + i, cell centre (x0 + (i + 0.5) cell, y0 + (j + 0.5) cell).
    pub rssi_dbm: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Grid {
    pub band: &'static str,
    pub x0: f64,
    pub y0: f64,
    pub cell_m: f64,
    pub nx: usize,
    pub ny: usize,
    pub rx_z_m: f64,
    pub aps: Vec<ApLayer>,
}

impl Grid {
    pub fn centre(&self, i: usize, j: usize) -> [f64; 2] {
        [self.x0 + (i as f64 + 0.5) * self.cell_m, self.y0 + (j as f64 + 0.5) * self.cell_m]
    }
}

pub fn compute(scene: &Scene, req: &Request) -> Result<Grid, String> {
    let band = band_of(req.f_mhz)?;
    if !(req.cell_m > 0.0) || !(req.rx_height_m >= 0.0) || !(req.opts.min_distance_m > 0.0) {
        return Err("cell size and minimum distance must be positive, receiver height non-negative".into());
    }
    let fi = scene.floor_index(req.rx_floor).ok_or_else(|| format!("receiver floor {} is not in the scene", req.rx_floor))?;
    let floor = &scene.floors[fi];
    if req.rx_height_m >= floor.height_m {
        return Err(format!("receiver height {} m is not below the floor height {} m", req.rx_height_m, floor.height_m));
    }
    let rx_z = floor.elevation_m + req.rx_height_m;
    let [x0, y0, x1, y1] = scene.bounds;
    let nx = (((x1 - x0) / req.cell_m) - 1e-9).ceil().max(1.0) as usize;
    let ny = (((y1 - y0) / req.cell_m) - 1e-9).ceil().max(1.0) as usize;
    if nx.checked_mul(ny).is_none_or(|n| n > 16_000_000) {
        return Err("grid is larger than 16 million cells; raise the cell size".into());
    }
    let mut grid = Grid { band, x0, y0, cell_m: req.cell_m, nx, ny, rx_z_m: rx_z, aps: Vec::with_capacity(scene.aps.len()) };
    for ap in &scene.aps {
        let tx = *ap.tx_dbm.get(band).ok_or_else(|| format!("ap {}: no tx_dbm for band {band}", ap.id))?;
        let gain = *ap.gain_dbi.get(band).ok_or_else(|| format!("ap {}: no gain_dbi for band {band}", ap.id))?;
        let eirp = tx + gain;
        let mut rssi = Vec::with_capacity(nx * ny);
        for j in 0..ny {
            for i in 0..nx {
                let c = grid.centre(i, j);
                rssi.push(eirp - model::link(scene, req.f_mhz, ap.pos, [c[0], c[1], rx_z], &req.opts).loss_db);
            }
        }
        grid.aps.push(ApLayer { id: ap.id.clone(), floor: scene.floors[ap.floor].id, eirp_dbm: eirp, rssi_dbm: rssi });
    }
    Ok(grid)
}

fn num(x: f64) -> Result<String, String> {
    // Shortest round-trip form for configuration values; fixed decimals are used for results.
    if x.is_finite() {
        Ok(format!("{x}"))
    } else {
        Err(format!("non-finite value {x} cannot be written as JSON"))
    }
}

/// Assumption lines carried with every export, so a dBm figure never travels without them.
pub fn assumptions(scene: &Scene, req: &Request) -> Vec<String> {
    let path = match req.opts.path {
        PathModel::FreeSpace => "Distance loss: free space, 20 log10(4 pi d f / c).".to_string(),
        PathModel::LogDistance { l0_db: None, d0_m, n } => format!("Distance loss: log-distance, exponent {n}, anchored to free space at {d0_m} m."),
        PathModel::LogDistance { l0_db: Some(l0), d0_m, n } => {
            format!("Distance loss: log-distance, exponent {n}, {l0} dB at {d0_m} m (given, not derived from the frequency).")
        }
    };
    vec![
        "Uncalibrated: no survey has fitted or validated these levels. Material and slab losses are assumptions recorded in the scene.".to_string(),
        "Direct path only: straight line from each AP to each cell; no reflection, diffraction or incidence-angle dependence.".to_string(),
        path,
        format!("Distances under {} m are evaluated at {} m (a rendering convention for the near field).", req.opts.min_distance_m, req.opts.min_distance_m),
        if req.opts.openings_3d {
            "Openings apply between their sill and head; a ray above a door head crosses the wall.".to_string()
        } else {
            "Openings apply at any height (plan-view gaps).".to_string()
        },
        "Omnidirectional APs at peak gain in every direction; receiver gain 0 dBi; no shadowing or fading margin.".to_string(),
        format!(
            "Wall loss scales with frequency per material from its reference frequency; {} walls, {} slabs, {} APs in the scene.",
            scene.walls.len(),
            scene.slabs.len(),
            scene.aps.len()
        ),
        "Every cell in the scene bounds is evaluated, including cells inside walls or outside rooms.".to_string(),
    ]
}

pub fn to_json(scene: &Scene, req: &Request, g: &Grid) -> Result<String, String> {
    let mut o = String::new();
    let model = match req.opts.path {
        PathModel::FreeSpace => "{\"distance\":\"free-space\"".to_string(),
        PathModel::LogDistance { l0_db, d0_m, n } => format!(
            "{{\"distance\":\"log-distance\",\"exponent\":{},\"d0_m\":{},\"l0_db\":{}",
            num(n)?,
            num(d0_m)?,
            match l0_db {
                Some(v) => num(v)?,
                None => num(model::fspl_db(d0_m, req.f_mhz))?,
            }
        ),
    };
    o.push_str("{\n");
    o.push_str(&format!("  \"schema\": {},\n", quote(GRID_SCHEMA)));
    o.push_str("  \"calibration\": \"uncalibrated\",\n");
    o.push_str(&format!(
        "  \"kernel\": {{\"name\":\"openplan-rf-kernel\",\"version\":{},\"model_revision\":{}}},\n",
        quote(env!("CARGO_PKG_VERSION")),
        quote(MODEL_REVISION)
    ));
    o.push_str(&format!(
        "  \"model\": {},\"offset_db\":{},\"min_distance_m\":{},\"openings\":{}}},\n",
        model,
        num(req.opts.offset_db)?,
        num(req.opts.min_distance_m)?,
        quote(if req.opts.openings_3d { "3d" } else { "plan" })
    ));
    o.push_str(&format!(
        "  \"scene\": {{\"name\":{},\"revision\":{},\"fnv1a64\":\"{:016x}\"}},\n",
        quote(&scene.name),
        quote(&scene.revision),
        scene.source_fnv1a64
    ));
    o.push_str(&format!("  \"frequency_mhz\": {},\n  \"band\": {},\n", num(req.f_mhz)?, quote(g.band)));
    o.push_str(&format!("  \"rx\": {{\"floor\":{},\"height_m\":{},\"z_m\":{}}},\n", req.rx_floor, num(req.rx_height_m)?, num(g.rx_z_m)?));
    o.push_str("  \"frame\": \"building-local metres; x east, y north, z up\",\n");
    o.push_str(&format!(
        "  \"grid\": {{\"x0\":{},\"y0\":{},\"cell_m\":{},\"nx\":{},\"ny\":{},\"order\":\"row-major, y outer; cell centre = (x0 + (i + 0.5) cell_m, y0 + (j + 0.5) cell_m)\"}},\n",
        num(g.x0)?,
        num(g.y0)?,
        num(g.cell_m)?,
        g.nx,
        g.ny
    ));
    o.push_str("  \"units\": {\"rssi\":\"dBm\",\"eirp\":\"dBm\"},\n");
    o.push_str("  \"assumptions\": [\n");
    let a = assumptions(scene, req);
    for (k, line) in a.iter().enumerate() {
        o.push_str(&format!("    {}{}\n", quote(line), if k + 1 < a.len() { "," } else { "" }));
    }
    o.push_str("  ],\n  \"aps\": [\n");
    for (k, ap) in g.aps.iter().enumerate() {
        o.push_str(&format!("    {{\"id\":{},\"floor\":{},\"eirp_dbm\":{},\"rssi_dbm\":[", quote(&ap.id), ap.floor, fixed(ap.eirp_dbm, 3)?));
        for (c, v) in ap.rssi_dbm.iter().enumerate() {
            if c > 0 {
                o.push(',');
            }
            o.push_str(&fixed(*v, 3)?);
        }
        o.push_str(if k + 1 < g.aps.len() { "]},\n" } else { "]}\n" });
    }
    o.push_str("  ]\n}\n");
    Ok(o)
}
