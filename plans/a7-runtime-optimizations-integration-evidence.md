# Integration evidence for the selected A7 runtime optimizations

## Scope and counting

This records integration checks performed on 2026-12-02 for
`feature/a7-runtime-optimizations-20261202`. Root owns the final revision,
publication and the final host/ARM results recorded below.

| Invocation | Result | Scope |
| --- | --- | --- |
| Full TypeScript machine suite | 1,804 cases: **1,775 passed, 29 skipped, 0 failed** | Root's full machine run, before supplying the optional native runners. |
| Runner-enabled parity selection | **91 passed, 0 skipped, 0 failed**, 30.12 s | All 29 optional machine cases above, plus the conditional native comparisons and ordinary tests in the same 16 files. |
| State/history/GC selection | **121 passed, 0 skipped, 0 failed**, 8.49 s | CPU/runtime snapshots, replay, history sequences, incremental collection, allocation work and runtime timing. |
| Stack/runtime inspection selection | **29 passed, 0 skipped, 0 failed**, 7.26 s | Root's real stack inspection and progression runtime projection tests. |
| Complete native host CTest | **121/121 passed**, 20.45 s | The complete configured host suite after the final gate/dispatch build and all affected fixture updates. |
| Cortex-A7 QEMU CTest selection | **23/23 passed**, 31.43 s | Native loops, Float modes, history, callbacks, calls, tables, memory, cross-image execution, diagnostics and perf maps. |
| Compiler worker enabled | **3/3 passed**, 0.43 s | Worker, native image code and native compiled links. |
| Runtime replay conformance | **Exit 0; all producers and comparisons passed** | C++, TS interpreter, generated JavaScript, TS/C++ hosts and libretro replay/rewind. |
| TypeScript build checks | **Passed** | Machine, Lua toolchain, ROM packer and IDE. |

These are invocation counts, not a count of unique tests. The 91 runner-enabled
tests and 121 state/history/GC tests overlap the full machine suite. The
runner-enabled invocation resolves the earlier 29 optional skips; it does not
add 91 distinct new cases to the full-suite total. The runtime conformance
script is reported separately rather than assigning its PASS markers a Node
test count.

The runner-enabled and state/history/GC invocations used the completed current
host build. No Ninja build ran concurrently with those executables being
relinked. This validation changed no production or test source.

## Actual 8 GiB gate

Tests used the repository's existing npm entry points. The sandbox exposes its
already bounded cgroup in a private namespace; it does not raise the limit or
bypass `scripts/test.sh`. That script verifies a real kernel memory limit of at
most 8,589,934,592 bytes before executing the test process.

The following shell function names the exact sandbox prefix used by the
commands below. It is reproduction notation, not new repository infrastructure.

```bash
cd /workspace/scratch/553f35ebbae5/BMSX

a7_bounded() {
  unshare --user --map-root-user --mount --cgroup --fork sh -c \
    'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
    a7-test "$@"
}
```

## Native runner coverage

All four existing environment selectors pointed to absolute paths in the
completed host build. The selection includes `compiled32` and the comparisons
that are conditional inside otherwise unskipped BIOS, cartlib and compiler
register-lifetime cases.

```bash
BMSX_CPU32_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_cpu32_tests \
BMSX_NUMERIC32_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_numeric32_tests \
BMSX_VALUE32_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_value32_tests \
BMSX_VALUE_STORAGE_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_value_storage_tests \
a7_bounded npm test -- \
  tests/machine/bios_pack32.test.ts \
  tests/machine/numeric32.test.ts \
  tests/machine/cpu32.test.ts \
  tests/machine/value32.test.ts \
  tests/machine/value_storage.test.ts \
  tests/machine/bios_math32.test.ts \
  tests/machine/bios_number32.test.ts \
  tests/machine/compiler32.test.ts \
  tests/machine/word_moves32.test.ts \
  tests/machine/compiled32.test.ts \
  tests/machine/bios_format32.test.ts \
  tests/machine/bios_time32.test.ts \
  tests/machine/cartlib_words32.test.ts \
  tests/machine/compiler_register_lifetimes.test.ts \
  tests/machine/bios_math_trig.test.ts \
  tests/machine/cartlib_fixed_motion.test.ts
```

Result: **91/91 passed, no skips**. This covers actual raw value/storage traces,
numeric payloads, faults, memory transfers, source-produced images, guest BIOS
behavior, compiled execution and call/register lifetime comparisons. It is not
a physical Cortex-A7 performance measurement.

## Published state, history and GC

