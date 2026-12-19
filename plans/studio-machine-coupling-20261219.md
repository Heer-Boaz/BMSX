# Studio and the TS machine: coupling inventory (2026-12-19)

Question (phase 8): which behaviour-neutral change to the TS emulator would
force a change in Studio? Measured over Studio's production code (`ide/`
without tests): 81 of 976 files import `machine/ts/machine/**`.

BMSX's CPU is a Lua machine in hardware: tables, strings, closures, frames,
threads and tagged slots live in guest RAM and are CPU-architectural, as the
Lua C API is to PUC Lua. That decides most of the categories below.

## Categories

| Category | What Studio uses | Verdict |
|---|---|---|
| Spec | `spec/blua32` (ValueTag, valuePayload), `spec/bmsx`, `spec/gx` | Legitimate |
| Machine control (the host contract) | `Runtime`, `frameScheduler` (lastTickSequence, runCyclesToNextLogicalTick, clearQueuedTime), `scheduler.nowCycles`, `history` (rewind), save-state capture/apply/codec, execution hook, instruction observer, GX GPU/GTE observers | Legitimate: what every host uses |
| Architectural guest objects | value helpers (isNil, asInteger, valueInteger, valueString ...), table operations (get, set, getInteger, getStringKey, length, next, metafield: 100+ uses), string interning (intern, find, toString), frame and thread readers (readFrameRegister, readFramePc, readThreadStatus ...), CP0 words (cause, EPC, bad address) | Legitimate in substance; reached through implementation objects: `cpu.gc.tables`, `cpu.stringPool`. A behaviour-neutral move of table operations out of `GcHeap`, or a different interning structure, breaks ~20 Studio files |
| Implementation internals | GC record lifetimes (`observedRecordLifetime`, `retireObservedRecordLifetimes`), `GcHeap` as a type in observations, `forEachStoredEntry`, `TABLE_INDEX_CHAIN_LIMIT`, `protoSizeBc`, `MAX_CPU_SLICE_CYCLES`, `CpuExecutionResult`, `scheduler.isCpuSliceActive` / `acceptedCpuCycles`, `admitExternalCpuMutation`, `requirePublishedState`, `releaseLocalRoots`, `executionAddressSpace.resolveSystemDomain`, GX command-buffer capacities and views, `MAPPED_BUS_MASTER_DMA` | Unwanted: the real coupling |
| Utilities | `machine/ts/common` (rect 217, clamp 55, scratchbuffer 25, ...) | Placement: not emulator code |

## Where the real coupling sits

The internals are used in about ten files, nearly all in `ide/runtime/`:
`suspended_guest`, `guest_advance`, `guest_call`, `inspection`,
`gte_history`, `gpu_history`, `fault_state`, `record_lifetimes`,
`value_snapshot`, and the two `ide/testing/observations`. The rest of
Studio (actor lab, behaviour lens, scene editor ...) uses machine control and
the architectural guest-object operations. `ide/runtime` is in effect
Studio's in-process debug agent: the seam already exists as a folder, not as
an interface.

## Not decided

- Whether the architectural guest-object operations get a CPU-owned home
  (instead of `cpu.gc.tables` / `cpu.stringPool`); no new interface layer.
- Per internal in the table above: does the machine own a public operation
  for it, or does Studio stop needing it.
- Where `machine/ts/common` utilities belong.

## Decisions and progress (2026-12-19)

- `TableRecords` stays on `GcHeap` (user): tables are heap objects using
  allocation, barriers and sweep; moving the field is a rename, not a gain.
- Done: `GcHeap.onRecordRetirement` (a TS-only sweep hook for Studio) and
  Studio's record-lifetime tokens are gone. Studio's identity for tables,
  closures, threads and buffers is the guest address; after the slot is
  recycled a retained pin or selection may follow the new object at that
  address, as in any memory debugger. Heap replacement still retires views.
- Done: Studio's own `acceptedCpuCycles` reads became
  `Runtime.admitExternalCpuMutation()`, the predicate the hosts also use.
