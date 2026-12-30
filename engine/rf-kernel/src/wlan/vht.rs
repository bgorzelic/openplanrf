//! 802.11ac VHT (Wi-Fi 5). 5 GHz only, 20-160 MHz, up to 8 streams, MCS 0-9 (256-QAM).
//!
//! Not every (width, streams, MCS) is a defined rate. 802.11-2020 clause 21.5 leaves a combination out when its bits do not
//! split evenly across the BCC encoders. The excluded set (read through secondary sources, not the standard's text):
//! - 20 MHz, MCS 9: valid only at 3 or 6 streams (Wireshark bug 12591, reading 802.11ac-2013 Tables 22-30..22-35; Cisco's table)
//! - 80 MHz, 3 streams, MCS 6 and 80 MHz, 7 streams, MCS 6 (IEEE 802.11-11/0577 comment resolution; Cisco's table)
//! - 80 MHz, 6 streams, MCS 9 and 160 MHz, 3 streams, MCS 9 (RF Wireless World; Cisco's table)
//!
//! 80+80 MHz is treated as 160 MHz.

pub fn data_subcarriers(width_mhz: u32) -> Option<u32> {
    match width_mhz {
        20 => Some(52),
        40 => Some(108),
        80 => Some(234),
        160 => Some(468),
        _ => None,
    }
}

/// Whether the standard defines this combination (width and stream range are checked by the caller).
pub fn combination_valid(width_mhz: u32, nss: u32, mcs: u8) -> bool {
    !matches!((width_mhz, nss, mcs), (20, 1 | 2 | 4 | 5 | 7 | 8, 9) | (80, 3 | 7, 6) | (80, 6, 9) | (160, 3, 9))
}
