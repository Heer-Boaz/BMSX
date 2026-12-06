# Where Pietious pays for table work — 2026-12-06

**Result:** the interpreter is expensive on this shared source, but counting
guard failures in native code gives the wrong explanation for its native cost.
In the warmed event collector, both engines reached a scalar handler from
native code just once. BMSX still spent more than a million ARM instruction
visits in the general native-exit dispatch and its callees.

## Three measurements with different units

1. **The real cartridge, boot to first completed room population**:
   `trace:jit-exits -- pietious --ticks 73 --press 60 --release 63 --mask 0x8000000 --until pietious.room.populate.end`.
   C++ synchronous release census; BIOS `66b19eff214e1b02414b6788cc041093ad642bd039ddf10e897f88c3cb05a8aa`,
   cartridge `d500a564331eb00407a48d95e7679674b2849dfdc95f18e7b741c1a36a9fe045`.
   Of 12,883,778 **guest** cycles, 3,667,681 (28.467%) were scalar and
   9,216,097 native. All charged scalar instructions had an emittable opcode
   and operands; that doesn't mean the path was recorded or resident.
   The largest exclusive scalar functions were `state_definition.new` (170,212),
   `compiler.compile` (114,989) and `string.format` (99,903). The largest
   interval, from CARTRIDGE READY through atlas upload, contained 2,677,435
   scalar cycles. This is not a measurement of a peak gameplay frame.
2. **The interpreters, on the same extracted Lua workload**: one warmed
   [Pietious event collector](../tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua),
   SHA-256 `0f217cea623f9e124256a9ddaa0f687a6f8856940f9293b644cd68e5596811c1`,
   eight warmups, checksum 256. BMSX fixture ROM
   `7bf16302e626b9bc2f0dcf191282acaf71a3cde89ec727ffef4b04c1d5e85003`,
   155,548 guest cycles. ARM32 static Release executables built with the
   Debian 11 ARMhf toolchain. gem5 24.0.0.0, single-core 1 GHz ArmMinorCPU,
   split 32 KiB L1, 512 KiB L2, DDR3. The complete invocation cost **6,542,703
   vs 1,290,159 model cycles** (BMSX vs LuaJIT, 17,798 vs 13,063 dispatches).
   The separate entry/last-handler-and-return costs were 1,659/424 and 119/176.
   These are not physical processor cycles or a prediction of frame time.

   | BMSX | Matched LuaJIT handlers | Completed intervals on each side | Mean BMSX model cycles | Mean LuaJIT model cycles |
   |---|---|---:|---:|---:|
   | SETT | TSETV | 768 | 1,924.37 | 448.37 |
   | NEWT | TNEW / TDUP | 768 | 1,320.48 | 787.12 |
   | SETFIELD | TSETS | 768 | 600.67 | 35.71 |
   | GETFIELD | TGETS | 2,048 | 158.10 | 31.30 |
   | ITERN | ITERN | 512 | 492.01 | 28.71 |

   SETT alone accounts for 1,477,915 BMSX model cycles. The report lists all
   64 BMSX opcodes; 28 had completed intervals on this input. The means include
   the actual lookups, allocations, resize and GC work under each handler.
   LuaJIT can split one source operation into several dispatches (notably CALL
   and function entry); the published handler-family means are not additive.
   The [64-row measured table](local-arm-opcodes.tsv) keeps the game and a
   separate [opcode-coverage input](../tests/benchmarks/native_trace/fixtures/opcode_paths.lua)
   apart. The latter reached 45 BMSX opcodes (checksum 1,597). Together the
   two inputs timed 52 of 64, including all 49 families for which the crosswalk
   gives a LuaJIT counterpart, on both engines. The 12 without BMSX samples
   are the WIDE prefix, five bus operations (LOAD_MEM, LOAD_MEM_D, STORE_MEM,
   STORE_MEM_D, STORE_MEM_WORDS), MFC0/MTC0, RFE, HALT, LOADKR and FLOORDIV.
   None has a direct bytecode peer in the pin.
