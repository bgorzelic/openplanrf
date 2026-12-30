//! 5G NR, FR1 indoor. Shares only propagation with Wi-Fi. NR is scheduled, so there is no CSMA airtime model; quality maps to
//! rate through 3GPP CQI tables, and the SINR-to-CQI mapping is vendor-specific (the caller states its own).
//!
//! Sources (read 2026-12-01 to 2026-12-03): TR 38.901 V19.5.0 Table 7.4.1-1 (InH-Office path loss); TS 38.306 V18.5.0
//! section 4.1.2 (peak rate); TS 38.101-1 V15.31.0 Table 5.3.2-1 (N_RB) and Table 5.2-1 (bands); TS 38.214 V15.15.0
//! Table 5.2.2.1-3 (CQI Table 2).

/// Shadow-fading standard deviations for InH-Office, dB.
pub const INH_LOS_SIGMA_DB: f64 = 3.0;
pub const INH_NLOS_SIGMA_DB: f64 = 8.03;
pub const INH_NLOS_OPTIONAL_SIGMA_DB: f64 = 8.29;

fn inh_valid(d3d_m: f64, fc_ghz: f64) -> bool {
    (1.0..=150.0).contains(&d3d_m) && fc_ghz > 0.5 && fc_ghz < 100.0
}

/// InH-Office LOS path loss, dB: 32.4 + 17.3 log10(d3D) + 20 log10(fc). Valid 1-150 m, 0.5-100 GHz; `None` outside.
/// The 17.3 exponent is below free space's 20: corridors guide the wave, so at 3.6 GHz and 10 m this is 2.7 dB under free space.
pub fn inh_office_los_db(d3d_m: f64, fc_ghz: f64) -> Option<f64> {
    inh_valid(d3d_m, fc_ghz).then(|| 32.4 + 17.3 * d3d_m.log10() + 20.0 * fc_ghz.log10())
}

/// InH-Office NLOS path loss, dB: max(LOS, 38.3 log10(d3D) + 17.30 + 24.9 log10(fc)).
pub fn inh_office_nlos_db(d3d_m: f64, fc_ghz: f64) -> Option<f64> {
    let los = inh_office_los_db(d3d_m, fc_ghz)?;
    Some(los.max(38.3 * d3d_m.log10() + 17.30 + 24.9 * fc_ghz.log10()))
}

/// InH-Office NLOS, the optional single-slope form: 32.4 + 20 log10(fc) + 31.9 log10(d3D).
pub fn inh_office_nlos_optional_db(d3d_m: f64, fc_ghz: f64) -> Option<f64> {
    inh_valid(d3d_m, fc_ghz).then(|| 32.4 + 20.0 * fc_ghz.log10() + 31.9 * d3d_m.log10())
}

/// Maximum transmission bandwidth configuration N_RB at 30 kHz SCS, FR1 (TS 38.101-1 Table 5.3.2-1): (channel MHz, N_RB).
pub const N_RB_30KHZ: [(u32, u32); 6] = [(10, 24), (20, 51), (40, 106), (50, 133), (80, 217), (100, 273)];

pub fn n_rb_30khz(channel_mhz: u32) -> Option<u32> {
    N_RB_30KHZ.iter().find(|(w, _)| *w == channel_mhz).map(|(_, n)| *n)
}

/// R_max in TS 38.306: 948/1024.
pub const R_MAX: f64 = 948.0 / 1024.0;
/// Overhead OH for FR1 downlink (TS 38.306 4.1.2). Other OH values were not confirmed from the primary text.
pub const OH_FR1_DL: f64 = 0.14;

/// Approximate peak data rate for one carrier, Mbps (TS 38.306 4.1.2):
/// 1e-6 x v_layers x Q_m x f x R_max x (N_PRB x 12 / T_s) x (1 - OH), T_s = 1e-3 / (14 x 2^mu).
/// `qm` bits per symbol (2, 4, 6, 8), `scaling` f in {1, 0.8, 0.75, 0.4}, `mu` numerology (1 = 30 kHz).
pub fn peak_rate_mbps(layers: u32, qm: u32, scaling: f64, n_prb: u32, mu: u32, oh: f64) -> f64 {
    let ts = 1e-3 / (14.0 * 2f64.powi(mu as i32));
    1e-6 * layers as f64 * qm as f64 * scaling * R_MAX * (n_prb as f64 * 12.0 / ts) * (1.0 - oh)
}

/// One row of CQI Table 2 (256-QAM): modulation, code rate x 1024, spectral efficiency (bit/s/Hz). Index 0 is out of range.
#[derive(Clone, Copy, Debug)]
pub struct Cqi {
    pub index: u8,
    pub modulation: &'static str,
    pub qm: u32,
    pub rate_x1024: u32,
    pub efficiency: f64,
}

const fn c(index: u8, modulation: &'static str, qm: u32, rate_x1024: u32, efficiency: f64) -> Cqi {
    Cqi { index, modulation, qm, rate_x1024, efficiency }
}

/// TS 38.214 V15.15.0 Table 5.2.2.1-3, CQI 1-15. BLER target 0.1.
pub const CQI_TABLE_2: [Cqi; 15] = [
    c(1, "QPSK", 2, 78, 0.1523),
    c(2, "QPSK", 2, 193, 0.3770),
    c(3, "QPSK", 2, 449, 0.8770),
    c(4, "16QAM", 4, 378, 1.4766),
    c(5, "16QAM", 4, 490, 1.9141),
    c(6, "16QAM", 4, 616, 2.4063),
    c(7, "64QAM", 6, 466, 2.7305),
    c(8, "64QAM", 6, 567, 3.3223),
    c(9, "64QAM", 6, 666, 3.9023),
    c(10, "64QAM", 6, 772, 4.5234),
    c(11, "64QAM", 6, 873, 5.1152),
    c(12, "256QAM", 8, 711, 5.5547),
    c(13, "256QAM", 8, 797, 6.2266),
    c(14, "256QAM", 8, 885, 6.9141),
    c(15, "256QAM", 8, 948, 7.4063),
];

/// An NR operating band (TS 38.101-1 Table 5.2-1; n48 from the CBRS addition). All listed bands are TDD.
#[derive(Clone, Copy, Debug)]
pub struct NrBand {
    pub name: &'static str,
    pub low_mhz: f64,
    pub high_mhz: f64,
    pub duplex: &'static str,
}

pub const BANDS: [NrBand; 5] = [
    NrBand { name: "n41", low_mhz: 2496.0, high_mhz: 2690.0, duplex: "TDD" },
    NrBand { name: "n48", low_mhz: 3550.0, high_mhz: 3700.0, duplex: "TDD" },
    NrBand { name: "n77", low_mhz: 3300.0, high_mhz: 4200.0, duplex: "TDD" },
    NrBand { name: "n78", low_mhz: 3300.0, high_mhz: 3800.0, duplex: "TDD" },
    NrBand { name: "n79", low_mhz: 4400.0, high_mhz: 5000.0, duplex: "TDD" },
];

pub fn band(name: &str) -> Option<&'static NrBand> {
    BANDS.iter().find(|b| b.name.eq_ignore_ascii_case(name))
}
