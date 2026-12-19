#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
	echo 'Usage: npm test -- suite <native-release-build> <native-debug-build>' >&2
	exit 2
fi
if ! grep -qx 'BMSX_BUILD_LIBRETRO:BOOL=ON' "$1/CMakeCache.txt" ||
	! grep -qx 'BMSX_ENABLE_GLES2:BOOL=ON' "$1/CMakeCache.txt"; then
	echo 'The suite needs a completed Release core with libretro and GLES2 enabled.' >&2
	exit 2
fi
if ! grep -qx 'BMSX_BUILD_LIBRETRO_HOST:BOOL=ON' "$2/CMakeCache.txt"; then
	echo 'The suite needs a completed Debug build with BMSX_BUILD_LIBRETRO_HOST enabled.' >&2
	exit 2
fi

status=0
stage() {
	local name=$1
	shift
	printf '\n=== %s ===\n' "$name"
	"$@" || status=$?
}

# These stages share one cgroup and run one after another.
stage 'Headless areas and rewind' node scripts/test_headless.mjs "$1"
stage 'Studio authoring' node scripts/test_suites.mjs studio-authoring
stage 'Browser player' node scripts/test_suites.mjs browser-platform
stage 'Packaged hosts' bash scripts/test_packaged_hosts.sh "$1" "$2"
stage 'Releases outside the repository' node scripts/test_suites.mjs release
exit "$status"
