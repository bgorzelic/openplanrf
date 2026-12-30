//! Invariants of the direct-path multi-wall kernel on small synthetic scenes and on the five-AP fixture.

use openplan_rf_kernel::grid::{self, Request};
use openplan_rf_kernel::json;
use openplan_rf_kernel::model::{self, band_of, fspl_db, Options, OPENPLAN_BAND_MHZ, OPENPLAN_FSPL1_DB};
use openplan_rf_kernel::scene::Scene;

const FIXTURE: &str = include_str!("../fixtures/five-ap-synthetic.scene.json");

fn close(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} vs {b} (tolerance {tol})");
}

/// One floor (two when `extra` adds things on floor 2), a 20 m x 10 m box, the four test materials.
fn scene(walls: &str, extra: &str) -> Scene {
    let src = format!(
        r#"{{"schema":"openplan.rf-scene/1","name":"t","revision":"t","bounds":{{"x0":0,"y0":0,"x1":20,"y1":10}},
        "floors":[{{"id":1,"elevation_m":0,"height_m":4}},{{"id":2,"elevation_m":4,"height_m":4}}],
        "materials":{{"pb":{{"loss_db_ref":3.5,"ref_mhz":5500,"freq_exponent":0.9395}},"conc":{{"loss_db_ref":9,"ref_mhz":5500,"freq_exponent":0.7822}},
                     "wood":{{"loss_db_ref":3,"ref_mhz":5500,"freq_exponent":1.0718}},"slab":{{"loss_db_ref":13,"ref_mhz":5500}}}},
        "walls":[{walls}]{extra}}}"#
    );
    Scene::from_json_str(&src).unwrap_or_else(|e| panic!("{e}"))
}

// ---------- free-space baseline ----------

#[test]
fn free_space_matches_the_closed_form() {
    // 20 log10(d_m) + 20 log10(f_MHz) - 27.5522 is the same expression with the constants folded in.
    for (d, f) in [(1.0, 2440.0), (10.0, 5500.0), (37.5, 6500.0), (123.4, 5180.0)] {
        close(fspl_db(d, f), 20.0 * f64::log10(d) + 20.0 * f64::log10(f) - 27.552_216_8, 1e-6);
    }
    close(fspl_db(1.0, 2440.0), 40.196, 1e-3);
    close(fspl_db(1.0, 5500.0), 47.255, 1e-3);
    close(fspl_db(1.0, 6500.0), 48.706, 1e-3);
    close(fspl_db(20.0, 5500.0) - fspl_db(10.0, 5500.0), 6.0206, 1e-4); // inverse square
}

