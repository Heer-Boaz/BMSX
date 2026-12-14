#!/bin/sh
# Run one local measurement command between read-only checks on its Mini.
set -eu
usage() {
    cat <<'HELP'
Usage: measure.sh [--force] --ssh USER@HOST [COMMAND [ARG...]]

Check the SNES Mini over SSH. With COMMAND, run it locally for one
measurement on that Mini, then check again. Without COMMAND, check only.
Example: measure.sh --ssh root@169.254.13.37 ssh root@169.254.13.37 uptime

A stuck HDMI I2C bus can consume most of a core in ep952_task (430 ticks
in 5 s observed, 86% at HZ=100). This can mask gains from moving work
to another core. Audible sound and ALSA underruns cannot diagnose it.
We require HDMI=1, no "Stuck Low" in the retained kernel log and at most
25 ticks in 5 s (5% policy limit; healthy observation: 82 ticks/minute).
Checks sample before and after, not continuously during the timed run.

On HDMI/I2C failure, sync, disconnect power, cold boot and recheck.
Never unbind/rebind hdmi_i2c (kernel oops observed) or clear dmesg.
--force still checks but allows a diagnostic command despite a failed
or unavailable check. Its results are unverified, not benchmark evidence.
HELP
}

case ${1-} in
    -h|--help) usage; exit 0 ;;
    --force) force=yes; shift ;;
    *) force=no ;;
esac
if [ "$#" -lt 2 ] || [ "$1" != --ssh ]; then
    usage >&2
    exit 2
fi
target=$2
shift 2
if [ "$#" -eq 0 ]; then force=no; fi

echo "Checking HDMI/I2C: a stuck bus can cost 86% of one Mini core and distort timings." >&2
check_mini() {
    echo "Mini $target: $1" >&2
    ssh -T -o BatchMode=yes -o ConnectTimeout=5 -- "$target" sh -s >&2 <<'REMOTE' || {
set -eu
check_bus() {
    hdmi=$(cat /sys/class/switch/hdmi/state)
    echo "HDMI=$hdmi"
    log=$(dmesg)
    case "$log" in
        *"Stuck Low"*) echo "Stuck Low in kernel log"; exit 1 ;;
    esac
    [ "$hdmi" = 1 ]
}

# Kernel threads have no command line; locate this one by comm.
check_bus
stat=
for file in /proc/[0-9]*/comm; do
    read -r name < "$file" || continue
    if [ "$name" = ep952_task ]; then
        stat=${file%comm}stat
        break
    fi
done
if [ -z "$stat" ]; then
    echo "ep952_task not found"
    exit 1
fi

ticks() {
    # Fixed comm without whitespace: fields 14 and 15 are utime and stime.
    read -r pid comm state ppid pgrp session tty tpgid flags min cmin maj cmaj user system rest < "$stat"
    [ "$comm" = '(ep952_task)' ]
    echo $((user + system))
}
before=$(ticks)
sleep 5
after=$(ticks)
delta=$((after - before))
echo "ep952_task: $delta ticks / 5 s (limit 25)"
check_bus
[ "$delta" -ge 0 ] && [ "$delta" -le 25 ]
REMOTE
        echo "Mini check failed: no valid measurement. For HDMI/I2C faults, cold boot and recheck." >&2
        if [ "$force" = no ]; then
            echo "Use --force before --ssh for diagnostic runs only. See --help." >&2
            exit 1
        fi
        echo "WARNING: --force: unverified run; discard benchmark results." >&2
    }
}

check_mini preflight
if [ "$#" -gt 0 ]; then
    status=0
    "$@" || status=$?
    check_mini postflight
    exit "$status"
fi
