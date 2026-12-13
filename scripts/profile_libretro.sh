#!/usr/bin/env bash
set -euo pipefail

# Rebuild the Release libretro core, host, BIOS and cart, then time one
# scripted soak offscreen.
case "${1-}" in
	particle-benchmark) rom=bare_metal_cart backend=gles2 frames=2400 warmup=500 pacing=() ;;
	gx-dependency-soak) rom=bare_metal_cart backend=gles2 frames=16000 warmup=500 pacing=(--paced-timeline) ;;
	upload-soak) rom=bare_metal_cart backend=gles2 frames=1200 warmup=300 pacing=() ;;
	cpu-soak) rom=cpu_soak backend=software frames=2400 warmup=300 pacing=() ;;
	*)
		echo 'Usage: bash scripts/profile_libretro.sh <particle-benchmark|gx-dependency-soak|upload-soak|cpu-soak>' >&2
		exit 2
		;;
esac
if [[ $rom == cpu_soak ]]; then
	timeline=tests/carts/cpu_soak/cpu_soak.json
else
	timeline=tests/carts/$rom/${rom}_${1//-/_}.json
fi

cd "$(dirname "${BASH_SOURCE[0]}")/.."
npm run build:product -- --target libretro-wsl --force
make libretro-host-wsl
npm run build:bios -- --force
npm run build:cart -- "$rom" --force
exec ./build-libretro-host-wsl/bmsx_libretro_host --core ./dist/libretro_bmsx.so --video sdl --backend "$backend" \
	--hidden-window --system-dir ./dist/system --rom-folder "$rom" --input-timeline "$timeline" --no-audio \
	"${pacing[@]}" --max-frames "$frames" --timing-report --timing-warmup "$warmup" "./dist/$rom.rom"
