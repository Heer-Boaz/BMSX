# Native GC execution and construction ownership

## Authorized scope and basis

The user authorized implementation of the GC and construction analysis on
2026-12-02. Opcode prices, proportional operation pricing and their accounting
are explicitly deferred. This work does not introduce another collector,
per-write accounting, source-language features or compatibility modes.

A fresh fetch found `origin/master` at
`fc77f7bb91a7d8c4c08c24483049615b4df37e67`. The completed runtime and component
work is at `51797ef9206ebc19e4d0d03811ce7e0fc7b4f257`. The new feature branch
`feature/a7-gc-construction-20261202` integrates both, preserving the Mini GCC
namespace-scope key fix. The user owns the merge to master.

The reported regression is a physical SNES Mini measurement: approximately
290 ms more construction time over frames 51–90, with native execution absent
during incremental marking. The source confirms the phase-wide admission
policy. The raw Mini logs are not present in this workspace; neither QEMU nor
development-host timing is a substitute for that physical measurement.

## Owners and target contracts

| Work | Production owner | Implemented contract |
| --- | --- | --- |
| Native execution during marking | Native IR/lowering and GcHeap | Typed reference barriers reuse existing mark/enqueue owners. Mark and MarkAgain admit and resume native code; the stopped final-mark boundary remains explicit. |
| JavaScript execution during marking | Generated context/table stores and GcHeap | Matching generated-store semantics and generated progress across marking phases and collecting helpers. |
| Program definitions | Input compiler and component admission | Immutable admitted input definitions share static binding/effect plans and generated evaluators. Instances own only bindings and mutable state. Structural edits replace definitions at existing admission boundaries. |
| Repeated timeline playback | Timeline entry/evaluators and Pietious UI | Reuse the compiled program for the identified HUD animation shape; varying playback data remains instance-owned. Preserve compact ranges. |
| Construction transport and FSM storage | World, Scene and FSM state | Remove intermediate spawn-option materialization at its real construction owner, and avoid per-instance materialization of unused FSM containers while retaining explicit mutable state and inspectable live instances. |
| Integration and publication | Feature branch and owning test routes | Coordinated consumer changes, owning evidence, regular checkpoints, non-force publication and fresh full-tree verification. |

## GC constraints

- Reads, numeric writes and register transport acquire no general write ledger.
- Compile-time non-reference stores emit no GC barrier. Other stores use the
  existing value representation, owner color and bounded cold mark/enqueue work.
- Returning barrier helpers cannot allocate, trace, sweep, invoke guest code or
  inspect unpublished roots. Real collecting helpers retain live-value and
  activation publication at their existing boundaries.
- History admission is not a GC-edge proof. In particular, MarkAgain forward
  marking may need to protect each new referent while the owner remains black.
- Preserve weak-table semantics, global-root handoff, closed captures, queue
  and color history, phase changes and stopped final marking.
- Tests must prove actual generated progress, not merely resident compiled
  entries. Existing tests that require the phase-wide fallback change with the
  intended contract.

## Construction constraints

- Definition ownership replaces repeated shape reconstruction and implicit
  mutation recognition. Do not replace it with hashes, version counters or
  per-update invalidation checks.
- Studio and carts use explicit structural definition replacement. Runtime
  state, operand values, owner bindings, queues and event order remain distinct.
- The construction owner consumes defaults and overrides without materializing
  a whole intermediate merged object. Any revised initializer contract changes
  with all of its consumers; no mutable shared scratch-options escape.
- Static FSM definitions remain shared. Containers exist for actual semantic
  state, not just because an empty table was historically allocated. No frame
  scan or hidden hot-path materialization replaces removed construction work.
- Allocation evidence counts actual successful reservations and their bytes
  where applicable; unchanged net heap occupancy alone does not prove absence
  of churn.

## Validation and status

All tests use the repository's npm routes under the actual 8 GiB kernel limit.
The established private read-only cgroup namespace exposes that existing cap;
the budget is not raised. C++ build ownership is serialized and parallelism is
bounded while independent TypeScript owners run.

Validation covers correct new edges and genuine native/JS progress during
Mark/MarkAgain, collecting-helper phase changes, weak and closed/global owners,
history and living-root publication; construction identity/order/lifetime;
definition replacement and Studio inspection; emitted A7 work and allocation
counts. Physical Mini acceptance keeps the user's warmup of one frame, audio
enabled, rewind disabled and the same BIOS/cart/input workload.

- Basis integrated; feature branch created.
- Actual test gate confirmed `memory.max = 8589934592`.
- All production changes and coordinated consumers are implemented. Machine,
  C++, ARM, Studio and real-cart integration checks are complete. No physical
  Mini speedup is claimed from these tests.

### Construction checkpoint

- World construction hooks now receive the final owner only. Effective fields
  and resolved placement are present before initializers, component factories
  and constructors. Caller inputs are neither mutated nor retained as a second
  construction representation. All current options-consuming hooks were updated.
- Scene member options and overrides are copied directly into that final owner;
  single and batch admission no longer allocate a merged options table.
- Pietious room membership reuses one room-owned binding table. Authored item
  identity comes from its already-published Scene member identity; procedural
  drops retain their explicit item identities.
- FSM instances allocate data only for a definition that declares it, and child
  maps only for nonleaf states. Structural definition replacement owns creation
  or retirement of these containers. Live state identities and explicit data
  remain instance-owned and resettable.
