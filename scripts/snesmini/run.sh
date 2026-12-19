#!/usr/bin/env bash
# Run a cart with the SDK's own core and host, without installing a Clover entry.
set -euo pipefail
usage() {
    echo 'Usage: bmsx-snesmini-run --ssh USER@HOST --rom FILE.rom --input-timeline FILE.json --out DIR'
}
target= rom= timeline= out=
while (($#)); do
    case $1 in
        -h|--help) usage; exit 0 ;;
        --ssh) target=$2 ;;
        --rom) rom=$2 ;;
        --input-timeline) timeline=$2 ;;
        --out) out=$2 ;;
        *) usage >&2; exit 2 ;;
    esac
    shift 2
done
if [[ -z $target || -z $rom || -z $timeline || -z $out ]]; then usage >&2; exit 2; fi

kit=$(dirname "$(realpath "$0")")/../../dist/snesmini
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/system" "$out"
ln -s "$(realpath "$rom")" "$stage/cart.rom"
ln -s "$(realpath "$timeline")" "$stage/input.json"
ln -s "$(realpath "$(dirname "$rom")/system/bmsx-bios.rom")" "$stage/system/bmsx-bios.rom"
ln -s "$kit/core/current/libretro_bmsx.so" "$stage/core.so"
ln -s "$kit/host/current/bmsx_libretro_host" "$stage/host"

# The SSH stream carries a tar in each direction. Keep diagnostics off stdout.
tar -C "$stage" -chf - . | ssh -o BatchMode=yes -o ConnectTimeout=10 -- "$target" '
    set -e
    dir=$(mktemp -d)
    trap "cd /; rm -rf $dir" EXIT
    cd "$dir"
    tar -xf -
    chmod +x host
    mkdir save screenshots
    if pidof bmsx_libretro_host >/dev/null; then
        echo "Exit the BMSX game before running a timeline." >&2
        exit 1
    fi
    uistop >&2
    trap "cd /; uistart >&2; rm -rf $dir" EXIT
    sleep 2
    # An orphaned Clover process can hold ALSA open indefinitely after uistop.
    if fuser /dev/snd/pcmC0D0p >/dev/null 2>&1; then
        echo "Mini audio is still in use after uistop." >&2
        exit 1
    fi
    result=0
    ./host cart.rom --core ./core.so --system-dir ./system --save-dir ./save \
        --backend gles2 --rewind off --input-timeline ./input.json --paced-timeline \
        --timing-report --timing-warmup 1 >run.log 2>&1 || result=$?
    tar -cf - run.log screenshots
    exit "$result"
' | tar -C "$out" -xmf -
grep -E "\[timing\]|input timeline completed" "$out/run.log"
grep -q "input timeline completed" "$out/run.log"
