//! The per-generation 802.11 PHY: published rates, invalid combinations and sensitivities from fixtures/phy-golden.json,
//! plus the structural promises in src/wlan.

use openplan_rf_kernel::json::{self, Value};
use openplan_rf_kernel::wlan::{self, dsss, ht, ofdm, Band, Generation};

fn golden() -> Value {
    json::parse(&std::fs::read_to_string("fixtures/phy-golden.json").unwrap()).unwrap()
}
fn gen_of(v: &Value) -> Generation {
    Generation::parse(v.get("gen").unwrap().as_str().unwrap()).unwrap()
}
fn num(v: &Value, k: &str) -> f64 {
    v.get(k).unwrap().as_f64().unwrap()
}

#[test]
fn published_rates_match() {
    for r in golden().get("rates").unwrap().as_arr().unwrap() {
        let (g, w, n, m, gi) = (gen_of(r), num(r, "width") as u32, num(r, "nss") as u32, num(r, "mcs") as u8, num(r, "gi"));
        let got = g.rate_mbps(w, n, m, gi).unwrap_or_else(|| panic!("{g:?} {w} MHz {n}ss MCS{m} should be valid"));
        assert!((got - num(r, "mbps")).abs() < 0.06, "{g:?} {w} MHz {n}ss MCS{m} GI {gi}: {got} vs {}", num(r, "mbps"));
    }
}

#[test]
fn published_invalid_combinations_are_rejected() {
    for r in golden().get("invalid").unwrap().as_arr().unwrap() {
        let (g, w, n, m) = (gen_of(r), num(r, "width") as u32, num(r, "nss") as u32, num(r, "mcs") as u8);
        assert!(!g.is_valid(w, n, m), "{g:?} {w} MHz {n}ss MCS{m} must be invalid");
        assert!(g.rate_mbps(w, n, m, 0.8).is_none());
    }
}

#[test]
fn published_sensitivities_match() {
    for r in golden().get("sensitivity").unwrap().as_arr().unwrap() {
        let (g, w, m) = (gen_of(r), num(r, "width") as u32, num(r, "mcs") as u8);
        let got = g.sensitivity_dbm(w, m).unwrap();
        assert!((got - num(r, "dbm")).abs() < 1e-9, "{g:?} {w} MHz MCS{m}: {got}");
    }
}

#[test]
fn vht_twenty_mhz_mcs9_only_at_three_or_six_streams() {
    let valid: Vec<u32> = (1..=8).filter(|&n| Generation::Vht.is_valid(20, n, 9)).collect();
    assert_eq!(valid, vec![3, 6]);
    // The rule is not arbitrary: 52 x 8 x 5/6 x N_SS bits per symbol is a whole number only when N_SS is a multiple of 3.
    for n in 1..=8u32 {
        let whole = (52 * 8 * 5 * n) % 6 == 0;
        assert_eq!(whole, Generation::Vht.is_valid(20, n, 9), "{n} streams");
    }
}

#[test]
fn every_valid_rate_is_positive_and_grows_with_mcs_streams_and_width() {
    for g in [Generation::Ht, Generation::Vht, Generation::He, Generation::Eht] {
        for &w in g.widths_mhz() {
            for n in 1..=g.max_nss() {
                let mut last = 0.0;
                for m in 0..=g.max_mcs().unwrap() {
                    if let Some(r) = g.rate_mbps(w, n, m, 0.8) {
                        assert!(r > last, "{g:?} {w} {n} MCS{m}");
                        last = r;
                    }
                }
                let one = g.rate_mbps(w, 1, 0, 0.8).unwrap();
                assert!((g.rate_mbps(w, n, 0, 0.8).unwrap() - one * n as f64).abs() < 1e-9, "rate scales with streams");
            }
        }
        let ws = g.widths_mhz();
        for pair in ws.windows(2) {
            assert!(g.rate_mbps(pair[1], 1, 0, 0.8).unwrap() > 2.0 * g.rate_mbps(pair[0], 1, 0, 0.8).unwrap() - 1e-9);
        }
    }
}

#[test]
fn guard_intervals_are_per_generation() {
    assert_eq!(Generation::Vht.symbol_us(0.4), Some(3.6));
    assert_eq!(Generation::He.symbol_us(0.4), None, "HE has no 0.4 us GI");
    assert_eq!(Generation::He.symbol_us(3.2), Some(16.0));
    assert_eq!(Generation::Ofdm.symbol_us(0.4), None, "802.11a/g has no short GI");
    assert!(Generation::Ht.rate_mbps(20, 1, 0, 1.6).is_none());
}

