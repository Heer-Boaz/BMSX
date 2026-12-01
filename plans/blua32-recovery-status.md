# BLua32 recovery status

Date: 1 December 2026.

| Item | Status |
| --- | --- |
| Active architecture | Lua-aware host runtime; heap state in guest RAM, Table/allocator/GC algorithms in TS/C++ |
| Product baseline | `c6ce4c19cade0466a6879e2d218d0e53e15b7e83` |
| Implementation plan | [blua32-recovery-plan.md](blua32-recovery-plan.md) |
| Selected core repairs | [blua32-host-baseline-audit.md](blua32-host-baseline-audit.md) |
| Implementation | Selected compiler/runtime/product changes integrated; final native validation and forward delivery in progress |
| Recovery worktree / integration owner | `recovery/host-runtime-20261201`; `/workspace/scratch/5cdf710b31b8/BMSX-recovery`; integration lead `/root` |
| Production tree | Original master worktree preserved; complete recovery staged on the isolated recovery branch |
| Publication | No requirement to publish to `origin/master`; use only available, authorized write access |
| Recovery builds/tests/replay/measurements | TS machine 1752 pass/29 existing skips; toolchain 198 pass; hosts 70 pass; Pietious lifecycle completed; final native checks pending |

## Execution registration

- Fresh master basis: `80e0db15dc9b7ee895ea7404bb9c497f25b2164f`; fetched before reading the plan.
- Baseline worktree starts at C. The pre-existing master worktree was clean and is preserved; existing worktrees and branches remain untouched.
- Owners: compiler agent — `toolchain/ts/lua/compiler/` and matching compiler tests; native agent — `machine/cpp/machine/cpu/jit/` and native JIT tests; runtime agent — TS/C++ interpreter, memory, Table and GC owners and their tests; integration lead — product/IDE, debug-symbol codec/readers, tooling, test registration and final integration.
- Each agent uses a separate C-based worktree. Shared headers or test registrations require coordination with the integration lead.
- Final delivery will be a forward commit on an integration branch based on a fresh master, not a merge or reset of the C-based worktree.

## Next action

Execute the complete recovery plan from C, including the applicable independent
repairs, product/tooling improvements, matching consumers and validation. Maintain
this status with real branch/checkpoint SHAs, completed work and remaining work.

The reusable prompt for a new conversation is
[blua32-recovery-prompt.md](blua32-recovery-prompt.md).

## Checkpoints and observed validation

- `d8e24284e`: current instructions, plan, audit and execution ownership copied onto C.
- `ad62fe3da`: Canvas2D software presentation and actual pixel regression; inspector identity retirement; coordinated VS Code launch/tasks/extensions plus the tracked cart-list input; central opcode/WIDE reporting; hardware documentation/assets/tool path relocation.
- `36d00c5f2`: compact pooled varints/exact PC runs with baseline metadata, TS/C++ readers and codec/production-ROM regressions. One current format, no version field or legacy decoder. Later software-window/System-recipe fields were not imported.
- Remote checkpoint `dd71ce68a6b2a38b462274ae6f870edb22e68c3b` on `recovery/host-runtime-20261201`; fresh fetch confirms complete tree `d210cf0a9540b1943a53f8669ba0a5dd52cc99cc`, identical to local `36d00c5f2`.
- `npm run compile:toolchain`: passed on the product/codec checkpoint.
- Targeted `npm test -- tests/machine/binary_stream.test.ts tests/rompacker/blua32_symbols.test.ts tests/studio/suspended_value_identity.test.ts`: **18 passed**, no skips or failures.
- `npm test -- tests/rompacker/production_bios.test.ts`: **1 passed**. Fresh complete debug/O3 BIOS: 2,859,416 bytes; 157,440 executable text bytes. Original embedded sources, host source lookup and public diagnostic lookup checked. This precedes compiler integration and is not the final integrated ROM identity.
- Browser pixel validation executed remotely on the matching product checkpoint: 15/18 passed, including the actual Canvas framebuffer pixel regression and capability/error selection tests. Three existing WebGPU presentation tests failed with `mapAsync: A valid external Instance reference no longer exists`; a second runner with GPU diagnostics is being checked. No full-browser-suite pass is claimed.

