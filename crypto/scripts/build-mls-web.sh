#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
rustup target add wasm32-unknown-unknown
cd "$ROOT/crates/chat-mls"
wasm-pack build --release --target web --features wasm --out-dir ../../../apps/mobile/web/pkg
