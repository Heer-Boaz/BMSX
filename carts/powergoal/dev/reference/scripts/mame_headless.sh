#!/bin/sh
# Normal headless provider options, shared with the M16 capture scripts.
# Use this as --mame for older recorders that do not add these options.
set -eu
exec "${POWERGOAL_REAL_MAME:-mame}" "$@" \
  -window -resolution 320x240 \
  -keyboardprovider none -mouseprovider none -lightgunprovider none \
  -joystickprovider none -uifontprovider none -midiprovider none \
  -networkprovider none -output none -noreadconfig
