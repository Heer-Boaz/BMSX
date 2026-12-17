#!/bin/sh
# Show the console framebuffer on a SNES Mini again after a BMSX host was
# killed (kill -9) while its frame was scanned out: Clover's own pans leave the
# display layer scaled. Needs the Mini host build (make libretro-host-snesmini).
set -eu
if [ "$#" -ne 2 ] || [ "$1" != --ssh ]; then echo "Usage: restore_display.sh --ssh USER@HOST" >&2; exit 2; fi
tool="$(cd "$(dirname "$0")/../.." && pwd)/.snesmini/build/host/bmsx_snesmini_display_restore"
ssh -o LogLevel=ERROR "$2" 'cat > /tmp/bmsx_snesmini_display_restore && chmod +x /tmp/bmsx_snesmini_display_restore && /tmp/bmsx_snesmini_display_restore; status=$?; rm -f /tmp/bmsx_snesmini_display_restore; exit $status' < "$tool"
