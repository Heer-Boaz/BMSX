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
  labels; existing hardware-document/assets location and CAD/build/release paths.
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
| Full integrated CTest | 129 registered tests: 126 initially pass; all three fixture failures corrected and rerun successfully (4/4 including stricter language-RAM table parity). Both-socket/device/save/timing tests all pass. The independent review below subsequently reran all 129 successfully. |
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

## Independent review and manual preservation

Reviewed delivery `085b82f8ce4b0551f735dc6be06a214e4df0d85d` against its
parent/master `80e0db15dc9b7ee895ea7404bb9c497f25b2164f` and baseline C.
A fresh fetch confirmed the delivery parent and tree
`820db8e6fcf1751448c4bced22177a9084e1ef10`. At that review, master still
pointed to the recorded parent; the integration branch had not yet been
published to master.

The review found an unwanted restoration of old manual content: 40 changed
`docs/` paths, including two deleted PDFs totalling 50,597,709 bytes. The
correction restores 39 of those paths and `cartlib/PROGRAMMING.md` exactly
from master, preserving the cleaned chapters, publishing settings, typography,
existing published PDFs and editorial deletions. The two obsolete `*_text.pdf`
files are removed again. No manual was rewritten or regenerated.

Only the internal `docs/architecture.md` remains different from master under
`docs/`: it describes the recovered CPU allocation/GC owners and is not included
in the manual publication. `hardware/docs/` already matches master and remains
unchanged. AGENTS, the plan and the prompt now require this preservation.
Production sources, executable specifications and tests are unchanged by this
correction.

Independent compiler/symbol and runtime/JIT source reviews confirmed the selected
repairs and found no concrete blocking defect in the inspected changes. This is
not a claim of exhaustive correctness. Fresh checks used the unchanged bounded
npm gate and the read-only namespace setup described above:

| Independent check | Result |
| --- | --- |
| Existing integrated native build: `npm run test:exec -- ctest --test-dir build-recovery --output-on-failure --parallel 2` | **129/129 passed**, 13.37 s wall time; no rebuild or performance claim |
| Source tests: short-circuit semantics, function inlining, analysis lifetime, dataflow/liveness, ProgramCompiler value flow, symbol codec and Hot Resume service | **65/65 passed**, zero skips; 6.50 s test wall time |
| Recorded validation logs | Machine 1,752 pass/29 skips; toolchain 198 pass; hosts 70 pass; ROM packer 352 pass agree with the stored logs. These totals were inspected, not rerun as part of this review. |
| Artifact identities | Both ROMs, original timeline, native core and native host match the recorded SHA-256 values. The test worktree's committed tree matches the reviewed delivery. |
| Browser CI evidence | Retrieved run `46738782127`: 15/18 pass and three failures with Vulkan/SharedImage/swapchain errors. Its browser owners and test file match the delivery. Those presentation paths remain unvalidated in that environment. |

The 65 source tests came from `compiler_short_circuit.test.ts`,
`function_inlining.test.ts`, `compiler_analysis_lifetime.test.ts`,
`compiler_dataflow_liveness.test.ts`, `program_compiler.value_flow.test.ts`,
`blua32_symbols.test.ts` and `hot_resume_service.test.ts`, using `npm test --`.
Fresh logs are scratch `recovery-review-native.log` and
`recovery-review-compiler.log`; large logs remain outside Git.

RAM-parity wording refers to `sameLanguageRam`: bytes from the heap floor to the
end of RAM, including retired language frames, not every physical RAM byte.
The native code cap is still a published-code cap, not a total host-memory cap.
No new game-performance, physical SNES Mini or ARM measurement was performed.
Manual preservation is verified by Git object identity; the existing extra blank
line at the end of master's `docs/book1/pcrtc.md` is preserved with its content.

## SNES Mini follow-up and compiler compatibility

The user subsequently reported a physical SNES Mini run of the release core,
host, BIOS and Pietious from `e6e35db632cffbc628481e28834d495b34b3b7c4`, plus
the integer-conversion fix described below. Configuration: GLES2, audio enabled,
rewind disabled, `pietious_demo.json` with screenshots removed, 2,400 frames at
49.76 Hz and a 20.1 ms frame budget.

| Reported phase | Reported observation |
| --- | --- |
| Ordinary gameplay, approximately 2,340 frames | Mean 7.3 ms, p95 9 ms; nearly all frames between 3 and 9 ms |
| Room transition 1 to 2, frame 828 | 19.2 ms; one observed transition, within the 20.1 ms budget |
| Initial world construction, approximately frames 51 to 81 | One 153 ms frame at 51, then 16 to 51 ms frames; approximately 0.9 s total |
| Budget/audio | 23 frames over budget, nearly all during construction; no dropped frames reported; 4 ALSA underruns without per-event timing correlation |

