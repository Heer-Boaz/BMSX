#!/usr/bin/env bash
set -euo pipefail

# Run a built cart on the debug headless player (plays, replays input timelines,
# serves host control), or with --tooling first on Studio's tooling host
# (Lua test suites, Studio under control, the fantasy-CPU profiler).
cd "$(dirname "${BASH_SOURCE[0]}")/.."
host=host_headless
if [[ ${1-} == --tooling ]]; then
	host=host_headless_tooling
	shift
fi
exec node "dist/$host.debug.js" --system-rom dist/system/bmsx-bios.debug.rom "$@"
