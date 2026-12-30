//! 5G NR layer: TR 38.901 InH-Office path loss, TS 38.306 peak rate, TS 38.214 CQI Table 2, bands.

use openplan_rf_kernel::json;
use openplan_rf_kernel::nr;

#[test]
fn golden_peak_rate_and_inh_values() {
    let g = json::parse(&std::fs::read_to_string("fixtures/phy-golden.json").unwrap()).unwrap();
    let nrv = g.get("nr").unwrap();
    for p in nrv.get("peak").unwrap().as_arr().unwrap() {
        let f = |k: &str| p.get(k).unwrap().as_f64().unwrap();
        let nprb = nr::n_rb_30khz(f("channel_mhz") as u32).unwrap();
        let got = nr::peak_rate_mbps(f("layers") as u32, f("qm") as u32, f("scaling"), nprb, f("mu") as u32, f("oh"));
        assert!((got - f("mbps")).abs() < 0.1, "peak {got}");
    }
    for c in nrv.get("inh").unwrap().as_arr().unwrap() {
        let f = |k: &str| c.get(k).unwrap().as_f64().unwrap();
        assert!((nr::inh_office_los_db(f("d_m"), f("fc_ghz")).unwrap() - f("los_db")).abs() < 0.01);
        assert!((nr::inh_office_nlos_db(f("d_m"), f("fc_ghz")).unwrap() - f("nlos_db")).abs() < 0.01);
    }
}

#[test]
fn inh_los_is_below_free_space_and_nlos_is_never_below_los() {
    let fs = |d: f64, f_ghz: f64| 20.0 * (4.0 * std::f64::consts::PI * d * f_ghz * 1e9 / 299_792_458.0).log10();
    let los = nr::inh_office_los_db(10.0, 3.6).unwrap();
    assert!((fs(10.0, 3.6) - los - 2.74).abs() < 0.05, "corridor guiding: {}", fs(10.0, 3.6) - los);
    for d in [1.0, 2.0, 5.0, 10.0, 30.0, 80.0, 150.0] {
        for f in [0.6, 2.5, 3.6, 4.7, 28.0] {
            assert!(nr::inh_office_nlos_db(d, f).unwrap() >= nr::inh_office_los_db(d, f).unwrap());
        }
    }
}

#[test]
fn inh_outside_validity_is_refused() {
    assert!(nr::inh_office_los_db(0.5, 3.6).is_none());
    assert!(nr::inh_office_los_db(151.0, 3.6).is_none());
    assert!(nr::inh_office_nlos_db(10.0, 0.4).is_none());
    assert!(nr::inh_office_nlos_optional_db(10.0, 100.0).is_none());
    assert!(nr::inh_office_los_db(f64::NAN, 3.6).is_none());
}

#[test]
fn cqi_efficiency_is_qm_times_code_rate() {
    for c in &nr::CQI_TABLE_2 {
        let e = c.qm as f64 * c.rate_x1024 as f64 / 1024.0;
        assert!((e - c.efficiency).abs() < 5e-5, "CQI {}: {e} vs {}", c.index, c.efficiency);
    }
    assert!(nr::CQI_TABLE_2.windows(2).all(|w| w[1].efficiency > w[0].efficiency));
    assert_eq!(nr::CQI_TABLE_2[14].rate_x1024 as f64 / 1024.0, nr::R_MAX, "CQI 15 is R_max");
}

#[test]
fn peak_rate_scales_and_bands_resolve() {
    let n = nr::n_rb_30khz(100).unwrap();
    assert_eq!(n, 273);
    let one = nr::peak_rate_mbps(1, 8, 1.0, n, 1, nr::OH_FR1_DL);
    assert!((nr::peak_rate_mbps(4, 8, 1.0, n, 1, nr::OH_FR1_DL) - 4.0 * one).abs() < 1e-6);
    assert!(nr::n_rb_30khz(30).is_none());
    assert_eq!(nr::band("N48").unwrap().low_mhz, 3550.0);
    assert!(nr::band("n71").is_none());
}