These are user-supplied target measurements, not independently rerun or
log-verified here. The reported log is
`/home/boaz/.cache/bmsx/host-baseline-recovery/mini-pietious-e6e35db63.log`;
that path, the user's local repository and its unknown `tmp/` directory are
not available in this environment. No claim is made about that directory's
contents, and no files on that machine were removed. The old 35 ms room-build
observation is not an equivalent workload and is not used as a speedup ratio.
The cause of the 153 ms construction frame and the timing of the underruns
remain uninvestigated; JIT compilation is a candidate, not an established cause.

The reported Mini build failure is present in the published source: two
integer `std::bit_cast` calls require a library facility absent from the
configured Mini C++ headers (`include/c++/10.2.0`). They are replaced by
`static_cast<i32>` in `BinaryReader::vari32()` and `SymbolWords::write()`.
C++20 is required by CMake, and its integral conversion rule preserves the
corresponding 32-bit value modulo 2^32, including `0xffffffff`/`-1` and
`0x80000000`/`INT_MIN`. The symbol format and canonical bytes are unchanged.
The direct `<bit>` include is retained because `binary_stream.h` still uses
`std::endian`. Floating-point bit reinterpretations in tests are unchanged.

Fresh validation of this correction used the unchanged bounded npm gate:

- Configured a separate Release build and rebuilt `bmsx_binary_stream_tests`
  and `bmsx_symbols_conformance_runner` with the available host compiler.
- The existing binary-stream CTest passed, including signed limits, exact
  varint bytes and truncation checks.
- The existing symbol conformance runner passed **7 complete TS/C++ graphs**
  with exact canonical-byte equality, including full word patterns and the
  recorded production BIOS/Pietious symbols.
- No production `std::bit_cast` calls remain in `machine/`, `hosts/` or
  `scripts/`. No Mini SDK or ARM toolchain is installed here; the physical
  release build remains the user's supplied evidence.

Only the two integer conversions change production source in this follow-up.
The manual preservation from `e6e35db63` remains exact. The correction is a
forward descendant of that reviewed recovery, prepared for non-force
publication to master; the handoff records the actual commit and fresh-fetch
verification. Large logs and build artifacts remain outside Git.

No further feature or architecture work is part of this recovery assignment.

## SNES Mini construction-frame attribution (2026-12-02)

Measured on the physical SNES Mini from `59c7de20d` (the same release core,
host, BIOS and Pietious as the follow-up above; only the `<bit>` include
differs). Configuration, timeline and frame count are unchanged. Logs are
outside Git in `~/.cache/bmsx/host-baseline-recovery/`.

Runs:

- **A (release core):** `--profile-native-compilation`. Maximum frame 154.9 ms,
  mean 7.13 ms, p99 19 ms, 23 frames over the period, 4 ALSA underruns.
  The worst frame reproduces at 153-155 ms in all three runs.
- **B (diagnostic core):** a one-off build with
  `BMSX_DIAGNOSTIC_CPU_SLICES=ON`, run with both profiles. Same configuration;
  mean 7.40 ms, maximum 155.1 ms.

### Frame 51: cartridge warmup

| Component | Time |
| --- | --- |
| Synchronous native compilation (64 regions) | 107.1 ms |
| Discovery | 5.1 ms |
| Execution of 545k guest cycles | about 43 ms |

The compilation is the one-shot `prepareNativeImageCode` cartridge warmup
(`NATIVE_IMAGE_WARMUP_MAX_PAGES` = 32, `NATIVE_IMAGE_WARMUP_MAX_HINTS` = 256).
It runs on the CPU thread when the worker is idle. It is the run's only
foreground compilation: all 107.05 ms of `compilation_ms` fall in this frame.

All later compilation ran on the worker: 698 jobs, 540.6 ms of generation
time, none cancelled. The page bound limits warmup work, but it is not a
frame-time bound: on the Mini it produces a single 107 ms block.

### Frames 52-81: CPU-bound construction

- **Guest work:** every frame consumes the full 681k-cycle grant (frame 73 is a
  double grant). This takes about 20M cycles over roughly 30 frames.
- **Other costs:** foreground JIT preparation is 0.2-1 ms per frame. GC is 0-3 ms
  per frame; the whole run has 4 collections, 142.5 ms in total, with a longest
  step of 4.8 ms. Neither explains the overruns.

A least-squares fit over the 24 full-grant frames separates host cost by tier.
The input was frame time minus preparation and GC, against interpreter cycles.
The largest residual is 7.8 ms.

| Tier | Host cost per guest cycle | Full 681k-cycle frame |
| --- | --- | --- |
| Native | 22.0 ns | about 15 ms, including about 1.3 ms of scanout and upload |
| Interpreter | 87.6 ns (22.0 + 65.6) | about 60 ms |

The interpreter share decides the frame:

- Frames 58-64 are mostly native and take 15-20 ms.
- Frames with 230-430k interpreter cycles take 30-44 ms.
- From frame 65 the share rises again as construction reaches uncompiled code.

Even fully native code leaves only about 5 ms of the 20.1 ms period. A
grant-saturating phase overruns whenever a substantial part runs in the
interpreter. Code that executes fewer than `NATIVE_BLOCK_COMPILATION_THRESHOLD`
(64) times stays there.

