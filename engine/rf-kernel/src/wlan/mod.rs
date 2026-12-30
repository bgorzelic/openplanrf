//! 802.11 PHY layer, one module per generation. Propagation stays in `model`: walls and distance cost the same dB in every
//! generation. What differs is here: modulation, subcarriers, symbol time, MCS set, valid combinations, widths, bands and the
//! standard's minimum receiver sensitivity.
//!
//! Every OFDM rate is `N_SD x N_BPSCS x R x N_SS / T_sym` (N_SD data subcarriers, N_BPSCS bits per subcarrier, R code rate,
//! N_SS spatial streams, T_sym symbol time including the guard interval). Sensitivities are the standard's floor at
//! PER < 10 % (OFDM) or FER < 8 % (802.11b), widened 3 dB per doubling of channel width; shipping radios beat them by
//! roughly 6-13 dB. Sources and their status are in `docs/reference/phy-generations-2026-12-01.md`.

pub mod dsss;
pub mod eht;
pub mod he;
pub mod ht;
pub mod ofdm;
pub mod vht;

/// One Wi-Fi PHY generation. The names follow the clause names in IEEE 802.11.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Generation {
    /// 802.11b (Wi-Fi 1): DSSS 1, 2 Mbps and CCK 5.5, 11 Mbps. No MCS.
    Dsss,
    /// 802.11a/g (Wi-Fi 2/3): eight legacy OFDM rates, 6-54 Mbps.
    Ofdm,
    /// 802.11n HT (Wi-Fi 4).
    Ht,
    /// 802.11ac VHT (Wi-Fi 5).
    Vht,
    /// 802.11ax HE (Wi-Fi 6 / 6E).
    He,
    /// 802.11be EHT (Wi-Fi 7).
    Eht,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Band {
    G2_4,
    G5,
    G6,
}

impl Generation {
    pub fn parse(s: &str) -> Option<Generation> {
        Some(match s.to_ascii_lowercase().as_str() {
            "b" | "11b" | "dsss" | "wifi1" => Generation::Dsss,
            "a" | "g" | "ag" | "11a" | "11g" | "ofdm" | "wifi2" | "wifi3" => Generation::Ofdm,
            "n" | "11n" | "ht" | "wifi4" => Generation::Ht,
            "ac" | "11ac" | "vht" | "wifi5" => Generation::Vht,
            "ax" | "11ax" | "he" | "wifi6" | "wifi6e" => Generation::He,
            "be" | "11be" | "eht" | "wifi7" => Generation::Eht,
            _ => return None,
        })
    }

