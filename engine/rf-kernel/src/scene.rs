//! Scene: the geometry and radios one job runs against. Immutable once loaded.
//!
//! Coordinate frame: building-local Cartesian, metres. Plan axes are x (east) and y (north); z is up, 0 at the datum.
//! Openplan's explorer writes the same point as [x, height, z_plan]; the reference tool does that transform, nothing here does.
//! A wall is a vertical rectangle: a plan segment extruded over [z0, z1]. An opening is a cut-out of its host wall, given as a
//! distance range along the wall from `a` and a height range above the floor. A slab is a horizontal polygon at one elevation.

use crate::json::{self, Value};
use std::collections::BTreeMap;

pub const SCENE_SCHEMA: &str = "openplan.rf-scene/1";

#[derive(Debug, Clone)]
pub struct Material {
    pub id: String,
    /// Loss per crossing at `ref_mhz`, dB, normal incidence. Uncalibrated unless a survey says otherwise.
    pub loss_db_ref: f64,
    pub ref_mhz: f64,
    /// loss(f) = loss_db_ref * (f / ref_mhz)^freq_exponent. 0 keeps one figure for every frequency.
    pub freq_exponent: f64,
}

impl Material {
    pub fn loss_db(&self, f_mhz: f64) -> f64 {
        if self.freq_exponent == 0.0 {
            self.loss_db_ref
        } else {
            self.loss_db_ref * (f_mhz / self.ref_mhz).powf(self.freq_exponent)
        }
    }
}

#[derive(Debug, Clone)]
pub struct Floor {
    pub id: i64,
    pub elevation_m: f64,
    pub height_m: f64,
}

#[derive(Debug, Clone)]
pub struct Opening {
    pub id: String,
    /// Range along the host wall, metres from `a`.
    pub from_m: f64,
    pub to_m: f64,
    /// Absolute z range of the cut-out.
    pub z0: f64,
    pub z1: f64,
    /// None = open aperture (no loss). Some = a leaf of that material (a closed door, a window).
    pub material: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct Wall {
    pub id: String,
    pub floor: usize,
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub z0: f64,
    pub z1: f64,
    pub material: usize,
    pub openings: Vec<Opening>,
}

#[derive(Debug, Clone)]
pub struct Slab {
    pub id: String,
    pub z_m: f64,
    pub polygon: Vec<[f64; 2]>,
    pub material: usize,
}

#[derive(Debug, Clone)]
pub struct Ap {
    pub id: String,
    pub floor: usize,
    /// Absolute position of the antenna phase centre: [x, y, z].
    pub pos: [f64; 3],
    /// Conducted power and peak gain per band key ("2.4", "5", "6").
    pub tx_dbm: BTreeMap<String, f64>,
    pub gain_dbi: BTreeMap<String, f64>,
}

#[derive(Debug, Clone)]
pub struct Scene {
    pub name: String,
    pub revision: String,
    /// [x0, y0, x1, y1]
    pub bounds: [f64; 4],
    pub floors: Vec<Floor>,
    pub materials: Vec<Material>,
    pub walls: Vec<Wall>,
    pub slabs: Vec<Slab>,
    pub aps: Vec<Ap>,
    /// FNV-1a 64 of the scene file bytes: a change detector for cached grids, not a security hash.
    pub source_fnv1a64: u64,
}

pub fn fnv1a64(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3))
}

