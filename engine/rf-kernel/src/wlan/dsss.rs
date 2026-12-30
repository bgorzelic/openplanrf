//! 802.11b (Wi-Fi 1) and the original 802.11 DSSS rates. Spread spectrum on a 22 MHz channel at 2.4 GHz; no MCS, no OFDM.
//! On a shared 2.4 GHz channel these clients force ERP, HT and HE stations into protection, which costs airtime (layer 4).

/// One 802.11b rate. `sens_dbm` is the standard's minimum where one is stated: 11 Mbps CCK -76 dBm at FER < 8 % with
/// 1024-octet frames (802.11b-1999 18.4.8.1, via Keysight); 2 Mbps DQPSK -80 dBm (802.11-2016 15.4.6.2, via WARP).
/// No minimum is stated for 1 Mbps or 5.5 Mbps.
#[derive(Clone, Copy, Debug)]
pub struct DsssRate {
    pub mbps: f64,
    pub modulation: &'static str,
    pub sens_dbm: Option<f64>,
}

pub const RATES: [DsssRate; 4] = [
    DsssRate { mbps: 1.0, modulation: "DBPSK (Barker)", sens_dbm: None },
    DsssRate { mbps: 2.0, modulation: "DQPSK (Barker)", sens_dbm: Some(-80.0) },
    DsssRate { mbps: 5.5, modulation: "CCK", sens_dbm: None },
    DsssRate { mbps: 11.0, modulation: "CCK", sens_dbm: Some(-76.0) },
];

/// Fastest 802.11b rate with a stated minimum that the received level meets. Rates without a stated minimum are skipped.
pub fn rate_for_rssi(rssi_dbm: f64, margin_db: f64) -> Option<&'static DsssRate> {
    RATES.iter().rev().find(|r| r.sens_dbm.is_some_and(|s| rssi_dbm + margin_db >= s))
}
