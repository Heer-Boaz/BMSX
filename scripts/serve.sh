#!/usr/bin/env bash
set -euo pipefail

# Serve dist with the player, Studio and the workspace APIs: npm run serve -- [--port 8080] [--dir dist] [--spa] [--cache no-store]
# Under WSL the server listens on the LAN and opens the Windows firewall for
# its port. If that fails without admin rights, run scripts/allow_8080.ps1 as
# Administrator once. A phone reaches it best with WSL2 mirrored networking.
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if grep -qi microsoft /proc/version 2>/dev/null; then
	exec bash scripts/serve-dist-wsl.sh "$@"
fi
exec node scripts/serve-dist.mjs "$@"
