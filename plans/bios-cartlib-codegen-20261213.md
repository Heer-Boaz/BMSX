# BIOS and cartlib runtime code generation — 2026-12-13

Review of `4729f26e8`, not a runtime change. [Per-chunk evidence](bios-cartlib-codegen-20261213.csv).

**Change the unit of compilation first.** A new set of operands needs a new
binding, not necessarily a new program. The best first targets in Pietious
are the event predicates and input expression factories. Do not blanket-replace
generated functions with interpreters over rule trees. Do not start by
rewriting the BIOS parser, caching mutable syntax nodes, or shrinking BSS.

## Where the work originates

Native interpreter, PSX model, O3 system and cart ROMs, 3,600 host steps from
reset per demo. Observations below apply to these paths, not all game content.

| Metric | Pietious | Nemesis S |
| --- | ---: | ---: |
| Linked chunks | 82 | 21 |
| First–last compilation start (1-based host step) | 52–73 | 56–556 |
| Functions, including chunk roots | 208 | 55 |
| Instruction bytes | 14,160 | 3,844 |
| Function records (40 bytes each) | 8,320 | 2,200 |
| Upvalue descriptors | 1,592 | 380 |
| Block headers and alignment | 832 | 216 |
| Total code arena footprint of those blocks | 24,904 | 6,640 |
| New object reservations at BIOS compiler PCs | 11,860 | 3,718 |
| Gross allocator bytes at BIOS compiler PCs | 2,410,944 | 747,632 |
| Of which syntax factory / semantic binding | 1,016,496 / 883,000 | 334,576 / 279,592 |

The earlier 1,403,412-byte Pietious figure counted logical record charges.
The allocator measurement includes physical chunks for backing storage,
headers and alignment, and positive resize deltas. **Do not add them.** Neither
is live memory, nor is every allocation garbage. The constant pools, captures
and closures are separate from the code arena.

The generators call `lua_compiler.compile_syntax`, which enters
[compile_chunk](../machine/bios/compiler/load.lua), not the text parser.
[syntax_factory](../machine/bios/compiler/syntax_factory.lua) builds a fresh
Lua table for each occurrence because binding and code generation annotate
it. Even a generated reference gets kind, symbol and source coordinates.
[semantic.lua](../machine/bios/compiler/semantic.lua) builds scopes,
declarations and captures; [compiler.lua](../machine/bios/compiler/compiler.lua)
collects functions, prepares operands and constants, then emits words.
[linker.lua](../machine/bios/compiler/linker.lua) lays out records, relocates
child addresses in the pool and copies words into RAM. The root captures
the pool; its execution often just returns another function. Avoiding a
compilation *before syntax construction* avoids all those stages.

## What was actually distinct?

| Pietious caller | Chunks | Templates¹ | Arena bytes | Nested functions entered / present | Nested PC observations |
| --- | ---: | ---: | ---: | ---: | ---: |
| Audio event maps → matcher | 16 | 5 | 3,856 | 3 / 16 | 116 |
| Castle progression → matcher | 28 | 2 | 6,432 | 1 / 28 | 32 |
| Input expressions | 19 | 3 | 6,008 | 36 / 38 | 596,859 |
| Action state | 3 | 3 | 1,104 | 2 / 3 | 1,345,572 |
| ActionEffects | 1 | 1 | 512 | 1 / 1 | 102,530 |
| Timeline evaluation | 8 | 8 | 4,536 | 12 / 25 | 6,390 |
| Timeline track values | 4 | 3 | 1,320 | 6 / 9 | 1,891 |
| Timeline scalar channels | 3 | 2 | 1,136 | 5 / 6 | 5,163 |

¹ The two progression templates also occur in audio. There are 25 distinct
candidate templates across Pietious and 20 across Nemesis S. These are
structural comparisons, **not** a proposed runtime cache key. Nested PC
observations exclude the root but include factory setup; they are neither
call counts nor timings. Not entered during a demo does not mean dead.

### 1. Event matchers: bind operands, do not specialize by rule identity

