#!/bin/bash
set -euo pipefail
# Run only after all other test/compiler/profiler jobs have stopped.
# Fresh processes and fresh stores; same BIOS treatment on both sides.
for r2_trial in 1 2 3; do
  if [ "$r2_trial" = 2 ]; then r2_order='arrays reference'; else r2_order='reference arrays'; fi
  for r2_side in $r2_order; do
    if [ "$r2_side" = reference ]; then
      r2_repository=/workspace/scratch/0211f28d0ddb/BMSX-r2-reference
    else
      r2_repository=/workspace/scratch/56c33c8e5dbd/BMSX
    fi
    cd "$r2_repository"
    r2_destination=/workspace/scratch/0211f28d0ddb/r2-buffer-results/$r2_side
    r2_trial_root=$r2_destination/cold-$r2_trial
    mkdir -p "$r2_trial_root"
    for r2_target in system pietious; do
      if [ "$r2_target" = system ]; then r2_bios_mode=empty-store; else r2_bios_mode=prepared-bios; fi
      unshare --user --map-root-user --mount --cgroup bash -c \
        'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
        npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts \
        "$r2_target" "$r2_trial_root/store" "$r2_trial_root/output" \
        "$r2_destination/$r2_target-$r2_trial.json" "$r2_bios_mode" \
        > "$r2_destination/$r2_target-$r2_trial.log" 2>&1
      python3 - "$r2_side" "$r2_destination/$r2_target-$r2_trial.json" <<'PYREPORT'
import json,sys
d=json.load(open(sys.argv[2]))
print(json.dumps({'side':sys.argv[1],'target':d['target'],'report':sys.argv[2],
 'luaMs':next(p['milliseconds'] for p in d['phases'] if p['name'] in ['Compile system Lua','Compile cartridge Lua']),
 'buildMs':d['buildMs'],'peakRssKiB':d['peakRssKiB']}),flush=True)
PYREPORT
    done
    unshare --user --map-root-user --mount --cgroup bash -c \
      'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' bmsx-tests \
      npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/run.ts \
      "$r2_destination/world-host-$r2_trial.json" host \
      > "$r2_destination/world-host-$r2_trial.log" 2>&1
    python3 - "$r2_side" "$r2_destination/world-host-$r2_trial.json" <<'PYREPORT'
import json,sys
d=json.load(open(sys.argv[2]));print(json.dumps({'side':sys.argv[1],'host':d['hostUnobservedMs'],'cycles':d['totalCycles']}),flush=True)
PYREPORT
  done
done
