//! The synthetic floor-plan generator: determinism, validity and the geometric promises gen.rs makes.

use openplan_rf_kernel::gen::{generate, GenParams};
use openplan_rf_kernel::grid::{self, Request};
use openplan_rf_kernel::json::{self, Value};
use openplan_rf_kernel::model::{self, Options};
use openplan_rf_kernel::scene::{fnv1a64, Scene};

fn gen(p: GenParams) -> (String, Scene) {
    let text = generate(&p).unwrap();
    let scene = Scene::from_json_str(&text).unwrap_or_else(|e| panic!("seed {}: {e}", p.seed));
    (text, scene)
}
fn seed(seed: u64) -> GenParams {
    GenParams { seed, ..GenParams::default() }
}
fn boxes(text: &str) -> Vec<(i64, [f64; 4])> {
    json::parse(text)
        .unwrap()
        .get("rooms")
        .unwrap()
        .as_arr()
        .unwrap()
        .iter()
        .map(|r| {
            let b: Vec<f64> = r.get("box").unwrap().as_arr().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
            (r.get("floor").unwrap().as_f64().unwrap() as i64, [b[0], b[1], b[2], b[3]])
        })
        .collect()
}

#[test]
fn same_parameters_give_the_same_bytes_and_seeds_differ() {
    assert_eq!(generate(&seed(7)).unwrap(), generate(&seed(7)).unwrap());
    let outs: std::collections::BTreeSet<String> = (1..=20).map(|s| generate(&seed(s)).unwrap()).collect();
    assert_eq!(outs.len(), 20, "20 seeds should give 20 different scenes");
}

#[test]
fn the_default_scene_is_pinned_so_a_generator_change_is_a_visible_revision() {
    // If this moves, the generated layouts changed: bump GENERATOR_REVISION and update the hash in the same commit.
    let text = generate(&GenParams::default()).unwrap();
    assert_eq!(format!("{:016x}", fnv1a64(text.as_bytes())), PINNED_DEFAULT_FNV1A64);
}
const PINNED_DEFAULT_FNV1A64: &str = "e8644da225ab5a66";