fn num(v: &Value, key: &str, ctx: &str) -> Result<f64, String> {
    v.get(key).and_then(Value::as_f64).ok_or_else(|| format!("{ctx}: \"{key}\" must be a number"))
}
fn opt_num(v: &Value, key: &str, ctx: &str) -> Result<Option<f64>, String> {
    match v.get(key) {
        None => Ok(None),
        Some(x) if x.is_null() => Ok(None),
        Some(x) => x.as_f64().map(Some).ok_or_else(|| format!("{ctx}: \"{key}\" must be a number")),
    }
}
fn text(v: &Value, key: &str, ctx: &str) -> Result<String, String> {
    v.get(key).and_then(Value::as_str).map(str::to_string).ok_or_else(|| format!("{ctx}: \"{key}\" must be a string"))
}
fn list<'a>(v: &'a Value, key: &str, ctx: &str) -> Result<&'a [Value], String> {
    match v.get(key) {
        None => Ok(&[]),
        Some(x) => x.as_arr().ok_or_else(|| format!("{ctx}: \"{key}\" must be an array")),
    }
}
fn point2(v: &Value, ctx: &str) -> Result<[f64; 2], String> {
    match v.as_arr() {
        Some([x, y]) => match (x.as_f64(), y.as_f64()) {
            (Some(x), Some(y)) => Ok([x, y]),
            _ => Err(format!("{ctx}: a point is [x, y] in metres")),
        },
        _ => Err(format!("{ctx}: a point is [x, y] in metres")),
    }
}
fn band_map(v: &Value, key: &str, ctx: &str) -> Result<BTreeMap<String, f64>, String> {
    let o = v.get(key).and_then(Value::as_obj).ok_or_else(|| format!("{ctx}: \"{key}\" must be an object keyed by band"))?;
    let mut m = BTreeMap::new();
    for (k, x) in o {
        if !matches!(k.as_str(), "2.4" | "5" | "6") {
            return Err(format!("{ctx}: \"{key}\" has unknown band \"{k}\" (use 2.4, 5, 6)"));
        }
        m.insert(k.clone(), x.as_f64().ok_or_else(|| format!("{ctx}: \"{key}\".\"{k}\" must be a number"))?);
    }
    Ok(m)
}

