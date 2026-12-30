#!/bin/sh
set -eu
cd "$(dirname "$0")"
RUSTC="$(rustup which --toolchain stable rustc)" rustup run stable cargo build --locked --release --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/openplan_offline_rf.wasm viewer/
