# GC and construction integration evidence

Recorded on 2026-12-02 for `feature/a7-gc-construction-20261202`.
This file records the additional integration checks and independent reviews.
The generated-JavaScript GC checks are recorded separately in
`a7-gc-js-evidence.md`; the native implementation and construction measurements
have their own evidence files. Repeated exploratory invocations are not counted
as additional coverage.

## Additional machine and Studio selection

The following non-overlapping selection ran through the repository's existing
test route with the kernel-visible 8 GiB cgroup limit:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c \
  'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
  a7-test npm test -- \
  tests/machine/timeline_spatial_channels.test.ts \
  tests/machine/timeline_packed_steps.test.ts \
  tests/machine/actioneffect_trace.test.ts \
  tests/studio/program_source_authoring.test.ts \
  tests/studio/lua_program_presentation.test.ts
```

Result: **48 passed, 0 failed, 0 skipped**, 22.27 seconds reported by Node.
Full local log:
`/workspace/scratch/553f35ebbae5/a7-program-integration-tests.log`.

This selection exercises real timeline/FSM receiver admission and reentry,
spatial invalidation, mixed frame/time channels, clock scheduling, packed and
authored step parity, ActionEffect trigger/periodic/rebind behavior, source
recognition and live-program presentation. The ordinary ActionEffect cost
ceilings and the warmed grouped-sampling zero-allocation check also passed.
The input/timeline owner's 32-case selection and its 36 source-command cases
were deliberately not repeated here.

These 48 cases completed before the newly discovered prefix-wrap correction.
They establish integration behavior for the changed cohort but do not validate
that correction. The closing machine run below includes the corrected owners
and their new regression.

## TypeScript checks

All three checks completed with **exit code 0** through the same cgroup prefix
and the existing `npm run test:exec` gate:

| Scope | Command after the cgroup prefix | Local log |
| --- | --- | --- |
| Machine | `npm run test:exec -- npm run compile:machine` | `a7-gc-typecheck-machine.log` |
| Lua compiler and ROM packer | `npm run test:exec -- npm run compile:toolchain` | `a7-gc-typecheck-toolchain.log` |
| IDE | `npm run test:exec -- node node_modules/typescript/bin/tsc --build ./ide` | `a7-gc-typecheck-ide.log` |

The logs are in `/workspace/scratch/553f35ebbae5/`. The package provides existing
`compile:machine` and `compile:toolchain` routes. It has no separate IDE compile
route, so the IDE's existing TypeScript project was checked directly inside the
existing npm execution gate. All projects use `noEmit`. No production change was
needed for these checks.

## Independent input and timeline review

The review read the input compiler/evaluator/binder, component lifecycle,
Pietious consumers, timeline transport/evaluator owners and Studio projection.

- The weak-key/weak-value input cache is consistent with the admitted-definition
  lifetime. Each live instance strongly retains its `program.definition`; a
  selector that captures an abandoned source does not keep the source and plan
  alive through the cache. A keyboard matcher strongly retains its immutable
  numeric sequence and prefix data while keeping its own progress/reset state.
- Source definitions and effect operands are explicitly immutable. Replacing
  source or helper identities requires a new definition admission. Parameters
  and owner-bound paths remain instance data. Mode negation is compiled into the
  evaluator, so the per-owner bound mode record need not copy that flag.
- Static effect lowering, shape reconstruction and evaluator compilation have
  moved out of repeated instance admission. The owner's allocation measurements
  execute completed guest calls and count reservations, not only net heap size.
  Steady evaluation performs no cache lookup or definition comparison.
- Studio reads the actual source, parameters and installed program through its
  existing suspended-value projection. It does not infer a live instance from
  authored source or advance the guest to refresh the view.
- The Pietious HUD retains separate health and weapon playback/parameter records
  and selects a prefix of each shared compact frame program. A restarted meter
  starts from its currently displayed value, while the other meter keeps its
  own parameters and completion state.

The review found one concrete correctness gap in the new general prefix API:
the transport used entry-local bounds, but generated events, tags and nested
sequence wrapping still used the original program bounds. A 12-frame loop
played with a 3-frame prefix could therefore process a later event or child at
wrap. The first new loop fixture contained transport only and could not expose
this. The issue was reported to the owner at
`event_evaluator_syntax.lua`, `track_evaluator.lua` and `sequence_evaluator.lua`.
The completed correction keeps immutable track coordinates, consumes entry
bounds at actual wraps, resets tag carry at the new cycle boundary and adds a
real event/tag/child regression. Prefix shrink with retained position is handled
at cold playback admission, without a new ordinary-frame prefix check. The new
regression passed in the full machine run below.

At a tag-cycle wrap, both frame/time end segments now precede the reset and both
new-origin segments. This prevents an origin callback from observing retained
tags from the previous clipped cycle. The old helper interleaved a frame origin
before the time-domain end. No consumer requiring that older mixed tag ordering
was found; ordinary event ordering is unchanged. No separate full/prefix hot
path was introduced.

## Constructor and FSM review follow-up

The independent review of constructor checkpoint `4d42b305` found a Studio
fixture still assigning `idle.data.retained` although its authored state declared
no data. Its shared authored `idle` definition now explicitly declares `data`.

It also identified an older active leaf-to-branch rebind boundary: rebind retains
a nil current child, while the first direct transition dereferences that child.
Reset/reentry works, but the new lifecycle test's exit/reentry sequence did not
exercise a direct first transition. This was reported as pre-existing behavior,
not as a regression caused by optional child storage. The transition owner now
allows that first child entry without inventing a previous exit or history
entry, while retaining the real enter guard. The new direct-transition case in
`fsm_entry_lifecycle.test.ts` passed in the full machine run below. The separate
Studio FSM selection is recorded by its owner.

No concrete problem was found in the direct constructor overlays, caller-input
container lifetime, retained Pietious room options or Studio leaf traversal.
The cartlib test harness requires actual guest completion; running a few
instructions cannot silently satisfy these cases.

## Closing integration

The full machine selection ran after the FSM and timeline prefix corrections
were coherent and after the native owner released all four updated host
runners. Other C++ and cart builds were held during this eight-shard run, so
the existing test route retained the shared 8 GiB resource budget.

```sh
env \
  BMSX_CPU32_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_cpu32_tests \
  BMSX_VALUE32_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_value32_tests \
  BMSX_VALUE_STORAGE_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_value_storage_tests \
  BMSX_NUMERIC32_RUNNER=/workspace/scratch/553f35ebbae5/BMSX/build-a7-host/bmsx_numeric32_tests \
  unshare --user --map-root-user --mount --cgroup --fork sh -c \
  'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
  a7-test npm run test:machine
```

Result: **1,834 passed, 0 failed, 0 cancelled, 0 skipped**, across all eight
shards. The longest shard reported 70.24 seconds; this is a shard duration,
not a separate wall-clock benchmark. Full local log:
`/workspace/scratch/553f35ebbae5/a7-gc-machine-integration.log`.

All runner-dependent tests executed, including the seven generated-region
completion/fault cases, native Value/text/hash comparisons, raw storage traces
and bit-for-bit numeric comparisons. The full run also includes the new
generated Mark/MarkAgain barriers, helper-to-Atomic admission cases, prefix
event/tag/child regression and direct first transition after FSM rebind.
No production fix or test-expectation relaxation was needed during this run.

These are machine integration and TypeScript results. C++ CTest, ARM code
inspection and actual cart builds/runs remain separately owned evidence; no
Mini wall-clock performance claim is implied here.
