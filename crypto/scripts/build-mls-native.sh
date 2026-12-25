#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ "$#" -ne 1 ]]; then
  echo "Usage: $0 <rust-target-triple>" >&2
  echo "Examples: aarch64-linux-android, aarch64-apple-ios, x86_64-pc-windows-msvc, x86_64-unknown-linux-gnu" >&2
  exit 2
fi

TARGET="$1"
rustup target add "$TARGET"
cargo build --release -p chat-mls --target "$TARGET"
echo "Built target $TARGET. Bundle the resulting cdylib with the matching Flutter runner."
