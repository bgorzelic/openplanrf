//! 802.11ax HE (Wi-Fi 6 and 6E). 2.4, 5 and 6 GHz; 20-160 MHz; up to 8 streams; MCS 0-11 (1024-QAM); a 4x longer symbol
//! (12.8 us) with 0.8, 1.6 or 3.2 us GI. Single-user full-band rates only; OFDMA resource units are not modelled here.

/// Data tones for full-band RUs: 242-tone (20 MHz) 234, 484-tone 468, 996-tone 980, 2x996-tone 1960.
pub fn data_subcarriers(width_mhz: u32) -> Option<u32> {
    match width_mhz {
        20 => Some(234),
        40 => Some(468),
        80 => Some(980),
        160 => Some(1960),
        _ => None,
    }
}
