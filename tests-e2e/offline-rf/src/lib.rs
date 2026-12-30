use serde::{Deserialize, Serialize};
use std::{collections::HashSet, error::Error};

type Point = [f64; 3];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Floorplan {
    id: String,
    band: String,
    reference_loss_db: f64,
    path_loss_exponent: f64,
    grid: Grid,
    aps: Vec<AccessPoint>,
    obstacles: Vec<Obstacle>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Grid {
    origin_m: Point,
    step_m: f64,
    columns: usize,
    rows: usize,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AccessPoint {
    id: String,
    position_m: Point,
    tx_dbm: f64,
    gain_dbi: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Obstacle {
    min_m: Point,
    max_m: Point,
    loss_db: f64,
}

#[derive(Serialize)]
pub struct Prediction<'a> {
    schema_version: u32,
    floorplan_id: &'a str,
    model: &'static str,
    calibration: &'static str,
    band: &'a str,
    reference_loss_db: f64,
    path_loss_exponent: f64,
    grid: &'a Grid,
    aps: Vec<Layer<'a>>,
}

#[derive(Serialize)]
struct Layer<'a> {
    id: &'a str,
    rssi_dbm: Vec<f64>,
}

impl Obstacle {
    // Intersect the open interior with the segment parameter interval [0, 1].
    // Boundary-only contacts and endpoint touches do not contribute loss.
    fn crosses(&self, start: Point, end: Point) -> bool {
        let (mut enter, mut exit) = (0.0_f64, 1.0_f64);
        for axis in 0..3 {
            let delta = end[axis] - start[axis];
            let min = self.min_m[axis];
            let max = self.max_m[axis];
            if delta == 0.0 {
                if start[axis] <= min || start[axis] >= max {
                    return false;
                }
                continue;
            }
            let a = (min - start[axis]) / delta;
            let b = (max - start[axis]) / delta;
            enter = enter.max(a.min(b));
            exit = exit.min(a.max(b));
            if enter >= exit {
                return false;
            }
        }
        start != end
    }
}

impl Floorplan {
    pub fn predict(&self) -> Result<Prediction<'_>, Box<dyn Error>> {
        let grid = &self.grid;
        let cells = grid
            .columns
            .checked_mul(grid.rows)
            .ok_or("grid size overflow")?;
        if cells == 0 || grid.step_m <= 0.0 || self.aps.is_empty() || self.id.trim().is_empty() {
            return Err(
                "floorplan ID, at least one AP, and a positive grid size and step are required"
                    .into(),
            );
        }
        if cells
            .checked_mul(self.aps.len())
            .is_none_or(|count| count > 1_000_000)
        {
            return Err("offline grid exceeds one million AP-cell predictions".into());
        }
        if !matches!(self.band.as_str(), "2.4" | "5" | "6")
            || self.reference_loss_db < 0.0
            || self.path_loss_exponent <= 0.0
        {
            return Err("invalid band or path loss parameters".into());
        }
        let mut ids = HashSet::new();
        for ap in &self.aps {
            if ap.id.trim().is_empty() || !ids.insert(&ap.id) {
                return Err("AP IDs must be nonempty and unique".into());
            }
        }
        for obstacle in &self.obstacles {
            if obstacle.loss_db < 0.0
                || (0..3).any(|axis| obstacle.min_m[axis] >= obstacle.max_m[axis])
            {
                return Err("obstacles require positive extents and nonnegative loss".into());
            }
        }

        let mut aps = Vec::with_capacity(self.aps.len());
        for ap in &self.aps {
            aps.push(Layer {
                id: &ap.id,
                rssi_dbm: self.predict_layer(ap, ap.position_m)?,
            });
        }
        Ok(Prediction {
            schema_version: 1,
            floorplan_id: &self.id,
            model: "direct-path-multi-wall",
            calibration: "uncalibrated",
            band: &self.band,
            reference_loss_db: self.reference_loss_db,
            path_loss_exponent: self.path_loss_exponent,
            grid,
            aps,
        })
    }
    fn predict_layer(&self, ap: &AccessPoint, position: Point) -> Result<Vec<f64>, Box<dyn Error>> {
        let grid = &self.grid;
        let mut values = Vec::with_capacity(grid.columns * grid.rows);
        for row in 0..grid.rows {
            for col in 0..grid.columns {
                let [x, y, z] = grid.origin_m;
                let point = [
                    x + col as f64 * grid.step_m,
                    y + row as f64 * grid.step_m,
                    z,
                ];
                let [dx, dy, dz] = std::array::from_fn(|axis| point[axis] - position[axis]);
                let distance = dx.hypot(dy).hypot(dz).max(1.0);
                let obstacle_loss: f64 = self
                    .obstacles
                    .iter()
                    .filter(|obstacle| obstacle.crosses(position, point))
                    .map(|obstacle| obstacle.loss_db)
                    .sum();
                let path_loss = self.reference_loss_db
                    + 10.0 * self.path_loss_exponent * distance.log10()
                    + obstacle_loss;
                let rssi = ap.tx_dbm + ap.gain_dbi - path_loss;
                if !rssi.is_finite() {
                    return Err(
                        "non-finite RSSI from grid coordinates or path loss parameters".into(),
                    );
                }
                values.push(rssi);
            }
        }
        Ok(values)
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crossing_counts_interior_and_ignores_boundary_contacts() {
        let wall = Obstacle {
            min_m: [1.0, 0.0, 0.0],
            max_m: [2.0, 1.0, 2.0],
            loss_db: 3.0,
        };
        assert!(wall.crosses([0.0, 0.5, 1.0], [3.0, 0.5, 1.0]));
        assert!(wall.crosses([3.0, 0.5, 1.0], [0.0, 0.5, 1.0]));
        assert!(!wall.crosses([0.0, 0.0, 1.0], [3.0, 0.0, 1.0]));
        assert!(!wall.crosses([0.0, 0.5, 1.0], [1.0, 0.5, 1.0]));
        assert!(!wall.crosses([1.5, 0.5, 1.0], [1.5, 0.5, 1.0]));
    }
}
