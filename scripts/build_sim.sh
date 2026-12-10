#!/usr/bin/env bash
# Builds the WoWSims Forever simulator for the browser and regenerates the data it reads.
#
#   scripts/build_sim.sh <wowsims/forever checkout>
#
# Needs Go, protoc and protoc-gen-go on the PATH. Writes app/public/sim/lib.wasm (WoWSims' own
# sim/wasm entry point, unchanged), Go's wasm_exec.js that starts it, and the JSON files of
# scripts/gen_sim_data.py. Commit the results: the site build does not run this.
set -euo pipefail
SRC=$(cd "$1" && pwd)
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/app/public/sim"
mkdir -p "$OUT"

cd "$SRC"
# The Go code generated from the .proto files is not checked in to WoWSims.
protoc -I=./proto --go_out=./sim/core ./proto/*.proto
GOOS=js GOARCH=wasm go build -ldflags "-w -s" -o "$OUT/lib.wasm" ./sim/wasm/
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$OUT/wasm_exec.js"
git rev-parse HEAD > "$OUT/VERSION"
python3 "$ROOT/scripts/gen_sim_data.py" "$SRC"
ls -la "$OUT"