impl Scene {
    pub fn from_json_str(src: &str) -> Result<Scene, String> {
        let v = json::parse(src)?;
        let schema = text(&v, "schema", "scene")?;
        if schema != SCENE_SCHEMA {
            return Err(format!("scene: schema \"{schema}\" is not \"{SCENE_SCHEMA}\""));
        }
        let b = v.get("bounds").ok_or("scene: \"bounds\" is required")?;
        let bounds = [num(b, "x0", "bounds")?, num(b, "y0", "bounds")?, num(b, "x1", "bounds")?, num(b, "y1", "bounds")?];
        if !(bounds[2] > bounds[0] && bounds[3] > bounds[1]) {
            return Err("bounds: x1 > x0 and y1 > y0 are required".into());
        }

        let mut floors = Vec::new();
        for f in list(&v, "floors", "scene")? {
            let id = num(f, "id", "floor")?;
            if id.fract() != 0.0 {
                return Err("floor: \"id\" must be an integer".into());
            }
            let fl = Floor { id: id as i64, elevation_m: num(f, "elevation_m", "floor")?, height_m: num(f, "height_m", "floor")? };
            if !(fl.height_m > 0.0) {
                return Err(format!("floor {}: height_m must be positive", fl.id));
            }
            if floors.iter().any(|e: &Floor| e.id == fl.id) {
                return Err(format!("floor {}: duplicate id", fl.id));
            }
            floors.push(fl);
        }
        if floors.is_empty() {
            return Err("scene: at least one floor is required".into());
        }
        let floor_ix = |id: f64, ctx: &str| floors.iter().position(|f| f.id as f64 == id).ok_or_else(|| format!("{ctx}: floor {id} is not defined"));

        let mut materials: Vec<Material> = Vec::new();
        for (id, m) in v.get("materials").and_then(Value::as_obj).ok_or("scene: \"materials\" must be an object")? {
            let ctx = format!("material {id}");
            let mat = Material {
                id: id.clone(),
                loss_db_ref: num(m, "loss_db_ref", &ctx)?,
                ref_mhz: num(m, "ref_mhz", &ctx)?,
                freq_exponent: opt_num(m, "freq_exponent", &ctx)?.unwrap_or(0.0),
            };
            if !(mat.loss_db_ref >= 0.0) || !(mat.ref_mhz > 0.0) {
                return Err(format!("{ctx}: loss_db_ref must be >= 0 and ref_mhz > 0"));
            }
            materials.push(mat);
        }
        let mat_ix = |name: &str, ctx: &str| materials.iter().position(|m| m.id == name).ok_or_else(|| format!("{ctx}: material \"{name}\" is not defined"));

        let mut walls = Vec::new();
        for w in list(&v, "walls", "scene")? {
            let id = text(w, "id", "wall")?;
            let ctx = format!("wall {id}");
            let fi = floor_ix(num(w, "floor", &ctx)?, &ctx)?;
            let fl = &floors[fi];
            let a = point2(w.get("a").ok_or_else(|| format!("{ctx}: \"a\" is required"))?, &ctx)?;
            let b2 = point2(w.get("b").ok_or_else(|| format!("{ctx}: \"b\" is required"))?, &ctx)?;
            let len = (b2[0] - a[0]).hypot(b2[1] - a[1]);
            if !(len > 1e-6) {
                return Err(format!("{ctx}: zero-length wall"));
            }
            let z0 = fl.elevation_m + opt_num(w, "base_m", &ctx)?.unwrap_or(0.0);
            let z1 = fl.elevation_m + opt_num(w, "top_m", &ctx)?.unwrap_or(fl.height_m);
            if !(z1 > z0) {
                return Err(format!("{ctx}: top_m must be above base_m"));
            }
            let mut openings: Vec<Opening> = Vec::new();
            for o in list(w, "openings", &ctx)? {
                let oid = text(o, "id", &ctx)?;
                let octx = format!("{ctx} opening {oid}");
                let (from_m, to_m) = (num(o, "from_m", &octx)?, num(o, "to_m", &octx)?);
                if !(from_m >= 0.0 && to_m > from_m && to_m <= len + 1e-9) {
                    return Err(format!("{octx}: needs 0 <= from_m < to_m <= wall length ({len:.3} m)"));
                }
                if openings.iter().any(|e| from_m < e.to_m && e.from_m < to_m) {
                    return Err(format!("{octx}: overlaps another opening in the same wall"));
                }
                let (oz0, oz1) = (fl.elevation_m + opt_num(o, "sill_m", &octx)?.unwrap_or(0.0), fl.elevation_m + num(o, "head_m", &octx)?);
                if !(oz1 > oz0) {
                    return Err(format!("{octx}: head_m must be above sill_m"));
                }
                let material = match o.get("material") {
                    None => None,
                    Some(x) if x.is_null() => None,
                    Some(x) => Some(mat_ix(x.as_str().ok_or_else(|| format!("{octx}: \"material\" must be a string or null"))?, &octx)?),
                };
                openings.push(Opening { id: oid, from_m, to_m, z0: oz0, z1: oz1, material });
            }
            walls.push(Wall { material: mat_ix(&text(w, "material", &ctx)?, &ctx)?, id, floor: fi, a, b: b2, z0, z1, openings });
        }

        let mut slabs = Vec::new();
        for s in list(&v, "slabs", "scene")? {
            let id = text(s, "id", "slab")?;
            let ctx = format!("slab {id}");
            let polygon = list(s, "polygon", &ctx)?.iter().map(|p| point2(p, &ctx)).collect::<Result<Vec<_>, _>>()?;
            if polygon.len() < 3 {
                return Err(format!("{ctx}: polygon needs at least 3 points"));
            }
            slabs.push(Slab { z_m: num(s, "elevation_m", &ctx)?, polygon, material: mat_ix(&text(s, "material", &ctx)?, &ctx)?, id });
        }

        let mut aps: Vec<Ap> = Vec::new();
        for a in list(&v, "aps", "scene")? {
            let id = text(a, "id", "ap")?;
            let ctx = format!("ap {id}");
            if aps.iter().any(|e| e.id == id) {
                return Err(format!("{ctx}: duplicate id"));
            }
            if let Some(ant) = a.get("antenna") {
                if ant.as_str() != Some("omni") {
                    return Err(format!("{ctx}: only \"omni\" antennas are modelled in this revision; directional patterns are not silently ignored"));
                }
            }
            let fi = floor_ix(num(a, "floor", &ctx)?, &ctx)?;
            let p = point2(a.get("pos").ok_or_else(|| format!("{ctx}: \"pos\" is required"))?, &ctx)?;
            let h = num(a, "height_m", &ctx)?;
            aps.push(Ap {
                id,
                floor: fi,
                pos: [p[0], p[1], floors[fi].elevation_m + h],
                tx_dbm: band_map(a, "tx_dbm", &ctx)?,
                gain_dbi: band_map(a, "gain_dbi", &ctx)?,
            });
        }

        Ok(Scene {
            name: text(&v, "name", "scene")?,
            revision: v.get("revision").and_then(Value::as_str).unwrap_or("").to_string(),
            bounds,
            floors,
            materials,
            walls,
            slabs,
            aps,
            source_fnv1a64: fnv1a64(src.as_bytes()),
        })
    }

    pub fn floor_index(&self, id: i64) -> Option<usize> {
        self.floors.iter().position(|f| f.id == id)
    }
}
