#!/bin/sh
# A native replay uses the packaged core, the cart's BIOS and no desktop devices.
set -eu
if [ "$#" -eq 0 ] || [ "$1" = --help ]; then
    echo 'Usage: bmsx-libretro <cart.rom> [--input-timeline <file.json> | --max-frames N | --control PORT] [host options]'
    exit 0
fi
kit=$(dirname "$(realpath "$0")")
export SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software
exec "$kit/bmsx_libretro_host.wsl" --core "$kit/libretro_bmsx.so" \
    --system-dir "$(dirname "$1")/system" --video sdl --hidden-window --no-audio \
    --backend software --rewind off --crt-postprocessing off --dither off "$@"
