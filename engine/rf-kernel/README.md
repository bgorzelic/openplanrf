# openplan-rf-kernel

Offline RF kernel in Rust: a direct-path multi-wall model over a 3D scene. It loads a scene, computes a per-AP RSSI grid at a
given receiver floor, height and frequency, and writes JSON. No IPC, no telemetry, no browser: a library and a CLI.

It also holds the radio layers that sit on top of propagation: `wlan` (one module per 802.11 generation, b through be) and
`nr` (5G NR FR1 indoor). See [Radio layers](#radio-layers).

**Every figure it produces is an uncalibrated prediction.** The export says so in `calibration` and in its `assumptions`.

```sh
cargo test                                   # 49 tests, no network, no dependencies to fetch
cargo run --release -- grid fixtures/five-ap-synthetic.scene.json --freq-mhz 5500 --rx-floor 1 --rx-height 1.0 -o out/grid.json
cargo run --release -- parity fixtures/five-ap-synthetic.scene.json fixtures/openplan-reference.json
cargo run --release -- parity fixtures/five-ap-synthetic.scene.json fixtures/openplan-reference-3d.json   # Openplan RF 3D paths: cross-floor too
cargo run --release -- gen --seed 42 --floors 3 --width 60 --depth 30 --aps 12 -o out/s42.scene.json
tools/parity-sweep.sh 1 60                    # generate 60 scenes, check each against Openplan's predictor
cargo run --release -- phy-table ax           # every valid 802.11ax rate and minimum sensitivity, as JSON
```

## Model (`mw-direct/1`)

```
L    = L_dist(d, f) + L_c + sum(wall crossings) + sum(slab crossings)
RSSI = P_tx + G_tx - L
```

- `L_dist`: free space `20 log10(4 pi d f / c)`, or log-distance `L0 + 10 n log10(d / d0)` with `L0` = free space at `d0`
  unless given. `--model openplan-baseline` uses the existing predictor's 1 m table and exponent 3.
- Crossings: the straight 3D segment from AP to receiver is intersected with every wall (a plan segment extruded over a
  height range) and every slab (a horizontal polygon). A crossing inside an opening takes the opening's loss: 0 for an open
  doorway, the leaf material for a closed door. By default an opening applies only between its sill and head.
- Material loss: `loss(f) = loss_db_ref * (f / ref_mhz)^freq_exponent`, per material, recorded in the scene with its basis.
- Not modelled: reflection, diffraction, incidence angle, antenna patterns (non-omni APs are rejected, not ignored),
  receiver gain, shadowing. `L_c` is 0 until a survey fits it.
- Contact rules (ray parallel to a wall, corners, T junctions) are listed at the top of `src/model.rs` and tested.
- Brute force over walls, single-threaded, `f64`. The five-AP grid (4,800 links) takes about 5 ms. A BVH and SIMD come when a
  scene needs them, and are to be tested against this scalar path.

## Radio layers

Propagation is the same for every generation: a wall costs the same dB to Wi-Fi 4 and Wi-Fi 7 at the same frequency. What
changes per generation is the PHY, so each has its own module under `src/wlan/`:

| Module | Generation | What it holds |
|---|---|---|
| `wlan::dsss` | 802.11b (Wi-Fi 1) | 1, 2, 5.5, 11 Mbps; stated minimums at 2 and 11 Mbps only |
| `wlan::ofdm` | 802.11a/g (Wi-Fi 2/3) | the eight 6-54 Mbps rates, sensitivity and adjacent-channel rejection |
| `wlan::ht` | 802.11n (Wi-Fi 4) | 20/40 MHz tone plans, the HT index (MCS + 8 x (streams - 1)) |
| `wlan::vht` | 802.11ac (Wi-Fi 5) | 20-160 MHz tone plans and the combinations the standard leaves undefined |
| `wlan::he` | 802.11ax (Wi-Fi 6/6E) | full-band RU tone counts; 12.8 us symbol with 0.8/1.6/3.2 us GI |
| `wlan::eht` | 802.11be (Wi-Fi 7) | HE plus 320 MHz (6 GHz only) and 4096-QAM |
| `nr` | 5G NR FR1 | TR 38.901 InH-Office path loss, TS 38.306 peak rate, N_RB at 30 kHz, CQI Table 2, bands n41/n48/n77/n78/n79 |

`Generation` in `src/wlan/mod.rs` dispatches to them: valid widths per band, guard intervals, `rate_mbps`, `sensitivity_dbm`,
`mcs_for_rssi` and `mcs_for_sinr` (which never return an undefined combination). Rates are single-user PHY rates;
sensitivities are the standard's floor, which shipping radios beat by about 6-13 dB.

`fixtures/phy-golden.json` holds published values with their sources. Both these tests (`tests/wlan.rs`, `tests/nr.rs`) and the
JavaScript engine (`engine/tests/phy-golden.test.mjs`) must reproduce them. The values' status and the sources not yet read in
the standards themselves are in `docs/reference/phy-generations-2026-12-01.md`.

## Scene and export

`fixtures/five-ap-synthetic.scene.json` (`openplan.rf-scene/1`) is an invented two-floor, 40 m x 24 m office: five omni APs
(four on floor 1, one on floor 2), plasterboard, concrete and glass walls, seven doors (open and closed), one slab. Frame:
building-local metres, x east, y north, z up. Material figures are Openplan's existing uncalibrated defaults; each states its basis.

The export (`openplan.rf-grid/1`) carries the model revision, model parameters, frequency, receiver height, scene name, revision
and content hash, the grid definition, the assumptions, and one `rssi_dbm` array per AP (row-major, y outer, dBm to 0.001).
The same scene and request always give the same bytes.

## Synthetic floor-plan generator (`gen-office/1`)

`openplan-rf gen` writes an invented office as an `openplan.rf-scene/1` scene from a seed, a floor count, a footprint and an AP
count. It is plain deterministic code (SplitMix64, integer geometry on a 0.1 m lattice, exact decimal output): the same
arguments give the same bytes on every platform, and `tests/gen.rs` pins the default scene's hash so a layout change shows up
as a failing test and a revision bump.

Each floor gets a concrete shell, one corridor along x, and 3 to 9 m rooms on both sides. Partitions are plasterboard or
concrete; each room's corridor wall is plasterboard or glass, with one door (open, or with a wood or glass leaf) when the
room is wide enough. Upper floors sit on a slab, and some buildings leave an atrium with no slab at the east end. APs go
round-robin over floors, one per room while rooms last, 0.3 m clear of every wall, on a 10 mm lattice offset by 3 mm so
rays to the 0.5 m cell centres rarely pass exactly through a wall end. Material figures are the same uncalibrated Openplan
defaults as the fixture, each with its stated basis. Limits: 1 to 6 floors, 12 to 200 m by 10 to 100 m, 1 to 64 APs.

Tested over 300 seeds and three sizes: every scene loads, rooms tile each floor exactly, every AP is inside its own room and
sees it unobstructed, no door leaf loses more than its wall, and limiting openings to their height only ever weakens a cell.

## Parity with the existing predictor

`tools/openplan-reference.mjs` runs Openplan's `pathGeometry` + `pathLossDb` (`engine/src/rf.mjs`) over the same scene and grid
and writes `fixtures/openplan-reference.json`. `explorer/tests/rf-kernel-reference.test.mjs` fails if that file goes stale.

| Case | Result |
|---|---|
| Same floor, Openplan's assumptions (its 1 m loss, exponent 3, plan-view openings), 4 APs x 3 bands x 960 cells | identical to the reference's 0.0001 dB rounding |
| Same floor, opening heights on | 44 to 55 cells per AP are weaker, by one partition at most (3.5 dB at 5.5 GHz): rays that pass a doorway above its 2.1 m head |
| AP one floor up | not a parity case: Openplan splits the plan path at its midpoint and charges a flat floor loss; the kernel intersects the 3D path. 67 of 960 cells differ, by whole wall crossings |

`tools/parity-sweep.sh [first-seed] [count] [gen options]` repeats this on generated scenes. Cells whose ray touches a wall
end or a door jamb are skipped and counted, because the two models' contact conventions differ there (Openplan's segment
test is strict at both ends). Run on 14 November 2026: 60 scenes at the defaults (518,400 same-floor cells), 20 at 3 floors,
96 x 40 m, 18 APs (1,382,400) and 20 single-floor 18 x 12 m (25,920): 0 skipped, 0 differing. With an AP moved onto the
integer lattice, 9 cells were skipped and the rest still matched; a 0.5 dB change to one same-floor reference value fails.

One finding from the free-space test, pinned in `tests/kernel.rs`: Openplan's 1 m loss for 6 GHz (48.2 dB, `calibrate.mjs FSPL1`)
is 0.5 dB under free space at the 6.5 GHz it uses for wall scaling (48.71 dB). The 2.4 and 5 GHz entries agree to rounding.
The kernel reproduces the table only under `openplan-baseline`; its own models derive the 1 m loss from the frequency.

## Dependencies

None. The reuse gate (RepoHunter) could not be run in the session that created this crate, so nothing was added ungated:
`src/json.rs` is a small strict JSON reader. Swapping it for `serde_json` is a contained change once that is evaluated.