- Owning validation: 38/38 World/spatial/FSM cases passed; the follow-up selection
  passed 8/8 including two new contracts (40 distinct cases across the runs).
  Actual successful reservations for 32 spawns are equal for already-authored
  effective inputs and separate overrides: 384 reservations / 42,864 bytes.
  This measures construction storage, not physical Mini speed.
- This first checkpoint preceded the GC and program-definition changes below.

### GC and construction evidence checkpoints

- Returning typed barriers and `Mark`/`MarkAgain` native/JS admission are
  implemented and published as `ae8b240898e75eef7e80315dcbf3eff364e68c19`.
  The fetched remote tree equals the reviewed complete local tree. The first
  native owning run passed 5/5; the JS selection passed 155/155 with zero skips.
  See [JS evidence](a7-gc-js-evidence.md) and the separate native evidence report.
- [Construction evidence](a7-construction-evidence.md) compares the actual old
  and new Lua owners under the same compiler/runtime. For 32 iterations,
  Scene reservations fall from 448 to 384 and FSM reservations from 2,656 to
  1,600. Requested bytes and successful reservation counts are recorded, not
  just retained heap occupancy.
- FSM/Studio integration passes 35/35. Live leaf-to-branch replacement can now
  enter the new child directly through its guard while retaining the parent;
  initial child entry records no phantom exit or history.
- Shared input definitions and retained HUD playback are implemented and
  published as `853cef42acb7ee69c417e06aad1ca52107f1c414`. Definition caches
  retain no abandoned plans; live instances keep their plan strongly alive.
  Source/helper edits use new-definition admission, with no shape polling.
- Independent review found a prefix-loop boundary issue in event/tag/nested
  evaluators. All actual wrap owners now use the playback entry boundary.
  Tag carry retires between the old cycle's end and the new origin; no clipped
  authored event is synthesized. The regression runs real frame/time events,
  tags and nested children. The final focused prefix/HUD selection passes 3/3.

## Integrated acceptance

| Check | Result |
| --- | --- |
| Complete TS machine suite with all four native runners | 1,834/1,834 pass; zero skips. |
| Complete host C++ build and CTest | 122/122 pass. |
| ARMv7/Thumb-2 on Cortex-A7 QEMU | 14/14 owning suites and the 17-allocation code probe pass. |
| Native compiler worker enabled | 3/3 link/image/publication suites pass. |
| FSM and Studio state/inspection selection | 35/35 pass, including live first-child admission. |
| Additional timeline/ActionEffect/Studio integration | 48/48 pass; final machine run also covers the later prefix correction. |
| Input/HUD and Studio projection owners | 32/32 pass before the review correction; the corrected prefix/HUD file then passes 3/3 and is included in the complete machine run. |
| Source editor | 36/36 pass. |
| TypeScript projects | Machine, Lua toolchain, ROM packer and IDE pass. |
| Rebuilt real-cart scenarios | 8/8 pass across Pietious, Starcatch, Nemesis S and cartlib_test, using freshly rebuilt O3 ROMs and BIOS. |

The BIOS, all four ROMs, host atlas and headless tooling rebuild successfully.
Debug source metadata is retained for these O3 guest integration artifacts;
this is independent of guest optimization and is not a Mini release timing run.
Pietious covers two distinct seal admissions sharing one evaluator, interrupted
HUD playback, physical spyglass input and authored member reordering. Starcatch
covers scene construction, arrival, movement and firing. Nemesis S covers intro
input isolation and two-player pause/resume. Cartlib covers physical keyboard
sequences and completed lifecycle publication. These final scenarios required
no additional production corrections.

A final fresh fetch still found `origin/master` at
`fc77f7bb91a7d8c4c08c24483049615b4df37e67`. The branch retains that GCC 10.2
compatibility fix and the prior component-work ownership implementation. All
publication uses expected-head, non-force branch updates and fresh full-tree
verification; master remains for the user to merge.

The [native report](a7-gc-native-evidence.md) records real allocation-helper
phase changes, 108 native mutation combinations with rewind, complete RAM
parity and the A7 disassembly. Proved Integer/Float field stores emit no GC
instructions. A proved reference field store adds four hot instructions
(10 bytes); its returning arm in the probe is 14 instructions (38 bytes),
followed by the existing shared collector helper. The shared stack frame,
Integer/Float chains and loops retain their previous sizes.

The [integration report](a7-gc-integration-evidence.md) records exact runner
paths, commands, independent review outcomes and TypeScript checks. The
[construction report](a7-construction-evidence.md) and
[program report](a7-program-definition-evidence.md) record successful
reservations and lifetime/ownership contracts. These measurements do not
substitute for the reported Mini setup.

## Hardware acceptance still to measure

The code removes the identified phase-wide native veto. A hardware run is
still needed to quantify the resulting construction time. Use the same GLES2,
framebuffer, audio-on, rewind-off setup and `pietious_demo.json` without captures,
2,400 frames and `--timing-warmup 1`. The default 500-frame warmup hides the
construction interval. Compare frames 51–90, full-interpreter frames during
incremental marking, longest frame, over-period frames and ALSA underruns.
Keep the release timing runs separate from Release diagnostic CPU-slice runs.
No actual Mini run, raw-log reanalysis or deployment is claimed here.
