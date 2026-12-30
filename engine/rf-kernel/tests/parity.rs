//! Parity with Openplan's existing predictor on the five-AP fixture.
//! fixtures/openplan-reference.json is written by tools/openplan-reference.mjs from engine/src/rf.mjs;
//! explorer/tests/rf-kernel-reference.test.mjs fails if that file goes stale.
//! fixtures/openplan-reference-3d.json is the same predictor with Openplan RF 3D paths (`--paths 3d`), where the browser splits the
//! 3D ray at each slab; there the cross-floor AP is a parity case too.

use openplan_rf_kernel::json;
use openplan_rf_kernel::model::{OPENPLAN_BAND_MHZ, OPENPLAN_EXPONENT, OPENPLAN_FSPL1_DB};
use openplan_rf_kernel::parity::{compare, table, tolerance_db};
use openplan_rf_kernel::scene::Scene;

const FIXTURE: &str = include_str!("../fixtures/five-ap-synthetic.scene.json");
const REFERENCE: &str = include_str!("../fixtures/openplan-reference.json");
const REFERENCE_3D: &str = include_str!("../fixtures/openplan-reference-3d.json");

#[test]
fn same_floor_cells_match_openplan_on_every_band_under_its_assumptions() {
    let (scene, reference) = (Scene::from_json_str(FIXTURE).unwrap(), json::parse(REFERENCE).unwrap());
    assert_eq!(reference.get("calibration").unwrap().as_str(), Some("uncalibrated"));
    let rows = compare(&scene, &reference, false).unwrap();
    println!("tolerance {} dB\n{}", tolerance_db(&reference).unwrap(), table(&rows));
    let same: Vec<_> = rows.iter().filter(|r| r.same_floor).collect();
    assert_eq!(same.len(), 12, "four same-floor APs on three bands");
    for r in same {
        assert_eq!(r.differing, 0, "band {} {}: max |d| {} dB", r.band, r.ap, r.max_abs_db);
        assert_eq!((r.cells, r.skipped), (960, 0), "the five-AP fixture has no degenerate rays");
    }
}

#[test]
fn the_cross_floor_ap_is_a_documented_difference_not_a_parity_case() {
    // Openplan splits the plan path at its midpoint between the two floors' walls and adds a flat loss per floor. The kernel
    // intersects the 3D path. Both charge one slab, so the layers differ only by whole wall crossings: bounded, not equal.
    let (scene, reference) = (Scene::from_json_str(FIXTURE).unwrap(), json::parse(REFERENCE).unwrap());
    let rows = compare(&scene, &reference, false).unwrap();
    let cross: Vec<_> = rows.iter().filter(|r| !r.same_floor).collect();
    assert_eq!(cross.len(), 3);
    for r in cross {
        assert_eq!(r.ap, "AP-5");
        assert!(r.differing > 0 && r.differing < r.cells, "band {}: {} of {} cells differ", r.band, r.differing, r.cells);
        assert!(r.max_abs_db < 25.0, "band {}: {} dB is more than a few wall crossings", r.band, r.max_abs_db);
    }
}

#[test]
fn cross_floor_3d_paths_match_openplan_on_every_band_and_every_ap() {
    // Openplan RF 3D: the browser predictor splits the straight 3D ray where it passes the slab and counts each floor's walls on
    // its own part of the ray, as the kernel does with plan-view openings. Every AP, the one upstairs included, must match.
    let (scene, reference) = (Scene::from_json_str(FIXTURE).unwrap(), json::parse(REFERENCE_3D).unwrap());
    assert_eq!(reference.get("calibration").unwrap().as_str(), Some("uncalibrated"));
    let rows = compare(&scene, &reference, false).unwrap();
    println!("tolerance {} dB\n{}", tolerance_db(&reference).unwrap(), table(&rows));
    assert_eq!(rows.len(), 15, "five APs on three bands");
    assert_eq!(rows.iter().filter(|r| !r.same_floor).count(), 3, "AP-5 is upstairs on every band");
    for r in &rows {
        assert_eq!(r.differing, 0, "band {} {}: max |d| {} dB", r.band, r.ap, r.max_abs_db);
        assert!(r.cells + r.skipped == 960 && r.cells > 900, "band {} {}: {} cells compared, {} skipped", r.band, r.ap, r.cells, r.skipped);
    }
}

#[test]
fn opening_heights_change_only_cells_seen_through_a_doorway_and_only_downward() {
    // Kernel physics on: a ray above a 2.1 m door head crosses the wall. Against the plan-view reference the kernel can
    // only be weaker, and by no more than the largest wall the fixture puts around a door.
    let (scene, reference) = (Scene::from_json_str(FIXTURE).unwrap(), json::parse(REFERENCE).unwrap());
    let plan = compare(&scene, &reference, false).unwrap();
    let three_d = compare(&scene, &reference, true).unwrap();
    let mut changed = 0;
    for (p, t) in plan.iter().zip(&three_d).filter(|(p, _)| p.same_floor) {
        assert!(t.differing >= p.differing);
        assert!(t.mean_db <= 1e-9, "band {} {}: 3D openings made the layer stronger", t.band, t.ap);
        assert!(t.max_abs_db <= 4.2, "band {} {}: {} dB exceeds one partition", t.band, t.ap, t.max_abs_db);
        changed += t.differing;
    }
    assert!(changed > 0, "the fixture should exercise at least one doorway above its head");
}

#[test]
fn baseline_constants_in_the_kernel_match_the_ones_the_predictor_reported() {
    let reference = json::parse(REFERENCE).unwrap();
    for b in reference.get("bands").unwrap().as_arr().unwrap() {
        let band = b.get("band").unwrap().as_str().unwrap();
        assert_eq!(b.get("l0_db").unwrap().as_f64(), OPENPLAN_FSPL1_DB.iter().find(|(k, _)| *k == band).map(|(_, v)| *v));
        assert_eq!(b.get("frequency_mhz").unwrap().as_f64(), OPENPLAN_BAND_MHZ.iter().find(|(k, _)| *k == band).map(|(_, v)| *v));
        assert_eq!(b.get("exponent").unwrap().as_f64(), Some(OPENPLAN_EXPONENT));
    }
}
