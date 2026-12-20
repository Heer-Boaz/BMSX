#!/usr/bin/env bash
set -euo pipefail

# Serve dist with the player, Studio and the workspace APIs: npm run serve -- [--port 8080] [--dir dist] [--spa] [--cache no-store]
# Use serve-dist-wsl.sh explicitly for LAN access from WSL.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# Explicit directories are already-built exports. The ordinary development
# server mounts the deployable game library alongside Studio.
build_site=true
for arg in "$@"; do
	case "$arg" in
		--workspace|--help|-h|--dir|-d) build_site=false ;;
	esac
done
if "$build_site"; then
	npm run build:site
	set -- --site dist/site "$@"
fi
exec node --import tsx studio/server/serve-dist.mjs "$@"
