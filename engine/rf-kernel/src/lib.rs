//! Openplan RF offline kernel: a direct-path multi-wall model over a 3D scene (`model`), the per-generation 802.11 PHY
//! (`wlan`) and the 5G NR layer (`nr`).
//! Every figure this crate produces is an uncalibrated prediction. See README.md.

// Validation is written as `!(x > 0.0)` on purpose: unlike `x <= 0.0`, it also rejects NaN.
#![allow(clippy::neg_cmp_op_on_partial_ord)]

pub mod gen;
pub mod grid;
pub mod json;
pub mod model;
pub mod nr;
pub mod parity;
pub mod scene;
pub mod wlan;
