#!/usr/bin/env bash
# Build the offline decision-map observer in a new directory. Never patch the pin.
set -euo pipefail
out=${1:?usage: build.sh NEW_DIRECTORY}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
. "$repo/third_party/luajit.upstream"
qemu="\"${BMSX_QEMU_ARM:?set BMSX_QEMU_ARM}\" -cpu cortex-a7 -L \"${ARM_RUNTIME_SYSROOT:?set ARM_RUNTIME_SYSROOT}\""
mkdir "$out"
git -C "$repo" archive "$tree" | tar -xf - -C "$out"
patch --batch -d "$out" -p1 < "$here/decision-map.patch"
make -C "$out" -j2 "GIT_RELVER=echo $relver > luajit_relver.txt" HOST_CC=arm-linux-gnueabihf-gcc CROSS=arm-linux-gnueabihf- \
    TARGET_CFLAGS='-mcpu=cortex-a7 -mfpu=neon-vfpv4 -mfloat-abi=hard' "MINILUA_X=$qemu host/minilua" "BUILDVM_X=$qemu host/buildvm"
