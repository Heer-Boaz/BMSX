# Steps 2c-2 + 4: frames as stack links in 8-byte slots (design, 2026-12-07)

Decided by the user on 2026-12-07: fix the structural cause of the call cost
and of the register pressure in the interpreter loop by doing plan steps
2c-2 (frame words) and 4 (one 8-byte slot) together. Parent plan:
[host-cost-luajit-parity-20261207.md](host-cost-luajit-parity-20261207.md).

## Why together

Measured on the runner before this (actor_update_calls, 12,288 calls):
~545 ARM instructions per Lua call+return, LuaJIT ~45. pushFrame alone is
~200, as a long tail: argument placement ~30, control words ~25,
prologue/epilogue ~30, thread/frame admission ~15, register span ~10,
publish ~15. Storing fewer of the 13 control words (2c-2 alone) removes at
most ~25 of them. The rest exists because a frame is a host node plus a
separate 13-word record plus two value planes, none of which is addressed
from one base pointer.

The interpreter loop has the same cause. With the frame continuation
(316a555b0) the live loop values are ip, word, op, budget, frame, code,
image and two register planes. That exceeds the ARM callee-saved registers,
so GCC 14 spills the grant and GCC 10 spills the planes. LuaJIT keeps
exactly one BASE and one KBASE.

## LuaJIT mechanism (read for this design)

- `lj_frame.h`, 32-bit (non-FR2) layout: the frame is the one slot below
  BASE, `[func | PC/delta/ft]`. The frame type lives in the low bits of
  the PC or delta word: FRAME_LUA (00, PC), FRAME_C, FRAME_CONT,
  FRAME_VARG, FRAME_LUAP, FRAME_CP, FRAME_PCALL, FRAME_PCALLH. A
  continuation frame takes one more slot below (`[cont | PC]`).
- `vm_arm.dasc` ins_call: `str PC, [BASE, FRAME_PC]` is the only frame
  store of a call. ins_callt then loads `LFUNC->pc` and dispatches the
  callee's first word. BC_CALL: `ldrd CARG34, [BASE, RA]!`, a type check,
  and `add BASE, BASE, #8`.
- BC_FUNCF / BC_IFUNCF: hotcall, the stack limit check
  (`cmp RA, L->maxstack`), missing parameters filled with nil
  (`strd CARG34, [BASE, NARGS8:RC]`). The frame size comes from the
  prototype; nothing about it is stored per frame.
- BC_RET: `ldr PC, [BASE, FRAME_PC]`, one test of the type bits
  (`ands CARG1, PC, #FRAME_TYPE`); the regular return reads the caller's
  CALL word at PC-4 (`ldr INS, [PC, #-4]`) for the caller's RA (base
  delta) and RB (wanted results), copies the results down with `ldrd`/
  `strd`, fills missing ones with nil, restores BASE and KBASE from the
  caller's function, and dispatches. Vararg frames relocate BASE by the
  delta (BC_RETV2_Z); every other type goes to vm_return.
- MULTRES is VM-wide (SAVE_MULTRES), not per frame.
- `lj_gc.c` gc_traverse_frames marks each frame's function from the frame
  slot while walking the links, and scans slots up to the frame size.

## Target representation

Slot (step 4): 8 bytes, `{u32 payload; u32 tagWord}`, little-endian, tag in
the low byte of the high word, the same split as LuaJIT's 32-bit TValue
(`{gcr/i, it}`). One plane: `ValueSpan` holds one `Slot*` and a size.
Stack records stay in guest RAM (heap-in-RAM contract); only their layout
changes. `THREAD_STACK_SLOT_BYTES` 5 -> 8.

Frame (2c-2): the slot below base is the link slot:
`lo = closure address`, `hi = link word`.

| link type (low bits) | meaning | link word |
|---|---|---|
| Lua | ordinary Lua-to-Lua call | return PC (guest, 4-aligned) |
| C | entered by the host or a builtin (completion, run root) | delta to the previous frame |
| Cont | implicit result: metamethod, operator, concat, predicate | delta; one more slot below holds the receiver |
| Varg | vararg frame relocated above its varargs | delta to the real frame |
| PCall | protected target | delta; the protected record index |

Derived, never stored (the per-field table in the parent plan, "Step 2c
design"):

- Function: from the closure's prototype.
- CallSite: link PC - 4.
- StackBase: base itself.
- StackCapacity: the prototype's frame size. Grown windows use a thread
  maxstack check, as in IFUNCF.
- ReturnBase/ReturnCount: RA/C of the caller's CALL word at PC - 4.
- Varargs: the Varg delta.
- Protected: the frame type plus the protected record.
- Top: MULTRES, one CPU/thread member.
- Flags: the type bits.

Host frame nodes (`CallFrame` previous/next, `nativeControl`, the bound
frame-control storage, `FrameEntryControl`, `FrameField`) are removed. A
frame is identified by its base; walking is `base -> link -> previous
base`, as LuaJIT's frame_prev. Depth-based contracts become base-based:

- `runUntilDepth`'s target becomes the root frame's C-type link (a return
  through it ends the run, as vm_return);
- the HALT latch compares bases;
- the thread record keeps base and top instead of FrameDepth and
  StackTop.

## Owners that change in the same change

C++ (`machine/cpp/machine/cpu/`):

- `value_slots.h`;
- `call_state.{h,cpp}`;
- `thread.{h,cpp}`, `thread_record.{h,cpp}`;
- `cpu.cpp`, `cpu_calls.inl`, `cpu_dispatch.inl`, `cpu_table.cpp`,
  `cpu_concat.cpp`, `cpu_memory.inl`;
- `gc_heap.cpp`, `lua_heap.cpp`, `upvalue.cpp`;
- JIT runtime: `jit/runtime/{dispatch,return,closure_call,execution}.cpp`,
  `jit/runtime/block.h`, `jit/exit_contract.h`, `jit/trace_recording.cpp`;
- sljit: `jit/sljit/{context,lowering,gate,fixed_call_gate,return_gate}.cpp`
  (plane offsets and frame fields).

TS (`machine/ts/machine/cpu/`):

- `value_slots.ts`, `call_state.ts`;
- `thread.ts`, `thread_record.ts`;
- `cpu.ts`;
- `gc_heap.ts`, `lua_heap.ts`;
- `compiled_block_context.ts`, `compiled_region.ts`.

Consumers to check:

- debugger and IDE frame walks;
- save state (frozen codec: capture at a safe boundary, best effort);
- tests of the old frame record and of depth-based runs, to be rewritten.

## BMSX departures to verify before coding

1. Execution domain per frame: resolved, no bank bits needed. Flags
   carries the bank today, but a frame's domain is its closure's
   (`ClosureRecord` binding flags, read by `resolveClosureActivation`),
   and the link slot holds the closure. A return switches the image only
   when the caller closure's domain differs from the active one, which is
   cold. The only writer that sets a frame's function and domain
   separately is Hot Resume relocation (`writeFrameExecution`, TS and
   C++; Hot Resume is frozen). It also rewrites the closures' prototype
   addresses, so on this layout it reduces to writing the frame's PC (the
   callee's link word, or the thread's saved PC for the top frame).
2. Implicit receivers (operator, concat, predicate, metamethod results)
   need their receiving slot: a Cont frame with one extra slot, as
   LuaJIT's continuation frames.
3. Native (sljit) admitted frames and pending native calls
   (`pendingNative*`, `nativeContinuationCell`) are host translation
   state; they move to the native run state keyed by base, not to the
   guest stack.
4. Coroutines: each thread has its own stack record; resume and yield
   transfer values between stacks. The link types must cover the
   resumer path, which is today the missing caller plus `resumer()`.

## Validation