```bash
a7_bounded npm test -- \
  tests/machine/cpu_save_state_replay.test.ts \
  tests/machine/runtime_save_state_codec.test.ts \
  tests/machine/compiled_history_sequence.test.ts \
  tests/machine/ram_history.test.ts \
  tests/machine/cpu_gc_incremental.test.ts \
  tests/machine/cpu_gc_work.test.ts \
  tests/machine/bios_gc.test.ts \
  tests/machine/runtime_timing.test.ts
```

Result: **121/121 passed, no skips**. These checks cover completed-grant capture
admission, repeated restore, raw payload and heap-graph retention, weak-reference
timing, incremental root scans, parked allocation/store continuations, physical
allocation work, history capture and re-admission, and CPU/device timing at
published runtime boundaries.

## Runtime replay and host rewind conformance

```bash
a7_bounded npm run test:runtime-replay -- --native-build-dir build-a7-host
```

The existing script rebuilt the current system BIOS with the `debug -O3`
recipe, then used those same installed bytes for all replay producers. The
published build artifact was:

```text
889bc425d38695731d677791cdac079974bde49cdb5f9ab3e06e3fed0175f2a2
```

The prebuilt targets were `bmsx_runtime_replay_conformance_runner`,
`bmsx_host_rewind_conformance_runner` and
`bmsx_libretro_rewind_conformance_runner`. The script's existing TypeScript
runners exercise both the default interpreter and JavaScript backend, plus the
TypeScript host rewind path.

All checks passed:

- C++, TypeScript interpreter and JavaScript in-memory/serialized replay.
- Both comparisons of TypeScript replay observations against C++.
- TypeScript and C++ host rewind.
- Libretro menu pause, paused restore and rewind ABI.

The JavaScript producer reported **25 compiled blocks** and asserts that this
count is positive; the default producer reported zero. The generated replay
therefore exercised actual JavaScript compiled execution. The script compares
visible machine observations across producers and checks forward/replay/branch
behavior, rather than equating arbitrary internal grant exits.

## Root integration checks

The following results are root's recorded integration invocations, not a second
run by the owner of this document.

```bash
a7_bounded npm run test:machine

a7_bounded npm test -- \
  tests/studio/runtime_stack_inspection.test.ts \
  tests/studio/progression_runtime_projection.test.ts

a7_bounded npm run test:exec -- bash -c \
  'npm run compile:machine && npm run compile:toolchain && npx tsc --build ide'
```

The full machine run passed 1,775 cases with the 29 optional runner cases skipped
in that invocation. The runner-enabled selection above subsequently passed
all of those cases. Stack/runtime inspection passed 29/29. The typecheck
command passed; `compile:toolchain` builds both `toolchain/ts/lua` and
`toolchain/ts/rompack`, in addition to the separate machine and IDE builds.

## Final native integration and generated ARM code

The final host build and its full CTest suite passed. The Cortex-A7 build used
the same production sources with the configured Thumb2/VFPv4 toolchain and
ran its 23 selected targets through `qemu-arm -cpu cortex-a7`. The existing
`bmsx_a7_fast_path_probe` also passed. Disassembly confirms the DN arithmetic,
exact FP save/restore, repeated history admission and resident loop values
documented in the adjacent native and loop evidence reports.

The initial host run exposed four tests of superseded internal contracts.
Those test consumers were migrated together: standalone native gate tests now
distinguish a real general-bus return from an uninterrupted native return;
the perf map includes the completion range; runtime equality compares living
frame controls while still comparing all other guest state. Targeted retests
and the final full host run passed. No production change was needed during
that final fixture migration. The same changed fixtures passed on ARM.

```bash
a7_bounded npm run test:exec -- ctest --test-dir build-a7-host \
  --output-on-failure --parallel 2
```

The worker-enabled run predates the final cold-bus ordering/owner cleanup;
its covered compiler-worker and source-invalidation ownership did not change.
The full host and final ARM runs include that cleanup.

## Logs and publication

The validation workspace is `/workspace/scratch/553f35ebbae5`. Its logs are:

- `a7-runtime-machine.log`
- `a7-runtime-runner-parity.log`
- `a7-runtime-state-gc.log`
- `a7-runtime-replay-conformance.log`
- `a7-runtime-debugger.log`
- `a7-runtime-types.log`
- `a7-runtime-host-ctest-final.log`
- `a7-runtime-arm-ctest.log`
- `a7-runtime-arm-probe.log`
- `runtime-loop-worker-ctest.log`

These final results close the six selected optimization owners. Publication
uses the feature branch with an expected-head update and comparison of the
complete tree after a fresh fetch. The World/Space ownership follow-up starts
only after that closing checkpoint has been committed, pushed and verified.