[ROM packing](../toolchain/ts/rompack/aem.ts) validates matchers and cooks
audio actions but carries `when` through to [AEM](../cartlib/aem.lua).
[Castle](../carts/pietious/castle/castle.lua) constructs rules in loops
over room contents. [Progression](../cartlib/progression.lua) and AEM both
call [event_matcher.compile](../cartlib/event_matcher.lua) once per rule.
The [generator](../cartlib/event_matcher_syntax.lua) already puts keys,
comparison values and lists in an operands table. Yet each call rebuilds
the syntax and links a root that closes over that rule's environment.

Two templates account for **26 + 15** of the 44 matchers. The remaining
three occur once each. The 44 environments are different. Sharing the
returned predicate would bind the wrong rule. The observed one- and
two-field equality cases can use ordinary cartlib functions compiled into
ROM, capturing their own ordered operands. More generally, choose by
the actual operation structure, not the event name or data values. Keep
the same read order, short-circuiting, non-table handling, tag/list
semantics and identity of captured operands. AEM alone is not the owner:
a ROM-pack-only fix would miss all 28 progression compilations.

### 2. Input: reuse the factory, not the player's evaluator

17 of 19 input compilations came through [FSM input binding](../cartlib/fsm/fsm.lua).
[The parser](../cartlib/input/action_parser.lua) caches by source text.
[The generator](../cartlib/input/action_program_syntax.lua) already uses
indexed action states. [input.bind](../cartlib/input/input.lua) supplies
the clock, resolved states and retention when instantiating the factory.
Twelve patterns generated one factory, six another, one an OR expression.
For example, left and right just-pressed generate the same factory.
Just-pressed and just-released have identical instruction layouts but
different constants (`just_pressed` versus `just_released`).

Select reusable factories from parsed meaning **before** constructing
the firmware AST. Keep action names, requirement masks, repeated-name
aliasing, modifiers, evaluation order, windows and edge consumption at
their proper owners. Some pattern sources are functions of owner/params;
the packer cannot assume it knows their result. Do not reparse strings
in a second compiler or move player/clock state into a global cache.

### 3. Do not generalize from Pietious

[Action state](../cartlib/input/action_state_program.lua) already specializes
by requirement mask. [ActionEffects](../cartlib/input/actioneffect/compiler.lua)
shares a definition and binds mutable state separately. The three Pietious
action-state programs and one ActionEffects program are distinct and heavily
used. No evidence here justifies removing their specialization.

[Timeline evaluation](../cartlib/timeline/evaluation_program.lua) already
shares factories by shape and operand signature. In Nemesis S the nine
[apply programs](../cartlib/timeline/apply.lua) have six instruction layouts
but nine templates: identical layouts write e.g. `count`, `opening_start`
and `visible`. Keep the actual field keys, receiver slots and nested path
order. A wider cache keyed by bytecode alone would be incorrect.

## Decision and acceptance

- Matchers and input expressions account for 63 chunks but eight observed
  templates in Pietious. At one block of the current size per template,
  their 16,296 bytes would become 2,280. The 14,016-byte difference describes
  duplicated block layouts, **not** recovered heap or a measured speedup.
  Moving bindings to explicit parameters changes the code and its size.
- Their compiler intervals cost 823,808 physical bytes; constructing syntax
  at the corresponding BIOS factory sites cost another 554,536 bytes.
  Together that is 57% of physical bytes attributed to BIOS compiler PCs.
  These are costs in scope, not savings. First verify fewer compiler entries
  and reservations without moving work to dispatch.
- Measure both demos again, including startup bursts, live heap after GC,
  ROM size, code arena, emitted GX commands and guest progress. A changed
  guest program may legitimately change cycle timestamps. Exercise distinct
  operands for the same shape, negatives, compound matches, independent
  player clocks and rebinds. Use the existing eventmatcher, progression,
  input_action_program and timeline fixtures; verify TS/native and rewind.
  Check Cortex-A7 frame tails before claiming a device win.