#[test]
fn caps_on_mcs_streams_width_and_band() {
    assert!(!Generation::Ht.is_valid(20, 1, 8), "HT has no 256-QAM");
    assert!(!Generation::Ht.is_valid(20, 5, 0), "HT stops at 4 streams");
    assert!(!Generation::He.is_valid(320, 1, 0), "320 MHz is EHT only");
    assert!(!Generation::He.is_valid(20, 1, 12), "4096-QAM is EHT only");
    assert!(Generation::Eht.is_valid(320, 16, 13));
    assert!(Generation::Eht.width_allowed(320, Band::G6));
    assert!(!Generation::Eht.width_allowed(320, Band::G5), "320 MHz exists only at 6 GHz");
    assert!(!Generation::He.width_allowed(80, Band::G2_4), "2.4 GHz stops at 40 MHz");
    assert!(!Generation::Vht.width_allowed(20, Band::G2_4), "802.11ac is 5 GHz only");
    assert!(Generation::Dsss.max_mcs().is_none() && Generation::Ofdm.max_mcs().is_none());
}

#[test]
fn base_sensitivity_is_minus_82_in_every_ofdm_generation() {
    assert_eq!(ofdm::RATES[0].sens_dbm, -82.0);
    for g in [Generation::Ht, Generation::Vht, Generation::He, Generation::Eht] {
        assert_eq!(g.sensitivity_dbm(20, 0), Some(-82.0), "{g:?}");
    }
}

#[test]
fn legacy_ofdm_rates_follow_the_formula() {
    for r in &ofdm::RATES {
        assert!((ofdm::formula_mbps(r) - r.mbps).abs() < 1e-9, "{} Mbps", r.mbps);
    }
    assert_eq!(ofdm::rate_for_rssi(-65.0, 0.0).unwrap().mbps, 54.0);
    assert_eq!(ofdm::rate_for_rssi(-81.5, 0.0).unwrap().mbps, 6.0);
    assert!(ofdm::rate_for_rssi(-83.0, 0.0).is_none());
}

#[test]
fn dsss_uses_only_stated_minimums() {
    assert_eq!(dsss::rate_for_rssi(-76.0, 0.0).unwrap().mbps, 11.0);
    assert_eq!(dsss::rate_for_rssi(-78.0, 0.0).unwrap().mbps, 2.0, "5.5 Mbps has no stated minimum, so it is skipped");
    assert!(dsss::rate_for_rssi(-81.0, 0.0).is_none());
}

#[test]
fn ht_index_round_trips() {
    assert_eq!(ht::ht_index(2, 0), Some(8));
    assert_eq!(ht::ht_index(4, 7), Some(31));
    assert_eq!(ht::ht_index(5, 0), None);
    for i in 0..=31u8 {
        let (n, m) = ht::from_ht_index(i).unwrap();
        assert_eq!(ht::ht_index(n, m), Some(i));
    }
}

#[test]
fn mcs_selection_by_rssi_and_by_sinr_agree_with_thermal_noise_only() {
    for g in [Generation::Vht, Generation::He, Generation::Eht] {
        for &w in g.widths_mhz() {
            let noise = wlan::thermal_noise_dbm(w as f64, wlan::REF_NOISE_FIGURE_DB);
            for tenth in -950..=-300 {
                // Offset by 0.05 dB: noise widens 3.0103 dB per doubling and sensitivity exactly 3 dB, so right at a threshold the two
                // selections can differ by that 0.01 dB. Away from thresholds they must agree.
                let rssi = tenth as f64 / 10.0 + 0.05;
                for n in [1u32, 3] {
                    assert_eq!(g.mcs_for_rssi(rssi, w, n, 0.0), g.mcs_for_sinr(rssi - noise, w, n, 0.0), "{g:?} {w} {rssi} {n}ss");
                }
            }
        }
    }
}

#[test]
fn mcs_selection_skips_invalid_combinations() {
    // VHT 20 MHz, 1 stream, at -50 dBm meets MCS 9's sensitivity but MCS 9 is not defined there.
    assert_eq!(Generation::Vht.mcs_for_rssi(-50.0, 20, 1, 0.0), Some(8));
    assert_eq!(Generation::Vht.mcs_for_rssi(-50.0, 20, 3, 0.0), Some(9));
    assert_eq!(Generation::Eht.mcs_for_rssi(-46.0, 20, 1, 0.0), Some(13));
    assert_eq!(Generation::Eht.mcs_for_rssi(-46.5, 20, 1, 0.0), Some(12));
    assert_eq!(Generation::He.mcs_for_rssi(-90.0, 20, 1, 0.0), None);
}

#[test]
fn generation_names_parse() {
    for (s, g) in [("ac", Generation::Vht), ("wifi6", Generation::He), ("be", Generation::Eht), ("11b", Generation::Dsss), ("g", Generation::Ofdm)] {
        assert_eq!(Generation::parse(s), Some(g), "{s}");
    }
    assert_eq!(Generation::parse("5g"), None);
}
