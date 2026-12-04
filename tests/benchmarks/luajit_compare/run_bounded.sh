#!/usr/bin/env bash
set -euo pipefail
repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
cd "$repo_dir"
exec unshare --user --map-root-user --mount --cgroup --fork sh -c '
  mkdir -p /sys/fs/cgroup &&
  mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup &&
  mount -t tmpfs -o mode=1777,nosuid,nodev tmpfs /tmp &&
  exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs npm run test:exec -- "$@"
' jit-compare "$@"