- Runner ARM counts per call+return (target: under 100, with the gap to
  LuaJIT's ~45 explained instruction by instruction).
- MOV/GETFIELD handler sizes in the production object.
- Mini 30-tick burst A/B and the demo timelines.
- x86 callgrind.
- The C++ CPU test sets (interpreter-only and native blocks), the TS CPU
  tests and the cart conformance runners.

## Progress

### Stage A: one 8-byte slot (C++), checkpoint 2026-12-07

Done in C++: `ValueStorage`/`ValueSpan` hold `Value*` (one plane);
thread stacks, constant pools and global banks use 8-byte slots in guest
RAM; open upvalues hold one RAM reference (`UPVALUE_REF`) and closed
cells their own Value at +16 (record 24 bytes, LuaJIT GCupval `v`/`tv`);
the sljit ABI keeps one guest base (`NativeBlockAbi::slots`, S0;
`slotWord`/`slotTag` offsets), and snapshot maps encode the guest slot
index as `offset / 8`. C++ test sets green: native blocks 96/96,
interpreter-only 111/111.

TS (same checkpoint series): `ValueStorage`/`ValueSlots` hold one
`Uint32Array` with two words per slot (payload, tag word); the image's
constant pool is one `constSlots` view (generated regions read `k[2i]`/
`k[2i+1]`); upvalues, thread stacks, the global bank (20 bytes per entry)
and the GC stack scan use the C++ layout; private value writes record one
slot (`recordPrivateValueWrite`). Checks run: `npm run test:machine`
(192 pass; the one failure, the image-catalog retained-bytes budget in
affine_visuals, fails identically at HEAD before this TS change), the
value-storage C++/TS trace, and the coroutine, table-iteration,
runtime-replay and cartridge-conformance parity scripts (pass).
`test:gc-stress` faults on the TS interpreter at HEAD as well (unchanged
TS); not caused by this stage.

Order from here (decided 2026-12-07): each stage-B substep lands in C++
and TS together, so both runtimes stay on one model per checkpoint.

Runner (Thumb-2, interpreter only, qemu count plugin), HEAD 316a555b0 ->
stage A:

| fixture | HEAD | stage A | change |
|---|---|---|---|
| actor_update_calls | 15,383,038 | 15,463,360 | +0.5% |
| field_loop | 557,359 | 573,720 | +2.9% |
| scalar_loop | 112,691 | 116,768 | +3.6% |

All of it is in `runLoop<false>`: reads fall (field 172.7k -> 154.8k,
scalar 43.6k -> 37.0k), instructions rise ~4%. This is an intermediate
reference, not a verdict: the frame-node, control-word and plane loads
that the one-base slot exists to remove only go away with stage B.

### Stage B1a: the frame's function from its closure (C++ + TS)

`FrameField::Function` is gone (frame control 52 -> 48 bytes): a frame's
function is `ClosureRecord::prototype(closure)` / `Closure.prototypeAddress`,
read by the debugger, image replacement, trace recording and
`codeForFrame` (whose "retargeted frame" branch disappears). Hot Resume's
`writeFrameExecution` already installed a closure for the new prototype in
C++; TS now does the same instead of writing a separate function word.
Checks: C++ ctest 96/96 + 111/111, `test:machine` (only the known catalog
budget failure), `test:hot-resume`, coroutine, table-iteration,
cartridge-conformance and runtime-replay parity.

### Stage B1b: MULTRES per thread (C++ + TS)

`FrameField::Top` is gone as a per-frame extent: `ThreadField::Multres`
(offset 80, thread record 84 bytes) is LuaJIT's MULTRES, and an ordinary
call or return writes nothing for it (`pendingNativeCallerTop` and
`setAdmittedTop` removed; the native run publishes `registerTop` with
`setAdmittedMultres`). The frame word at 32 is `EntryMultres`: the
MULTRES an activation interrupted, saved only by activations that can
start between a MULTRES producer and its consumer and put back when they
are left (`executeSpecialReturn`, `returnFromException`, `unwindToDepth`):

- host-entered and exception frames (LuaJIT C frames, SAVE_MULTRES);
- implicit invocations and protected targets. A closing JMP runs
  `__close` between VARARG/CALL and `RET B=0` (`lua_generic_for_close`,
  `return ...` inside a for with a closing value); Lua 5.5 keeps that
  count in `ci->u2.nres` across `luaF_close` (OP_RETURN). LuaJIT has no
  such straddle, so it needs no save there.

`FRAME_SPECIAL_RETURN` now includes `FRAME_IMPLICIT_RESULT`: the ordinary
RET still tests one flags word, and its separate `isOperator()` test is
gone (operator receivers are implicit placements). The save sits in the
cold implicit/protected entry sites, not in the ordinary caller-relative
`pushFrame`. TS mirrors this (`restoresEntryMultres`). Tests of the old
per-frame top contract were rewritten. Checks: C++ ctest native blocks
96/96, `build-cpp-tests` 113/113, interpreter-only 105/105; `test:machine`
(only the known catalog budget failure), table-iteration (both engines),
coroutine, cartridge-conformance, runtime-replay and hot-resume parity.

### Stage B1c: the call site from the caller's saved Pc (C++ + TS)

`FrameField::CallSite` is gone (frame control 48 -> 44 bytes) together
with the `callSitePc` argument of both `pushFrame` variants, the native
`FrameEntryControl` word and `writeFrameCallSitePc`. A frame's call site
is the word before its caller's saved Pc, or that Pc itself for an
exception frame (`CPU::readFrameCallSitePc`, `CallFrame.callSitePc`, the
`FrameHeader` builtin). Evidence before removing the word: a probe in both
`pushFrame` variants over the interpreter test set found no frame with a
caller whose stored word differed (ordinary and implicit calls: caller Pc
- 4; all 5108 exception entries: caller Pc = EPC); the native tier stores
`lastPc`, which `compiler.cpp` defines as `nextPc - INSTRUCTION_BYTES`.
For an instruction of several words the derived site is its last word (as
the native tier already stored), not its first. A host-entered frame stored
its own entry Pc there; every consumer already skips those frames.

Hot Resume (frozen, consumer kept consistent): relocating a caller's
continuation relocates the derived call site, which is what
`relocatedCallSitePc` computed (continuation - 4), so the separate
call-site observations and that helper are removed.

Found while validating, fixed here:

- `writeFrameExecution` (B1a) installed a new closure even when the frame's
  closure already belonged to the requested function. Image replacement
  rewrites closure records in place, so that lost closure identity
  (`hot_resume_ram` "direct-entry record count"). Both runtimes now keep a
  closure of the requested function and install one only for a retarget.
- `ide/` and the tests are outside `tsc -p machine/ts`: `ide/` still read
  `FrameField.Function` and passed a removed `asClosure` argument; tests
  still used `FrameField.Top` and old `initializeControl` arguments. All
  consumers are updated; `ide`, `hosts/common` and both toolchain projects
  typecheck, and the test tree was typechecked ad hoc.

Checks: C++ ctest interpreter-only 105/105, native blocks 96/96,
`build-cpp-tests` 113/113; `test:machine`; `test:studio`; table-iteration,
coroutine, cartridge-conformance, runtime-replay and hot-resume scripts.
Failing before this branch as well (316a555b0), unchanged: the
affine_visuals catalog budget, three `tests/studio` actor tests
(`actor_live_play`, `actor_render_frames`, `actor_workspace_controls`),
`test:gc-stress`, and `test:frame-evaluation-parity` (the Lua compiler
rejects the fixture: "function or expression too complex").

### Stage B1d: the receiver from the caller's CALL word (C++ + TS)

A frame entered by a CALL stores no receiver. `CPU::callReceiver` /
`CPU.callWord` read A (result base) and C (wanted count) from the word
before the caller's saved Pc, as LuaJIT's BC_RET (`ldr INS, [PC, #-4]`,
vm_arm.dasc). `pushFrame` for an ordinary call takes and writes no
receiver; the native tier's `FrameEntryControl` loses the two words, and
the return gate (`return_gate.cpp`) and `tryReturnNativeFrame` read the
word through `CallFrame::code` (`PreparedCode::words`; the dispatch copy
keeps a word's operands and only replaces its op byte).

`ReturnBase`/`ReturnCount` remain only for activations that no CALL word
entered (`setReceiver`: implicit invocations, exception and host entries).
Those are exactly `FRAME_SPECIAL_RETURN`, which now includes
`FRAME_EXCEPTION`. They become the Cont slot in B2.

Evidence before the change: a probe over the C++ sets and the parity
scripts compared every non-implicit frame's stored receiver with the
caller's word: 25,796 equal (510 published by native code), none
unprepared; the only differences were the empty placements of protected
targets, which return through their protected record.

BMSX departure from LuaJIT, and its consequence: guest RAM code is
writable and a prepared word can be withdrawn (a RAM write, an observation
point, code prepared again). A CALL word that is not prepared is verified
as a fetch would (`refreshCallWord`; the native paths decline to the
semantic return). The word in force at the return selects the receiver,
so rewriting the caller's CALL word, or moving a suspended caller's Pc
(`writeFrameExecution`), changes where an in-flight call delivers. This
is deterministic and identical in the interpreters, the TS compiled
blocks and the native tier. Hot Resume maps continuations, so the word
before a relocated continuation is the same CALL.

Tests: new `rewrittenCallWord` (C++ `cpu_decoded_operand_test`, scalar
and native; it fails when the re-verification is disabled) and "RET
delivers through the caller's current, verified CALL word" (TS, both
backends). `cpu_compiled_calls` "CALL keeps its bound record ..." keeps
its subjects (bound callee code, refetch of rewritten words) and now
states the receiver rule for its retargeted caller. The C++ parity helper
compares stored receivers only for frames that have one.

Checks: C++ ctest interpreter-only 105/105, native blocks 96/96,
`build-cpp-tests` 113/113; `tsc` for `machine/ts` and `ide`;
`test:machine`; `test:studio`; table-iteration, coroutine,
cartridge-conformance, runtime-replay and hot-resume scripts. Only the
failures listed under B1c as predating the branch remain.

### Stage B1e: the vararg count from the window distance (C++ + TS)

`FrameField::VarargCount` is gone (frame control 44 -> 40 bytes). A
variadic activation's window starts after all supplied arguments and its
extras lie between `VarargBase` and the window (`ArgumentPlacement`), so
the count is `max(StackBase - VarargBase, 0)` (`CallFrame::varargCount`),
which the native pending path already computed. This is the quantity
LuaJIT keeps as the FRAME_VARG delta. Checks: the same sets as B1d, same
result.

State of the frame record after B1 (40 bytes): Protected, Flags, Pc,
VarargBase, ReturnBase/ReturnCount (special frames only), EntryMultres
(special frames only), Closure, StackBase, StackCapacity. What is left
needs the base-pointer model: Pc moves to the callee's link word,
VarargBase becomes the Varg delta, StackBase is the base itself,
StackCapacity the prototype's frame size plus a thread maxstack check,
Flags the link type bits. That is B2 and B3.

## Stage B2 design: the link slot (written 2026-12-07, before coding)

LuaJIT read for this: `lj_frame.h` (one-slot layout `[func | PC/delta/ft]`,
`frame_prevl` = `f - (1 + bc_a(frame_pc(f)[-1]))`: the previous Lua frame
is found through the caller's CALL word, no base is stored);
`vm_arm.dasc` BC_IFUNCV (a vararg function gets a second frame slot above
its arguments, `[func | delta + FRAME_VARG]`, the fixed parameters are
copied up and the old ones cleared) and BC_VARG (`vbase` from that
delta); `lj_gc.c` gc_traverse_thread (the stack is marked linearly as
TValues up to `top`) and gc_traverse_frames (in the one-slot layout the
hidden function is marked from the frame walk, because the PC half is
never a valid tag; the FR2 layout needs no such marking).

### Slot contents

The slot below a frame's base holds `payload = closure address`,
`header = (link << 8) | ValueTag::Closure`.

- It stays a valid closure Value for every reader of the tag byte. The
  GC's linear stack scan (`gc_heap.cpp`, ThreadTraceStage::Values) marks
  the frame's function with no frame knowledge, and a stale link in a dead
  slot is an ordinary dead closure reference. Departure from LuaJIT's
  one-slot layout (where the PC half is a non-tag), required by the BMSX
  Value representation: the tag is the low byte of the header word, and a
  4-aligned PC's low byte would alias a tag.
- `link` is 24 bits: 3 type bits and 21 bits of payload. A thread has at
  most 2^19 slots (`MAX_THREAD_VALUE_SLOTS`), so a delta fits.
- A Lua link's payload is the caller's resume position as a word index
  inside the caller's function, not a guest address. Departure, required
  by the address map: code lives up to the cart ROM window (RAM at
  0x08000000), which does not fit beside a tag byte. The interpreter needs
  the caller's `PreparedCode` to continue anyway, and then resumes at
  `words + index` without subtracting `firstPc`. A function is limited to
  2^21 words; the verifier owns that limit.

### Placement (who has a slot below its base)

- Ordinary CALL, fixed function: base = caller base + A + 1, as today.
  The slot is the callee register A. Both compilers call through a
  temporary at or above the live locals (`toolchain/ts/lua/compiler.ts`
  "live locals and earlier expression values stay below A";
  `machine/bios/compiler/compiler.lua` emit_call_expression `use_target`),
  so the slot is dead to compiled code, as in LuaJIT.
- Variadic function: one more slot above the supplied arguments, as
  BC_IFUNCV: window base = argument base + supplied + 1, the slot holds
  the closure and a Varg link whose delta replaces `VarargBase`.
- Entries without a callee slot (host and exception entries, implicit
  invocations from scratch arguments, a coroutine's first frame): one slot
  is reserved at the old stack top (a coroutine: slot 0, as LuaJIT's
  dummy frame slot).
- `__call` on a table: today the arguments are reused one slot lower
  ("adjacent"), which leaves no slot for the handler. LuaJIT's
  lj_meta_call shifts the arguments up by one and puts the handler in the
  function slot; BMSX does the same.

### What moves in B2, what stays for B3

B2 moves `Closure` and `Pc` out of the frame record:

- a frame's closure is its slot's payload;
- frame N's resume position is frame N+1's Lua link; the running frame's
  position is one thread word (written where `FrameField::Pc` is
  published today);
- `callReceiver` reads the returning frame's own link, then the CALL word
  before it (`ldr PC, [BASE, FRAME_PC]`; `ldr INS, [PC, #-4]`).

The record keeps Protected, Flags, VarargBase (until the Varg delta is
read from the link), the special frames' receiver and EntryMultres,
StackBase and StackCapacity. B3 turns those into link types, the Cont
slot and the thread maxstack check, and removes the host nodes.

### Guest-visible rule for the callee slot

After a call that places no result, the callee register must hold the
same bits in every backend. Native code that inlines a call never writes
a link, so its slot still holds the plain closure. Therefore a return
that places no result restores the slot's header to `ValueTag::Closure`
(one store, only on that path); with one or more results the slot is
overwritten anyway. This keeps today's behaviour (register A still holds
the callee after `f()`), and it is the BMSX requirement that justifies
the extra store over LuaJIT: guest code is writable, and published
register values are compared exactly across backends.

### Native tier

- Publishing pending frames writes their links; an exit's snapshot
  restore must not write a caller's register A over a published link
  (LuaJIT marks such slots SNAP_FRAME in `lj_snap.c`). The order of
  recovery and `publishActivation` is the thing to verify first.
- The return gate reads the link of the leaving frame instead of the
  caller's `Pc` word.

### Order

1. C++ placement shift (vararg, detached, coroutine, `__call`) with the
   slot written but not yet read; tests of slot positions rewritten.
2. Readers of `Closure`, then of `Pc`, move to the slot; the fields go.
3. TS in the same checkpoint as each C++ substep.

## Progress: stage B2 step 1, placement (2026-12-07, C++ + TS)

Every activation now has a frame slot below its window, holding the plain
closure Value (no link yet, nothing reads it):

- variadic window = argument base + supplied + 1 (`ArgumentPlacement`,
  TS `pushFrame`); extras count = `stackBase - 1 - VarargBase`
  (`frameVarargCount`), also in the native VARARG helper and its entry;
- detached, exception and cross-thread entries reserve the slot at the old
  top, so a thread's first frame has base 1;
- `__call` on a table with a closure handler moves `[f, args]` up by one
  inside the caller's window (grown first, so the collector's
  running-frame extent covers them) and the handler takes the callee
  register. A builtin handler still borrows `[f, args]` unmoved.

Tests rewritten for the new positions: C++ `cpu_shared_stack_test.cpp`,
`cpu_execution_parity.h`; TS `cpu_compiled_calls`, `cpu_frame_chain`,
`cpu_shared_stack`, `value32`, `cpu_boundaries`.

Checks run: the three C++ sets (105/96/113 pass); `test:machine` (only the
known affine_visuals budget failure), `test:studio` (the three known actor
failures), `test:table-iteration`, `test:coroutines`,
`test:cartridge-conformance`, `test:runtime-replay`, `test:hot-resume`;
`tsc -p machine/ts` and `-p ide`.

### Why the slot stays a valid Value (rationale corrected)

The reason is not the tag layout as such and not parity tests. A BLua32
instruction may read any register of its window, and cart code is not
produced by a trusted compiler: reading register A after a CALL is a legal
instruction. LuaJIT's one-slot frame holds a non-value there and is safe
only because its own compiler never reads it (LuaJIT bytecode is not
verified). In BMSX such a read must yield a real Value, or a PC's low byte
could pose as a table or string tag over a closure address and break heap
privacy. The zero-result header restore follows from the same point:
`valuesEqual` and table keys compare whole slots, so the function read
back from register A must equal the function that was called.

## Progress: stage B2 step 2a, the function leaves the record (2026-12-07, C++ + TS)

`FrameField::Closure` is gone (`FRAME_CONTROL_BYTES` 36). A frame's
function is the payload of the slot below its window
(`CallFrame::closureAddress`, `ThreadStorageLayout::frameClosure`, TS
`readThreadFrameClosure`). The collector has no frame stage any more: the
linear Values scan marks the slot. The native return gate loads the
caller's closure from `registers.slots - 8`; publishing a pending native
frame writes the slot, because an inlined call never stored its callee.

### Frame slots are protected from guest stores (new machine rule)

The frame slot is a caller register, and an open capture refers to a
register by address. A cart could capture the callee register, call
through it, and let the callee store to its own frame slot through the
capture. With the function (and in B3 the return position) in that slot
this forges a function reference. LuaJIT has no defence; its compiler
never emits such code.

Rule: **a CALL faults (invalid argument) when its frame slot is an open
capture** (`Thread::capturesFrameSlot`, checked in `CPU::pushFrame` for
calls on the caller's stack; a variadic window's upper slot included).
A capture on any other register at or above the callee keeps its old
meaning (it aliases the callee's register). Both compilers call through a
temporary above the live locals, so compiled carts do not hit it; the
cartridge, replay, coroutine and Hot Resume suites run clean.

- Cost now: `openSlotTop` on every call (1 load when the thread has no
  open capture, 3 when it has); the slot comparison only when a capture
  lies at or above the arguments.
- Native tier: the runtime call helpers use the same exact test. The
  emitted fixed-call gate and inlined call entries leave for the semantic
  call when the thread has *any* open capture. That is correct but
  coarse, and it is the first thing to tighten in the performance pass:
  a cached per-thread "highest open slot" word (1 load + compare), and a
  compile-time proof for call sites whose function captures no register
  at or above the callee.
- `SetFrameRegister` refuses a slot that is a later activation's frame
  slot. In B3 this must also cover a variadic frame's lower slot.
- Not covered, cold host paths: `writeFrameExecution` growing a suspended
  frame's window over a later frame's slot.

Tests added: TS `cpu_frame_chain` "CALL refuses a callee register that is
an open capture" (both backends, with a capture one register higher as
the control), C++ `cpu_shared_stack_test` `capturedCalleeRegister`.
Test rewritten: TS `cpu_gc_incremental` shrink test (child window placed
above its frame slot).

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (the three actor tests), `test:table-iteration`,
`test:coroutines`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; `tsc -p machine/ts`, `-p ide`. The cartridge and
replay suites caught a dropped state load in the inline guard that the
C++ unit sets did not exercise: they are required for native-tier edits.

## Progress: stage B2 step 2b-i, the link is written (2026-12-07, C++ + TS)

A live frame slot now carries its link: header = `(resume index << 11) |
(type << 8) | Closure`, type 0 for every frame until B3. The index is the
running frame's published `Pc` inside its function at the moment the next
activation is entered (`CPU::callerResumeIndex`, TS `pushFrame`); 0 for a
thread's first frame. A variadic frame's link is on the slot below its
window; the callee register below its arguments holds the plain closure.

- Leaving a frame turns its slot back into the plain closure
  (`Thread::leaveFrame`: only when link bits are still there, so a result
  already placed on the slot is kept). The native return helper and the
  emitted return gate store the plain header before they copy results;
  every decline to the semantic return lies before that store.
- Publishing pending native frames writes each frame's link from its
  parent's resume position (`NativeCpuRunState::publishActivation`).
- Host readers of a suspended frame's registers return the function
  without the link (`readFrameRegister`, `GetFrameRegister`, TS
  `readThreadRegister`); the TS collector masks the tag word, because a
  TS `Value` number cannot carry header bits above the tag.
- The record's `Pc` is still the reader's source. A temporary probe at
  every interpreter and native-helper return and unwind compared the link
  with the caller's record `Pc`: no deviation and no index out of range
  in the three C++ sets (the probe fired 1816 times in one test binary
  when its comparison was inverted). Not probed: the emitted return gate,
  and writes to a suspended frame's `Pc` after its child was entered
  (`writeFrameExecution` on a lower frame, image replacement); 2b-ii
  must route those through the link.

Tests added: TS `cpu_frame_chain` and C++ `cpu_shared_stack_test`
`frameSlotLink` (link value, host read during the call, plain function
after a zero-result return). Tests changed: the rewritten-CALL-word tests
read the function from its source register, not from the live slot.

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (the three actor tests), `test:table-iteration`,
`test:coroutines`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; `tsc -p machine/ts`, `-p ide`.

Next (2b-ii): a thread word for the running frame's position; readers of
a suspended frame's position use the child's link; `FrameField::Pc` goes.

## Progress: stage B2 step 2b-ii, the position leaves the record (2026-12-07, C++ + TS)

`FrameField::Pc` is gone. The frame record is `Protected, Flags,
VarargBase, ReturnBase, ReturnCount, EntryMultres, StackBase,
StackCapacity` (32 bytes); the thread record has one new word,
`ThreadField::Pc` (88 bytes).

- The running frame's position is its thread's `Pc` word
  (`Thread::pc/setPc`, `CallFrame::pc/setPc` for the running frame only).
  Each thread has its own word, so a coroutine switch needs no copy.
- A suspended frame resumes at the link of the activation above it: code
  address of its function + index × 4 (`CPU::framePc`,
  `CPU::readThreadFramePc` for a thread without frame nodes; LuaJIT
  `lj_frame.h` `frame_pc` reads a caller's PC from the callee's frame
  slot). The code address comes from the closure: its latched entry or
  the published ROM record of its domain (`CPU::closureCodeAddress`).
- Entering a frame reads the caller's index from the thread word, writes
  the link, then sets the word to the callee's first instruction.
- A return publishes the caller's position before it places anything
  (`CPU::publishCallerPc`). Read in `third_party/luajit/src/vm_arm.dasc`
  `BC_RET`: `ldr PC, [BASE, FRAME_PC]` is the first instruction,
  `ldr INS, [PC, #-4]` and the copy loop follow. Two things need this
  order here as well: an ordinary CALL's first result lands on the frame
  slot itself, and a predicate result (a comparison answered by a
  method) skips an instruction of the caller while the handler is still
  the running frame. The first version read the link at the top but
  wrote the word at leave; the skip was then lost. TS
  `cpu_compiled_compare` caught it; no C++ unit test did, so
  `cpu_table_metamethod_test` `comparisonMethodSelectsTheCallersArm` now
  owns it there (verified to fail with the late write).
- Rewriting a suspended frame's position rewrites the link above it
  (`CPU::setFramePc`, used by `writeFrameExecution`; an index outside
  the 21 link bits is a runtime error). Image replacement admits a
  retained frame by the same derived position.
- Diagnostics (`FrameHeader`) get positions through a reader the CPU
  passes in (`ThreadRecord::FramePositions`, TS a bound function),
  because the code address is the CPU's knowledge.
- Native tier: the return helper takes the caller's position and CALL
  word from the leaving frame's link; the emitted return gate reads the
  header word at `[slots − 8]`, shifts it to a byte offset and compares
  `firstPc + offset` with the caller's compiled continuation (it used to
  load the caller's record pointer and its `Pc`). A native exit writes
  the running frame's position to the thread word, also when it
  publishes inlined frames. That last store was missing at first:
  only `test:runtime-replay` (C++ rewind runners, native builds) showed
  it, the three unit sets did not.

Tests changed to the new contract: host reads of a suspended frame's
position go through `readFramePc(index)` instead of `frame.pc`; the
record-word probes in TS `cpu_boundaries` watch `ThreadField.Pc`; the
C++ execution-parity support compares the thread word and each frame's
link instead of record words.

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (the three actor tests), `test:table-iteration`,
`test:coroutines`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; `tsc -p machine/ts`, `-p ide`, and an ad hoc
typecheck of `tests/machine`, `tests/studio`, `tests/helpers`.

Next: B3, remove the frame record and the host `CallFrame` nodes.

## Stage B3 design: what replaces the record (written 2026-12-07, before coding)

Left in the record after B2: Protected, Flags, VarargBase, ReturnBase,
ReturnCount, EntryMultres, StackBase, StackCapacity; plus the host
`CallFrame` nodes.

### Read for this design

- `lj_frame.h`: `frame_prevl(f) = f - (1 + bc_a(frame_pc(f)[-1]))`. The
  previous frame of a Lua frame is found through the *absolute* PC in the
  link: the CALL word is read without knowing the caller. Other types use
  `frame_prevd` (a stored delta).
- `vm_arm.dasc` `BC_IFUNCV`: the slot above the arguments gets a copy of
  the function and `delta + FRAME_VARG`; the slot below keeps the real
  link. `BC_RETV2_Z`: type Varg, then `sub BASE, BASE, CARG2`, reload PC
  from the lower slot, continue as an ordinary return.
- `lj_meta.c` `mmcall`: a metamethod frame is built above the caller's
  top (`curr_topL`), with a continuation slot `[cont|PC]` below its frame
  slot; its link is a delta. The continuation re-decodes the caller's
  instruction for the receiver (`lj_cont_ra`, `lj_cont_cond*`).

### Finding: an index link cannot find its caller

BMSX's link is a word index inside the caller's function, because the
slot stays a valid closure Value (24 spare header bits, section "Why the
slot stays a valid Value"). Reading the caller's CALL word then needs
the caller's closure, which lies at the caller's base − 1, which is the
thing being looked for. Today the host node chain and `StackBase` break
that circle. Without them the link must carry the distance itself.

Options compared:

1. Split the header: callee register A (8 bits, `instructionA`) next to
   the resume index. With two type bits that leaves 14 index bits. A CALL
   whose resume index does not fit (past 16 384 instructions of one
   function) takes the detached path below. No compiler change; the hot
   call stays one header store and the hot return one header load.
2. Two-slot frames as LuaJIT's LJ_FR2 (`[func][PC]`): full PC, but the
   call layout changes (arguments at A+2) in both compilers, the JIT and
   every bytecode fixture, and each call writes two slots.
3. A one-word-per-frame base stack: keeps the second memory stream this
   redesign removes.

Chosen: 1. BMSX requirement behind the departure from LuaJIT's absolute
PC: guest code is untrusted, so the slot is a valid Value. Guest-visible
consequence: after a far call the caller's registers above the results
hold the old arguments instead of the callee's leftovers. That is already
true for every detached call, the choice is a static property of the
call site, and both engines make it identically. To confirm with the
user; step 1 below does not depend on it.

### Link header (tag word of the frame slot)

| bits | field |
|---|---|
| 0–7 | `ValueTag::Closure` |
| 8–9 | type: Lua, Protected, Varg, Detached |
| 10–17 | Lua/Protected: callee register A in the caller's window |
| 18–31 | Lua/Protected: resume index in the caller's function |
| 10–31 | Varg: distance in slots down to the frame's real slot |

- Lua: entered in place by a CALL word; receiver and previous base from
  that word (previous base = slot − A).
- Protected: the same, and the target of a protected call. Probed
  2026-12-07 (temporary stderr probe at the protected return, removed):
  its continuation is *not* always the innermost protected record. In
  `test:table-iteration` a protected frame returned with stored index 1
  while records 2 and 3 (close bookkeeping, kinds CloseUnwind and above)
  lay above it; the C++ unit sets never return through a protected
  closure frame at all, only the guest-program suites do. So the record
  names its frame instead: a protected record gains the target frame's
  base and the MULTRES the call interrupts, and a Protected frame finds
  its record by searching down from the top of the protected stack for
  its own base (cold path, usually zero or one step).
- Varg: the slot directly below a variadic window, as `BC_IFUNCV`. The
  real link (any type) is on the slot below the arguments. `VarargBase`
  becomes real slot + 1 + numParams.
- Detached: the frame was built above the caller's extent (host entry,
  exception, implicit invocation, detached arguments, a thread's first
  frame, a far call). Three control slots below the frame slot, integer
  tagged so the collector's linear scan skips them:
  kind + receiver base word; entry MULTRES + receiver count word;
  distance to the previous base + absolute resume position. No guest
  instruction can address them: they lie below the callee's base and at
  or above the caller's capacity, and a capture cannot be open there.
  An implicit invocation whose arguments are in the caller's frame is
  made detached too, as `mmcall` always is.

A frame's execution domain is its closure's (departure 1 above); the
bank bits go.

### Steps (each C++ + TS + native tier)

1. Vararg layout as `BC_IFUNCV`: real link below the arguments, Varg
   distance below the window; `VarargBase` leaves the record; the
   open-capture guard and `SetFrameRegister` cover both slots.
2. The header split, the Detached type with its control slots, far
   calls; Flags, ReturnBase, ReturnCount, EntryMultres and Protected
   leave the record.
3. `StackBase`/`StackCapacity`: the running base is a thread word, the
   previous base comes from the link, the extent from the prototype and
   the thread's top; depth-based contracts become base-based. The record
   is gone.
4. The host `CallFrame` nodes go; the native tier keeps its translation
   state in the run state keyed by base.

## Progress: stage B3 step 1, the vararg layout (2026-12-07, C++ + TS)

A variadic activation is laid out as LuaJIT's `BC_IFUNCV`. The slot below
the arguments (the callee register of a CALL, or the reserved slot of a
detached entry) carries the link, like every other frame. The slot
directly below the relocated window is a copy of the function with type
Varg (`FRAME_TYPE_VARG`, the first use of the type bits) and the distance
down to that real slot (supplied arguments + 1). `FrameField::VarargBase`
is gone (record: 28 bytes).

- The extras are found as `BC_VARG` does: base − distance + numParams,
  count = distance − 1 − numParams, with numParams from the frame's
  prepared code (`CPU::executeVararg`, `placeNativeVarargs`, TS
  `CallFrame.varargBase/varargCount`).
- Readers of a frame's link walk down by the distance first
  (`CallFrame::callerResumeIndex`, `ThreadStorageLayout::
  frameResumeIndex`, `setFramePc`); leaving a variadic frame restores
  both slots to the plain function.
- `SetFrameRegister` refuses both slots of a later variadic frame.
- Native tier: a pending frame keeps its distance
  (`pendingNativeVarargDistance`, 0 for a fixed call) and publishing it
  writes both slots; the return helper restores both; the emitted return
  gate takes only an ordinary link and sends any other type to the
  semantic return (LuaJIT `BC_RET`: `ands CARG1, PC, #FRAME_TYPE; bne`).
  This is the test that step 2 extends to every special frame, replacing
  the `FRAME_SPECIAL_RETURN` flags test.

Tests added: TS `cpu_frame_chain` "a variadic frame links below its
arguments…", C++ `cpu_shared_stack_test` `variadicFrameSlots` (both
slots during the call, the plain function on both after it, scalar and
native). The C++ execution-parity support compares each variadic frame's
distance and its supplied-argument slots.

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (the three actor tests), `test:table-iteration`,
`test:coroutines`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; `tsc -p machine/ts`, `-p ide`, tests typecheck.

