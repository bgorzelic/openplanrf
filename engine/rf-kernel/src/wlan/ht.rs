//! 802.11n HT (Wi-Fi 4). MIMO up to 4 streams, 20 and 40 MHz, short GI. Per-stream MCS 0-7 (no 256-QAM). On air the HT index
//! encodes the stream count: HT-MCS = per-stream MCS + 8 x (streams - 1), so HT-MCS 8 is two streams of BPSK 1/2. Only the
//! equal-modulation indices 0-31 are modelled; MCS 32 and the unequal-modulation 33-76 are not.

pub fn data_subcarriers(width_mhz: u32) -> Option<u32> {
    match width_mhz {
        20 => Some(52),
        40 => Some(108),
        _ => None,
    }
}

/// HT index on air for a per-stream MCS and stream count. `None` outside 1-4 streams or MCS 0-7.
pub fn ht_index(nss: u32, mcs: u8) -> Option<u8> {
    ((1..=4).contains(&nss) && mcs <= 7).then(|| mcs + 8 * (nss as u8 - 1))
}

/// (streams, per-stream MCS) from an HT index 0-31.
pub fn from_ht_index(index: u8) -> Option<(u32, u8)> {
    (index <= 31).then(|| (index as u32 / 8 + 1, index % 8))
}