    /// Channel widths in MHz. 802.11b's 22 MHz spread-spectrum channel is reported as 22.
    pub fn widths_mhz(self) -> &'static [u32] {
        match self {
            Generation::Dsss => &[22],
            Generation::Ofdm => &[20],
            Generation::Ht => &[20, 40],
            Generation::Vht => &[20, 40, 80, 160],
            Generation::He => &[20, 40, 80, 160],
            Generation::Eht => &[20, 40, 80, 160, 320],
        }
    }

    /// Bands the generation is defined in. 802.11a is 5 GHz and 802.11g 2.4 GHz; both share the `Ofdm` rate set.
    pub fn bands(self) -> &'static [Band] {
        match self {
            Generation::Dsss => &[Band::G2_4],
            Generation::Ofdm | Generation::Ht => &[Band::G2_4, Band::G5],
            Generation::Vht => &[Band::G5],
            Generation::He | Generation::Eht => &[Band::G2_4, Band::G5, Band::G6],
        }
    }

    /// Whether a width is defined for this generation in this band. 320 MHz exists only at 6 GHz (802.11be).
    pub fn width_allowed(self, width_mhz: u32, band: Band) -> bool {
        self.widths_mhz().contains(&width_mhz)
            && self.bands().contains(&band)
            && !(width_mhz == 320 && band != Band::G6)
            && !(band == Band::G2_4 && width_mhz > 40)
    }

    /// Highest spatial stream count the standard defines.
    pub fn max_nss(self) -> u32 {
        match self {
            Generation::Dsss | Generation::Ofdm => 1,
            Generation::Ht => 4,
            Generation::Vht | Generation::He => 8,
            Generation::Eht => 16,
        }
    }

    /// Highest per-stream MCS index (HT: 0-7 per stream; the HT index on air is `ht::ht_index`). `None` for 802.11b and a/g,
    /// which have rates, not MCS indices.
    pub fn max_mcs(self) -> Option<u8> {
        match self {
            Generation::Dsss | Generation::Ofdm => None,
            Generation::Ht => Some(7),
            Generation::Vht => Some(9),
            Generation::He => Some(11),
            Generation::Eht => Some(13),
        }
    }

    /// Data subcarriers at a width, for the OFDM generations.
    pub fn data_subcarriers(self, width_mhz: u32) -> Option<u32> {
        match self {
            Generation::Dsss => None,
            Generation::Ofdm => ofdm::data_subcarriers(width_mhz),
            Generation::Ht => ht::data_subcarriers(width_mhz),
            Generation::Vht => vht::data_subcarriers(width_mhz),
            Generation::He => he::data_subcarriers(width_mhz),
            Generation::Eht => eht::data_subcarriers(width_mhz),
        }
    }

    /// Guard intervals the generation defines, in microseconds.
    pub fn guard_intervals_us(self) -> &'static [f64] {
        match self {
            Generation::Dsss => &[],
            Generation::Ofdm => &[0.8],
            Generation::Ht | Generation::Vht => &[0.8, 0.4],
            Generation::He | Generation::Eht => &[0.8, 1.6, 3.2],
        }
    }

    /// OFDM symbol time including the guard interval: 3.2 us + GI before HE, 12.8 us + GI from HE on.
    pub fn symbol_us(self, gi_us: f64) -> Option<f64> {
        if !self.guard_intervals_us().iter().any(|g| (g - gi_us).abs() < 1e-9) {
            return None;
        }
        match self {
            Generation::Dsss => None,
            Generation::Ofdm | Generation::Ht | Generation::Vht => Some(3.2 + gi_us),
            Generation::He | Generation::Eht => Some(12.8 + gi_us),
        }
    }

    /// Whether (width, streams, per-stream MCS) is a rate the standard defines. Band is checked by `width_allowed`.
    pub fn is_valid(self, width_mhz: u32, nss: u32, mcs: u8) -> bool {
        let Some(max) = self.max_mcs() else { return false };
        if !self.widths_mhz().contains(&width_mhz) || nss == 0 || nss > self.max_nss() || mcs > max {
            return false;
        }
        match self {
            Generation::Vht => vht::combination_valid(width_mhz, nss, mcs),
            _ => true,
        }
    }

    /// Single-user PHY rate in Mbps for an MCS generation. `None` if the combination or guard interval is not defined.
    pub fn rate_mbps(self, width_mhz: u32, nss: u32, mcs: u8, gi_us: f64) -> Option<f64> {
        if !self.is_valid(width_mhz, nss, mcs) {
            return None;
        }
        let m = &MCS[mcs as usize];
        let n_sd = self.data_subcarriers(width_mhz)? as f64;
        let t = self.symbol_us(gi_us)?;
        Some(n_sd * m.bits as f64 * m.rate_num as f64 / m.rate_den as f64 * nss as f64 / t)
    }

    /// The standard's minimum receiver sensitivity in dBm for a per-stream MCS at a width (3 dB per doubling above 20 MHz).
    pub fn sensitivity_dbm(self, width_mhz: u32, mcs: u8) -> Option<f64> {
        let max = self.max_mcs()?;
        if mcs > max || !self.widths_mhz().contains(&width_mhz) {
            return None;
        }
        Some(MCS[mcs as usize].sens_20_dbm + widen_db(width_mhz))
    }

    /// Highest valid per-stream MCS whose sensitivity the received level meets. `margin_db` is how far a real client beats the
    /// standard's minimum (an assumption the caller states). `None` if not even MCS 0 is met.
    pub fn mcs_for_rssi(self, rssi_dbm: f64, width_mhz: u32, nss: u32, margin_db: f64) -> Option<u8> {
        let max = self.max_mcs()?;
        (0..=max).rev().find(|&m| self.is_valid(width_mhz, nss, m) && rssi_dbm + margin_db >= self.sensitivity_dbm(width_mhz, m).unwrap())
    }

    /// Highest valid per-stream MCS for a SINR, using `required_sinr_db`. Matches `mcs_for_rssi` exactly when the only noise is
    /// thermal at the reference noise figure.
    pub fn mcs_for_sinr(self, sinr_db: f64, width_mhz: u32, nss: u32, margin_db: f64) -> Option<u8> {
        let max = self.max_mcs()?;
        (0..=max).rev().find(|&m| self.is_valid(width_mhz, nss, m) && sinr_db >= required_sinr_db(m, margin_db))
    }
}