3. **Native execution, same workloads, separately from timing**: ARMhf QEMU
   10.0.13 instruction paths from BMSX Thumb-2 and pinned LuaJIT A32.
   Both finished the measured call without compiling or evicting code.
   On the event collector, BMSX held 26,619 cold guards and missed 1,152.
   One real return to scalar followed an unpatched FORLOOP at line 34. LuaJIT
   missed 513 guards; 512 went straight to native sides. Its one scalar exit
   failed the loop comparison `LE +128` on GT, resuming at RET1.
   - On line 16, an array index was outside allocated slots 256 times. On
     line 17 an identity key needed insertion 256 times. On lines 9 and 12
     an absent hash vector and an exhausted probe chain each occurred 128
     times **on each line**. All of these continued in native code via the runtime.
   - Across the invocation `CPU::dispatchNativeExit` ran **1,281 times**, costing
     **1,335,213 QEMU ARM instruction visits** outside generated code until
     re-entry, including callees. LuaJIT called `lj_tab_newkey` directly
     640 times (197,235 visits in this capture), `lj_tab_dup` 256 times and `lj_tab_new1`
     510 times. These helpers do not implement identical work; don't subtract
     them to predict a speedup. This points to the boundary between the fast
     table operation and its slow helper, not a global JIT hotness threshold.
   - A separate run used the supplied `can_spawn_at` and all **24 maps**.
     Only its outer driver was wrapped to return the numeric result (shared
     source SHA-256 `f4296d7449103b839cdff3f8ffeb9284a5eef456bb69fd06ec7b542e2204d11d`,
     checksum 1,590). Both engines entered the interpreter twice from native:
     BMSX on the last loop traversal and at the BIOS iterator's array bound;
     LuaJIT on a loop guard and an array-bound guard. **None was caused by
     `row:sub`** in this warmed traversal. LuaJIT's IR includes `u8 XLOAD`;
     the two engines' guard totals alone do not measure equivalent work.

## How the evidence was obtained

* The pinned [LuaJIT ARM emitter](https://github.com/LuaJIT/LuaJIT/blob/b82d612fe6d4d9901e63cb9fb9d7ddd201b03180/src/lj_asm_arm.h)
  emits guards backwards. `asm_guardcc` can invert a loop branch; the cold
  arm then **falls through**. `lj_asm_patchexit` can retarget the guard to a
  side trace without visiting `lj_trace_exit`. A runtime exit callback alone
  therefore misses both the successful checks and linked guard failures.
  The diagnostic-only compiler patch records the actual IR reference,
  snapshot, condition and branch address at emission, including
  `asm_stack_check`. `lj_trace.c`'s recording state and
  `lj_snap.c:snapshot_framelinks` supply bytecode PCs; `lj_asm_trace` supplies
  final snapshot mappings, dead IR and surviving instruction spans. A
  snapshot's resume operation is explicitly not the origin of a hoisted check.
* In `lj_record.c:lj_record_idx`, a table access can retain its prior reference
  or produce NEWREF for a genuine insertion; `lj_tab.c:lj_tab_newkey` owns
  allocation/rehash. `lj_opt_fold.c:lj_opt_fold/lj_opt_cse` can replace a new
  guard with a proved constant or dominating SSA fact. Report the applied
  rule separately from runtime branch outcomes; an eliminated guard has no
  dynamic ARM branch to count.
* BMSX's `NativeLowering::fault` can merge several cold branches into one
  exit. Preserve each producer and its issue/replay PC before the merge;
  resolve addresses **after** SLJIT layout. `emitExit` can link directly and
  `emitPublishedLeave` can re-enter native through the gate. The observer
  follows the real machine path to distinguish these from scalar dispatch.
  BMSX bounds, credit, replay and guest hardware have their own semantics;
  a LuaJIT snapshot or reference-family name is not a BMSX machine contract.
* For timings, `vm_arm.dasc:ins_NEXT3/ins_callt` and
  `lj_dispatch.c:lj_dispatch_init` establish the real LuaJIT dispatch vector;
  `CPU::runLoop<false>::targets` supplies BMSX's. The simulator timestamps
  the **retired indexed load**, not a guessed handler symbol or a profiling
  hook. See [gem5 MinorCPU](https://www.gem5.org/documentation/general_docs/cpu_models/minor_cpu/),
  [Minor's commit path](https://github.com/gem5/gem5/blob/v24.0.0.1/src/cpu/minor/execute.cc)
  and its [ARM work-item ABI](https://github.com/gem5/gem5/blob/v24.0.0.1/util/m5/src/abi/arm/m5op.S).
  Both scalar paths are the ordinary interpreters, with work markers only
  outside the call. A native Release control without decision metadata gave
  the same 13 regions, 12,800 emitted bytes, checksum and guest debit on the
  event collector. No production execution algorithm or TS behavior changed.

Controls: an empty call, scalar/field loops (including inverted guards),
record construction (16 warmups) and actor updates with calls (32 warmups).
The actor run correctly refused to assign final code to earlier instructions
at eight warmups: one new BMSX region had been published inside the window.

[Setup, commands and report formats](../tests/benchmarks/native_trace/README.md#local-arm-which-guard-which-arm-and-what-ran-next).
Evidence on this checkout: `~/.cache/bmsx/trace-decisions-20261206.dOsktM/`.
`cartridge/report.md` is the complete-ROM census, `check-opcodes/report.md`
and `opcode-paths/report.md` are the separate timing runs, and
`decision-pietious_collect_events/report.md` and
`decision-room_tiles/report.md` the warmed decision reports with raw evidence.
Source its `trace-env.sh` to rerun either generic command without tool-path flags.
