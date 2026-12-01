# BLua32 recovery status

Date: 1 December 2026. **Scoped implementation and validation completed.**

## Delivery and ownership

| Item | Result |
| --- | --- |
| Architecture | Lua-aware host runtime: heap state in guest RAM; Table, allocator and GC algorithms in TS/C++; matching compiler, typed CPU/JIT, IDE and hosts |
| Coherent product baseline | `c6ce4c19cade0466a6879e2d218d0e53e15b7e83` (C) |
| Fresh master basis | `80e0db15dc9b7ee895ea7404bb9c497f25b2164f`; fetched before reading the current instructions and again before integration |
| Recovery branch/worktree | `recovery/host-runtime-20261201`; `/workspace/scratch/5cdf710b31b8/BMSX-recovery` |
| Forward delivery branch | `recovery/host-runtime-integration-20261201`, based on current master; its Git ref identifies the final commit and complete tree |
| Integration owner | `/root` |
| Parallel owners | `/root/compiler`: compiler/dataflow/SSA and owning regressions; `/root/runtime`: TS/C++ interpreter, memory, Tables/GC; `/root/native_jit`: native compiler, metadata, continuations and consumers |
| Product/integration owner | `/root`: Canvas, inspector, compact symbols and all readers, tooling/docs selections, integrated build/replay and publication |
| Preservation | Original master worktree remains clean at the recorded master; existing worktrees/branches preserved. No intervening master change was observed. Independent Claude CLI permissions were retained; the recovery TODO was closed in place. No reset or ordinary merge of the C branch is used for delivery. |
| Publication | Recovery checkpoints published with expected-head, non-force updates. Forward delivery is on the integration branch; publication to `origin/master` is outside the completion requirement. Final commit/tree and post-fetch verification are recorded in the handoff. |

Scope remains [the recovery plan](blua32-recovery-plan.md) and
[the owner-filtered audit](blua32-host-baseline-audit.md). No new language/runtime
features, allocator, hash scheme, compatibility layer, ABI versioning or alternate
runtime were added. Current AGENTS files and all four recovery documents were
carried onto the C worktree.

## Restored and selected changes

- **Compiler correctness:** entry-block constants remain unknown across loop
  backedges; SSA/LICM share entry-reachable dominators and ignore dead predecessors.
  Static function identity follows existing source/export correspondence, including
  actual live-rebuild coverage. O3 static bodies compile dependency-first while
  initializer order and effects retain their source order.
- **Compiler optimization:** late boolean materialization uses baseline EQ/LT/LE/
  JMPIF, retaining Lua operand values and effects. Packed liveness/capture sets,
  worklists, direct SSA uses and iterative reaching-value undo logs replace repeated
  scans/snapshots. Conditional ITERN definitions and closure-write facts survive
  source-analysis retirement.
- **TS/C++ interpreter and memory:** coherent page/fused-successor reuse, width-only
  backed skip decoding, frame/domain publication, single I/O aperture decoding and
  direct payload/tag publication. Mapped faults, bank changes, watched code, WIDE and
  debugger observations remain intact. TS-only mapped-read fault checks and empty
  single-slot watch fast paths are recorded as TS changes, not ARM gains.
- **Tables and GC:** tag-first traversal avoids irrelevant payload loads but still
  charges scalar scan work. Roots, weak modes, rescans, cursors, quanta and barriers
  retain baseline semantics. Displaced-key payload reads are delayed; full-array
  length respects metamethods and actual occupancy, including false; iteration
  reuses existing tags. The allocator and interned-string identity hash remain C's.
- **Native JIT:** complete retired RAM frame publication on ordinary and emitted
  fast returns; Integer bulk-store scan elimination only for unconditional facts;
  sparse absent lanes return unknown. Immediate/shift, bitwise, floor/modulo/pow2,
  resident Float and checked power selections retain numeric and fault semantics.
  Memory proofs preserve first-load guards, alternative predecessors, overwritten
  bases, byte displacements and watch boundaries. Globals/Nil retain barriers and
  both value lanes. Sparse entries, stable dispatch chunks and shared cold exits
  keep baseline typed calls, feedback and continuation lifetimes.