### x86 attribution of the interpreter cost

This is an indicative x86 profile, not a Mini profile. Build: Release with
`-g`, native blocks on, worker on, software backend. It covers Pietious up to
frame 82 with the same timeline.

Callgrind collected only inside `CPU::runUntilDepth` and only on the CPU
thread (`--separate-threads`), giving 787M Ir. Valgrind serialises threads, so
the worker lags and the interpreter share exceeds the Mini's.

| Category | Share of CPU-thread Ir |
| --- | --- |
| Interpreter loop, register reads and writes | 40.5% |
| JIT work on the CPU thread | 16.8% |
| Calls, frames and returns | 12.3% |
| Table operations | 11.9% |
| Allocation, GC and strings | 8.6% |
| Instruction decode and function directory | 4.8% |
| Native code and native exits | 2.0% |

Of the JIT work, about 10 percentage points are the warmup. The rest is mainly
the `prepareNativeBlock` demand path.

A `perf` sample of 25 native runs places 2,597 samples in
`runLoop<true, false>`. Mapped by source line:

| Part of `runLoop` | Share of samples |
| --- | --- |
| Opcode handlers | 41% |
| Fetch bookkeeping: PC from frame control, decoded-page binding, refresh state, width, current/last PC | 32% |
| Frame transitions, including the native-entry check | 11% |
| Hotness counter and tier selection | 8% |
| Grant admission | 5% |
| Indirect dispatch jump | 1% |

`prepareNativeBlock` ran 492,840 times in this window. That is roughly 110 Ir
each, plus `publishNativeCompilation` and `serviceNativeDemand`.

The cause is the hotness counter. It saturates at the threshold, so a block
whose compilation is pending re-requests it on every entry while the worker is
busy. `NativeDemandQueue` deduplicates the request, but the call, the
publication check and the demand service repeat. Valgrind exaggerates this; the
size of the effect on the Mini is unmeasured.

Profiles and scripts are outside Git in
`~/.cache/bmsx/host-baseline-recovery/x86-construction-profile/`. Callgrind
recorded no source-line information for this GCC 15 build (all lines 0, also
with `-gdwarf-4`). Line attribution therefore comes from `perf` with
`addr2line`.

### Candidate owners: outcome (2026-12-02)

All Mini runs below use the same configuration as above. Diagnostic-core runs
are compared only with diagnostic-core runs.

**1. Cartridge warmup: removed.**

Disabling the warmup (two runs per variant) gave:

| Measure | Change |
| --- | --- |
| Frame 51 | 155 ms to 40-41 ms |
| Frames 52-81 | Unchanged within noise |
| Frames over the period | Unchanged (22-24) |
| Interpreter cycles | 8.41M to 8.50-8.56M (+1-2%) |
| Mean frame | Run-to-run noise (+/-0.2 ms) |

The worker compiles the same code a few frames later, so the one-shot warmup
cost 114 ms for no measurable benefit. The TS compiled tier has no warmup.

What was removed:

- `NativeImageWarmup` and its EXEC scheduling;
- the grant-boundary warmup in `runUntilDepthNormal`;
- the cartridge branches of image preparation.

What remains: `prepareSystemNativeCode`, the explicit host request at content
load outside frame timing, still prepares the system image with the warmup page
admission.

Test changes:

- `cpu_cart_precompile_test` is deleted. Its record-constructor,
  image-constant and numeric-feedback cases moved to
  `cpu_native_image_code_test` on prepared system code against an instrumented
  reference. Its warmup-policy cases have no remaining owner.
- `cpu_cross_image_resume_test` (`oneStableGate`) now publishes the cartridge
  caller and continuation by repeated real calls instead of relying on the
  warmup.

Release-core result over two runs:

| Measure | Before | After |
| --- | --- | --- |
| Maximum frame | 154.9 ms | 50.2-51.3 ms (frame 73, unchanged) |
| Frames 51-90 | 908 ms | 793-794 ms |
| Frames over the period | 23 | 22-23 |
| ALSA underruns | 4 | 2 |

**2. Interpreter fetch path: no change.**

A decoded instruction is 16 bytes, and same-page dispatch already skips the
fetch path. The sampled fetch cost is mostly the load of the decoded record.
The remaining per-instruction bookkeeping is small: the PC, last-PC and budget
stores, the register-window check, and the hotness test on warm instructions.
No single avoidable cost justified a change without a Mini A/B measurement.

**3. Repeated `prepareNativeBlock` requests: rejected after measurement.**

A requested visit state stopped entries from re-requesting an outstanding
compilation. On the Mini this nearly doubled interpreter cycles (8.56M to
15.2-15.7M) and slowed frames 59-63 from about 20 ms to 33 ms. Native
preparations fell from 700 to 653.

The cause: those repeated calls are the worker pump. They run
`publishNativeCompilation` and `serviceNativeDemand` at hot entries, so a ready
result is published and the next demand submitted promptly. Valgrind
exaggerated the cost because it serialises the worker. The change was reverted.
The TS tier compiles synchronously and has no outstanding request to suppress.
