#!/bin/sh
# Control the SNES Mini with the PC keyboard: opens the keyboard focus window
# of control.py. Usage: keyboard.sh [user@address], default root@169.254.13.37.
set -eu
exec python3 "$(dirname "$0")/control.py" --ssh "${1:-root@169.254.13.37}" keyboard