- **Product/tooling:** browser Canvas software presentation plus actual pixel
  regression; heap-replacement inspector identity retirement with pause stability;
  compact exact debug-symbol runs/pooled varints and TS/C++ producers/readers;
  coordinated VS Code launches/tasks/extensions and 63 tracked executable carts;
  central opcode/WIDE/text reporting, all six memory opcodes and honest static-cost
  labels; selected hardware-document/assets relocation and CAD/build/release paths.
  The existing matching render/GX/audio owners were retained.

The independent final plan/audit review found no further missing selected family
or baseline-owner mismatch. Later software-window/root-planner/recipe/vector,
live-growth and generated-runner changes without baseline owners were excluded.
Mixed source commits were extracted/adapted, not imported wholesale.

## Native storage and lifetime bounds

The **32 MiB cap covers published executable code for all source kinds**, including
immutable source. It is not a total native-memory cap. Preparation admission precedes
proportional storage: at most four source pages of 256 words (1,024 instructions),
with runs of at most 64 instructions. The worker holds one request/result, at most
two times 1,024 decoded rows and four page bindings. Cold discovery admits at most
32 pages/256 function hints before allocating corresponding discovery state.

Compiler/source/IR/emitter storage retains per-lane high-water capacities for that
bounded region. Transient SLJIT storage and one unpublished emitted region are
additional to published code. Lookup directories, regions, exits, constructor
records, demand identities and baseline frame/ROM-call bindings are separate
metadata. Sparse blocks have at most 256 entries per page. Dispatch cells grow in
16-pointer chunks; source-only pages allocate no chunks. They survive code eviction
until their execution image dies, because suspended continuations retain their
addresses. Retirement unlinks/zeros cells before deleting descriptors/code; reset,
restore and image teardown clear continuation bindings and worker requests first.
The full-256-cell, invalidation, worker and complete language-RAM regressions cover
these ownership boundaries. No new diagnostic-only production API was added.

## Validation actually executed

