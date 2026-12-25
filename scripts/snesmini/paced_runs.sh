#!/bin/sh
# One paced run with input per game on a SNES Mini, then a timing summary.
set -eu
usage() {
    cat <<'HELP'
Usage: paced_runs.sh --ssh USER@HOST --set DIR --out DIR [--guest-ticks] [--preload LIB] GAME:FRAMES...

Upload a self-contained set to /tmp/bmsx-paced on the Mini, run every
GAME for FRAMES frames at real speed with its recorded input, copy the
logs to --out and print timing_summary.py for them. The run sits
between the checks of measure.sh; a failed check stops it.

The set directory holds:
  libretro_bmsx.so, bmsx_libretro_host     core and host built together
  system/bmsx-bios.rom                     the BIOS of the same build
  GAME.rom, GAME.json                      cart and its input timeline
--guest-ticks counts FRAMES in guest frames and ends every host call at the
guest's VBlank. Use it to compare two builds: without it the frame time also
depends on how long each build's startup takes (see README.md). The
timeline's last frame must lie below FRAMES.
--preload LIB is put in LD_PRELOAD of the host (e.g. a PMU counter that
prints a [pmu] line at exit). Clover is stopped for the runs and started
again afterwards. The uploaded files are removed at the end.
Run nothing while someone plays on the Mini.
HELP
}
target= set= out= preload= guest_ticks=
while [ "$#" -gt 0 ]; do
    case $1 in
        -h|--help) usage; exit 0 ;;
        --ssh) target=$2; shift 2 ;;
        --set) set=$2; shift 2 ;;
        --out) out=$2; shift 2 ;;
        --guest-ticks) guest_ticks=yes; shift ;;
        --preload) preload=$2; shift 2 ;;
        *) break ;;
    esac
done
if [ -z "$target" ] || [ -z "$set" ] || [ -z "$out" ] || [ "$#" -eq 0 ]; then usage >&2; exit 2; fi
here=$(cd "$(dirname "$0")" && pwd)
dir=/tmp/bmsx-paced
ssh_() { ssh -o LogLevel=ERROR "$target" "$@"; }
up() { ssh_ "cat > $dir/$2" < "$1"; }

ssh_ "rm -rf $dir; mkdir -p $dir/system $dir/save"
up "$set/libretro_bmsx.so" libretro_bmsx.so
up "$set/bmsx_libretro_host" bmsx_libretro_host
up "$set/system/bmsx-bios.rom" system/bmsx-bios.rom
env=
if [ -n "$preload" ]; then up "$preload" preload.so; env="LD_PRELOAD=$dir/preload.so"; fi
runs=
for spec in "$@"; do
    game=${spec%%:*} frames=${spec#*:}
    up "$set/$game.rom" "$game.rom"
    up "$set/$game.json" "$game.json"
    limit="--max-frames $frames"
    # Host calls outnumber guest ticks: the BIOS startup comes on top.
    [ -z "$guest_ticks" ] || limit="--guest-ticks $frames --max-frames $((frames + 600))"
    runs="$runs
$env ./bmsx_libretro_host $game.rom --core ./libretro_bmsx.so --system-dir ./system --save-dir ./save --backend gles2 --input-timeline $game.json --paced-timeline --timing-report --timing-warmup 1 $limit > $game.log 2>&1; echo host_exit=\$? >> $game.log"
done
ssh_ "chmod +x $dir/bmsx_libretro_host; sync"

# Clover holds the display: stop it, report anything still holding it, and
# start it again whatever the runs do.
sh "$here/measure.sh" --ssh "$target" ssh -o LogLevel=ERROR "$target" "
uistop >/dev/null 2>&1; sleep 2
for p in /proc/[0-9]*; do ls -l \$p/fd 2>/dev/null | grep -q /dev/fb0 && echo \"fb0 held by \$(cat \$p/comm) \${p#/proc/}\"; done
cd $dir
$runs
uistart >/dev/null 2>&1; sleep 3
echo \"swap free: \$(grep SwapFree /proc/meminfo)\"; grep -h host_exit *.log | sort | uniq -c"

mkdir -p "$out"
ssh_ "cd $dir && tar cf - *.log" | tar xf - -C "$out"
ssh_ "rm -rf $dir"
python3 "$here/timing_summary.py" "$out"
