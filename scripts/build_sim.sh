#!/usr/bin/env bash
# Compiles WoWSims Forever's simulator (MIT) to WebAssembly for the Optimizer.
#
#   scripts/build_sim.sh [path to a wowsims/forever checkout]
#
# Without a path it clones https://github.com/wowsims/forever at the commit the
# app's game data comes from. Needs Go (the checkout's go.mod picks the
# toolchain), protoc and protoc-gen-go. Writes app/public/sim/lib.wasm and
# Go's wasm_exec.js beside it. Neither is committed; the deploy workflow runs
# this before the tests and the build.
set -euo pipefail

COMMIT=b228273
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-}"
if [ -z "$SRC" ]; then
  SRC="$(mktemp -d)/forever"
  git clone --quiet https://github.com/wowsims/forever.git "$SRC"
  git -C "$SRC" checkout --quiet "$COMMIT"
fi

cd "$SRC"
# The generated Go protobuf code is not committed in WoWSims; this is its `make proto` step for Go.
INCLUDE="$(dirname "$(dirname "$(command -v protoc)")")/include"
protoc -I=./proto -I="$INCLUDE" \
  --go_opt=Mgoogle/protobuf/descriptor.proto=google.golang.org/protobuf/types/descriptorpb \
  --go_out=./sim/core ./proto/*.proto
# with_db embeds WoWSims' item database, so a request needs only item ids.
mkdir -p "$ROOT/app/public/sim"
GOOS=js GOARCH=wasm go build -tags with_db -ldflags "-w -s" -o "$ROOT/app/public/sim/lib.wasm" ./sim/wasm/
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$ROOT/app/public/sim/wasm_exec.js"
echo "Built app/public/sim/lib.wasm from wowsims/forever@$(git rev-parse --short=7 HEAD)"
