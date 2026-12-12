# BLua32 runtime architecture review, 13 December 2026

Reviewed master at c226df1e2. This is an assessment. All counters and
probes ran outside the shipping builds. No changes to the ISA, execution
policy, default backends or test suite.

**Keep the interpreter, slot representation and table layout. Revisit
how the collector schedules work, how RAM code is invalidated and how the
native compiler describes the state at an exit.** The first has a measured
cost in the games. The second scales with unrelated code. The third is a
correctness and maintenance risk specific to generated execution.

## What makes a slow frame

One diagnostic replay per game on the physical Cortex-A7 with the
interpreter, same device settings, ROMs, host, timelines, audio, GLES2 frame
worker and zero warmup as the [Release runs](mini-jit-20261213.md).
Both replays reached the same final guest tick and scheduler cycle as
both Release runs. The ordered game and cartlib markers also matched.
This checks route and progress, without a pixel comparison.

[Frame data](runtime-architecture-20261213.csv) includes every call over
20.096 ms in any of the three interpreter runs, plus the later time and
GC maxima. Host calls are numbered from zero. The first call can do work
without completing a guest tick. Times below are milliseconds.

| Game and host call | Release A / B | Diagnostic | CPU slices | GC | GC steps | Atomic |
|---|---:|---:|---:|---:|---:|---:|
| Pietious 0 | 93.80 / 92.91 | 93.06 | 18.14 | 0 | 0 | 0 |
| Nemesis S 0 | 93.17 / 89.74 | 93.46 | 18.12 | 0 | 0 | 0 |
| Nemesis S 53 | 34.02 / 34.37 | 34.29 | 30.53 | 0 | 0 | 0 |
| Pietious 55 | 29.55 / 29.60 | 29.22 | 23.39 | 0 | 0 | 0 |
| Pietious 57 | 28.68 / 29.81 | 30.02 | 27.28 | 10.04 | 201 | 0.12 |
| Nemesis S 57 | 30.36 / 30.49 | 31.17 | 28.84 | 10.35 | 235 | 0.13 |
| Pietious 69 | 30.51 / 28.92 | 30.23 | 27.77 | 8.92 | 74 | 0.25 |
| Pietious 826 | 11.39 / 11.46 | 11.35 | 8.43 | 0.25 | 1 | 0 |
| Nemesis S 565 | 16.26 / 16.19 | 17.54 | 7.75 | 0.87 | 19 | 0 |

- At call 0, [hardware context reset](../hosts/libretro/entry.cpp)
  alone took 35.77 and 35.63 ms. It rebuilds the presentation pipeline
  and initializes textures. This precedes the frame worker. The rest of
  the first call includes about 18 ms of CPU slices and substantial time
  outside those slices. The remaining time has not been attributed.
- Nemesis S call 53 consumed 1,231,561 CPU cycles without completing a
  guest tick. Pietious call 55 consumed 1,149,966. Compare roughly 680,600
  cycles for a normal full period. Both peaks occur without collection.
  Investigate the boot and cartridge handoff across those host calls
  before changing tariffs. This alone does not establish a scheduler bug.
- At call 57 each game used about 680,600 cycles. Collection took about
  a third of wall time, spread over many assists. Seven calls in Pietious
  and one in Nemesis S exceeded 5 ms of GC. No full collections occurred.
  The maximum atomic interval in either replay was 0.255 ms.
- After the first 121 cart ticks the worst Release calls were 11.46 ms
  for Pietious and 16.26 ms for Nemesis S. Neither peak is dominated by
  GC. In the latter, about 9.8 ms of diagnostic wall time lies outside
  CPU slices. A CPU rewrite cannot be credited with that time.

The scheduler measures wall and thread time enclosing CPU::run. GC can
run inside these slices and at tick completion. **Do not add the columns.**
Context reset is included in before_frame_ms. The diagnostic build uses
BMSX_DIAGNOSTIC_CPU_TIMING, stores per-call deltas and prints after play.
Timings include measurement overhead. Release remains the performance
baseline. Full diagnostic results follow.

| Game | Calls | Mean | p95 | p99 | p99.9 | Max | Over | Late | Drops | ALSA underruns |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Pietious | 2255 | 4.336 | 5.710 | 12.550 | 30.017 | 93.064 | 12 | 27 | 10 | 0 |
| Nemesis S | 1254 | 4.194 | 5.424 | 9.227 | 34.295 | 93.462 | 6 | 13 | 5 | 0 |