#[test]
fn empty_room_grid_is_eirp_minus_free_space_at_every_cell() {
    let s = scene("", r#","aps":[{"id":"A","floor":1,"pos":[3.3,4.1],"height_m":3.7,"tx_dbm":{"5":8},"gain_dbi":{"5":5.3}}]"#);
    let req = Request { f_mhz: 5500.0, rx_floor: 1, rx_height_m: 1.0, cell_m: 1.0, opts: Options::free_space() };
    let g = grid::compute(&s, &req).unwrap();
    assert_eq!((g.nx, g.ny, g.aps.len()), (20, 10, 1));
    for j in 0..g.ny {
        for i in 0..g.nx {
            let c = g.centre(i, j);
            let d = ((c[0] - 3.3f64).powi(2) + (c[1] - 4.1f64).powi(2) + 2.7f64.powi(2)).sqrt();
            close(g.aps[0].rssi_dbm[j * g.nx + i], 13.3 - fspl_db(d.max(1.0), 5500.0), 1e-9);
        }
    }
}

#[test]
fn log_distance_anchors_to_free_space_and_reduces_to_it_at_exponent_two() {
    let (ld2, fs, ld3) = (Options::log_distance(2.0), Options::free_space(), Options::log_distance(3.0));
    for d in [1.0, 2.5, 40.0] {
        close(ld2.distance_loss_db(d, 5500.0), fs.distance_loss_db(d, 5500.0), 1e-9);
    }
    close(ld3.distance_loss_db(1.0, 5500.0), fspl_db(1.0, 5500.0), 1e-12);
    close(ld3.distance_loss_db(10.0, 5500.0) - ld3.distance_loss_db(1.0, 5500.0), 30.0, 1e-9);
    close(fs.distance_loss_db(0.2, 5500.0), fspl_db(1.0, 5500.0), 1e-12); // near-field convention: evaluated at 1 m
}

#[test]
fn openplan_table_agrees_with_free_space_at_its_own_frequencies_except_6_ghz() {
    // A finding, pinned so it is not rediscovered: Openplan's 1 m losses are free space at 2.44 and 5.5 GHz to the table's
    // 0.1 dB rounding, but its 6 GHz entry (48.2) is 0.5 dB under free space at the 6.5 GHz it uses for wall scaling.
    let gap = |band: &str| {
        let l0 = OPENPLAN_FSPL1_DB.iter().find(|(b, _)| *b == band).unwrap().1;
        let f = OPENPLAN_BAND_MHZ.iter().find(|(b, _)| *b == band).unwrap().1;
        assert_eq!(band_of(f).unwrap(), band);
        fspl_db(1.0, f) - l0
    };
    assert!(gap("2.4").abs() < 0.05 && gap("5").abs() < 0.05);
    close(gap("6"), 0.506, 0.005);
}

// ---------- material crossings ----------

#[test]
fn each_wall_adds_its_material_loss_and_losses_add() {
    let s = scene(r#"{"id":"w1","floor":1,"a":[5,0],"b":[5,10],"material":"pb"},{"id":"w2","floor":1,"a":[10,0],"b":[10,10],"material":"conc"}"#, "");
    let o = Options::free_space();
    let at = |x: f64| model::link(&s, 5500.0, [2.0, 5.0, 3.0], [x, 5.3, 1.0], &o);
    let (none, one, two) = (at(4.0), at(7.0), at(15.0));
    assert_eq!((none.obstruction.walls, one.obstruction.walls, two.obstruction.walls), (0, 1, 2));
    close(one.obstruction.wall_db, 3.5, 1e-12);
    close(two.obstruction.wall_db, 12.5, 1e-12);
    close(two.loss_db, fspl_db(two.distance_m, 5500.0) + 12.5, 1e-9);
    // direction does not matter
    close(model::link(&s, 5500.0, [15.0, 5.3, 1.0], [2.0, 5.0, 3.0], &o).loss_db, two.loss_db, 1e-9);
}

#[test]
fn wall_loss_scales_with_frequency_by_the_material_exponent() {
    let s = scene(r#"{"id":"w1","floor":1,"a":[5,0],"b":[5,10],"material":"pb"},{"id":"w2","floor":1,"a":[10,0],"b":[10,10],"material":"conc"}"#, "");
    let wall = |f: f64| model::obstruction(&s, f, [2.0, 5.0, 3.0], [15.0, 5.3, 1.0], &Options::free_space()).wall_db;
    close(wall(2440.0), 3.5 * (2440.0f64 / 5500.0).powf(0.9395) + 9.0 * (2440.0f64 / 5500.0).powf(0.7822), 1e-12);
    close(wall(2440.0), 1.631 + 4.766, 2e-3); // plasterboard 0.466x, concrete 0.530x of the 5.5 GHz figure
    assert!(wall(6500.0) > wall(5500.0) && wall(5500.0) > wall(2440.0));
}

#[test]
fn a_wall_only_blocks_over_its_own_height() {
    // 1.2 m partition at x = 5. Ray from z = 3.7 down to z = 1.0: its height at the wall decides.
    let s = scene(r#"{"id":"low","floor":1,"a":[5,0],"b":[5,10],"material":"pb","top_m":1.2}"#, "");
    let o = Options::free_space();
    let far = model::obstruction(&s, 5500.0, [1.0, 5.0, 3.7], [5.5, 5.0, 1.0], &o); // crosses at z = 1.3: over the top
    let near = model::obstruction(&s, 5500.0, [1.0, 5.0, 3.7], [5.2, 5.0, 1.0], &o); // crosses at z ~ 1.13: through it
    assert_eq!((far.walls, near.walls), (0, 1));
}

// ---------- slab crossings ----------

#[test]
fn a_slab_is_charged_once_when_the_path_changes_floor_inside_its_outline() {
    let s = scene("", r#","slabs":[{"id":"s","elevation_m":4,"material":"slab","polygon":[[0,0],[12,0],[12,10],[0,10]]}]"#);
    let o = Options::free_space();
    let through = model::link(&s, 5500.0, [6.0, 5.0, 7.7], [6.5, 5.5, 1.0], &o);
    assert_eq!((through.obstruction.slabs, through.obstruction.walls), (1, 0));
    close(through.obstruction.slab_db, 13.0, 1e-12);
    close(through.loss_db, fspl_db(through.distance_m, 5500.0) + 13.0, 1e-9);
    close(model::obstruction(&s, 2440.0, [6.0, 5.0, 7.7], [6.5, 5.5, 1.0], &o).slab_db, 13.0, 1e-12); // one figure for every band
                                                                                                      // same floor on either side: not crossed
    assert_eq!(model::obstruction(&s, 5500.0, [6.0, 5.0, 3.7], [6.5, 5.5, 1.0], &o).slabs, 0);
    assert_eq!(model::obstruction(&s, 5500.0, [6.0, 5.0, 7.7], [6.5, 5.5, 5.0], &o).slabs, 0);
    // crossing point outside the slab outline (an open atrium beyond x = 12): no slab loss
    assert_eq!(model::obstruction(&s, 5500.0, [18.0, 5.0, 7.7], [17.0, 5.0, 1.0], &o).slabs, 0);
}

#[test]
fn a_cross_floor_path_meets_walls_only_on_the_floor_where_it_passes_them() {
    // Wall on floor 2 only. AP on floor 2 at x = 2, receiver on floor 1 at x = 18: the ray is at z = 7.7 - 6.7 t, reaching
    // the slab (z = 4) at x ~ 10.8. A floor 2 wall at x = 6 is hit (z ~ 6.0); the same wall at x = 14 is not (z ~ 2.7).
    let o = Options::free_space();
    let slab = r#","slabs":[{"id":"s","elevation_m":4,"material":"slab","polygon":[[0,0],[20,0],[20,10],[0,10]]}]"#;
    let hit = scene(r#"{"id":"u","floor":2,"a":[6,0],"b":[6,10],"material":"conc"}"#, slab);
    let miss = scene(r#"{"id":"u","floor":2,"a":[14,0],"b":[14,10],"material":"conc"}"#, slab);
    let (a, b) = ([2.0, 5.0, 7.7], [18.0, 5.2, 1.0]);
    let (h, m) = (model::obstruction(&hit, 5500.0, a, b, &o), model::obstruction(&miss, 5500.0, a, b, &o));
    assert_eq!((h.walls, h.slabs, m.walls, m.slabs), (1, 1, 0, 1));
    close(h.wall_db + h.slab_db, 22.0, 1e-12);
}

// ---------- door openings ----------

const DOORS: &str = r#"{"id":"w","floor":1,"a":[10,0],"b":[10,10],"material":"conc","openings":[
    {"id":"open","from_m":2,"to_m":3,"sill_m":0,"head_m":2.1,"material":null},
    {"id":"leaf","from_m":6,"to_m":7,"sill_m":0,"head_m":2.1,"material":"wood"}]}"#;

#[test]
fn an_open_doorway_passes_and_a_door_leaf_charges_the_leaf_not_the_wall() {
    let s = scene(DOORS, "");
    let o = Options::free_space();
    let cross = |y: f64| model::obstruction(&s, 5500.0, [8.0, y, 1.5], [12.0, y, 1.0], &o);
    let (open, leaf, solid) = (cross(2.5), cross(6.5), cross(4.5));
    assert_eq!((open.walls, open.openings), (0, 1));
    close(open.wall_db, 0.0, 0.0);
    assert_eq!((leaf.walls, leaf.openings), (0, 1));
    close(leaf.wall_db, 3.0, 1e-12);
    assert_eq!((solid.walls, solid.openings), (1, 0));
    close(solid.wall_db, 9.0, 1e-12);
    // the jambs belong to the opening: a ray exactly on the door edge passes
    assert_eq!(cross(2.0).openings, 1);
    assert_eq!(cross(3.0).openings, 1);
    assert_eq!(cross(3.01).walls, 1);
}

#[test]
fn a_ray_above_the_door_head_crosses_the_wall_unless_openings_are_plan_view() {
    let s = scene(DOORS, "");
    // Ceiling AP at 3.7 m, 1 m from the wall; receiver at 1.0 m, 1 m beyond: the ray is at 2.35 m in the doorway, above the 2.1 m head.
    let (a, b) = ([9.0, 2.5, 3.7], [11.0, 2.5, 1.0]);
    let three_d = model::obstruction(&s, 5500.0, a, b, &Options::free_space());
    let plan = model::obstruction(&s, 5500.0, a, b, &Options { openings_3d: false, ..Options::free_space() });
    assert_eq!((three_d.walls, three_d.openings), (1, 0));
    close(three_d.wall_db, 9.0, 1e-12);
    assert_eq!((plan.walls, plan.openings), (0, 1));
    // From further back the same doorway is entered under the head (z = 1.9 m): open in both modes.
    let low = model::obstruction(&s, 5500.0, [1.0, 2.5, 3.7], [13.0, 2.5, 1.0], &Options::free_space());
    assert_eq!((low.walls, low.openings), (0, 1));
}

// ---------- contact rules ----------

#[test]
fn corner_tee_and_parallel_contacts_follow_the_documented_rules() {
    let o = Options::free_space();
    // L corner at (10,5): plasterboard arm west, concrete arm north. A ray through the corner point counts once, largest loss.
    let corner = scene(r#"{"id":"h","floor":1,"a":[5,5],"b":[10,5],"material":"pb"},{"id":"v","floor":1,"a":[10,5],"b":[10,10],"material":"conc"}"#, "");
    let c = model::obstruction(&corner, 5500.0, [8.0, 3.0, 1.0], [12.0, 7.0, 1.0], &o);
    assert_eq!((c.walls, c.end_contacts), (1, 1));
    close(c.wall_db, 9.0, 1e-12);
    // T junction at (10,5): a through wall along y = 5 and a wall end abutting it. Through the junction: the through wall only.
    let tee = scene(r#"{"id":"thru","floor":1,"a":[5,5],"b":[15,5],"material":"pb"},{"id":"stem","floor":1,"a":[10,5],"b":[10,10],"material":"conc"}"#, "");
    let t = model::obstruction(&tee, 5500.0, [8.0, 3.0, 1.0], [12.0, 7.0, 1.0], &o);
    assert_eq!((t.walls, t.end_contacts), (1, 1));
    close(t.wall_db, 3.5, 1e-12);
    // Just off the junction both are crossed.
    assert_eq!(model::obstruction(&tee, 5500.0, [8.0, 3.0, 1.0], [12.0, 8.0, 1.0], &o).walls, 2);
    // A ray running along a wall, or parallel beside it, does not cross it; nor does a path ending on it.
    let w = scene(r#"{"id":"w","floor":1,"a":[5,5],"b":[15,5],"material":"conc"}"#, "");
    assert_eq!(model::obstruction(&w, 5500.0, [2.0, 5.0, 1.0], [18.0, 5.0, 1.0], &o).walls, 0);
    assert_eq!(model::obstruction(&w, 5500.0, [2.0, 5.1, 1.0], [18.0, 5.1, 1.0], &o).walls, 0);
    assert_eq!(model::obstruction(&w, 5500.0, [10.0, 2.0, 1.0], [10.0, 5.0, 1.0], &o).walls, 0);
    // Directly below the AP: a vertical path meets no wall.
    assert_eq!(model::obstruction(&w, 5500.0, [10.0, 5.0, 3.7], [10.0, 5.0, 1.0], &o).walls, 0);
}

// ---------- the five-AP fixture and the export ----------

fn fixture_request() -> Request {
    Request { f_mhz: 5500.0, rx_floor: 1, rx_height_m: 1.0, cell_m: 1.0, opts: Options::log_distance(3.0) }
}

#[test]
fn fixture_loads_with_five_aps_and_cross_floor_ap_pays_the_slab() {
    let s = Scene::from_json_str(FIXTURE).unwrap();
    assert_eq!((s.aps.len(), s.floors.len(), s.slabs.len()), (5, 2, 1));
    let g = grid::compute(&s, &fixture_request()).unwrap();
    assert_eq!((g.nx, g.ny), (40, 24));
    assert!(g.aps.iter().all(|a| a.rssi_dbm.len() == 960 && a.rssi_dbm.iter().all(|v| v.is_finite() && *v < 0.0 && *v > -150.0)));
    // AP-5 is one floor up: under the AP the only obstruction is the slab.
    let ap5 = &s.aps[4];
    let below = model::link(&s, 5500.0, ap5.pos, [ap5.pos[0] + 0.2, ap5.pos[1] + 0.2, 1.0], &fixture_request().opts);
    assert_eq!((below.obstruction.slabs, below.obstruction.walls), (1, 0));
    // AP-1's own room: nothing in the way, and it is the strongest AP there.
    let own = 4 * g.nx + 5; // cell centre (5.5, 4.5)
    assert!(g.aps.iter().skip(1).all(|a| a.rssi_dbm[own] < g.aps[0].rssi_dbm[own]));
    assert_eq!(model::obstruction(&s, 5500.0, s.aps[0].pos, [5.5, 4.5, 1.0], &fixture_request().opts), model::Obstruction::default());
}

#[test]
fn no_fixture_ray_touches_a_wall_end_on_any_band_grid() {
    // Keeps the Openplan parity comparison independent of corner and T-junction conventions, which the two models do not share.
    let s = Scene::from_json_str(FIXTURE).unwrap();
    let o = Options::free_space();
    for ap in &s.aps {
        for j in 0..24 {
            for i in 0..40 {
                let rx = [i as f64 + 0.5, j as f64 + 0.5, 1.0];
                assert_eq!(model::obstruction(&s, 5500.0, ap.pos, rx, &o).end_contacts, 0, "{} to cell ({}, {})", ap.id, rx[0], rx[1]);
            }
        }
    }
}

#[test]
fn export_is_deterministic_valid_json_and_labelled_uncalibrated() {
    let run = || {
        let s = Scene::from_json_str(FIXTURE).unwrap();
        grid::to_json(&s, &fixture_request(), &grid::compute(&s, &fixture_request()).unwrap()).unwrap()
    };
    let (a, b) = (run(), run());
    assert_eq!(a, b, "two runs must produce the same bytes");
    let v = json::parse(&a).unwrap();
    assert_eq!(v.get("schema").unwrap().as_str(), Some("openplan.rf-grid/1"));
    assert_eq!(v.get("calibration").unwrap().as_str(), Some("uncalibrated"));
    assert!(v.get("assumptions").unwrap().as_arr().unwrap()[0].as_str().unwrap().starts_with("Uncalibrated"));
    assert_eq!(v.get("frequency_mhz").unwrap().as_f64(), Some(5500.0));
    assert_eq!(v.get("rx").unwrap().get("z_m").unwrap().as_f64(), Some(1.0));
    let aps = v.get("aps").unwrap().as_arr().unwrap();
    assert_eq!(aps.iter().map(|a| a.get("id").unwrap().as_str().unwrap()).collect::<Vec<_>>(), ["AP-1", "AP-2", "AP-3", "AP-4", "AP-5"]);
    assert!(aps.iter().all(|a| a.get("rssi_dbm").unwrap().as_arr().unwrap().len() == 960));
    assert_eq!(aps[0].get("eirp_dbm").unwrap().as_f64(), Some(13.3));
    assert!(!a.contains("NaN") && !a.contains("inf"));
}

#[test]
fn bad_requests_and_scenes_are_errors_not_guesses() {
    let s = Scene::from_json_str(FIXTURE).unwrap();
    let bad = |f: &dyn Fn(&mut Request)| {
        let mut r = fixture_request();
        f(&mut r);
        grid::compute(&s, &r).is_err()
    };
    assert!(bad(&|r| r.f_mhz = 3500.0));
    assert!(bad(&|r| r.rx_floor = 9));
    assert!(bad(&|r| r.rx_height_m = 4.5));
    assert!(bad(&|r| r.cell_m = 0.0));
    for (what, patch) in [
        ("unknown material", FIXTURE.replacen("\"material\": \"concrete\" }", "\"material\": \"granite\" }", 1)),
        ("directional antenna", FIXTURE.replacen("\"antenna\": \"omni\"", "\"antenna\": \"sector-60\"", 1)),
        ("opening past the wall end", FIXTURE.replacen("\"from_m\": 34, \"to_m\": 34.9", "\"from_m\": 39.5, \"to_m\": 40.4", 1)),
        ("wrong schema", FIXTURE.replacen("openplan.rf-scene/1", "openplan.rf-scene/9", 1)),
        ("missing band power", FIXTURE.replacen("\"tx_dbm\": { \"2.4\": 2, \"5\": 8, \"6\": 8 }", "\"tx_dbm\": { \"2.4\": 2 }", 1)),
    ] {
        assert_ne!(patch, FIXTURE, "{what}: the test patch did not apply");
        let failed = match Scene::from_json_str(&patch) {
            Err(_) => true,
            Ok(sc) => grid::compute(&sc, &fixture_request()).is_err(),
        };
        assert!(failed, "{what} should be rejected");
    }
}
