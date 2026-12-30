//! 802.11be EHT (Wi-Fi 7). HE's tone plan plus 320 MHz (4x996-tone, 3920 data tones, 6 GHz only), 4096-QAM (MCS 12-13), up to
//! 16 streams in the standard. Multi-link operation is a MAC feature and is not modelled in the PHY.

pub fn data_subcarriers(width_mhz: u32) -> Option<u32> {
    match width_mhz {
        320 => Some(3920),
        w => super::he::data_subcarriers(w),
    }
}