The host already enforces `memory.max=8589934592`. Its cgroup mount is hidden in the default execution namespace. Tests use a temporary user/mount/cgroup namespace and mount the real cgroup filesystem read-only, then enter the unchanged npm gate:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c 'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec npm test -- <owning test files>'
```

This exposes the existing kernel limit; it does not change it. The initial gate refusal was an environment visibility issue. No test limiter source was changed.

## Integrated owner checkpoint

- Compiler: `dd922a7e8`, `9b210c805`, `7b131e7e1`. Entry/backedge correctness, reachable dominators shared by SSA/LICM, source/export static identity, dependency-first O3 compilation with initializer order preserved, late boolean materialization on the typed ISA, packed/worklist analyses and incremental SSA lifetimes. Owning tests: 78 passed.
- Runtime: `d431dc9e9`, `9107f159a`, `141345756`. Matching TS/C++ dispatch/page, mapped-load and I/O paths; tag-first GC traversal; displaced-key, full-array border and iterator tag reuse. Scalar scan work, weak/root/barrier behavior, CallFrames and charging remain baseline-owned. Owning Table iteration parity: 10 cases passed; GC stress: 8 cases passed with 8,953 matching allocation boundaries per backend pair and collection/rewind checks.
- Native JIT: `0f173d9a5`, `edc1ad49b`, `a51bad732`, `c00051d43`, `3a131b284`. Retired RAM frame publication, proved Integer bulk-store scan elimination, arithmetic/operand reuse, memory proofs and paired watches, global/Nil traffic, sparse entries/stable dispatch cells/shared cold publication, and pre-allocation preparation admission. Final sparse-hole regression and worker-enabled validation are still in progress.
- Tooling: `acf0b0dd2`, `3eabb317d`. Static reports distinguish base instruction cost from dynamic runtime work and include all six baseline memory instructions in their rankings.
- `3711235e2` corrects two cost-test assumptions: linked string addresses affect real Table hash-chain guest costs. Actual instruction frequencies, side effects, allocation assertions and total guest costs remain checked. No production charging was changed to satisfy these tests.

## Integrated checks actually completed

- `npm run test:machine`: **1,781 tests, 1,752 passed, 29 existing opt-in native cross-core skips, zero failures** on the combined tree. The first integration run found seven failures; comparison/GEO/GC fixture and linked-cost assumptions were corrected and the whole machine route rerun successfully.
- `npm run test:toolchain`: **198 passed**, zero failures/skips.
- `npm run test:hosts`: **70 passed**, zero failures/skips.
- Fresh debug Pietious/BIOS, node headless tooling and browser Studio builds completed. Full test-source TypeScript checking still reports pre-existing unmodified test type errors; it is not claimed green. Product/toolchain compilation is checked separately.
- Existing Pietious `scene_lifecycle` passed, observing room **1 → 2 → 3 → 2**, teardown and re-entry. Initialization ended at **37,675,430 guest scheduler cycles**; room samples were **56,782,938 / 59,136,937 / 60,577,469 / 61,122,260**; the case completed at tick 36 and **62,221,464 guest scheduler cycles**. These counters include scheduler waits/device progression, not just CPU instruction execution. Instrumented execution host wall time was **837.37 ms**, process CPU **1,931,640 µs user + 88,693 µs system**. This is completion evidence, not physical target speed or an uninstrumented benchmark. ROM/source/suite hashes and exact commands are retained with the scratch evidence.

Final native build/conformance, existing timeline host/deadline observations, IDE/symbol integration and the fresh-master forward integration/publication are pending. The checkpoint remains an intermediate result.