Next: step 2 (header split, Detached type with control slots), after the
user confirms the header split.

## Progress: stage B3 step 2a, the domain comes from the closure (2026-12-07, C++ + TS)

The bank bits are gone from `FrameField::Flags` (`FRAME_BANK_*`,
`frameBankWord`, `frameExecutionBank`, `savedExecutionBank`). A frame
executes in its closure's domain (`ClosureRecord::domain`,
`CallFrame::executionDomain`, TS `Closure.domain`).

- `resumeFrameBank` is one pointer compare: an image is latched together
  with its domain, so `frame.executionImage != m_activeExecutionImage`
  decides and the second compare against the flags word is gone from
  every return.
- `writeFrameExecution` keeps a frame's closure only when both the
  function address and the domain match: cartridge slots share one
  address window, and the frame's bank used to be written separately.
- Native tier: `NativeCpuRunState::frameBank` is gone. The return helper
  and the emitted return gate admit a caller by its image pointer
  against the leaving frame's (the gate had that compare already on its
  physical path; it now serves both paths).
- Image replacement, frame rebinding after a restore and the diagnostics
  read the domain from the frame's closure.

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (the three actor tests), `test:table-iteration`,
`test:coroutines`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; `tsc -p machine/ts`, `-p ide`, tests typecheck.

