//! Compare the kernel with a reference grid produced by Openplan's existing JavaScript predictor
//! (tools/openplan-reference.mjs writes it). The reference carries the predictor's own 1 m loss and exponent per band,
//! so the kernel is run under those numbers and any difference left over is geometry.

use crate::grid::{self, Request};
use crate::json::Value;
use crate::model::{self, Options, PathModel};
use crate::scene::Scene;

pub const REFERENCE_SCHEMA: &str = "openplan.rf-reference/1";

#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub band: String,
    pub ap: String,
    /// AP and receiver on the same floor: the two models share every assumption there when openings are plan-view.
    pub same_floor: bool,
    pub cells: usize,
    /// Kernel minus reference, dB.
    pub max_abs_db: f64,
    pub mean_db: f64,
    /// Compared cells differing by more than the reference's rounding.
    pub differing: usize,
    /// Cells left out because their ray touches a wall end or a door jamb, where the two models use different contact
    /// conventions (Openplan's segment test is strict at both ends; see the contact rules in model.rs).
    pub skipped: usize,
}

fn need<'a>(v: &'a Value, key: &str) -> Result<&'a Value, String> {
    v.get(key).ok_or_else(|| format!("reference: \"{key}\" is missing"))
}
fn numf(v: &Value, key: &str) -> Result<f64, String> {
    need(v, key)?.as_f64().ok_or_else(|| format!("reference: \"{key}\" must be a number"))
}

/// Half a unit in the last written decimal, plus float slack.
pub fn tolerance_db(reference: &Value) -> Result<f64, String> {
    Ok(0.5 * 10f64.powf(-numf(reference, "decimals")?) + 1e-9)
}

pub fn compare(scene: &Scene, reference: &Value, openings_3d: bool) -> Result<Vec<Row>, String> {
    if need(reference, "schema")?.as_str() != Some(REFERENCE_SCHEMA) {
        return Err(format!("reference: schema is not \"{REFERENCE_SCHEMA}\""));
    }
    let rscene = need(reference, "scene")?;
    if need(rscene, "name")?.as_str() != Some(scene.name.as_str()) || need(rscene, "revision")?.as_str() != Some(scene.revision.as_str()) {
        return Err("reference was generated from a different scene name or revision; regenerate it".into());
    }
    let (rx, g) = (need(reference, "rx")?, need(reference, "grid")?);
    let tol = tolerance_db(reference)?;
    let mut rows = Vec::new();
    for b in need(reference, "bands")?.as_arr().ok_or("reference: \"bands\" must be an array")? {
        let band = need(b, "band")?.as_str().ok_or("reference: band must be a string")?;
        let req = Request {
            f_mhz: numf(b, "frequency_mhz")?,
            rx_floor: numf(rx, "floor")? as i64,
            rx_height_m: numf(rx, "height_m")?,
            cell_m: numf(g, "cell_m")?,
            opts: Options {
                path: PathModel::LogDistance { l0_db: Some(numf(b, "l0_db")?), d0_m: 1.0, n: numf(b, "exponent")? },
                min_distance_m: 1.0,
                openings_3d,
                offset_db: 0.0,
            },
        };
        let out = grid::compute(scene, &req)?;
        if out.band != band || out.nx as f64 != numf(g, "nx")? || out.ny as f64 != numf(g, "ny")? || out.x0 != numf(g, "x0")? || out.y0 != numf(g, "y0")? {
            return Err(format!("reference band {band}: grid or band does not match the scene"));
        }
        let raps = need(b, "aps")?.as_arr().ok_or("reference: \"aps\" must be an array")?;
        if raps.len() != out.aps.len() {
            return Err(format!("reference band {band}: {} APs, scene has {}", raps.len(), out.aps.len()));
        }
        for (layer, r) in out.aps.iter().zip(raps) {
            if need(r, "id")?.as_str() != Some(layer.id.as_str()) {
                return Err(format!("reference band {band}: AP order differs at {}", layer.id));
            }
            let vals = need(r, "rssi_dbm")?.as_arr().ok_or("reference: rssi_dbm must be an array")?;
            if vals.len() != layer.rssi_dbm.len() {
                return Err(format!("reference band {band} {}: {} cells, kernel has {}", layer.id, vals.len(), layer.rssi_dbm.len()));
            }
            let ap = scene.aps.iter().find(|a| a.id == layer.id).ok_or("reference: AP missing from the scene")?;
            let (mut max_abs, mut sum, mut differing, mut skipped) = (0f64, 0f64, 0usize, 0usize);
            for (c, (k, v)) in layer.rssi_dbm.iter().zip(vals).enumerate() {
                let p = out.centre(c % out.nx, c / out.nx);
                if model::obstruction(scene, req.f_mhz, ap.pos, [p[0], p[1], out.rx_z_m], &req.opts).end_contacts > 0 {
                    skipped += 1;
                    continue;
                }
                let d = k - v.as_f64().ok_or("reference: rssi_dbm holds a non-number")?;
                max_abs = max_abs.max(d.abs());
                sum += d;
                differing += usize::from(d.abs() > tol);
            }
            let compared = vals.len() - skipped;
            rows.push(Row {
                band: band.to_string(),
                ap: layer.id.clone(),
                same_floor: layer.floor == req.rx_floor,
                cells: compared,
                max_abs_db: max_abs,
                mean_db: if compared > 0 { sum / compared as f64 } else { 0.0 },
                differing,
                skipped,
            });
        }
    }
    Ok(rows)
}

pub fn table(rows: &[Row]) -> String {
    let mut s = String::from("band  ap        floor   cells  skipped  differing  max |d| dB   mean d dB\n");
    for r in rows {
        s.push_str(&format!(
            "{:<5} {:<9} {:<7} {:>5}  {:>7}  {:>9}  {:>10.4}  {:>10.4}\n",
            r.band,
            r.ap,
            if r.same_floor { "same" } else { "other" },
            r.cells,
            r.skipped,
            r.differing,
            r.max_abs_db,
            r.mean_db
        ));
    }
    s
}
