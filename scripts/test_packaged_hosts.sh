#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
	echo 'Usage: test_packaged_hosts.sh <release-build> <debug-build>' >&2
	exit 2
fi
readonly -a renderer=(--debug --core "$1/libretro_bmsx.so" --host "$2/bmsx_libretro_host")

npm run build:product -- --target node-headless-player --debug
npm run build:bios -- --debug
npm run build:cart -- carts/bare_metal_cart --debug

status=0
stage() {
	local name=$1
	shift
	printf '\n=== %s ===\n' "$name"
	"$@" || status=$?
}
stage 'Native renderer parity (monitor)' node scripts/render/pixel_parity.mjs bare_metal_cart "${renderer[@]}" --timeline tests/carts/bare_metal_cart/monitor.json
stage 'Native renderer parity (GX)' node scripts/render/pixel_parity.mjs bare_metal_cart "${renderer[@]}" --timeline tests/carts/bare_metal_cart/parity.json
exit "$status"