## Decision: the link is the split header, the compiler owns its limit (2026-12-07)

Chosen: option 1 of the stage B3 design, with one change. A function is
at most `MAX_FUNCTION_INSTRUCTIONS` (16 384) instructions, so a resume
index always fits and there is no far-call form at run time. The
Detached type remains only for frames that no CALL word entered.

The reason given earlier for a valid Value in the slot ("cart code is
untrusted") was not the constraint. `verifyInstructionWord` already
bounds every register operand to its frame, for ROM and RAM code. The
constraints are width (a guest code address needs about 30 bits, a
tagged slot leaves 24) and that the collector and the TS readers
classify a stack slot by its tag byte.

## Progress: stage B3 step 2b, link layout and function length limit (2026-12-07, C++ + TS)

- Link layout: tag 8 | type 2 | call register 8 | resume index 14
  (`FRAME_LINK_SLOT_SHIFT`, `FRAME_LINK_INDEX_SHIFT`, `frameLinkSlot`,
  TS `frameLinkWord`). The call register is the A operand of the
  caller's CALL word, 0 for a frame no CALL word entered. Nothing reads
  it yet: step 3 derives the caller's base from it when `StackBase`
  leaves the record.
- A Varg slot keeps its distance in every bit above the type: a call can
  supply more arguments than a window holds.
- `setFramePc` and `setClosure` keep the other link fields
  (`frameSlotWithClosure`).
- Limit: `bytecode_encoder.ts` raises `function too long`;
  `blua32ControlFlowError` refuses a longer ROM function at load;
  `verifyInstructionWord` faults a RAM-code word beyond it. The run-time
  throw in `setFramePc` is gone.
- Measured: the largest function in the BIOS, Pietious and 2025 is 1 403
  instructions.

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (actor_live_play, actor_render_frames), `test:table-iteration`,
`test:coroutines`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; `tsc -p machine/ts`, `-p ide`, tests typecheck.

## Progress: stage B3 step 2c, detached and protected frames; the record keeps two words (2026-12-07, C++ + TS)

`FrameField` is `StackBase` and `StackCapacity` (`FRAME_CONTROL_BYTES`
8). `Flags`, `ReturnBase`, `ReturnCount`, `EntryMultres` and `Protected`
are gone.

LuaJIT read for this: `lj_frame.h` (frame types, the continuation frame
`[cont|PC] [func|delta]`, `frame_contpc`), `lj_meta.c` `mmcall` (how the
extra slot is laid at the caller's top) and `vm_arm.dasc`
`->cont_dispatch`, `->cont_ra`, `->cont_condt`, `->vm_return` (the
continuation reads its destination from the caller's instruction; BC_RET
leaves the inline path on `PC & FRAME_TYPE`).

- **Detached** (`FRAME_TYPE_DETACHED`): every frame no CALL word entered
  (a thread's first frame, host and exception entries, implicit
  invocations). It reserves three Integer slots below its frame slot at
  the old top: receiver base, receiver word, entry MULTRES. Its kind
  (`FRAME_COMPLETION`, `FRAME_EXCEPTION`, `FRAME_NMI`,
  `FRAME_IMPLICIT_RESULT`, `FRAME_PROTECTED`) is in the link's register
  field. Departure from LuaJIT's single `[cont|PC]` slot: a BMSX
  receiver is a placement (base and word), not a code address, and a
  slot holds one 32-bit payload.
- **Protected** (`FRAME_TYPE_PROTECTED`): a pcall target on a callee
  register. The dead register below its frame slot keeps the protected
  record index as an Integer. A detached protected target keeps it in
  its receiver-base slot.
- The hot return reads the link once and leaves on its type bits. The
  "is there a caller" test is gone from `executeReturn` and from the
  native return helper, and the emitted return gate lost its load and
  test of the flags word.

Departures from the stage B3 design text above, with reasons:

- The protected record did not gain a target base or an entry MULTRES,
  and there is no search. A record can outlive the frame it was entered
  for (close records during an unwind), so a search by base could match
  a stale record; the index in a slot is exact and one load.
- A protected target on a callee register saves no MULTRES. A CALL is
  never between an open producer and its consumer; only detached
  activations can be (closing JMP, exception entry).
- No "distance to previous base" or absolute resume PC slot: the limit
  on function length made the resume index always fit. Step 3 decides
  how a detached frame finds its caller's base.

Visible to raw bytecode only: after `CALL A` of pcall with no results,
register A (or the register below the target) holds an Integer.

Fixed on the way: `setFramePc` rebuilt a link from the register and
index only and dropped the type and kind (Hot Resume relocation lost an
exception frame's kind). It now keeps every bit below the index
(`frameSlotWithResume`).

Open for the performance pass: the emitted return gate still tests the
caller node for null before the link type; the type test alone decides.

Checks run: C++ sets 105/96/113; `test:machine` (only affine_visuals),
`test:studio` (actor_live_play, actor_render_frames,
actor_workspace_controls), `test:table-iteration`, `test:coroutines`,
`test:cartridge-conformance`, `test:runtime-replay`, `test:hot-resume`;
`tsc -p machine/ts`, `-p ide`, tests typecheck.

## Stage B3 step 3 design: no stored base or extent (2026-12-07; 3a implemented below)

LuaJIT read: `lj_gc.c` `gc_traverse_thread` and `gc_traverse_frames`,
`lj_obj.h` `curr_topL`, `vm_arm.dasc` `BC_IFUNCF`, `BC_RET`,
`->vm_growstack_l`.

What they prove:

- No frame stores its base or its extent. BASE is a VM register; the
  caller's base is the callee's minus `1 + A` of the CALL word
  (`BC_RET`: `decode_RA8 RA, INS; sub CARG4, CARG3, RA`).
- A Lua frame's extent is its prototype's `framesize`. Function entry
  checks `BASE + framesize` against `L->maxstack` once (`BC_IFUNCF`);
  a return checks nothing.
- The collector marks every slot from the stack start to `th->top` and
  clears the rest in the atomic pass (`gc_traverse_thread`). The frame
  walk only computes the largest `frame + framesize`, so that a shrink
  never cuts below what a suspended frame needs when it resumes.

What BMSX has today:

- `FrameField::StackCapacity` can exceed the function's capacity: a
  frame's window is grown for open results and VARARG
  (`ensureRegisterCapacity`, `growRegisterWindow`), and that grown value
  is restored as the thread's top when a callee leaves.
- The collector already scans linearly to the running frame's
  `base + capacity`, which is `ThreadField::StackTop`, and clears above.

Design:

1. Extent. A suspended frame's extent is its function's capacity, as
   `framesize`. Only the running frame can be larger, and its extent is
   `StackTop − base`. On an ordinary return the top becomes
   `caller base + caller capacity`, raised to the end of the placed
   results. On leaving a detached frame the top becomes the old top,
   which is the slot below its control slots: such a frame can interrupt
   an open producer before its consumer.
   Why this is safe: registers above a CALL's A are temporaries of that
   call; a slot above the scanned top is nil or a value that the atomic
   pass has cleared, never a swept reference.
2. Base. `ThreadField::Base` holds the running frame's base. A frame
   entered by a CALL finds its caller at `slot − A`; a detached frame
   needs one more Integer slot with its caller's base, because its
   caller's top may have been grown.
3. With both gone the frame record, `ThreadField::FrameBlock` and
   `FrameCapacity`, and their growth, shrink, binding and history
   ranges disappear.
4. Readers of a thread that is not bound to frame nodes (diagnostics
   builtins, IDE, collector shrink) walk down from `ThreadField::Base`
   with a cursor. An index-by-depth read becomes a walk; loops over all
   frames must use the cursor, not an index per iteration.

Open points to settle while implementing:

- The stack shrink needs each suspended frame's capacity, which lives
  in its function record. Either the shrink reads it through the
  closure, or a return checks the stack bound. LuaJIT does the former.
- The emitted return gate takes the caller's base from the link's
  register field and its capacity from the caller's prepared code; it
  loads both from the record today.
- `ThreadField::FrameDepth` stays a counter in this step. Depth-based
  contracts (`ProtectedField::Caller`, `runUntilDepth`) are step 4's.

Order: 3a removes `StackCapacity` (point 1), 3b removes `StackBase` and
the record (points 2 to 4).

## Progress: stage B3 step 3a, no stored extent; the record keeps one word (2026-12-07, C++ + TS)

`FrameField` is `{ StackBase }` and `FRAME_CONTROL_BYTES` is 4.

How the extent is found now:

- Running frame: `ThreadField::StackTop − base`. The frame node's
  register view (`CallFrame::registers`) holds the same size.
- A frame resumed by a return: `publishCaller` (C++ and TS; the hot
  `executeReturn` path has it inline) sets the caller's view before any
  result is placed.
  - The leaving frame was entered by a CALL word (Lua or shared
    Protected): the caller gets its function's capacity
    (`PreparedCode::capacity`), as LuaJIT's `curr_topL`. Results beyond
    that grow it as before (`ensureRegisterCapacity`).
  - The leaving frame is detached: the caller gets the larger of its
    function's capacity and the extent below the detached control slots.
    The second covers an interruption between an open producer and its
    consumer; the first covers a function retargeted meanwhile
    (`writeFrameExecution`).
- A suspended frame that is only read (diagnostic builtins, IDE,
  parity harness, open-capture windows): it ends below the activation
  above it, and below that activation's control slots when it is
  detached (`ThreadStorageLayout::frameEnd`, `CallFrame::registerCount`).
  A suspended frame's node view is not trusted anywhere.
- Restore (`Thread::bindFrameViews`) derives every view from the stack.

Other owners:

- Collector: the Values stage scans to `StackTop` (it was the top
  frame's `base + capacity`, the same number).
- Stack shrink keeps `max(StackTop, suspended base + function capacity)`,
  as `lj_state_shrinkstack` with `gc_traverse_frames`. The capacity comes
  from `CPU::closureRegisterCapacity` (latched entry or ROM directory, no
  code preparation), passed as `FrameCapacities`.
- Native tier: `tryReturnNativeFrame` and the emitted return gate bound
  the results by the caller's `PreparedCode::capacity`, store it as the
  caller's view size and publish `StackTop` from it. The record loads of
  the capacity are gone from the gate (one code load replaces one record
  load). A return to a pending (unpublished) caller keeps that caller's
  view: no frame state was published for it.
- `unwindToDepth` publishes position and registers only for the
  surviving frame.

Departures from LuaJIT and their BMSX requirement:

- The running frame's extent can exceed its function's capacity (open
  results, VARARG). LuaJIT keeps such values above `framesize` only
  until their consumer, with no collection in between. BMSX can suspend
  and collect at every instruction boundary, so the values must lie
  below the scanned top.
- The detached rule above has no LuaJIT counterpart for the same reason.

Known difference between backends (private state only): after a call
that the native tier inlined or kept pending, a caller grown by open
results keeps its grown extent; the interpreter resets it at the
return. `StackTop` can differ by that amount. Dead MULTRES values
already differ the same way.

Tests: TS `cpu_frame_chain` and C++ `cpu_shared_stack` gained "a
suspended caller keeps room for its function's registers" (shrink with
caller capacity 8 and 200, then the return). The synthetic grown-caller
part of the TS shrink test and the assertions on the removed word were
removed or changed to read the view or the derived extent.

Checks run: C++ ctest interpreter 105/105, native blocks 96/96, full
113/113; `test:machine` (only the known `affine_visuals` catalog
failure); `test:studio` (only the three known actor failures);
`test:table-iteration`, `test:coroutines`, `test:cartridge-conformance`,
`test:runtime-replay`, `test:hot-resume`; `tsc` for machine, ide, tests.

Next: step 3b (`ThreadField::Base`, caller base from the link's register
field, one more detached control slot, no frame record).

## Progress: stage B3 step 3b, no stored base; the frame record is gone (2026-12-07, C++ + TS)

The last word of the per-frame record (`FrameField::StackBase`) is
removed, and with it the record, `ThreadField::FrameBlock`,
`ThreadField::FrameCapacity` and their allocation, growth, shrink and
accounting. A thread now owns two blocks: its Value stack and, once a
protected call was made, the protected-call records.

Contract:

- `ThreadField::Base` (offset 32) is the running frame's base, as
  LuaJIT's `L->base` (`lj_obj.h`, `lua_State`). `Thread::enterFrame`,
  `leaveFrame` and the native tier's return gate publish it together
  with `StackTop` and `FrameDepth`. `ThreadField::Pc` moved to offset
  64; the record is 84 bytes.
- A frame below the running one is found from the link of the frame
  above it. A CALL-entered frame's base lies `call register` slots
  above its caller's base, so `callerBase = linkSlot - register`, the
  way `frame_prevl` reads `bc_a(frame_pc(f)[-1])` (`lj_frame.h`). BMSX
  keeps the register in the link itself (the step 2b layout), so the
  walk reads no code.
- A detached frame lies above its caller's whole extent, which no link
  field spans. It keeps the caller's base in a fourth control slot
  (`FrameControlSlot::CallerBase`, `FRAME_DETACHED_SLOTS = 4`; 0 for a
  thread's first frame). LuaJIT's counterpart is the delta in the frame
  word of a non-Lua frame (`frame_prevd`, `lj_frame.h`); BMSX stores an
  absolute slot index in an Integer Value so the slot stays a valid
  Value for the collector and for diagnostics.
- `FrameCursor` (C++ `thread_record.h`, TS `thread_record.ts`) is the
  one reader: `running`, the link accessors and `toCaller`. Reading
  frame `index` walks `depth - 1 - index` steps; code that visits all
  frames advances one cursor (`ThreadRecord::forEachFrame`,
  `CPU.forEachThreadFrame`), including the image-replacement and
  reindex loops, the reachable-record inventory, the stack shrink, the
  IDE test stack and the Hot Resume inactive-thread check. The
  index-based readers of the CPU remain for single-frame diagnostics.
- Host `CallFrame` nodes carry the base as a host field
  (`stackBaseSlot` / `stackBase`), set by `bindWindow`. It is a view:
  `bindFrameViews` derives every node's base and size from the stack
  after a rebind, restore or thread selection. The emitted return gate
  loads the caller's base from the node and stores `ThreadField::Base`.
- `Thread::reserveFrame` only grows the stack (TS: `resizeStack`
  directly). The two-lane staged growth and its failure path are gone.

Removed: `FrameField`, `FRAME_CONTROL_BYTES`, `FrameEntryControl`,
`THREAD_INITIAL_FRAMES`, `growControls`/`shrinkControls` for frames,
`reserveThreadFrameStorage`, `reserveThreadControls`, node control
offsets and their binding, `readThreadFrameWord/Address/End`.

Guest-visible effect: a thread costs `THREAD_HEAP_BYTES` (84) plus its
stack; the former 8-byte initial frame block and its doubling are not
charged. A detached activation uses one more stack slot.

Tests: the TS tests of the removed frame lane were rewritten for two
lanes or removed ("second-lane physical failure", "inactive frame
reserve"); the C++ parity harness walks two cursors in lockstep; the
bus probe of the frame block is gone with the block.

Checks run: C++ ctest interpreter 105/105, native blocks 96/96, full
113/113; `test:machine` (only the known `affine_visuals` catalog
failure); `test:studio` (only the three known actor failures);
`test:table-iteration`, `test:coroutines`, `test:cartridge-conformance`,
`test:runtime-replay`, `test:hot-resume`; `tsc` for machine, ide, tests.

Next: step 4 (host `CallFrame` nodes gone; `ProtectedField::Caller` and
`runUntilDepth` change from a depth to a base), then the performance
re-check.

## Stage B3 step 4 design: one running view, no node per frame (2026-12-07; not implemented)

### What a node still holds after step 3b

Read in `call_state.h` (`struct CallFrame`), `thread.h/.cpp`,
`cpu_calls.inl`, `jit/runtime/closure_call.cpp`, `jit/runtime/return.cpp`
and the two emitted gates.

| node state | used for | where it comes from without a node |
|---|---|---|
| `registers` (pointer + size) | every register access of the running frame | one view per thread: `Base` and `StackTop` |
| `stackBaseSlot` | the same view | `ThreadField::Base` |
| `code` (`PreparedCode*`) | dispatch; on a return, the caller's words, capacity and entry cells | the caller's closure in its frame slot |
| `executionImage` | constants, ROM directory | the closure's domain (`m_executionImagesByDomain`) |
| `hotCallEntry` | "this is an activation, not a jump to word 0" | a property of the transition into the running frame: one flag |
| `previous` / `next`, parked chain, `m_retainedFrameDepth` | reaching the caller on a return; a prepared node for the next call | not needed |
| `nativeContinuationCell` / `Pc` | where a published caller continues natively | `code->entryCell(pc)`, an array index by word index; the index is the link's resume field |
| `pendingNativeCall`, `pendingNativeClosure`, `pendingNativeVarargDistance` | native activations whose frame slot is not written yet | the native run state (below) |

### What LuaJIT does (read for this step)

- `vm_arm.dasc` `BC_RET` / `->BC_RET_Z` (lines 4367-4403): results are
  copied down first; the caller's base is `BASE - 8 - RA*8` with RA from
  the CALL word before the return PC; then `LFUNC` is loaded from the
  caller's frame slot (`FRAME_FUNC`), `LFUNC->field_pc`, and `KBASE`
  from the prototype. Two loads re-create the caller's whole
  interpreter state. No structure per frame exists outside the stack.
- `lj_snap.c` `snapshot_framelinks` (lines 114-148) and
  `lj_snap_restore` (945-1006): frames entered inside a trace exist
  only in the snapshot map; an exit writes their frame slots and links.
  Nothing per frame is kept in host memory while the trace runs.
- `lj_record.c` `lj_record_ret` (IR_RETF at line 1004): a return to a
  frame below the trace's start is guarded on the caller's prototype
  and PC, both read from the frame slot.

### Design

1. **One running view per thread bank.** The thread keeps a single
   view of the running activation: its register window, prepared code,
   execution image and the activation flag. This is the counterpart of
   the interpreter registers BASE, KBASE and PC in `vm_arm.dasc`. A
   call rebinds it to the callee's window; a return rebinds it to the
   caller. The chain (`previous`, `next`), parking, `frameNode`,
   `bindFrameViews`' chain walk, `frameAtDepth`, `retainedFrameDepth`
   and `m_lastBoundFrame` are removed in C++ and TS.
2. **Return.** `executeReturn` reads the leaving frame's link, takes
   the caller's base and resume index from it (`FrameCursor::toCaller`
   rule), resolves the caller's code from the closure in the caller's
   frame slot and its image from the closure's domain, sets the view,
   and only then places the results (the leaving window stays readable
   as a local span). For a ROM-backed closure the code is
   `functions.prepared[closureVersion(prototype)]`, the step that
   `execution_image.h` already documents as the equal of
   `LFUNC->field_pc`.
   Departure: a closure of a RAM function resolves through
   `image.ramCode[functionAddress]` and a compare of the latched entry
   (`CPU::ramCode`), which is a map lookup. BMSX requirement: function
   records may live in ordinary RAM and can be rewritten, so a host
   pointer cannot be stored in the guest closure. This step uses that
   lookup as it is; whether a return into a RAM function needs a small
   host cache is a question for the performance pass, with a
   measurement.
3. **Suspended frames are read from the stack only.** Every reader of
   a frame that is not running (debugger `readFrame*` by index,
   `protectedCaller`, unwind, the diagnostics builtins, GC shrink, Hot
   Resume relocation) uses `FrameCursor`. The active thread and an
   unbound thread are read the same way; the two sets of readers in
   the CPU (`readFrame*` on nodes, `readThreadFrame*` on the record)
   become one.
4. **Depth-based contracts become base-based.**
   - `ProtectedField::Caller` holds the base of the frame that made the
     protected call. A base identifies a live frame and grows with
     depth, so the existing equality and ordering tests keep their
     meaning. Unwinding to a record pops frames until the running base
     is that base.
   - The run loop's stop condition (`runUntilDepth`, the native tier's
     `targetDepth`, `retargetsHaltedFrame`) becomes a base boundary of
     the target thread: the base of the frame that has to return,
     found once at entry by a walk. A return below that base stops.
   - `ThreadField::FrameDepth` then has no reader on a hot path. The
     counter is removed; `FrameCount` and the IDE's depth are walks.
     Callers that pass a depth (tests, IDE stepping, the executor)
     keep doing so: the conversion to a base is inside the entry.
     To verify before removing the counter: no limit on call depth
     depends on it (the stack bound `MAX_THREAD_VALUE_SLOTS` is the
     limit, as `LJ_STACK_MAX` is LuaJIT's).
5. **Native tier.** Pending activations move from nodes to a fixed
   array in `NativeCpuRunState`: per entry the call's exit site, the
   closure, the base, the variadic distance and the prepared code.
   `publishActivation` writes their frame slots from that array, as
   `lj_snap_restore` does from the snapshot map. The array's size is a
   static bound of the execution group; a call that would exceed it
   takes the semantic route, which publishes first. The return gate
   takes the caller of a *published* frame from the link (base,
   resume index), resolves the code as in point 2 and continues at
   `code->entryCell(resume)`; the per-node continuation pair and its
   PC compare disappear. A pending caller is the array entry below.
   Departure from LuaJIT: LuaJIT has no native-to-native call between
   separately compiled units; BMSX's block tier does, because it
   compiles functions rather than traces. The array is the state that
   LuaJIT keeps in the trace's snapshot.

### Order

- 4a: `ProtectedField::Caller` by base; readers of suspended frames on
  the active thread through the cursor (one set of readers).
- 4b: the single running view in the interpreter, both languages; the
  native pending array and the gates.
- 4c: the stop condition by base; `FrameDepth` removed.

Each lands in C++ and TS together with the tests of the contract it
changes. The performance re-check follows 4c.

## Progress: stage B3 step 4a, protected records name their caller by base (2026-12-07, C++ + TS)

`ProtectedField::Caller` holds the base of the frame that issued the
record (`Thread::callerKey`; `PROTECTED_NO_CALLER` for a record issued
without a frame) instead of that frame's depth index.

- `closingIndex` compares with the running base; the stale-record test
  is `Caller > running base` (was `Caller >= depth`). The two are
  equivalent: a deeper frame always has a greater base, and a record is
  dropped when its issuer is discarded.
- `CPU::unwindToBase(base)` is the unwind primitive: it discards every
  frame above the one with that base (0: every frame) and the records
  they issued. `unwindToDepth` converts its depth to a base and calls
  it; its remaining caller is the completion abort, which names a frame
  by index (step 4c).
- `Thread::closeUpvaluesAbove(base)` replaces
  `closeFrameUpvalues(depth)`; `handleProtectedCallError` and
  `Thread::protectedCaller` find frames by base.

Not done in this step, against the design's 4a: the debugger's
`readFrame*` readers of the active thread still go through the nodes.
They change with the nodes in 4b, where the two sets of readers become
one.

Checks run: C++ ctest interpreter 105/105, native blocks 96/96, full
113/113; `test:machine` (only the known `affine_visuals` catalog
failure); `test:studio` (only the three known actor failures);
`test:table-iteration`, `test:coroutines`, `test:cartridge-conformance`,
`test:runtime-replay`, `test:hot-resume`; `tsc` for machine, ide, tests.

Next: 4b (single running view in the interpreter, native pending
array, gates), then 4c.

## Progress: stage B3 step 4b part 1, one set of frame readers (2026-12-08, C++ + TS)

The debugger's readers of the active thread (`readFrameExecutionDomain`,
`readFrameFunctionAddress`, `readFramePc`, `readFrameCallSitePc`,
`readFrameReturnsToCompletionLatch`, `isExceptionFrame`,
`isNonMaskableExceptionFrame`, `readExceptionReturnFrameDepth`,
`getFrameRegisterCount`, `readFrameRegister`, `getFrameUpvalueCount`,
`readFrameUpvalue`) read the stack through `FrameCursor`, as the readers
of an unbound thread already did (C++ `CPU::activeFrame`, TS the
`readThreadFrame*` family). `CPU::framePc(CallFrame&)` is removed.
Observers run on published state, so the stack is complete for them.

Node users that remain, all of them the subject of part 2:
`unwindToDepth`'s depth-to-base conversion, `setFramePc` and
`writeFrameExecution` (retarget of a suspended frame), the return path
(`previous`), `protectedCaller`, the image-refresh loops over a
thread's nodes, and the native tier.

Checks run: C++ ctest interpreter 105/105, native blocks 96/96, full
113/113; `test:machine` (only the known `affine_visuals` catalog
failure); `test:studio` (only the three known actor failures);
`test:table-iteration`, `test:coroutines`, `test:cartridge-conformance`,
`test:runtime-replay`, `test:hot-resume`; `tsc` for machine, ide, tests.

## Progress: stage B3 step 4b part 2, unwinding reads the stack (2026-12-08, C++ + TS)

`CPU::unwindToBase`, `unwindToDepth`'s conversion,
`Thread::closeUpvaluesAbove` and `handleProtectedCallError` find their
frames with `FrameCursor` instead of walking `previous`.
`restoreEntryMultres` takes the leaving frame's link slot.

### How the node chain is removed (part 3, worked out from the code)

Facts found while reading `cpu_calls.inl`, `CPU::pushFrame`,
`ensureRegisterCapacity`, `Thread::resizeStack`:

- A return needs the leaving window and the caller's window at the same
  time (results are copied between them), and several semantic paths
  hand `{&frame, ...}` on as a value source before `leaveFrame`.
- `resizeStack` rebinds only views the thread knows. A view of the
  caller that the thread does not own stays valid across growth only
  because `ensureRegisterCapacity` rebinds the view it was given
  (`growRegisterWindow`) right after the resize.
- `resolveClosureActivation(closure)` already yields image and code for
  a closure; `closureCodeAddress` / `closureRegisterCapacity` give the
  position and extent without preparing code, which is what a return
  into a function whose record is no longer published needs today.

Shape:

- A thread owns two views: the running frame, and "the frame a return
  hands over to". `CPU::publishCaller(frame, link)` fills the second
  from the link (base, extent, position; image by the closure's domain;
  code bound lazily as the interpreter does for a null `code`) and
  returns it, or null for a thread's first frame. `Thread::leaveFrame`
  installs it as the running view. Callers that today take
  `frame.previous` take that result.
- A call rebinds the running view in place. `pushFrame` copies
  arguments by absolute stack index, so it does not need the caller's
  view once the callee's window is known.
- Unwinding several frames clears the link bits of each discarded frame
  slot from a cursor walk and installs the survivor's view once.
- `protectedCaller` returns the running view when the issuer runs, else
  the hand-over view bound to the issuer's base.
- Loops that reset `code` or continuations in every node of a thread
  (image replacement, refresh, publication) reset the running view;
  nothing else caches translation state.
- `writeFrameExecution` on a suspended frame writes the closure through
  the cursor; `setFramePc` rewrites the link of the frame above by index.
- Tests that follow `currentFrame->previous` or `frameAtDepth` read the
  frame through the CPU's index readers instead.

Checks run for part 2: C++ ctest interpreter 105/105, native blocks
96/96, full 113/113; `test:machine` (only the known `affine_visuals`
catalog failure); `test:studio` (only the three known actor failures);
`test:table-iteration`, `test:coroutines`, `test:cartridge-conformance`,
`test:runtime-replay`, `test:hot-resume`; `tsc` for machine, ide, tests.

## Progress: stage B3 step 4b part 3, the node chain is gone (2026-12-08, C++ + TS)

A thread no longer has a host node per frame. `CallFrame::previous`, `next`
and `registerCount`, `Thread::firstFrame`, `frameAtDepth`, `frameIndex`, the
parked node list and the retained-depth counter are removed in both
implementations.

What exists now:

- `Thread` owns two views: the running frame's and the one a return hands
  over to. `currentFrame` is null or the running view. A call rebinds the
  running view in place (`acquireFrame` returns it); `pushFrame` reads the
  caller's base and resume position before it does so.
- `CPU::publishCaller` returns the hand-over view, built from the leaving
  frame's link, or null for a thread's first frame. `executeReturn` takes
  the ordinary Lua-to-Lua return inline (caller base from the link's call
  register, code from the caller's closure) and leaves for
  `executeSpecialReturn` on the link's type bits, as LuaJIT's `BC_RET`
  does (vm_arm.dasc, `ands CARG1, PC, #FRAME_TYPE; bne ->BC_RETV1_Z`). TS
  now has the same split.
- `unwindToBase` binds the survivor's view from the link of the lowest
  discarded frame and calls `Thread::discardFrames(count)`.
- `writeFrameExecution` addresses a frame by index through the cursor: the
  closure through `Thread::setFrameClosure(base, closure)`, a suspended
  frame's position through the link of the frame above it. `setFramePc` is
  gone.
- A frame is identified by thread, depth and base, never by view pointer
  (`runBuiltinFunction` after a builtin that can replace the activation).

Native tier (C++):

- `NativeCpuRunState::pendingFrames` is an array of `NATIVE_PENDING_FRAMES`
  (16) views for activations entered in a grant and not yet published;
  `nextPendingFrame` is the free entry. `state.frame` is the last pending
  view, or the thread's running view when none is pending. A full array
  takes the semantic CALL, which publishes first. The trace entry check
  that used the retained depth now checks room for the trace's inlined
  activations (`NativeStopReason::PendingFrames`).
- `publishActivation` writes the pending frame slots bottom-up and copies
  the top view into the running view (`Thread::publishAdmittedFrame`).
- A return from a pending activation goes to the view below it (emitted
  gate, unchanged in cost). A return from a published frame derives its
  caller from the link in `CPU::tryReturnNativeFrame`; the continuation is
  `code->entryCell(pc)`. `CallFrame::nativeContinuationCell/Pc` and the
  loop that cleared them in every node are gone.
- The trace recorder reads the root function of inherited inlined
  activations from the stack (`codeForClosure`).

Finding: a protected record's issuer can lie below the running frame.
An `xpcall` message handler runs above the frames an error has not yet
discarded. No view of the issuer is needed there: the handler's arguments
are detached and the invocation happens in the running frame. Register
arguments are the issuer's, and then the issuer runs. `invokeProtectedTarget`
therefore uses the running frame; `protectedCaller` is asked only after an
unwind or during a return, when the issuer is the running or hand-over
view. Covered by `tests/fixtures/lua_generic_for_close.lua`.

Open points for the performance pass (not done here, by decision to
implement first):

- The emitted native return gate no longer has an inline path for a
  published frame; that return calls `tryReturnNativeFrame`. It resolves
  the caller's prepared code from its closure on every such return (ROM:
  `versionIndex`; RAM: the `ramCode` map). LuaJIT reaches it in one load
  (`LFUNC->field_pc`).
- TS `executeSpecialReturn` and `publishCaller` resolve the caller's code
  address and register count from the function directory instead of a
  cached `code`.
- An entered native activation copies `thread` and `controlMemory` into its
  pending view (two stores per call).

Tests:

- Removed `reusing a frame view does not publish it before activation`
  (`tests/machine/cpu_frame_chain.test.ts`): it pinned node reuse.
- Tests that read a suspended caller through a retained node read it from
  the stack (`tests/helpers/frame_view.ts`, `frameOnStack`). The sites were
  found by running the suites with a temporary check that failed on any
  use of a view after its frame stopped running, so no test silently reads
  the wrong frame. Two studio tests that mocked `registers.get` on every
  node now mock `CPU.readThreadRegister`, the reader inspection uses.
- Tests that asserted node identity across an operation compare depth,
  base, position and function.

Checks run: C++ ctest interpreter 105/105, native blocks 96/96, full
113/113; `test:machine` (only the known `affine_visuals` catalog failure);
`test:studio` (only the three known actor failures); `test:rompacker`
357/357; `test:table-iteration`, `test:coroutines`,
`test:cartridge-conformance`, `test:runtime-replay`, `test:hot-resume`;
`tsc` for machine, ide and tests. Not run: `test:gc-stress` and
`test:frame-evaluation-parity` (both failed before this branch).

Next: step 4c (run-loop stop condition by base; `FrameDepth` counter
removed), then the performance pass.

## Stage B3 step 4c: finding before implementation (2026-12-08; not implemented)

The step 4 design replaces the depth stop condition with a base boundary
and then removes `ThreadField::FrameDepth`. Checked against the code, the
base boundary is not equivalent to the depth test.

Who uses a depth:

- The scheduled run (`cpu_executor.cpp`, `runCpuSlice(0, ...)`): stop when
  the thread has no frame.
- A host completion call (`Runtime::callClosure`, the IDE): stop when the
  completion frame has returned.
- Debugger stepping and the tests: an arbitrary depth.
- The HALT latch (`m_haltedUntilIrqFrameDepth`, also in the saved state)
  and the native tier's `targetDepth`/`haltedCallDepth` compares.
- `frameDepth() == 0` / `== 1` tests (empty thread, first frame). These do
  not need a counter: `ThreadField::Base` is 0 exactly when the thread has
  no frame, and a thread's first frame has a detached link with caller
  base 0.

Why a base boundary differs from "depth <= k". Let the boundary be the
base of frame k (stop when the running base is below it), or the base of
frame k-1 (stop when the running base is not above it). Within one
instruction an error can discard frame k and push a `__close` method or a
message handler at the same index (`unwindLuaScopes` -> `unwindToBase` ->
`invokeUnwindMethod`). The new frame is detached: it is placed above the
survivor's extent, and `unwindToBase` re-derives that extent from the
survivor's function (the old one may have been grown by open results).
So the new frame's base can be lower than the old frame k's base (first
form stops while a handler frame is live, depth k+1) or, after an unwind
below k-1, higher than the old base of frame k-1 (second form runs on at
depth k). A base identifies a live frame; it does not identify "the frame
that was at index k when the run started" once frames below the top have
been replaced. The depth counter is exact in both cases.

What LuaJIT does: it has no depth counter and no base boundary. The VM
is left when a return crosses a frame whose type marks a C boundary
(`FRAME_C`/`FRAME_CP`, `->vm_leave_unw` / `->vm_return` in vm_arm.dasc),
and `lj_vm_call` pushes that frame. The stop is an event of the special
return path, never a compare on the ordinary one.

BMSX already has those events for both production stops: a
`FRAME_COMPLETION` frame returning and a thread's first frame returning
both go through `executeSpecialReturn`. Only debugger stepping and tests
pass other depths.

Options (decision is the user's; not started):

1. Keep `FrameDepth`. It is exact, and costs one word store per call and
   per return plus the native `frameDepth` increment and compares. Measure
   that cost in the performance pass before deciding anything further.
2. Stop by event, as LuaJIT: the two production stops become results of
   the special return; the ordinary return and the native gates lose the
   depth compare and the counter. Debugger stepping and tests then need
   their own exact mechanism (a walk at an instruction boundary, or a
   marked frame). The HALT latch becomes (thread, base), which is exact
   because the halted frame is the running one when the latch is set.
   This is a new design step, larger than 4c as planned.
3. The base boundary as planned: not recommended, for the reason above.

Recommendation: option 1 now, and decide on option 2 with the measured
cost of the counter in hand.

## Stage B3 step 4c design: stop by event, as LuaJIT (2026-12-08; decided by the user)

Decision: option 2 above. The depth counter and every depth compare go.

What LuaJIT does (read in `third_party/luajit/src`):

- `vm_arm.dasc` `->vm_call` enters the VM with `PC = FRAME_C` and
  `->vm_call_dispatch` stores that as the frame link. `BC_RET` tests only
  `PC & FRAME_TYPE`; an ordinary Lua link continues at `->BC_RET_Z`, any
  other type leaves for `->vm_return`. There a `FRAME_C` link copies the
  results to the C caller, restores `L->cframe` (`->vm_leave_cp`) and
  leaves the VM (`->vm_leave_unw`). No counter is kept and no compare is
  made on an ordinary call or return.
- `lj_debug.c` `lj_debug_frame` derives a level by walking the frame
  links from `L->base-1` down to the stack bottom; `lua_getstack` and the
  hooks use it. Depth is a derived number for debuggers.
- `lj_record.c` keeps the recorder's own relative depth
  (`J->framedepth`, changed in `lj_record_call` / `lj_record_ret`).

BMSX contract:

- A run has no target depth and no target thread: `CPU::run(grant, kind)`.
  It ends with `Halted` when the active thread has no frame (its first
  frame returned), and with the new `RunResult::Returned` when a
  completion frame returned to a live caller. Both are results of
  `executeSpecialReturn`; the ordinary return and the native gates make
  no boundary test. Departure from LuaJIT: the frame below a completion
  frame is resumable guest code, not a C function, so the scheduled CPU
  maps `Returned` to "continue" where LuaJIT can only leave. The BMSX
  requirement is the IDE's guest evaluation on the scheduled CPU.
- `ThreadField::FrameDepth` is removed (record 80 bytes). "No frame" is
  `ThreadField::Base == 0`. A walk ends at the thread's first frame: its
  detached link has caller base 0, so `FrameCursor::toCaller` yields base
  0. The frame count is that walk (`ThreadRecord::frameCount`), used only
  by the debugger readers, the IDE, the `FrameCount` diagnostic builtin
  and tests.
- The slice driver waits for a completion call by stack position:
  `runSuspendedUntilReturn(floor, ...)` runs while the thread's running
  base is above `floor`, the caller's base when the call began (0: until
  the thread is empty). This is sound here, unlike a base boundary in
  the run loop, because a completion frame blocks unwinding
  (`unwindLuaScopes` stops at `FRAME_COMPLETION`) and its return ends
  the run before anything else can be pushed.
- The HALT latch is (thread, base of the halting frame), 0 for none.
- Stops at any other frame are the debugger's: the instrumented loop's
  hook reads the derived count, as a `lua_sethook` client does. There is
  no production API to stop at an arbitrary depth; tests that used one
  are rewritten onto a boundary frame or removed.
- The trace recorder names its root by base and derives the relative
  depth of each recorded instruction by walking the links down to that
  base, at most the inline limit long. LuaJIT keeps `J->framedepth`
  because its recorder sees calls and returns; this one sees
  instructions, so a counter would need work in the call and return
  handlers.

## Progress: stage B3 step 4c (2026-12-08, C++ and TS)

Implemented as designed above.

- `ThreadField::FrameDepth` is gone; the record is 80 bytes (`Pc` 60,
  `Multres` 76). `publishFrame` stores top and base only. A leave finds
  "no caller" from the hand-over view: `publishCaller` and `unwindToBase`
  release it when the caller base is 0 (`Thread::releaseHandover`), which
  also drops a view that a faulting return left bound.
- `CPU::run(grant, kind)` replaces `runUntilDepth`; `RunResult::Returned`
  is new (appended, so other values keep their numbers). The completion
  branch of `executeSpecialReturn` raises `RunReturned` when a caller
  remains; `admitGrant` turns it into `Returned`, or `Halted` when that
  caller is halted or blocked. The shared block after CALL and RET makes
  no boundary test. A special return that empties the thread returns
  false, so the loop reaches `admitGrant`, which reports `Halted`.
- Native tier: `NativeBlockRunState::frameDepth`,
  `NativeCpuRunState::targetDepth` and `haltedCallDepth` are gone. The
  emitted call gate lost the depth add, spill and store; the return gate
  lost the decrement and the target compare. HALT compares use
  `haltedBase` against the callee's or caller's base; a trace entry
  checks that the latch base is not inside the slots the trace uses.
- `runSuspendedUntilReturn(floor)` replaces `runSuspendedUntilDepth`;
  `Runtime::callClosure` and the IDE's call drivers pass the base of the
  frame the call began in. `DeviceScheduler::runCpuSlice(grant, kind)`.
  The scheduled slice treats `Returned` as "more to run".
- `getFrameDepth` / `readThreadFrameDepth` are walks, used by the
  debugger readers, the IDE's hook plans and tests. The frame loop asks
  `hasFrame()` instead.
- Saved state: `haltedUntilIrqBase` (u32) replaces the depth field.

Behaviour that changed:

- A direct `run` on a thread where a completion call returns to a
  running caller ends with `Returned`. A debugger plan's hook then stops
  at the next instruction of the following run, as it does under the
  scheduled CPU.
- `ide/testing/guest_fixture.ts` waits for a pending exception by
  position. Its run no longer stops at the handler's RFE itself: the
  interrupted code continues for the rest of that slice.

Tests: depth-targeted runs that were completion calls became plain
runs. Runs to a fixed depth of an ordinary call use
`runToFrameCount` (tests/helpers/cpu_execution.ts; C++ local helper in
cpu_shared_stack_test.cpp), which steps one-cycle grants and reads the
derived count, or an exact grant. Those sites no longer run their callee
under one large grant, so they cover the compiled return path less than
before; the guest-program suites cover it.

Checks run: ctest interpreter 105/105, native blocks 96/96, full
113/113; `test:machine` (only the known `affine_visuals` failure),
`test:studio` (only the three known actor failures), `test:rompacker`,
`test:table-iteration`, `test:coroutines`, `test:cartridge-conformance`,
`test:runtime-replay`, `test:hot-resume`; `tsc` for machine, ide and
the tests.

Next: the performance re-check.

## Performance pass 1: inline Lua call/return, HALT as a CPU state (2026-12-08)

Basis `ff7f3e335`. Runner: Thumb-2/ARM interpreter-only build (GCC 15,
`build-arm-interp`), QEMU count plugin, one measured call, fixtures
recompiled from the current tree. Guest cycles and checksums unchanged.

| fixture | after 4c | this pass | change |
|---|---|---|---|
| actor_update_calls | 17,798,834 | 12,285,727 | -31.0% |
| field_loop | 571,292 | 570,791 | 0 |
| scalar_loop | 117,412 | 116,911 | 0 |

The fixture makes 12,288 calls in the window: the call+return pair lost
~449 host instructions. First measurement after 4c per call: pushFrame 211,
executeReturn 174, codeForClosure/executionImageForDomain/versionIndex 94,
publishScalarFrontier 36, callerResumeIndex 17, plus the handlers.
Now: the CALL handler runs ~105 and the RET handler ~120 instructions, plus
~20 in the shared window switch: about 245 per pair. The target (<100) is
not met.

### What was built (C++ interpreter)

`CPU::enterLuaCall` / `leaveLuaCall` (cpu_calls.inl), reached from the
CALL and RET handlers before any frontier is published, and one shared
block `dispatch_enter_window` (cpu.cpp). LuaJIT read: `vm_arm.dasc`
BC_CALL (`ldrd CARG34, [BASE, RA]!`, `checkfunc`, `ins_call`: PC to the
frame slot, `LFUNC->field_pc`, dispatch), BC_IFUNCF (maxstack compare,
KBASE, nil the missing parameters), BC_RET/BC_RET_Z (`ands CARG1, PC,
#FRAME_TYPE`, copy, base from the CALL word's A, LFUNC from the frame
slot, KBASE). They call no runtime function and store no L->base.
The fast path takes: a closure of the latched domain without latched
prototype, a fixed (non-variadic) function whose window fits, no open
capture at or above the callee register; on return a Lua-type link, a
caller CALL word that is not Refresh, results inside both windows.
Everything else falls to the unchanged executeCall/executeReturn.
The window switch must stay one shared block: assigning code/ip/regs in the
two handlers moved a loop local to the stack (field_loop +4.7%,
scalar_loop +7.9%). Out-of-line (NOINLINE) variants cost the same total
(94 + 113 in the functions): the code is long, not only spilled.

### Where the remaining ~245 go (per pair, approximate)

- closure -> prepared code, twice (call and return): RAM base, binding
  byte, prototype word, table base, divide by the 40-byte record, vector
  load, null test: ~16 each. LuaJIT: one load (LFUNC->pc).
- running view and record: stackBaseSlot, code, hotCallEntry, registers
  (3 words), StackTop, Base: 8 stores each way. LuaJIT keeps BASE in a
  register and stores it before a runtime call only.
- lastPc/m_runStart/m_runSource: ~9 each way (exact lastPc for fault
  reports and the IDE hover, without a per-instruction store).
- stack capacity, open-capture test, variadic flag, Refresh test,
  result/parameter count decoding with MULTRES, link build, unlink store.
- spills: about a fifth of both handlers are `[sp]` loads/stores; the loop
  has no free callee-saved register.

Next candidates, in order of expected gain: (1) keep the window in loop
locals and store the view/record in publishScalarFrontier (LuaJIT's
"save BASE before a C call"); (2) a function index in the closure record
or a cached RAM base to shorten the resolve; (3) variadic entry inline
(BC_IFUNCV). TS has no inline path yet: its interpreter publishes the PC
per instruction, so the same split needs its own measurement.

### HALT is a CPU state (C++ and TS, interpreter and JIT)

Finding: the latch named a frame (thread + base) only so that a host
completion call could run above a halted frame and leave it halted. Every
`halt_until_irq` in the BIOS and cartlib is inside `while <condition> do
halt_until_irq end` (kernel/vblank.lua, kernel/dma.lua, cartlib dma, gx,
collision), an NMI already woke the halted frame (enterException cleared
the latch), and any unrelated IRQ did too. So a wake-up after a host call
costs the guest one more loop test and nothing else.

Now: `RunWaitingInterrupt` in `m_runSignals` (TS `waitingForInterrupt`).
HALT sets it; exception entry, `beginCompletionCall`, hardHalt and reset
clear it. Removed: `m_haltedUntilIrqBase`/`ThreadAddress`,
`retargetsHaltedFrame`, the base compare in the interpreter call/return
and rebind, `NativeCpuRunState::haltedBase`, the compare in the emitted
call gate and return gate, the trace entry check
(`NativeStopReason::HaltedFrame`), `NativeReturnCheck::Halted`, the checks
in closure_call.cpp/return.cpp/dispatch.cpp, one of the three builtin
boundary guards, the GC root for the halted thread. State field
`waitingForInterrupt` (codec: one boolean).

Behaviour change: a completion call above a halted frame ends with
`Returned`, and the frame below runs again instead of staying halted.
Tests of the old contract were rewritten (coroutine `halted_tooling_call`
in both runners, cpu_interrupt_state, cpu_compiled_blocks, hot_resume_service,
capture_retention, firmware_frame_evaluation, intellisense,
ide_debugger_state, cpu32_context) or removed (latch-by-base edges in
cpu_boundaries, "IRQ consumes the latent latch").

### runSuspendedUntilReturn: consumers (inventory, nothing removed yet)

- C++: `Runtime::callClosure` only, and no production code calls that
  (hosts: none). 16 test files use it as a harness.
- TS: `Runtime.callClosure` <- `SuspendedGuestSession.callClosure` <-
  `aem.ts` (reload_from_rom); `offscreen_execution.call` (async pump);
  `ide/testing/guest_fixture.ts`.
- Not consumers: IDE evaluation (`guest_call.ts`) and Hot Resume init
  calls inject completion frames but run through debugger control plans
  on the ordinary scheduled loop.
Necessary semantics: a boundary frame that ends the run (LuaJIT FRAME_C /
->vm_return) and hands results to the host. Implementation-specific: a
second slice driver that advances device time until the thread's base is
back at a floor. LuaJIT has no counterpart: lj_vm_call runs to completion
on the C stack and has no device clock.

Checks: ctest 113/113 (native blocks) and 105/105 (interpreter);
test:machine (only affine_visuals), test:studio (only the three actor
tests), test:rompacker 357/357; coroutines, table-iteration,
cartridge-conformance, runtime-replay, hot-resume scripts; tsc for the
test project.

## runSuspendedUntilReturn removed (2026-12-08, C++ + TS)

One slice driver remains. `runSlice` reports `Returned` when a completion
frame returns (LuaJIT: `->vm_return` to a C frame), `runWithBudget` ends
there with `CpuExecutionResult::Returned`, and the frame loop continues the
cart below it, as before. `runWithBudget(state, kind)` takes the run kind:
a host call passes `Direct`, so its allocations settle inside the run.
Removed: `CpuExecutionState::runSuspendedUntilReturn` (a second ~100-line
driver with its own deadline, halt and bus-hold handling),
`CpuSuspendedRunResult`, `Runtime::callClosure` (C++ had no production
caller).

IDE consumers use `advanceGuest(runtime, grant, cycles)`
(ide/runtime/guest_advance.ts), which composes `runStoppedCpu` and
`runWithBudget`: `SuspendedGuestSession.callClosure` (AEM reload),
`offscreen_execution.call`, `ide/testing/guest_fixture.ts`. The stop is the
return event, not "the thread's base is back at a floor".
Behaviour notes: the fixture's wait for an exception handler now runs its
whole cycle grant instead of ending at the next device deadline after the
handler left (it never stopped exactly at RFE); the removed driver's
guards (CPU held, accepted cycles) are the helper's.

Tests: the driver's own tests moved to `advanceGuest` (cpu_interrupt_state)
or went with the driver (C++ `testSuspendedCompletionReturnsAtPhysicalCpuHold`,
one frame_scheduler assertion); harness callers use
`callGuestClosure` (tests/helpers/cpu_execution.ts,
tests/cpp/support/guest_call.h).
Checks: ctest 113/113 and 105/105; test:machine, test:studio,
test:rompacker (only the known affine and actor failures); coroutines,
table-iteration, cartridge-conformance, runtime-replay, hot-resume;
test:hosts; test:lua and test:platform fail only where they fail at
`ff7f3e335` (actor tests, "Space toggles the inspected runtime", the
Studio/Codex browser tests); test:terminal-parity fails identically at
`ff7f3e335`.

## SNES Mini measurement of the branch (2026-12-08, `fbdb6236e`)

Production core (`npm run build:platform:libretro-snesmini`: native blocks on,
LTO, gcc-10, ARM mode), real hardware, UI stopped. Carts and BIOS rebuilt from
the branch are byte-identical to the ones used for the baseline.

### A/B: 30-tick burst, empty timeline, three interleaved rounds

`core_without_present` average in ms. `old` is the core from before the
branch, `cont` the core of 2026-12-07, `fs` is `fbdb6236e`.

| game      | old                  | cont                 | fs                   |
|-----------|----------------------|----------------------|----------------------|
| Pietious  | 21.61 / 21.60 / 21.45 | 21.56 / 21.68 / 21.38 | 23.21 / 21.57 / 21.65 |
| Nemesis S | 8.27 / 8.45 / 8.34   | 8.83 / 8.49 / 8.46   | 8.52 / 8.46 / 8.38   |
| 2025      | 9.40 / 8.71 / 8.80   | 8.79 / 8.75 / 8.81   | 8.70 / 8.75 / 8.66   |

The three cores are equal within the run-to-run spread. The runner gain of
performance pass 1 (`actor_update_calls` 17.8M to 12.3M instructions) does not
show in the games.

### Where the burst time goes (timer sampler, 100 us, burst frames only)

Profiling core = the production configuration plus `BMSX_NATIVE_PERF_MAP=ON`.
Pietious frames 51-73 (8500 samples, 25-57 ms per frame), Nemesis S frames
51-57 (2889), 2025 frames 51-59 (2663). Share of burst time:

| category                         | Pietious | Nemesis S | 2025  |
|----------------------------------|----------|-----------|-------|
| interpreter (all of it)          | 34.9%    | 33.9%     | 33.0% |
| of which `runLoop<false>` itself | 23.6%    | 22.4%     | 22.8% |
| table                            | 17.3%    | 18.9%     | 17.8% |
| GC                               | 11.1%    | 4.7%      | 3.9%  |
| libc / pthread                   | 8.5%     | 10.1%     | 12.7% |
| JIT code                         | 6.3%     | 4.4%      | 5.5%  |
| JIT gates and exits              | 5.3%     | 5.1%      | 4.5%  |
| allocator                        | 4.7%     | 6.4%      | 4.2%  |
| gfx / host                       | 3.7%     | 4.9%      | 5.5%  |
| other                            | 7.8%     | 11.1%     | 12.2% |

Inside `runLoop<false>` (Pietious, 2003 samples; the function is 65.6 KB):

- No handler dominates: GETFIELD 8.2%, RET 7.5%, SETFIELD 6.7%, CALL 5.9%,
  MOV 3.7%, the loop entry before the first dispatch 8.0%, the out-of-line
  slow paths of all handlers together 17.3%.
- By kind of instruction: dispatch (the five-instruction tail plus the first
  two instructions of the target, where a mispredicted indirect branch lands)
  28%; stack-relative loads and stores 23%; `this`-relative loads and stores
  11%; the budget decrement and test 1.4%.
- CALL plus RET are 13.4% of the loop, 3.2% of the burst. The general paths
  (`pushFrame`, `executeReturn`, `runBuiltinFunction`, `callBuiltinFunction`,
  `writeReturnValues`) add about 3% of the burst.

Outside the loop, the larger groups (Pietious, share of the burst):

- Table growth on field stores: `newKey` 2.7%, `resize` 1.8%, `setOwn` 1.6%,
  `reinsertMapping` 1.0%, `tryOverwriteString` 1.0%, `storeTableFieldIndex`
  0.8%, `resolveAssignmentChain` 0.5%; lookups: `stringNode` 2.1%.
- First execution of code: `StringPool::lookupRom` 1.4%, `decodeOperation`
  0.6%, `verifyInstructionWord` 0.6%, `resolveImageRecord` 0.5%, `refreshWord`
  0.5%, `Blua32RomFunctionDirectory::read` 0.5%, `selectDispatchOp` 0.4%,
  `lookupRamChain` 0.4%: about 5%.
- Interpreter/native transitions: gates 5.3% plus `recordNativeInstruction`
  1.4%, `dispatchNativeExit` 1.1%, `NativeSnapshotMap::restore` 1.0%,
  `tryReturnNativeFrame` 0.9%, `tryCallNativeFrame` 0.7%,
  `NativeFunctionCode::entry` 0.5%, `submitNativeRecording` 0.5%,
  `tryCallNativeFixedFrame` 0.4%, `publishActivation` 0.4%, `enterFrame` 0.4%:
  about 12.6%, twice the time spent in native code itself (6.3%).

### What this means for the order of work

The dispatch loop is the largest single function, but it is under a quarter of
the burst, and its cost is spread over dispatch, spills and many handlers. A
loop twice as fast would take a 37 ms Pietious burst frame to about 33 ms.
Meeting the 20 ms period needs the table, GC and allocator group (33%), the
transitions (12.6%) and first-execution work (5%) as well.

Gate every further interpreter change on this burst with the production core,
and measure with the 100 us sampler; the runner instruction counts did not
predict the games.
