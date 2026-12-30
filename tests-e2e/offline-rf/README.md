# Offline multi-wall RF prototype

Run from this directory with Cargo and Node.js installed.

```sh
cargo run --locked -- fixtures/five-ap.json > five-ap-rssi.json
cargo test --locked
node --test parity.test.mjs
```

The JSON contains one RSSI layer per AP in input order. Each layer is a flat
row-major array. Column zero and row zero identify the grid origin, and adjacent
cells are separated by `step_m`. All receivers are at the origin's Z height.
With the same executable and input, repeated runs produce identical JSON.
Every grid is explicitly labeled `uncalibrated`.

Each obstacle is a 3D axis-aligned box with a fixed loss for the input band.
Charge that loss once when the direct AP-to-receiver segment passes through the
box's interior. Boundary-only contact adds no loss. Model a doorway with a gap
between boxes, and a floor with a thin horizontal box. Distinct overlapping
obstacles each contribute their configured loss.

The fixture is synthetic, created November 14, 2026. AP power, gain, geometry
and slab loss are illustrative assumptions. The 1 m reference loss, exponent,
and drywall and block loss match the defaults in
[`engine/src/calibrate.mjs`](../../engine/src/calibrate.mjs).
The parity test supplies independent expected crossing counts to that predictor
and checks the Rust results within 1e-9 dB. This prototype lives under
`tests-e2e/` to keep it within the repository's Codex-owned verification area.

## Browser viewer

Install the Rust WebAssembly target once, then build and serve this directory.

```sh
rustup target add --toolchain stable wasm32-unknown-unknown
sh build-viewer.sh
python3 -m http.server 8766 --bind 127.0.0.1
```

Open [the viewer](http://127.0.0.1:8766/viewer/) in a WebGL 2 browser. Select
one of the five APs to see its uncalibrated coverage at the fixture's receiver
height. Drag any AP or focus its marker and use the arrow keys to move it in
0.25 m steps. Both controls preserve the AP's height. Reset restores the
fixture positions.

The browser displays the same fixture at 0.25 m sampling. It schedules one
selected-AP prediction per requested animation frame and uploads the colors to
a WebGL texture. The native CLI and the WASM library call the same Rust kernel.
The WASM binary is generated locally. Rebuild it after changing the fixture or
Rust code.

```sh
node --test parity.test.mjs wasm.test.mjs
```
