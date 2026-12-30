//! 802.11a (Wi-Fi 2, 5 GHz) and 802.11g ERP-OFDM (Wi-Fi 3, 2.4 GHz). One 20 MHz channel, 48 data subcarriers, 4.0 us symbol
//! (3.2 us + 0.8 us GI), eight rates. 9 Mbps (BPSK 3/4) exists here and nowhere later.

pub fn data_subcarriers(width_mhz: u32) -> Option<u32> {
    (width_mhz == 20).then_some(48)
}

/// One legacy OFDM rate. Sensitivities: 802.11a-1999 17.3.10.1 / 802.11-2016 17.3.10.2, via Keysight, WARP and vendor manuals.
#[derive(Clone, Copy, Debug)]
pub struct LegacyRate {
    pub mbps: f64,
    pub modulation: &'static str,
    pub bits: u32,
    pub rate_num: u32,
    pub rate_den: u32,
    pub sens_dbm: f64,
    /// Minimum adjacent-channel rejection, dB (802.11a/g).
    pub acr_db: f64,
}

const fn r(mbps: f64, modulation: &'static str, bits: u32, rate_num: u32, rate_den: u32, sens_dbm: f64, acr_db: f64) -> LegacyRate {
    LegacyRate { mbps, modulation, bits, rate_num, rate_den, sens_dbm, acr_db }
}

pub const RATES: [LegacyRate; 8] = [
    r(6.0, "BPSK", 1, 1, 2, -82.0, 16.0),
    r(9.0, "BPSK", 1, 3, 4, -81.0, 15.0),
    r(12.0, "QPSK", 2, 1, 2, -79.0, 13.0),
    r(18.0, "QPSK", 2, 3, 4, -77.0, 11.0),
    r(24.0, "16-QAM", 4, 1, 2, -74.0, 8.0),
    r(36.0, "16-QAM", 4, 3, 4, -70.0, 4.0),
    r(48.0, "64-QAM", 6, 2, 3, -66.0, 0.0),
    r(54.0, "64-QAM", 6, 3, 4, -65.0, -1.0),
];

/// The rate from the formula: 48 x N_BPSCS x R / 4.0 us. Equals `mbps` for every entry (tested).
pub fn formula_mbps(rate: &LegacyRate) -> f64 {
    48.0 * rate.bits as f64 * rate.rate_num as f64 / rate.rate_den as f64 / 4.0
}

/// Fastest legacy rate whose sensitivity the received level meets.
pub fn rate_for_rssi(rssi_dbm: f64, margin_db: f64) -> Option<&'static LegacyRate> {
    RATES.iter().rev().find(|x| rssi_dbm + margin_db >= x.sens_dbm)
}
