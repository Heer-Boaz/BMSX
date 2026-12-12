# BLua32 compiler design after the Mini experiments

This updates the [architecture review](compiler-architecture-20261212.md).
The baseline is 3a16893a3, with compiler f916e3418. The ablations below used scratch builds.
The [implemented compiler](#direct-compiler-results) ships in 26fc0b379.

## Decision

Start from direct bytecode generation with explicit expression results,
source-level inlining and a small set of facts about lexical bindings.
Preserve values across branches when the same definition is still valid.
Defer general SSA, loop-invariant motion and a separate frame compactor
until a real workload demonstrates a need for them. Do not remove any of
those passes from the shipping compiler on the strength of the ablations.

Three observations change the earlier recommendation.

1. Most of the extra instructions without SSA are register copies. An
   experiment changing how the emitter reads locals recovered most of the
   difference without constructing SSA.
2. Restricting propagation to individual blocks loses substantial work.
   Making the results of phi nodes unknown leaves both O3 ROMs byte-for-byte
   identical. A parameter that remains valid on both sides of a branch is
   different from a value produced by merging two definitions.
3. The frame time, instruction count and bytecode size lead to different
   rankings. Inlining saves executed calls but increases static code size.
   A blanket optimization level is a poor proxy for any one mechanism.

## Experimental controls

Both games use the exact same O3 system ROM and the accepted ARMhf Release
host and interpreter-only core. All ROMs were built with bundled rompacker
and forced scratch stores. An esbuild source transform changed only cart
compilation. The O3 output matches both original Release cart SHA-256s.
No benchmark switches or alternate compiler path were added to production.

| Component | SHA-256 |
|---|---|
| System | `d27c762d710a76fb5df550343f35527f6286d031b3effcb3fbf0b6a212a84e27` |
| Core | `e90ca1c85487a2200c3eb5231896bbda0443658620646ba66004522758473f44` |
| Host | `2ce61760ec28e4253a79d11fe75a1aa2e9cb9a868a789fa7489cb1e7447a7260` |
| Pietious | `500e7cf3f20d81f1b2ab8418aeb21067e2441ea01cb580dea844541d75b56273` |
| Nemesis S | `6bb71a959f8eba48912a452d0d06fc6df114b449c6cc8387b9ef65cb7829d9b8` |

Clover was stopped around each run. Each variant used a new save directory.
The Mini ran at 1.2 GHz with the performance governor, GLES2 hybrid rendering,
audio, rewind off, paced input and single guest ticks. The repository demo
files under `tests/carts/<cart>/<cart>_demo.json` supplied the events.
Remove the capture property, retaining every input event. Discarding whole
capture records would lose the Nemesis S left press and fire release at
601 and 971. The older device timeline had only 24 of the 26 events.

| Cart | Events | Last event | Warmup ticks | End tick | Measured ticks |
|---|---:|---:|---:|---:|---:|
| Pietious | 52 | 2131 | 1700 | 2140 | 440 |
| Nemesis S | 26 | 983 | 600 | 1000 | 400 |

The end is exclusive relative to the cart anchor. The host frame limit was
4,000. Startup, including the cost of loading a larger program, falls outside
these windows. A zero in the deadline columns applies only to measured play.

## What each experiment changes

- O0 through O3 use the normal level selection. O2 already recognizes
  some single-result calls. O3 also changes static dependency ordering,
  table initialization and frame allocation.
- **No inline** skips inlineFunctionCalls and keeps O3 cleanup.
- **No LICM** skips applyLoopInvariantCodeMotion. Dead stores are still removed.
- **Local** gives the SSA use collector unknown initial values at every
  block entry, including after joins. Other passes still run. This bounds
  the usefulness of cross-block facts in this emitter. It is not a timing
  experiment on a cheaper host algorithm.
- **No SSA** substitutes eliminateDeadStores for the global optimization
  group. This also removes SCCP, copy propagation, branch simplification
  and LICM. Inlining, cleanup and frame allocation remain.
- **No slots** skips frame-slot allocation while keeping scoped register reuse.
- **Opaque phi** forces SCCP phi results to overdefined, refuses phi copies
  and treats phi value classes as unknown for purity. The graph and ordinary
  dominating definitions remain. The two ROMs matched O3 exactly, so no
  additional hardware run could distinguish them.
- **Direct operands** starts from No SSA and lets scalar operators, table
  reads and unary operations use a current local directly when it has a
  register and no nested writer or static storage binding. Constants still
  use existing operand rules. Calls, multiple assignment, the current
  inliner, dead-store removal and frame allocation remain. This is a partial
  emitter experiment. It does not establish equivalence for all Lua programs.

## Results on hardware

The timing columns report paced Release retro_run wall time on the physical
SNES Mini. Two values show separate runs in order. Other variants had one
complete pass per cart. Use the [per-run CSV](compiler-target-20261212.csv)
for ROM hashes, p95, process CPU, absolute guest positions, total ROM bytes,
deadlines, drops and ALSA underruns. Nearest-rank p95 and p99 come from
the retained 32 longest calls in each window. Mean and maximum are in
milliseconds. There were 24 complete windows covering 10,080 calls.
Two interrupted logs were excluded and the runs repeated.

All windows completed one tick per call. Across these windows there were
zero calls over the period, missed deadlines, dropped presentations or
audio underruns. Four underruns occurred before measurement.

### Pietious

| Cart compiler | Mean ms | p99 ms | Max ms | Code bytes | Issued words | MOV | CALL |
|---|---:|---:|---:|---:|---:|---:|---:|
| O0 | 4.572 | 6.123 | 6.308 | 459,552 | 4,238,335 | 1,510,309 | 159,545 |
| O1 | 4.593 | 6.169 | 6.608 | 443,260 | 4,226,022 | 1,510,309 | 159,545 |
| O2 | 4.528 | 5.962 | 6.234 | 329,640 | 3,038,117 | 399,886 | 159,544 |
| O3 | 4.539 / 4.478 | 5.986 / 5.991 | 6.526 / 6.532 | 366,168 | 2,894,024 | 340,599 | 131,043 |
| No inline | 4.561 | 5.980 | 6.459 | 329,640 | 3,038,117 | 399,886 | 159,544 |
| No LICM | 4.517 | 5.869 | 6.024 | 366,168 | 2,893,364 | 340,599 | 131,043 |
| Local | 4.541 | 6.044 | 6.702 | 408,848 | 3,251,020 | 697,624 | 131,041 |
| No slots | 4.508 | 5.932 | 6.463 | 366,168 | 2,894,024 | 340,599 | 131,043 |
| No SSA | 4.534 / 4.637 | 5.918 / 6.033 | 6.412 / 6.609 | 492,372 | 4,118,017 | 1,536,678 | 131,064 |
| Direct operands | 4.521 | 6.042 | 7.545 | 420,696 | 3,187,092 | 605,644 | 131,043 |

### Nemesis S

| Cart compiler | Mean ms | p99 ms | Max ms | Code bytes | Issued words | MOV | CALL |
|---|---:|---:|---:|---:|---:|---:|---:|
| O0 | 4.303 | 5.666 | 10.097 | 427,592 | 4,245,367 | 1,651,340 | 125,033 |
| O1 | 4.351 | 6.133 | 9.635 | 412,928 | 4,209,520 | 1,651,345 | 125,034 |
| O2 | 4.263 | 5.570 | 9.383 | 307,636 | 2,851,922 | 351,079 | 124,661 |
| O3 | 4.088 / 4.146 | 5.792 / 5.593 | 8.999 / 8.763 | 342,304 | 2,645,226 | 270,683 | 89,658 |
| No inline | 4.262 | 5.701 | 8.908 | 307,636 | 2,851,922 | 351,079 | 124,661 |
| No LICM | 4.094 | 5.524 | 9.150 | 342,304 | 2,644,026 | 270,683 | 89,658 |
| Local | 4.206 | 5.547 | 9.510 | 382,612 | 3,223,451 | 815,225 | 90,373 |
| No slots | 4.283 | 5.724 | 8.943 | 342,304 | 2,645,226 | 270,683 | 89,658 |
| No SSA | 4.281 / 4.241 | 5.671 / 5.974 | 9.242 / 9.358 | 458,660 | 4,102,855 | 1,678,845 | 91,208 |
| Direct operands | 4.167 | 5.593 | 8.999 | 389,940 | 2,968,650 | 538,826 | 91,448 |

### Reading the results

- Pietious averaged 4.509 ms at O3 versus 4.586 ms without SSA. The two
  ranges overlap. The direct operand experiment took 4.521 ms. These
  measurements do not establish a meaningful frame-time win for SSA here.
- Nemesis S averaged 4.117 ms at O3 versus 4.261 ms without SSA. Both
  baseline runs were faster than both No SSA runs. The direct operand
  experiment took 4.167 ms. The two O3 runs themselves differ by 0.058 ms.
  This is weak evidence for any residual advantage over direct operands.
- Relative to No SSA, direct operands recovered 76% and 78% of the excess
  dynamic instructions over O3. They still issued 10% and 12% more than
  O3 and generated about 15% and 14% more code. This is the remaining
  problem for the new emitter. The percentages describe instruction counts.
  The observed whole-frame benefit is much smaller.
- Inlining avoids about 28,500 and 35,000 CALLs and costs roughly 11%
  in code size relative to No inline. O2 and No inline have identical
  instruction counts in these runs despite distinct ROMs. Prefer selective
  inlining with a growth budget, especially for leaf functions like pair16.
- Disabling slot compaction leaves dynamic opcode totals and code length
  unchanged. Across both carts the maximum stack rises from 131 to 132
  slots. The Nemesis S frame time moves by more than the O3 repeat spread.
  This single sample warrants retaining a frame-pressure and layout check.
  It does not isolate a cause.

### Counters and route checks

The Release timing run used no instruction probes. For each distinct
measured cart I replayed the same input without pacing or audio in
a separate scratch ARM interpreter build. Count one issued word at the
opcode tariff debit. Charge both halves of a fused pair separately when
issued. Dispatch refreshes and internal exits do not count as guest words.
The counter starts and stops on the absolute guest tick boundaries of the
timed interval. Counts include BIOS work inside the interval.

A separate x86-64 interpreter replay counted by opcode and guest PC and
captured software video. The per-function counts use cart text offsets
and prototype ranges. All 20 cart/variant pairs had identical per-opcode counts on ARM and
x86-64. Both tick and scheduler cycle endpoints matched the corresponding
Release logs. Interrupted diagnostic runs were repeated before comparison.
The guest scheduler clock spans a fixed tick interval, so it alone would
not reveal the extra instructions.

There is an important comparability limit. Boot length depends on the
variant. Pietious starts the measured window at absolute tick 1752 or
1754. Nemesis S starts at 652 or 653. Input relative to the cart anchor
is fixed. Absolute machine state across different ROMs is not identical.

On a separate replay with CRT, noise and dither disabled, every measured
Pietious frame matched O3 by framebuffer hash for all measured variants
except No SSA (11/440 exact). At 13 sampled positions the No SSA images
differed in 0.68% of pixels on average, up to 1.04%. For Nemesis S the
exact matches were 400/400 without LICM or slot compaction, 251/400 for
No SSA, Local, No inline and O2, and 18/400 for O0, O1 and Direct operands.
At 11 sampled positions in that last group, mean pixel disagreement was
1.14%, maximum 5.23%. The recordings show similar gameplay with visible
differences. Do not treat these as equivalence tests or assign every
timing difference to the compiler pass alone.

Separate O3 captures from the physical Mini confirmed gameplay at
Pietious timeline frames 1750, 1900 and 2100 and Nemesis S frames 650,
800 and 970. These runs used the normal presentation timeline, without
the single-tick mode or timing probes. The local evidence archive at
`~/.cache/bmsx/compiler-target-20261212/evidence.tar.gz` contains the
scratch transforms, logs, counters, input timelines and six captures.

### Host cost of the experiment

Bundled Node 22.23.1 with the same compiler entry as rompack. For each
cart and variant, two warmups, twelve timed fresh-input compiles and a
separate thirteenth allocation sample. Parse again before starting the
clock. The timed interval includes the call to compileLuaChunkToProgram
only. GC share uses V8 GCProfiler. Inspector heap sampling at 32 KiB
includes objects collected by minor and major collections. Allocation
is a cumulative estimate per compile, independent of RSS. Each resulting
ROM matched its corresponding single-build output.

| Cart | Compiler | Median ms | Allocated MiB | GC share |
|---|---|---:|---:|---:|
| Pietious | O3 | 658 | 756 | 17.8% |
| Pietious | No SSA | 556 | 530 | 19.9% |
| Pietious | Direct operands | 523 | 495 | 18.6% |
| Nemesis S | O3 | 634 | 693 | 17.5% |
| Nemesis S | No SSA | 519 | 495 | 18.1% |
| Nemesis S | Direct operands | 485 | 467 | 17.4% |

In this comparison Direct operands cuts host time by about 20–24% and
sampled allocation by 33–35% relative to O3. Much of the saving comes
from omitting existing optimizations. The direct-read change by itself
accounts for about 33–34 ms and 28–35 MiB relative to No SSA. The GC
fraction is still substantial. These figures do not predict the speed
of a complete replacement with equivalent output quality.

## Why the instruction count changes

The unlinked program code length is measured in bytes before packaging.
Each word is four bytes. Removing SSA adds 31,551 words to Pietious and
29,089 to Nemesis S. MOV alone increases by 31,648 and 29,414 respectively.
Some other instruction counts decrease. Measuring total ROM size would mix
code with constants, function records, slot limits and assets.

In [command_list.blit](../cartlib/gx/command_list.lua#L344), the first
expression reads draw.words. In the No SSA build the compiler copies draw
from r1 into r5, then reads the field from r5. Both O3 and the direct
operand experiment read it straight from r1. The next expression contains
another read of draw and a read of words. The same choice recurs in the
inlined [pair16](../cartlib/gx/gp0.lua#L17), where rounding introduces branches.

| Pietious, command_list.blit | Static words | Issued words | Issued MOV |
|---|---:|---:|---:|
| O3 | 52 | 757,360 | 65,324 |
| No SSA | 81 | 1,255,904 | 542,300 |
| Direct operands | 60 | 888,008 | 174,404 |

Each run enters this function 21,568 times. Direct operands remove 367,896
of the 476,976 extra dynamic copies here. The remaining copies include
argument setup for an already emitted call that was subsequently inlined.
In Nemesis S the analogous hot function blit_fixed goes from 266,225 MOV
without SSA to 85,880 with direct operands and 30,016 under O3.
The next design must bind stable arguments at the inline site before it
reserves a call window.

Across the entire measured interval, disabling LICM actually removes 660
issued LOADK words in Pietious and 1,200 in Nemesis S. The differences
are in dma.wait0_idle and dma.wait1_idle. No other opcode count changes.
Moving a load before a loop can charge a path that skips the body.
This result says little about workloads containing long computational loops.

## Replacement design

### Shared binding

Keep [SemanticBuilder](../toolchain/ts/lua/semantic/model.ts) as the sole
resolver of lexical identities. The editor needs incremental body reuse and
the compiler needs reliable binding facts, including for edited sources. The
51 MiB released by resetting bodyFacts in the earlier probe does not justify
discarding editor reuse or adding a second compiler resolver.

- At identifier resolution, classify a read as entry-base, length-base or
  ordinary use. A write through a table base and a method receiver passed as
  self expose the table. Preserve the difference between reading t.k as
  a function and calling t:k(). Keep direct assignment and nested assignment
  distinct. Decide nested ownership while the declaring scope and consuming
  function are both known. Identify a receiver by its method scope, including
  across nested functions that declare their own self.
- Recognize forward declaration groups while binding the statement sequence.
  A candidate is a declaration with no initializers, followed immediately
  by one matching function definition per name in order. Resolve each target
  against the declaration identity. Classify the writes as initial definitions
  only after the entire group matches. Partial matches and later assignments
  keep their ordinary write semantics. Keep definition sites available to
  the compiler for recursive group initialization.
- Keep writes, escapes and outer references in the contribution of the body
  that produces them. A cached child must never mutate a declaration owned
  by a prior generation. Fold child effects into current declarations when
  composing file facts, including when a child is reused. Removing the last
  nested writer must clear the effect. Distinguish references actually read
  or written by source code from the broader lookup dependencies used by
  matchesInputs. Include transitive outer references without walking child
  syntax for each ancestor.
- The compiler consumes the result for recursive functions, ROM placement,
  constant folding and capture constraints. Delete the independent walks in
  the former ConstantBindingFacts
  and ProgramBuilder's cache together. Keep language diagnostics and source
  positions available for both IDE rebuilds and rompack. Keep lookup indexes
  for navigation separate from mandatory binding facts.

The first check is a differential over resolved uses and emitted programs.
Include forward recursion, implicit self, shadowing, captured writes, table
escapes, length reads, writes through indexed bases and IRQ-visible cells.
Edit an outer declaration with an unchanged nested body, then remove a
nested writer while keeping the parent. Compare incremental and cold binding.
Measure retained heap, allocation and time for full builds and incremental
edits before adopting the new owner.

### Emission and control flow

[LuaJIT's expression discharge](https://github.com/LuaJIT/LuaJIT/blob/v2.1/src/lj_parse.c)
and [Luau's source-level inlining](https://github.com/luau-lang/luau/blob/master/Compiler/src/Compiler.cpp)
are useful precedents. The existing BIOS load compiler accepts a dynamic
chunk and links a closure with an environment. Its result has a different
contract from the statically linked system image. Comparing total BIOS
bytes between those two entry points would conflate those contracts.

1. Establish a function's identity, lexical captures, write effects and
   known return count before emission. Resolve module dependencies without
   changing initializer order. Preserve recursive groups and distinguish
   known code from a particular closure instance.
2. Keep the existing syntax with bound identifiers. Return a constant,
   existing location, pending destination, conditional edges or an open
   tuple from expression compilation. Select the destination at the actual
   use. Reuse an existing local only if it cannot change before consumption.
   For example, in x + f(), preserve x before f when a nested writer can
   change it. Evaluate assignment bases and indices before right-hand sides.
   Freeze overlapping sources for parallel assignment. Preserve fault order,
   including metamethod calls and device accesses.
3. Inline selected source calls before committing to a call window. Bind
   actuals in evaluation order, preserving unused arguments with effects,
   nil padding, result adjustment, varargs and implicit receivers. Give
   mutable parameters their own storage. Share immutable actuals only while
   their underlying values are stable. Keep source chains for the debugger.
   Bound growth, nesting and frame pressure. Avoid cloning whole syntax trees.
4. Represent conditional paths with labels and pending edges. Keep definite
   facts that hold on every incoming path. For example, the draw parameter
   in blit survives both arms. The reassigned target needs a stable home.
   Invalidate loop-written facts at loop headers, including captured writes
   and backward jumps. Preserve lexical close edges and actual live cells.
   Opaque phi results still require correct control-flow merges.
5. Assign lexical homes and short-lived temporaries in one emitter. Reserve
   contiguous windows where required for calls, iteration and tuples. Keep
   register-pressure accounting, skip pairing, constant widths and jump
   limits in the target backend. Keep a final control-flow and liveness
   check for snapshot limits, debug locations and physical frame safety.
   Separate any remaining need for compacting large frames from the
   objective of avoiding redundant copies.
6. Retain the current encoder, relocations, object/link boundaries, public
   debugger behavior and guest ISA. Evaluate an end-to-end candidate before
   deleting the register optimizer. Avoid permanent compiler modes that
   implement the same semantics independently.

### Acceptance

Start with real blit, blit_fixed and pair16 paths and include mutable
captures, multiple returns, loops, skips and pressure near the frame limit.
The partial direct operand experiment still leaves work on the table.
Compare against O3 on both games, including executed instructions, code
bytes, frame sizes, actual Mini play and startup. Include the BIOS and
O0 in fresh-input compile measurements. Check semantic diagnostics, IDE
edits, breakpoints, locals, installed images and execution on TS and C++
before changing the default. Keep a compact value IR as an alternative
if the emitter needs to recover general def-use facts or fails these tests.

## Shared binding implementation

The semantic builder now records direct effects in each syntax body's
contribution and propagates only external lexical identities through its
parents. The file owns the union of current contributions. The compiler
consumes this union for constant folding, ROM placement and captured
writes. Method scopes identify implicit receivers. The independent
compiler walks and their cache have been removed.

A scratch differential against d111dca3d over the O3 BIOS and Pietious
compilation compared 20,460 non-global single-name declarations, outer
sets of 2,611 functions and 14 forward definitions in 285 files. All
matched after excluding synthetic receiver identities, tested separately
with nested methods. BIOS, Pietious and Nemesis S O3 release images
matched the baseline byte for byte. The compiler, semantic and selected
optimizer tests passed with the interpreter C++ runner enabled (675 tests).

Bundled Node 22, same fresh-input method as above, two warmups and
twelve measurements per image. The first BIOS build measured 229 to
231 ms, Pietious 679 to 666 ms and Nemesis S 681 to 647 ms. Separate
32 KiB allocation sampling on the fourth compile measured 268 to 263
MiB for BIOS and 767 to 761 MiB for Pietious. With full collections
before and after compilation and the result live, the heap delta was
23 MiB for BIOS in both cases and 86 to 87 MiB for Pietious.

For an incremental check, alternately insert and remove a leading
eight-byte comment in the largest Pietious module (105,426 source
characters). All 164 functions were reused. Over 90 timed updates after
ten warmups, median workspace update time went from 2.34 to 2.59 ms.
Ten separately sampled updates allocated 3.02 to 3.07 MiB per edit.
The live workspace delta went from 14.34 to 14.48 MiB. File composition
does more work on edits. These single-run differences provide no
evidence for a large host speedup from binding alone.

## Direct compiler results

The direct emitter is the only production path as of 26fc0b379. The parser,
ISA, encoder, linker and runtimes retain their contracts. The Lua toolchain
diff from d111dca3d adds 815 lines and deletes 3,650.

- The semantic builder supplies lexical effects. Function signatures,
  captures and constraints come from bound bodies. The compiler folds
  stable initializers and can keep reading an unchanged local across a
  branch. A reassigned local keeps its own location.
- The emitter selects constants, existing locations or explicit destinations
  at the consumer, following the [vendored LuaJIT parser](../third_party/luajit/src/lj_parse.c)
  (`expr_discharge`, `expr_toanyreg`, `assign_hazard`). It preserves
  assignment bases and keys across conflicting writes, as in
  [Lua's check_conflict](https://github.com/lua/lua/blob/master/lparser.c).
  A later expression can run a closure that writes an earlier operand.
  An earlier store in a parallel assignment can also change the next target.
- [Luau's compiler](https://github.com/luau-lang/luau/blob/master/Compiler/src/Compiler.cpp)
  informed stable local reads and source inlining. The caller binds arguments
  in order before allocating a call window. Mutable parameters get storage.
  Captures retain their declared cells. Inlined returns use caller destinations
  and exit edges, preserving debugger call chains. Recursive, oversized and
  frame-dependent cases keep a call.
- Register inlining, reconstruction of SSA, sparse conditional constant
  propagation and loop motion are gone. Jump cleanup, dead-store removal,
  liveness and frame layout still enforce physical and debug requirements.

### Host comparison

Both columns use bundled Node 22, fresh syntax outside the clock, two warmups
and the median of twelve calls to compileLuaChunkToProgram. The baseline
compiler is f916e3418. BIOS numbers come from the Pietious run. Allocation
is a separate 32 KiB V8 sample on compile four, including objects already
collected. GC share uses total GC time over the twelve timed calls.

| Input | O3 ms old → new | O3 allocated MiB | O3 GC share | O0 ms |
|---|---:|---:|---:|---:|
| BIOS | 229 → 150 | 268 → 130 | 14.1% → 16.4% | 116 → 101 |
| Pietious | 679 → 443 | 767 → 397 | 19.3% → 18.5% | 445 → 378 |
| Nemesis S | 681 → 417 | 715 → 376 | 20.6% → 17.4% | 440 → 344 |

O3 cart time fell 35% and 39%, with about 48% less allocation. The retained
heap changed much less. With a live result and full collections around the
compile, BIOS went from +23 to +22 MiB, Pietious +86 to +83 and Nemesis S
+79 to +76. The [earlier retention probe](compiler-host-performance-20261212.md)
identified syntax caches and result ownership. These measurements do not
estimate peak RSS. The Pietious edit above still reused all 164 functions,
at 2.45 ms median and 3.04 MiB allocated per update.

### Release images and execution

Each compiler built both BIOS and cart at O3. Clean, uninstrumented builds
matched the measured new images byte for byte. The baseline hashes are in
Experimental controls. The new SHA-256 values are below.

| Image | SHA-256 |
|---|---|
| BIOS | `865d496a7a79967e634d0ecd44b860a2bb540f42d006cdaf4efda29fbef07112` |
| Pietious | `e785627d7a7dc341caeaef838b5ba58d830ab7068499884ebc09fa8e40a181e1` |
| Nemesis S | `7bc318937d23a1f54f8b99cd847bdd1e9024dd05fd24360171a2d53b3a3b7291` |

The x86-64 interpreter replay used the same guest intervals as the Mini.
Issued words include BIOS. Stack sums add each cart prototype's maximum
once. They do not measure simultaneous stack use. Both games retained
a maximum of 131 slots in any one prototype.

| Cart | Code bytes old → new | Sum of slots | Issued words |
|---|---:|---:|---:|
| Pietious | 366,168 → 373,512 | 23,758 → 22,470 | 2,894,024 → 2,890,705 |
| Nemesis S | 342,304 → 348,188 | 22,281 → 21,089 | 2,645,226 → 2,628,285 |

One paired run per game on the same physical Mini, Release host and core,
GLES2, audio and paced input. Times are retro_run milliseconds. The early
window uses the first 121 cart ticks with one warmup tick and only events
in that interval. It excludes BIOS loading and the first cart tick.

| Window | Mean old → new | p99 | Max | Over budget | Missed deadlines | Dropped |
|---|---:|---:|---:|---:|---:|---:|
| Pietious play | 4.612 → 4.465 | 6.040 → 5.920 | 6.320 → 6.244 | 0 → 0 | 0 → 0 | 0 → 0 |
| Nemesis S play | 4.275 → 4.160 | 5.655 → 5.725 | 9.225 → 8.761 | 0 → 0 | 0 → 0 | 0 → 0 |
| Pietious early | 5.630 → 5.672 | 28.674 → 29.258 | 30.248 → 30.103 | 9 → 9 | 18 → 20 | 6 → 5 |
| Nemesis S early | 4.278 → 4.406 | 24.121 → 22.821 | 30.438 → 30.654 | 3 → 3 | 4 → 5 | 1 → 0 |

No ALSA underruns were reported. The small mean differences are insufficient
to establish a Mini speedup. The early deadline misses remain visible.
Pietious matched all 440 old O3 software frames. Nemesis S started play at
absolute tick 652 instead of 653. With CRT, noise and dither disabled it
matched 18/400 frames against old O3 and 400/400 against old O0. The tick
shift alone does not establish the cause. Six separate Mini screenshots
at the original positions confirmed gameplay in both carts.

Typecheck and 153 focused tests passed with no skips in two runs (4.25 s
and 1.75 s), including the C++ interpreter runner, TS execution, frame
limits, linking, semantic reuse, debug/release execution and Studio locals
and breakpoints. Local logs, scratch probes and screenshots are under
`~/.cache/bmsx/compiler-direct-20261212/`.

Keep the direct compiler. Cart code grew 2.0% and 1.7% while issued work
and frame sizes stayed within the measured bounds. Neither workload gives
a reason to rebuild a global optimizer.
