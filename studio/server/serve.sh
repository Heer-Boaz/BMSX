#!/usr/bin/env bash
set -euo pipefail

# Serve dist with the player, Studio and the workspace APIs: npm run serve -- [--port 8080] [--dir dist] [--spa] [--cache no-store]
# Under WSL the server listens on the LAN and opens the Windows firewall for
# its port. If that fails without admin rights, run studio/server/allow_8080.ps1 as
# Administrator once. A phone reaches it best with WSL2 mirrored networking.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# Explicit directories are already-built exports. The ordinary development
# server mounts the deployable game library alongside Studio.
build_site=true
lan=true
for arg in "$@"; do
	case "$arg" in
		--workspace|--help|-h) build_site=false; lan=false ;;
		--dir|-d) build_site=false ;;
	esac
done
if "$build_site"; then
	npm run build:site
	set -- --site dist/site "$@"
fi
if "$lan" && grep -qi microsoft /proc/version 2>/dev/null; then
	exec bash studio/server/serve-dist-wsl.sh "$@"
fi
node studio/server/setup_https.mjs
exec node --import tsx studio/server/serve-dist.mjs "$@"