## 1. Allocation and collection

[LuaHeap in C++](../machine/cpp/machine/cpu/lua_heap.cpp) and
[TS](../machine/ts/machine/cpu/lua_heap.ts) check logical capacity and
charge allocation debt. [GcHeap in C++](../machine/cpp/machine/cpu/gc_heap.cpp)
and [TS](../machine/ts/machine/cpu/gc_heap.ts) also pace physical reservations
against measured work and remaining space. Tick completion can request
another step. Physical space includes backing storage and allocator costs.
Both forms of accounting are necessary. Their scheduling policies can
independently demand work during a single allocation.

To identify who requested steps, a separate x86-64 interpreter replay
counted each call site through 121 cart ticks. From host call 1 onward
the totals per call exactly matched the Mini's GC step counters. The
x86 probe also counted pre-boot work before call 0, so that row is left
blank in the x86 columns, as are calls outside this probe.

| Host call | Logical debt | Near limit | Physical reservation | Tick | Atomic |
|---|---:|---:|---:|---:|---:|
| Pietious 57 | 180 | 0 | 20 | 0 | 1 |
| Nemesis S 57 | 216 | 0 | 18 | 0 | 1 |
| Pietious 69 | 0 | 0 | 73 | 0 | 1 |
| Pietious 71 | 0 | 0 | 186 | 1 | 0 |

Counts establish which mechanisms run. They cannot show how much work
is redundant. A single fixed allowance per step does not bound the sum
of those steps in a frame. Reducing the atomic pause alone would miss
nearly all of the observed cost.

**Design to evaluate first.** Give the collector sole ownership of when
ordinary work is due. Keep logical admission, physical availability and
allocation failure distinct. Express both pressure signals in collector
work units, account for work already completed once, and let tick completion
use the same outstanding amount. Check whether live-set traversal itself
dominates before changing pacing. Preserve the existing synchronous
recovery when space really runs out, including temporary roots. Generated
code with unpublished operands must still leave before collecting.