- Kept, with reason: `scheduler.isCpuSliceActive()` answers "is an
  instruction executing now", which observers running inside a slice need
  (GTE attribution, inspection reentrancy). `MAX_CPU_SLICE_CYCLES` is the
  largest grant (0x7fffffff), used for an unbounded host call, not slice
  policy.
- Done: the machine owns host-call execution (TS and C++).
  `CpuExecutionState.run` is the one "wait or execute" step (it replaced
  `runWithBudget`); the frame loop's update phase and
  `FrameLoopState.advanceOutsideFrame(cycles)` are its two stop policies: the
  frame continues the cart below a returned completion frame, a host call ends
  there and retires a frame whose VBlank it crossed. The driver checks
  `admitExternalCpuMutation` (now also in C++) and the system controller hold
  itself. Studio's `guest_advance.ts` and its grants are gone. The interpreter
  is untouched: both policies sit above the per-slice `runSlice`.
  Studio's test fixture still lets time pass on a held CPU with
  `cpuExecution.runStoppedCpu`, because after the release it must not run
  the code below on its own.
- Done (step 3): the `__index` walks are not duplicated machine
  implementation. `SuspendedGuestSession.visitTableStringMembers` (editor
  completion on a suspended guest, Actor Lab's method list) enumerates what a
  field read would find without calling a function; single reads already use
  the machine's `resolveIndex`. Its rules (tables follow `__index`, ROM tables
  and the string index end the chain, a function ends enumeration, Lua's
  MAXTAGLOOP limit) are guest-observable language semantics, so only an
  architectural change can make it disagree. Sharing a walk would need a
  machine enumeration API with Studio as its only user. Kept.
  `runtimeComponentIsInstance` mirrors cartlib's `component_class.is_instance`
  (Studio→cartlib, allowed); it no longer bounds cartlib's class chain with the
  machine's index-chain limit, which cartlib's own walk does not have.
- Done: the compiler corpus is a published BMSX conformance corpus,
  `toolchain/corpus.ts`. It carries its programs, their expected outcomes and
  the outcome types (`ProgramValue`, `ProgramOutcome`, `Vibration`, `Build`),
  with no test helper or `tests/` file behind it. The two fixtures only it
  read are inline (`open_slot.lua` was no benchmark fixture). BMSX's compiler
  test and Studio's contract-9 tests (`problems`, `language_help`) each test
  it their own way; `machine_program` stays BMSX-internal, and language help
  runs on the exported BIOS.
- Done: the guest test runner is Studio's. `tests/guest/{context,execution}.lua`
  were the guest half of Studio's fixture protocol (only `guest_fixture`
  resumes it, only Studio answers its yields), yet the generic rompacker put
  them into every debug cart. They are now one module,
  `studio/test_execution`, that Studio links into each test cartridge, as it
  already did with the unit entry. The rompacker's `testRoots` is gone, and
  suite discovery (`test_suite.ts`) moved from `toolchain/ts/rompack` to
  `ide/testing/scenario`; its unit test went, the test-run flows cover it.
  `docs/guest_testing.md` and `docs/studio_test_inspection.md` still name
  `tests/guest`.
- Kept: `studio_test_media` reads the exported build files through
  `RomArtifactStore` exactly as Studio's tooling host does
  (`node_tooling_entry.ts`); the dependency is production's, not the test's.
- Done: research infrastructure removed (user, 2026-12-19): `tests/benchmarks`
  (LuaJIT comparison harness with its QEMU plugin, native trace tooling, TS
  benchmarks), the benchmark executables in `tests/cpp` with their support
  headers and CMake targets, and the measurement carts `hostbudget_*`,
  `runtime_bench` and `lua_rebuild_bench`. No functional ARM32 verification
  used QEMU; runtime-replay and conformance stay. `third_party/luajit` stays
  for now (it leaves the repository later). Historic plans are not rewritten.
