#!/bin/bash
set -euo pipefail
for r1_trial in 1 2 3; do
  if [ "$r1_trial" = 2 ]; then r1_order='final reference'; else r1_order='reference final'; fi
  for r1_side in $r1_order; do
    if [ "$r1_side" = reference ]; then
      r1_repository=/workspace/scratch/56c33c8e5dbd/BMSX-r1-reference
    else
      r1_repository=/workspace/scratch/56c33c8e5dbd/BMSX
    fi
    cd "$r1_repository"
    r1_destination=/tmp/blua32-r1/acceptance/$r1_side
    r1_trial_root=$r1_destination/cold-$r1_trial
    mkdir -p "$r1_trial_root"
    for r1_target in system pietious; do
      if [ "$r1_target" = system ]; then r1_bios_mode=empty-store; else r1_bios_mode=prepared-bios; fi
      unshare --user --map-root-user --mount --cgroup bash -c \
        'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
        npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts \
        "$r1_target" "$r1_trial_root/store" "$r1_trial_root/output" \
        "$r1_destination/$r1_target-$r1_trial.json" "$r1_bios_mode" \
        > "$r1_destination/$r1_target-$r1_trial.log" 2>&1
      python3 - "$r1_side" "$r1_destination/$r1_target-$r1_trial.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[2]))
print(json.dumps({'side':sys.argv[1],'target':d['target'],'report':sys.argv[2],
 'luaMs':next(p['milliseconds'] for p in d['phases'] if p['name'] in ['Compile system Lua','Compile cartridge Lua']),
 'buildMs':d['buildMs'],'peakRssKiB':d['peakRssKiB']}),flush=True)
PY
    done
  done
done