[LuaJIT's collector](../third_party/luajit/src/lj_gc.c) tracks allocation
debt, charges actual work and avoids atomic collection on trace. BMSX
also has a bounded guest RAM allocator, resumable large object scans,
weak keys, ephemerons, open captures and serialized collector cursors.
Removing those would change behavior. In particular a host stopwatch
must never determine guest progress or whether an allocation succeeds.

## 2. Interpreter, prepared code and invalidation

Both [C++](../machine/cpp/machine/cpu/cpu.cpp) and
[TS](../machine/ts/machine/cpu/cpu.ts) verify a word on demand and patch
the dispatch opcode to select observation, prepared execution or compilation.
The C++ loop keeps the instruction pointer and credit local. This is close
to [LuaJIT ARM ins_NEXT](../third_party/luajit/src/vm_arm.dasc). Preserve
direct dispatch and publication before helpers that can move the stack,
fault, inspect state or yield.

The expensive architectural mismatch is in writable code. The BIOS
[arena](../machine/bios/compiler/arena.lua) has 256 KiB and weak owners.
It reuses freed addresses. The execution image retains prepared versions
indexed by function address and latched entry. Reuse can leave more than
one version at an address. The write watches already know the affected
1 KiB page and words. Both invalidateRamCode implementations then iterate
over **every** prepared RAM version in every installed image. Native and
JS code cache limits do not bound these prepared version lists.

### Controlled reuse probe

A single O3 system ROM used the real BIOS load implementation. Execute
and check 4,096 loads of `return 1`, then 4,096 of
`local x=2 return x+1`. Suspend before the loop, at 128 and every 1,024
iterations, collecting at each stop. The TS interpreter, TS JavaScript
backend and both C++ builds completed with identical counts at every stop.

| Loads | Function addresses | Versions | Bytes in base and words only |
|---:|---:|---:|---:|
| 128 | 128 | 128 | 2,048 |
| 1,024 | 1,024 | 1,024 | 16,384 |
| 4,096 | 4,096 | 4,096 | 65,536 |
| 5,120 | 4,268 | 4,297 | 71,968 |
| 8,192 | 4,268 | 4,297 | 71,968 |

A separate TS interpreter count observed 15,954 invalidations. Walking
the same lists at those boundaries counted 68,514,958 candidate visits,
17,080 of which overlapped. Only 472,386 candidates intersected even
the affected pages. That last count models the existing page size and
does not measure an implementation or predict host time. The plateau
for these two chunk shapes rules out extrapolating linear growth from
the first 4,096 samples.

On the Mini each game made one invalidation before host call 0 and
one during call 52. Both encountered zero prepared RAM versions. No
further invalidations occurred. This scalability issue explains none
of the replay spikes.

**Target.** Make the existing write-watch pages identify the prepared
code spans they cover. A page crossing must include partial words and
the possible fused predecessor. Preserve distinct latched entries and
aliases. Retire generated dependants before detaching a span. Treat
reconstructible prepared code as a bounded cache with explicit lifetimes
for live views, suspended callers, worker inputs and linked exits.
The [LuaJIT GC](../third_party/luajit/src/lj_gc.c) traces prototype and
trace references. BMSX also has writable executable RAM, so death of one
closure alone cannot authorize discarding all code at its address.

The two prepared word arrays also duplicate 24 operand bits per position.
The original verified opcode remains necessary for faults, observation
and generated code. Keep the current layout until a change removes a
mechanism or materially improves the working set.

## 3. Stack and calls

A second x86-64 interpreter probe counted conditional paths during the
same [play windows](compiler-target-20261212.md#direct-compiler-results).
The guest tick and cycle endpoints and issued word totals matched the
earlier opcode census. These are counts, with no ARM timing attribution.

| Path | Pietious [1700,2140) | Nemesis S [600,1000) |
|---|---:|---:|
| Issued words | 2,890,705 | 2,628,285 |
| CALL through enterLuaCall / total | 124,040 / 130,974 | 82,572 / 89,710 |
| RET through leaveLuaCall / total | 124,040 / 130,522 | 82,604 / 88,257 |
| ITERN direct traversal / total | 237 / 237 | 72 / 72 |
| GETFIELD and SELF | 517,912 | 544,942 |
| Own non-nil field | 451,606 | 509,817 |
| Table needing finishIndex | 65,877 | 34,091 |
| Field lookup invoking a function | 0 | 0 |
| RAM code requests / new versions | 8,605 / 0 | 5,639 / 0 |
| Executed fused arithmetic pairs | 0 | 0 |

**Keep the fixed call path.** [C++](../machine/cpp/machine/cpu/cpu_calls.inl)
enters over 92% of these calls directly. The general path handles growth,
other domains, latched RAM functions, varargs, protected calls and captures.
TS pushFrame already handles these cases using the same physical layout.
A C++ shortcut is justified when it implements a strict subset and hands
off before mutation on refusal. Forcing all calls through the longest
route would put its cost on nearly every Lua call.

Both runtimes already use a stack link and a reusable running view plus
a handover view. The views allow results to be placed before retiring
the callee. Like [LuaJIT frame_prev](../third_party/luajit/src/lj_frame.h),
ordinary returns use the link and the caller's instruction. BMSX must
also protect links from captures and account for rewritten RAM code.
There is no general shadow stack of interpreter frames to remove.

**Simplify the cold path.** Both unwindToBase implementations locate
the survivor and lowest discarded frame. [C++ discardFrames](../machine/cpp/machine/cpu/thread.cpp)
and [TS discardFrames](../machine/ts/machine/cpu/thread.ts) then walk
the discarded links again. The link clearing order caused 244230174.
Have one owner for the transition, with the survivor, saved result count
and capture boundary derived while links remain readable. Preserve the
order of closing captures, retiring links and exposing the caller. A
second pass is acceptable if needed for that order. This is a correctness
priority with little reason to expect a frame-time gain.

The three arithmetic pair handlers fired 3,837 and 1,114 times respectively
before those play windows. They add preparation, observation, invalidation
and dual issue rules in both interpreters. They are the first deletion
candidate in dispatch. Check workloads that actually use shifts and XOR
and the effect on grant boundaries before deleting them.

## 4. Values and tables

Keep the eight-byte slots, integer/F32 distinction, interned strings,
array plus chained hash storage and immutable ROM tables. TS packs ordinary
values into exact numbers and stores register lanes in memory. C++ reads
the slot directly. Full link headers belong to frame slots. A byte tag
store cannot retire a link.

The [C++](../machine/cpp/machine/cpu/table.cpp) and
[TS](../machine/ts/machine/cpu/table.ts) field handlers already pass a
miss to finishIndex without probing the same receiver again. Own non-nil
hits account for 87.2% and 93.6% of the fixed field reads. Remaining
reads include nil with no metatable. No function-valued index method
ran for these two opcodes in these windows. This says nothing about
dynamic keys or other carts. Preserve cheap ordinary access and separate
rare language behavior. No evidence here justifies another field opcode.

For comparison, follow LuaJIT from [Node](../third_party/luajit/src/lj_obj.h)
and [lj_tab_getstr](../third_party/luajit/src/lj_tab.c) through
[rec_idx_key](../third_party/luajit/src/lj_record.c),
[fwd_ahload](../third_party/luajit/src/lj_opt_mem.c) and
[asm_hrefk](../third_party/luajit/src/lj_asm_arm.h). Guarding a known
node and forwarding a previously loaded value require different proofs.
C++ already distinguishes [hash references](../machine/cpp/machine/cpu/jit/ir/hash_refs.cpp)
from [value forwarding](../machine/cpp/machine/cpu/jit/ir/memory_values.cpp).
[Generated JS](../machine/ts/machine/cpu/compiled_block_table.ts) retains
local slot information. A possible rehash invalidates address knowledge.
An aliasing store invalidates value knowledge even without a rehash.

## 5. Generated execution and parity

Leave the Mini on the interpreter. Both native modes were slower in the
[physical comparison](mini-jit-20261213.md). This result does not cover
desktop CPUs, browsers or the speed of generated JS. Keep JS experimental.
Do not grow it to reproduce the native tracing infrastructure.

TS generates static regions and [writes dirty values on exit](../machine/ts/machine/cpu/compiled_block_registers.ts).
Ordinary CALL/RET exits use CPU.executeCall and CPU.executeReturn.
C++ can [defer frame publication](../machine/cpp/machine/cpu/jit/runtime/closure_call.cpp),
[return to a pending or published caller](../machine/cpp/machine/cpu/jit/runtime/return.cpp)
and [restore individual lanes](../machine/cpp/machine/cpu/jit/sljit/snapshot.cpp).
The native compiler also holds guest references in
[trace constants](../machine/cpp/machine/cpu/jit/runtime/trace_constants.cpp).
TS has no corresponding native constant bank. Keep those roots in C++.

The hazard is independently deciding which slots are authoritative at
a join. The string.byte fix in e27baa664 was a concrete example. Follow
[LuaJIT snapshot recovery](../third_party/luajit/src/lj_snap.c). Derive
where each live result, tag and pending link will be recovered from at
the exit, and make every incoming path satisfy that description. Keep
the existing exit planner and recovery maps as the place to remove
duplicate decisions. Do not add a parallel CPU state, write every slot
on every branch or make the interpreter reconstruct a native call history.

### Acceptance for any redesign

- Compare TS and C++ interpreters first, then each generated backend
  against its interpreter. Fund the work in advance. Compare results,
  faults and their PCs, reachable values, open results, capture behavior,
  device effects and interrupt handoff. Preserve bounded grant debt and
  independent save/restore. See the [execution contract](a7-grant-heap-contracts.md).
- Reuse the current frame, terminal, coroutine, GC pressure, heap floor,
  weak table, RAM rewrite, grant and replay cases. Include live closures
  sharing code, suspended callers, code rewritten while a callee runs,
  and a join reached through both the helper and direct path. Avoid
  multiplying full boot tests for each detail.
- For GC, separate allocation volume, live edges visited and work already
  paid by each source. Compare equal progress, capacity and OOM behavior.
  Reject a design that only moves a pause to a later tick. Check the
  full replay and the same startup calls, including both games' call 57.
- For RAM code, repeat the reuse probe and verify that a local write no
  longer scans unrelated pages. Track prepared bytes and live versions
  across different chunk shapes and repeated arena reuse.
- Stop once the ownership issue is removed and the workload verifies
  it. No compiler rewrite, ISA extension or additional cartridge change
  follows from this review.

### Evidence scope

The local measurement directory is
`~/.cache/bmsx/runtime-architecture-20261213/`. The Mini used one temporary
core path, removed after Clover resumed. The physical diagnostic core SHA-256
was `ad452f507601237061467a7ab9468a2a69f7fa14aaa4e8ed88b2911752e4ccfc`.
The four-backend fixture SHA-256 was
`addbfcefbf4b50f37c931d6d64f321e91063afcc7fc7f628820f31df9f7b7e48`.
The implementation reference is the [pinned LuaJIT tree](../third_party/luajit.upstream).
No full regression suite was rerun for this assessment.