/// Per-stream MCS shared by HT (0-7), VHT (0-9), HE (0-11) and EHT (0-13). EHT MCS 14 and 15 (DCM and BPSK duplicate modes) are
/// range extensions, not listed.
#[derive(Clone, Copy, Debug)]
pub struct Mcs {
    pub index: u8,
    pub modulation: &'static str,
    pub bits: u32,
    pub rate_num: u32,
    pub rate_den: u32,
    /// Minimum receiver sensitivity at 20 MHz, dBm.
    pub sens_20_dbm: f64,
}

const fn mcs(index: u8, modulation: &'static str, bits: u32, rate_num: u32, rate_den: u32, sens_20_dbm: f64) -> Mcs {
    Mcs { index, modulation, bits, rate_num, rate_den, sens_20_dbm }
}

/// HT/VHT/HE/EHT MCS table. Sensitivities: MCS 0-9 IEEE 802.11-2020 Table 21-25 (via MathWorks); MCS 10-11 802.11ax D2.x
/// Table 28-47 (IEEE 802.11-18/0868r0); MCS 12-13 IEEE 802.11-24/2043r0, whose MCS set its motion calls identical to 802.11be.
pub const MCS: [Mcs; 14] = [
    mcs(0, "BPSK", 1, 1, 2, -82.0),
    mcs(1, "QPSK", 2, 1, 2, -79.0),
    mcs(2, "QPSK", 2, 3, 4, -77.0),
    mcs(3, "16-QAM", 4, 1, 2, -74.0),
    mcs(4, "16-QAM", 4, 3, 4, -70.0),
    mcs(5, "64-QAM", 6, 2, 3, -66.0),
    mcs(6, "64-QAM", 6, 3, 4, -65.0),
    mcs(7, "64-QAM", 6, 5, 6, -64.0),
    mcs(8, "256-QAM", 8, 3, 4, -59.0),
    mcs(9, "256-QAM", 8, 5, 6, -57.0),
    mcs(10, "1024-QAM", 10, 3, 4, -54.0),
    mcs(11, "1024-QAM", 10, 5, 6, -52.0),
    mcs(12, "4096-QAM", 12, 3, 4, -49.0),
    mcs(13, "4096-QAM", 12, 5, 6, -46.0),
];

/// Receiver noise figure the required-SINR table is referenced to. An assumption; it matches `engine/src/phy.mjs`.
pub const REF_NOISE_FIGURE_DB: f64 = 7.0;

/// Sensitivity widening above 20 MHz: 3 dB per doubling.
pub fn widen_db(width_mhz: u32) -> f64 {
    3.0 * (width_mhz as f64 / 20.0).log2()
}

/// Thermal noise in dBm over a width: -174 dBm/Hz + 10 log10(B) + NF.
pub fn thermal_noise_dbm(width_mhz: f64, nf_db: f64) -> f64 {
    -174.0 + 10.0 * (width_mhz * 1e6).log10() + nf_db
}

/// SINR a per-stream MCS needs in this model: its 20 MHz sensitivity minus thermal noise at 20 MHz and the reference noise figure,
/// less the margin a real client beats the standard by. Sensitivity and noise both widen 3 dB per doubling, so this is
/// width-independent. Same convention as `reqSinrDb` in `engine/src/phy.mjs`.
pub fn required_sinr_db(mcs: u8, margin_db: f64) -> f64 {
    MCS[mcs as usize].sens_20_dbm - thermal_noise_dbm(20.0, REF_NOISE_FIGURE_DB) - margin_db
}

/// Code rate as text, for reports.
pub fn rate_text(m: &Mcs) -> String {
    format!("{}/{}", m.rate_num, m.rate_den)
}