All tests used the existing npm gate and its unchanged **8 GiB** limit. The sandbox
hides the cgroup mount; a private namespace exposes the actual kernel cgroup
read-only. Final runs drop namespace capabilities before npm, preserving ordinary
read-only file permissions:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c 'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs npm test -- <owning test files>'
```

The same prefix is used for `npm run test:exec` and the existing area routes.
Neither limiter source nor memory limit was changed. Node's direct `--import tsx`
loader inside that route avoids the unavailable tsx CLI IPC socket.

| Check | Observed result |
| --- | --- |
| Product `compile:machine` and `compile:toolchain` | Passed, no TypeScript diagnostics |
| Full `test:machine` | 1,781 total: **1,752 pass, zero failures, 29 existing opt-in native cross-core skips** |
| Full `test:toolchain` | **198/198 pass**, no skips |
| Full `test:hosts` | **70/70 pass**, no skips |
| Full `test:rompacker` | **352/352 pass**, no skips |
| IDE/symbol integration selection | 105 tests: 104 initially pass; the one FSM cost fixture was corrected and its entire 14-test owning file passed. Includes hot resume, source evaluation, stack/scopes, inspection, stepping, actor execution and ROM inspection. |
| Native integrated CMake build | Passed with libretro core/SDL software host, tests, CPU slice/timing diagnostics, WORKER=OFF; all consumers compiled |
| Full integrated CTest | 129 registered tests: 126 initially pass; all three fixture failures corrected and rerun successfully (4/4 including stricter complete-RAM table parity). Both-socket/device/save/timing tests all pass. |
| Native worker build/regressions | Full enabled CMake build and **48/48 CPU/JIT CTests pass** with WORKER=ON; 7.49 s is test wall time, not a game benchmark |
| Compact symbols TS → C++ → TS | **7 complete graphs** pass graph and exact canonical-byte parity: O0–O3, full-address/signed/gap/inline-chain fixture, actual production BIOS and Pietious symbol sections |
| Production debug/O3 BIOS | Fresh complete build **2,853,208 bytes**, executable text **155,920 bytes**; fits hardware window, retains original source and public/host source lookup |
| GC stress / Table iteration | **8 GC cases**, 8,953 matching allocation boundaries per scalar/generated backend pair, live collection rewind; **10 iteration cases**, including save/restore and deleted-key resumption |
| Runtime replay | Default/JavaScript TS observations equal C++; host rewind, menu pause, paused restore and libretro rewind pass |
| Browser GPU/Canvas CI | **15/18 pass, zero skips**, including actual Canvas pixels, capability choice, selected WebGPU initialization errors, WebGL and offscreen WebGPU parity. Three existing WebGPU presentation tests are blocked by the CI Vulkan/swapchain failure below. |
| VS Code/tooling review | 26 tasks, 8 launches, 20 npm references and 63 executable cart choices checked; displaced and ordinary memory report rows checked |
| Rebuilt product artifacts | Debug BIOS/Pietious, node headless tooling, browser Studio, native core/host and conformance binaries rebuilt; caches/ROMs/logs remain outside Git |

The broader checks exposed stale fixtures rather than just accepting a narrow green
selection: comparison replay exits, GEO workspace size, actual GC pressure/work,
BIOS field offsets and native sparse-directory consumers were corrected at their
actual owners. ActionEffect/BT/FSM cost assertions now distinguish instruction/call
work from actual layout-dependent Table hash-chain guest costs; total guest costs,
trace order, effects, grants and allocation assertions remain. The obsolete native
return RAM-mask helper and old binary-object symbol decoder test were removed.

### Concrete validation limits

- Chromium 153/SwiftShader on Ubuntu 26.04 and 24.04 reports an unsupported Vulkan
  extension during ANGLE initialization, then cannot allocate a WebGPU swapchain
  SharedImage. The three font/presentation/CRT tests abort in `mapAsync` when the GPU
  instance is lost. A complete-Chromium diagnostic attempt reproduced it. Canvas,
  WebGL and offscreen WebGPU cases pass. No renderer behavior or assertions were
  weakened to conceal this limitation. The full browser suite is not claimed green.
  Evidence: [CI run](https://github.com/Heer-Boaz/BMSX/actions/runs/46738782127).
- Full test-source TypeScript checking still reports pre-existing unmodified test
  type errors; only the production project typechecks above are claimed green.
- Native validation ran on this x86-64 host with SDL dummy/software presentation and
  audio output disabled for timing. No physical SNES Mini, ARM performance, display
  scanout or ALSA end-to-end timing claim is made. Device/audio contracts are covered
  by their integration tests.

## Pietious completion and measurements

The existing `pietious_scene_lifecycle_assert.lua` / `scene_lifecycle` case passed:
construction, rock break/pickup, departure, player/session/progression retention and
fresh scene instances on re-entry. Read-only samples were taken at the existing
`TestExecution.advance` boundaries; no production API or new input program was added.

| Lifecycle observation | Actual guest scheduler cycles |
| --- | ---: |
| Initialization work | 37,675,430 |
| Same castle: room 1 observed | 56,782,938 |
| Room 2 observed | 59,136,937 |
| Room 3 observed | 60,577,469 |
| Room 2 observed again | 61,122,260 |
| Whole case passed (tick marker 36) | 62,221,464 |

These are scheduler counters including waits/devices, not tick × a presumed budget
or isolated room-construction costs. Instrumented execution wall time was 837.37 ms;
process CPU was 1,931,640 µs user + 88,693 µs system. This is completion evidence,
not an uninstrumented native comparison.

The **unchanged** `tests/carts/pietious/pietious_demo.json` then ran on the integrated
native host: all **52 input events and five captures**, last input frame 2,131,
automatic `input timeline completed` exit, actual room population 1 then 2. Captures
show ordinary gameplay. Repeated room transitions are established by the lifecycle
case above, not inferred from the demo's frame labels.

This native run used paced input, the software backend, SDL dummy, WORKER=OFF,
existing execution/native profiles and one warmup host run. After warmup:

| Native replay observation | Result |
| --- | ---: |
| Measured host runs | 2,186 |
| Scheduler counter start → end | 680,627 → 1,485,809,639 |
| Scheduler cycle delta, including waits/devices | **1,485,129,012** |
| Actual CPU-consumed guest cycles | **111,826,771** |
| Native-origin / interpreter-runtime guest cycles | 104,495,117 / 7,331,654 |
| Host `retro_run` mean / maximum | **1.055 ms / 37.626 ms** |
| Host p95 / p99 histogram bucket | 2 ms / 4 ms (bucket values, not precise quantiles) |
| Runs longer than the frame period | 2 |
| Paced deadlines missed | **5 of 2,186** |
| Presented / dropped | 2,180 / 2 |
| GC collections / admitted steps | 4 / 604 |
| Native published live-code peak | 4,182,888 bytes; metadata/transient storage excluded |

A previous attempt combined this capture-bearing timeline with the host's fixed
`--guest-ticks` timing mode and was correctly refused before execution. The measured
run above retains all original captures and uses the ordinary existing paced replay.
Host-frame/timeline markers are not presented as guest cycles. Screenshots, profiler
cost and diagnostic builds are part of these host observations. No historical
A/B/C campaign, speedup comparison or universal cycles-per-room threshold was used.

### Workload identities (SHA-256)

| Artifact | SHA-256 |
| --- | --- |
| Rebuilt debug BIOS | `a61f4d30b27d70018cdee83b8cba0d9c8886e0f964709f9ffbcc52ba9aff8fcc` |
| Rebuilt debug Pietious | `35d9c47fca764ca2ca00a79bf8066dec55f74d56d94e4e7823e3d51734d48ea1` |
| Original demo timeline | `89ad4f9b281ead2307fbe548fe1c96f5b20a30e8f65efff7e822af7dd2dc61c8` |
| Lifecycle suite | `60dcf2480f90959eaf77eeba833a91ff58e1fe896c911175180dd89418a44c4e` |
| Measured native core | `64febb9cacd66d4fcc7865d42e83fe388d267da48a191faadbfc9df225ebcb59` |
| Measured native host | `3e2014e6012508b9270f5d75a55733138f0db7d090c515e489b98585dbaa42b4` |

Validation source checkpoint is `eabd1f3b2405a6182cf627b0d0c6ad53eb9bff04`;
subsequent finalization changes only recovery documentation and retains the independent CLI permission configuration from master. Detailed commands, hashes and
observations are in scratch `pietious-lifecycle-evidence.json`,
`pietious-native-evidence.json` and the integration logs, outside Git.

## Checkpoints and finalization

Coherent local checkpoints cover instructions (`d8e24284e`), product selections
(`ad62fe3da`), symbols (`36d00c5f2`), compiler (`dd922a7e8`, `9b210c805`), runtime
(`d431dc9e9`, `9107f159a`), JIT (`0f173d9a5`, `edc1ad49b`, `a51bad732`,
`c00051d43`, `3a131b284`, `21e268795`) and their final consumer/regression repairs.
The final source checkpoint above includes all those repairs.

Published checkpoint `ea735d326a28e0a88da58c406a52b0105f9b958a` on
`recovery/host-runtime-20261201` was fetched again and its complete tree
`6d4785c3a7611066a284139816de14c37fda6799` matched local `21e268795` exactly.
That checkpoint was explicitly intermediate. The complete reviewed tree is delivered
as a new forward commit on the integration branch with current master as its parent,
retaining master's history. Final publication uses an expected-head/non-force update
and a fresh fetch/full-tree comparison; the handoff reports its actual SHA and result.

No further feature or architecture work is part of this recovery assignment.