- Reassess the BIOS on the remaining real `load` and generated workloads.
  [LuaJIT](../third_party/luajit/src/lj_parse.c) finalizes a prototype with
  co-located instruction/constant/capture arrays; [closure creation](../third_party/luajit/src/lj_func.c)
  binds captures separately. [Luau](https://github.com/luau-lang/luau/blob/master/Compiler/src/Compiler.cpp)
  distinguishes reusable code from safe closure sharing. That distinction
  is applicable here without importing a JIT or another IR.
- [The 256 KiB arena](../machine/bios/compiler/arena.lua) is BIOS BSS,
  not a CPU-mandated code address. Both [TS](../machine/ts/machine/cpu/cpu.ts)
  and [C++](../machine/cpp/machine/cpu/cpu.cpp) latch aligned function
  records from mapped RAM. Both interpreters exclude latched RAM closures
  from their active-ROM fast path. Reclaiming the reservation needs an owner
  for writable mapped code, lifetime through nested closures, invalidation
  and replay. Reducing the number of blocks alone returns no BSS to the heap.
  Separately, [the branch comment](../machine/bios/compiler/bytecode.lua)
  assumes the arena bounds every jump. 256 KiB permits 65,536 instruction
  words before overhead, while J spans −32,768…32,767. The arena bound
  alone is insufficient proof; no out-of-range jump was observed here.

## Measurement method and limits

A temporary native observer on the existing runtime_execution_benchmark
used the same input.words as the [GC runs](guest-gc-20261213.md). The debug
and release executable text sections matched byte for byte for both games
and BIOS. Source locations used offsets relative to each text base. The
instrumented runs reproduced the uninstrumented final state, emitted GX
words and cycle streams **byte for byte**. No profiling hook was installed
in shipping code. No TS timings, hardware timings or rendering claims.

- At entry to compile_chunk record the guest caller chain; at entry to
  create_root_closure read r0/r1 (function record and constant pool). In
  this BIOS those PCs were 182852 and 182840. Count successful object and
  backing reservations by allocator chunk size and positive resize growth.
  CSV compile_interval_bytes and objects cover this interval only, excluding
  prior syntax construction. Attribute syntax_factory allocations separately
  by the originating cartlib generator's call chain.
- Match the recorded roots to the arena chain in the final RAM image.
  Every observed root matched the next block in order in these runs; no
  reuse obscured an earlier program. This does not establish liveness.
- CSV layout groups compare ordered instruction bytes, function parameters,
  stack, flags, constant ranges and upvalue descriptors, excluding address
  fields and padding. Template groups also compare pool slots, typed values
  and exact string bytes, translating linked child addresses to prototype
  indices and treating table bindings as external inputs. Group numbers
  are local to a cart. Table contents and aliasing are not compared. No
  runtime decision should infer equivalence from these groups alone.
- Count pre-dispatch hook PCs in each nested code range and check which
  entry PCs occurred. An interrupted or retried PC can be observed more
  than once. Start steps are 1-based. The observer is not a timing probe.

## Implemented: function-local constants in RAM

The review above measured the old compiler. This change keeps **all** the
generators and changes what the BIOS emits. Compare the host
[encoder](../toolchain/ts/lua/compiler/bytecode_encoder.ts),
[linker](../toolchain/ts/rompack/blua32_linker.ts), LuaJIT
[expression discharge and prototype finalization](../third_party/luajit/src/lj_parse.c)
and [Lua's indexed operands](https://github.com/lua/lua/blob/master/lcode.c).
The firmware emitter interns constants as it encounters them, not in a
separate prewalk. Like the host, short fields and operands use K directly;
unlike the host it need not build an IR or reorder K slots. A wide field
uses LOADK and a register. Each prototype appends one contiguous range.
Child addresses relocate in their parent's range. The emitter no longer
reserves registers for literals, builds per-function register maps for them,
or emits a GETUP/GETI sequence on every call.

The function record's base and count select a range of Values in both
interpreters. ROM borrows the published image pool; RAM borrows the dense
array of the private chunk pool, finalized before binding. Its last capture
keeps it alive through the ordinary closure → cell → table edges, including
through a child with no literals of its own. This is not a general mutable
table interface: no append, resize or rebinding after publication. The two
range words add eight bytes per latched RAM closure. A prepared view is
keyed by entry and pool cell; final marking retires views of dead cells before
reuse, without retaining guest objects. This adds a scan of the prepared RAM
versions, not the ROM directory or all heap tables. Restoring a snapshot
rebuilds the views from the restored records. LOADKR still addresses the
execution image; it is not a function-local K operand.

### Measurements against 3b49c822d

Same native workload and PC attribution as above, rebuilding the matching
O3 BIOS **and** carts. Compare 3,600 host steps with the same input words,
not the same number of guest instructions. The baseline CSV remains the
old program inventory. After the change all 82 / 21 roots again matched
the arena chain; the ranges partitioned each linked pool exactly.

| Metric | Pietious before → after | Nemesis S before → after |
| --- | ---: | ---: |
| Chunks / functions (unchanged) | 82 / 208 | 21 / 55 |
| Emitted instruction words | 3,540 → 2,822 | 961 → 736 |
| Arena bytes (not released BSS) | 24,904 → 22,016 | 6,640 → 5,728 |
| Constant slots, including child addresses | 546 → 605 | 138 → 172 |
| Sum of prototype maxStack, not peak stack | 1,818 → 1,258 | 557 → 408 |
| BIOS compiler PC observations | 567,664 → 460,121 | 164,637 → 131,713 |
| Generated-code PC observations | 2,059,185 → 1,704,163 | 1,491,676 → 1,243,636 |
| Gross allocator bytes at compiler PCs | 2,410,944 → 2,342,384 | 747,632 → 729,720 |
| Object reservations there | 11,860 → 11,034 | 3,718 → 3,503 |
| CPU slice consumed cycles, whole run | 109,881,055 → 106,687,148 | 115,011,756 → 113,377,717 |
| Highest end-of-step occupied heap | 2,950,848 → 2,806,008 | 2,309,952 → 2,204,848 |
| Occupied heap after explicit collection at end | 2,393,400 → 2,397,304 | 1,696,816 → 1,699,344 |

For example, the root / factory / evaluator of left[jp] went from 4 / 6 / 30
words to 2 / 4 / 23. The seven-instruction constant prologue disappeared.
The big win is less work, not less live RAM. Syntax construction and semantic
binding still dominate gross allocation. Per-function interning and more K
operands can increase the pool size.

The runs finished at 3,599 / 3,598 ticks respectively in both builds.
The new instrumented and uninstrumented runs matched in command words,
cycle stream and end state. **Before vs after is not a lockstep comparison.**
The emitted GX streams differ. In separate software-rendered runs the old
Nemesis S final image matched the new image at step 3,599. In Pietious 129
of 49,152 final pixels differed, confined to x=33..49, y=104..119 at the
player. These observations establish neither identical gameplay nor a
physical Mini frame-time improvement.

Validation: O0/O3 frame evaluation on TS, native C++ and ARMhf under QEMU
Cortex-A7 (37 cases, seven restores, including a retained nested closure
with more than 256 constants); BIOS load, RAM instruction watches and
retained frame tests; GC pressure/stress, runtime replay, cross-core and
libretro rewind; TypeScript build and 105 native CTests.

## Direct emission for closed functions — against d410292e2

**Do not manufacture a source program for an operation that already has
all its bindings.** The text parser isn't on these paths. Changing the
syntax factory to emit on each constructor call would also be incorrect:
by the time a caller constructs an AND, both children have already been
constructed. A nested function's body can precede its parameter list.
The producer must determine evaluation order.

- [function_builder](../machine/bios/compiler/function_builder.lua) emits
  a single fixed-parameter function. The only operands are arguments,
  literal captures and live temporaries. As in
  [LuaJIT's parser](../third_party/luajit/src/lj_parse.c), temporary slots
  are a stack and outstanding branches link through the code buffer.
  The fallthrough overwrites the result slot; a taken branch keeps the
  actual value, including nil. No AST or scope pass, no environment and
  no outer function to instantiate the actual function.
- [codegen](../machine/bios/compiler/codegen.lua) owns the shared K range,
  operand selection, slot reservation, comparison, store and prototype
  layout. Both frontends use the same encoder, linker, pool capture and
  closure creation. There is no new VM instruction or runtime dispatch.
- [Matchers](../cartlib/event_matcher.lua) emit each rule in read order,
  capturing the actual operands, not an array of operand indices. This
  still gives distinct rules distinct code blocks. It does **not** make
  equal instruction layouts share a mutable pool. [Timeline apply](../cartlib/timeline/apply.lua)
  emits field paths and writer calls directly at existing shape-cache
  misses, retaining the paths needed to bind outputs.
- [Input](../cartlib/input/action_parser.lua) shares the factory and
  requirement masks of a single action with one modifier by its original
  modifier token. That token includes negation and parameters; the state
  index is always 1. Names and bound evaluators are not shared. This took
  input factory compilations from 19 to 5 and 3 to 2 respectively.
  A compound expression such as `?(x[jp])` is not a bare action.
- Generated lexical programs (including input factories, ActionEffects
  and timeline evaluation) still use syntax and binding. A general
  builder for mutable locals, nested captures, open results and control
  flow would need those semantics too. This is not a new text compiler.

### Native O3 demos, 3,600 host steps from reset

Same input words and PC method as above. Both BIOS and cart debug text
matched release text in both builds. Frontend attribution includes the
event matcher, timeline apply, their former syntax generators, input
parser and action program syntax. Counts are gross physical allocator
bytes, not the live set. Count linked roots at closure creation, including
the ones that no longer enter compile_chunk.

| Metric | Pietious before → after | Nemesis S before → after |
| --- | ---: | ---: |
| BIOS compiler bytes | 2,342,384 → 1,218,584 | 729,720 → 603,920 |
| Cart frontend bytes | 90,080 → 37,208 | 29,968 → 24,232 |
| Combined | 2,432,464 → 1,255,792 (−48.4%) | 759,688 → 628,152 (−17.3%) |
| All allocation PCs | 6,166,920 → 4,980,288 | 4,237,696 → 4,082,560 |
| BIOS compiler objects | 11,034 → 5,698 | 3,503 → 2,846 |
| Chunks / functions | 82 / 208 → 68 / 122 | 21 / 55 → 20 / 43 |
| Instruction words | 2,822 → 2,030 | 736 → 694 |
| Arena bytes (reservation unchanged) | 22,016 → 14,544 | 5,728 → 5,008 |
| BIOS compiler PC observations | 460,121 → 247,903 | 131,713 → 114,174 |
| Generated-code PC observations | 1,704,163 → 1,705,129 | 1,243,636 → 1,243,630 |
| CPU slice consumed cycles, first 100 steps | 14,745,512 → 12,497,076 | 6,183,626 → 6,014,811 |
| CPU slice consumed cycles, whole run | 106,687,148 → 104,455,854 | 113,377,717 → 113,148,119 |
| Peak occupied heap at step end | 2,806,008 → 2,763,960 | 2,204,848 → 2,346,272 |
| Occupied after forced collection at end | 2,397,304 → 2,383,104 | 1,699,344 → 1,698,936 |

The gain is in admission, **not** faster execution of the generated
functions. The BIOS ROM grows by 4,588 bytes and both cart ROMs shrink
by 3,044 bytes each. The higher Nemesis S heap peak occurs much later:
its second collection starts at step 2,453 instead of 1,661, well after
the last compilation at step 555. Peak in the first 100 steps actually
falls from 1,619,136 to 1,590,304. This is not evidence of more retained
compiler data. Syntax construction and semantic binding still account for
983,856 / 517,424 BIOS bytes respectively.

Instrumentation reproduced each new run's state, GX words and cycle
stream exactly. Across revisions the demos ended at the same tick counts
(3,599 / 3,598). Nemesis S GX commands matched, as did the last three
software-rendered images. Pietious GX commands differed; the final image
differed in 129 of 49,152 pixels at x=33..49, y=104..119. Do not infer
lockstep gameplay or a physical Mini frame-time win.

Validation: 2025 event matcher, input action program and timeline plus
cartlib_test progression on the TS tooling host; O0/O3 frame evaluation
on TS, native and QEMU Cortex-A7 (37 cases, seven restores), including a
directly emitted root retaining a table and function; BIOS load, RAM
instruction watches, firmware frame evaluation, GC pressure/stress and
runtime replay including cross-core and libretro rewind.

## One binding per declaration — against 695bb05bc

The remaining work was not specific to one generator. In Pietious the
syntax factory allocated 172,544 bytes at the reference constructor alone;
the subsequent assignment of local bindings to occurrences cost a further
126,416 bytes. These include backing storage and growth, not just objects.
The timeline evaluation factory accounted for 224,760 bytes at semantic
binding PCs and its own syntax generator for 149,472 bytes at syntax
factory PCs, excluding helpers like the event evaluator.

All eleven remaining cartlib generators now use the symbol itself as an
immutable key. The frontend consumes the tree, replacing each operand with
the actual declaration or the capturing function's upvalue descriptor.
A generated symbol is **not** a declaration: a nested parameter can shadow
it, and an unrelated symbol with the same spelling remains distinct.
Generated locations belong to the chunk. The parser still provides the
actual source locations of text errors. Literal and member operands enter
binding with their final values, not another field to fill later.

[Binding](../machine/bios/compiler/semantic.lua) uses one active name index
and declaration stack across nested functions, following var_add, var_remove
and var_lookup in [LuaJIT](../third_party/luajit/src/lj_parse.c). A scope
remembers stack depth, active slots and global declaration policy. Exiting
restores the outer bindings and slot frontier. Max simultaneous local slots,
not total declarations, determine the frame. The emitter consumes the same
descriptor for every use and stores the hoisted register on the upvalue
itself. There is no per-use table or separate immutable-upvalue register map.

### Same O3 native demos, 3,600 host steps

| Metric | Pietious before → after | Nemesis S before → after |
| --- | ---: | ---: |
| Syntax factory allocator bytes | 527,680 → 227,336 | 286,808 → 130,176 |
| Semantic binding allocator bytes | 456,176 → 216,008 | 230,616 → 107,912 |
| All BIOS compiler allocator bytes | 1,218,584 → 684,912 | 603,920 → 327,616 |
| BIOS compiler object reservations | 5,698 → 4,103 | 2,846 → 2,040 |
| All allocation PCs | 4,980,288 → 4,470,856 | 4,082,560 → 3,830,776 |
| BIOS compiler PC observations | 247,903 → 235,855 | 114,174 → 108,025 |
| CPU slice consumed cycles, first 100 steps | 12,497,076 → 12,138,492 | 6,014,811 → 5,858,564 |
| CPU slice consumed cycles, whole run | 104,455,854 → 104,079,411 | 113,148,119 → 112,963,363 |
| Highest end-of-step occupied heap | 2,763,960 → 2,835,648 | 2,346,272 → 2,218,760 |
| Occupied after forced collection at end | 2,383,104 → 2,390,896 | 1,698,936 → 1,697,016 |

The same 68 / 20 roots produced 2,030 / 694 words and used 14,544 / 5,008
arena bytes. No arena saving. Summed prototype maxStack changed from 841 to
839 / 390 to 390. Release BIOS size fell by 3,164 bytes and each cart by
9,608. This reduces transient allocation, not necessarily live memory:
Pietious had two collections instead of three and a higher heap peak.

Debug/release executable text matched. The allocation probe reproduced the
normal commands, cycle stream and state exactly. Across builds Nemesis S
commands matched; Pietious commands differed and 129 pixels differed in
the final software image. A separate observer at the native RandomSeed and
RandomDraw primitives reproduced the normal command, cycle and state files
for **each** of d410292e2, 695bb05bc and this build. All three Pietious runs
seeded with (4, 0) and produced the same 262 raw draws (including the draw
before seeding) and draw modes. This rules out a different raw sequence,
not different consumers, timing or game state. No physical Mini timing claim.

Validation: O0/O3 frame evaluation on TS, native and QEMU Cortex-A7 (37
cases, seven restores), including nested shadowing and forwarding of a
generated symbol, BIOS base/load, RAM watches, firmware frame evaluation,
GC pressure and stress, runtime replay and rewind; 2025 event matcher,
input and timeline plus cartlib_test progression on the TS tooling host.