#[test]
fn every_generated_scene_is_valid_and_rooms_tile_each_floor() {
    for s in 1..=300 {
        for (floors, w, d, aps) in [(2, 40, 24, 5), (1, 18, 12, 2), (3, 96, 40, 18)] {
            let p = GenParams { seed: s, floors, width_m: w, depth_m: d, aps };
            let (text, scene) = gen(p);
            assert_eq!((scene.floors.len(), scene.aps.len(), scene.slabs.len()), (floors as usize, aps as usize, floors as usize - 1));
            let rooms = boxes(&text);
            for f in 1..=i64::from(floors) {
                let mine: Vec<_> = rooms.iter().filter(|(rf, _)| *rf == f).map(|(_, b)| *b).collect();
                let area: f64 = mine.iter().map(|b| (b[2] - b[0]) * (b[3] - b[1])).sum();
                assert!((area - f64::from(w * d)).abs() < 1e-6, "seed {s} floor {f}: rooms cover {area} of {} m2", w * d);
                assert!(mine.iter().all(|b| b[2] - b[0] >= 2.999 && b[0] >= 0.0 && b[2] <= f64::from(w) && b[1] >= 0.0 && b[3] <= f64::from(d)));
            }
            // Door leaves never lose more than their host wall at any band, so 3D openings can only weaken a link.
            for wall in &scene.walls {
                for o in &wall.openings {
                    if let Some(m) = o.material {
                        for f in [2440.0, 5500.0, 6500.0] {
                            assert!(scene.materials[m].loss_db(f) <= scene.materials[wall.material].loss_db(f) + 1e-12, "seed {s} {}", o.id);
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn every_ap_sits_inside_its_own_room_clear_of_the_walls_and_below_the_ceiling() {
    for s in 1..=300 {
        let (text, scene) = gen(GenParams { seed: s, floors: 3, width_m: 60, depth_m: 30, aps: 12 });
        let v = json::parse(&text).unwrap();
        let rooms: Vec<&Value> = v.get("rooms").unwrap().as_arr().unwrap().iter().collect();
        for (ap, raw) in scene.aps.iter().zip(v.get("aps").unwrap().as_arr().unwrap()) {
            let name = raw.get("room").unwrap().as_str().unwrap();
            let r = rooms.iter().find(|r| r.get("id").unwrap().as_str() == Some(name)).unwrap();
            let b: Vec<f64> = r.get("box").unwrap().as_arr().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
            assert!(
                ap.pos[0] >= b[0] + 0.3 - 1e-9 && ap.pos[0] <= b[2] - 0.3 + 1e-9 && ap.pos[1] >= b[1] + 0.3 - 1e-9 && ap.pos[1] <= b[3] - 0.3 + 1e-9,
                "seed {s} {}",
                ap.id
            );
            let fl = &scene.floors[ap.floor];
            assert!(ap.pos[2] > fl.elevation_m && ap.pos[2] < fl.elevation_m + fl.height_m);
        }
        // Round-robin: floor k gets APs k, k + floors, ...
        assert!(scene.aps.iter().enumerate().all(|(i, a)| scene.floors[a.floor].id == (i % 3 + 1) as i64));
    }
}

#[test]
fn generated_grids_are_finite_and_opening_heights_only_ever_weaken_a_cell() {
    for s in 1..=40 {
        let (_, scene) = gen(seed(s));
        let req =
            |openings_3d| Request { f_mhz: 5500.0, rx_floor: 1, rx_height_m: 1.0, cell_m: 1.0, opts: Options { openings_3d, ..Options::log_distance(3.0) } };
        let (g3, gp) = (grid::compute(&scene, &req(true)).unwrap(), grid::compute(&scene, &req(false)).unwrap());
        for (a, b) in g3.aps.iter().zip(&gp.aps) {
            assert!(a.rssi_dbm.iter().all(|v| v.is_finite()));
            assert!(a.rssi_dbm.iter().zip(&b.rssi_dbm).all(|(x, y)| x <= &(y + 1e-9)), "seed {s} {}", a.id);
        }
        assert!(grid::to_json(&scene, &req(true), &g3).unwrap().contains("\"calibration\": \"uncalibrated\""));
    }
}

#[test]
fn a_room_reached_through_its_open_door_sees_only_the_corridor_front_wall_lose_nothing() {
    // Sanity on real generated geometry: the AP's own room is unobstructed from the AP.
    for s in 1..=100 {
        let (text, scene) = gen(seed(s));
        let v = json::parse(&text).unwrap();
        for (ap, raw) in scene.aps.iter().zip(v.get("aps").unwrap().as_arr().unwrap()) {
            let name = raw.get("room").unwrap().as_str().unwrap();
            let r = v.get("rooms").unwrap().as_arr().unwrap().iter().find(|r| r.get("id").unwrap().as_str() == Some(name)).unwrap();
            let b: Vec<f64> = r.get("box").unwrap().as_arr().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
            let z = scene.floors[ap.floor].elevation_m + 1.0;
            for rx in [[b[0] + 0.15, b[1] + 0.15, z], [b[2] - 0.15, b[3] - 0.15, z], [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0, z]] {
                let o = model::obstruction(&scene, 5500.0, ap.pos, rx, &Options::free_space());
                assert_eq!((o.walls, o.openings, o.slabs), (0, 0, 0), "seed {s} {} to {rx:?} in its own room {name}", ap.id);
            }
        }
    }
}

#[test]
fn out_of_range_parameters_are_rejected() {
    for p in [
        GenParams { floors: 0, ..GenParams::default() },
        GenParams { floors: 7, ..GenParams::default() },
        GenParams { width_m: 11, ..GenParams::default() },
        GenParams { depth_m: 101, ..GenParams::default() },
        GenParams { aps: 0, ..GenParams::default() },
    ] {
        assert!(generate(&p).is_err(), "{p:?}");
    }
}
