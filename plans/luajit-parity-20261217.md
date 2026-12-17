# LuaJIT parity of the call core

Started 2026-12-17 on `feature/luajit-parity-20261217`. Reference:
`third_party/luajit/src/` (`vm_arm.dasc`, `lj_meta.c`, `lj_err.c`,
`lj_dispatch.c`, `lj_frame.h`). Follows `execute-in-place-20261215.md`.

The rule: state the LuaJIT layout and control flow first, then write BMSX
to it. Existing BMSX code is not a reason to deviate. A deviation needs a
language (Lua 5.5), guest-machine (budgeted run, save at any instruction,
no host-stack recursion into the guest) or representation reason, written
here.

## Steps

Each step lands on TS, C++ and ARM32 and keeps `npm test -- lua`, CTest and
the ARM bridge green.

### 0. Open-capture guard on calls — done (`898aca7e0`)

Both compilers emit `UCLO` before `CALLT`; the guard had no case left.

### 1. `cont_cat` on the operands — done

`lj_meta_cat`: the `__concat` frame is built on the operand pair, so the
continuation derives the unread prefix from its own position.

```
before:   [B ... ][o1    ][o2      ]
frame:    [B ... ][multres][cont|PC][mo|delta][o1][o2]
result:   [B ... ][result ]          -> CAT A,B,(slot of result) goes on,
                                        or MOV A when the slot is B
```

One slot shifted against LuaJIT because of the EntryMultres slot (Lua 5.5
`__close`, accepted 2026-12-17). Needs the LuaJIT compiler guarantee that
CAT operands are the top registers: the BIOS compiler has it; the TS
compiler loses it in the two-operand form `OpCode.CONCAT` (arbitrary RK
operands). That IR opcode goes; every concat is `CONCATN` on a temp block.
`FrameCont::OperandShift` and the stored prefix length go.

### 2. Builtins get a frame (fast functions)

LuaJIT: `ins_call` stores the link in the function slot for every callee;
a fast function runs on BASE = its arguments, leaves results from BASE-1
and ends in `->fff_res`, which dispatches on the link type exactly like
`BC_RET` (`->vm_return`, `->vm_returnp`, `->cont_dispatch`).

BMSX now: a builtin borrows the caller's slots and gets a
`CallResultPlacement` telling it where results go; every non-CALL caller
(metamethod, protected call, coroutine, host) has its own delivery code.

Target: one return path. `CallResultPlacement`, `CallValueSource` detached
variants, `DetachedValues`, `writeReturnValues*`, `m_returnedConcat`,
`finishOperatorResult`, `CallFrame::receiver` go. A builtin tail call is
the fast function running in the frame CALLT left (`->vm_call_tail`).
The portable runtime runs continuations itself (point 4 of the audit).

Kept deviation: a builtin is a tagged id, not a GCfunc with a pc; CALL
tests the tag. (Representation; revisit separately.)

### 3. pcall / xpcall as frames

`ff_pcall`: the callee's frame gets link `delta | FRAME_PCALL`; the pcall
frame below it is an ordinary fast-function frame. `->vm_returnp` prepends
true and returns through the pcall frame's own link. Errors unwind by
walking frames (`lj_err.c err_unwind`) to the nearest FRAME_PCALL, then
`->vm_unwind_ff`: false + error at BASE-1, `->vm_returnc`.

Goes: protected records (`pushProtectedCall`, `ProtectedField`,
`PROTECTED_CALL_PARENT`, `finishProtected*`), the index-in-link encoding.

Guest-machine deviation: LuaJIT calls an xpcall handler and (5.5) `__close`
methods by recursing on the C stack. BMSX runs them as continuation frames
whose continuation resumes the unwind; the error value in flight lives in
that frame's slots.

Coroutines stay thread switches (no host-stack `lj_vm_resume`); `resume`
is a fast-function frame in the resumer that the yield or return of the
target completes through `fff_res`.

### 4. No window model

LuaJIT: BASE and maxstack only. BC_RET checks nothing; BC_FUNCF/VARG and
`fff_res` nil-fill compare against maxstack; the top of a frame is computed
when needed (`lj_dispatch.c cur_topslot`: framesize, or MULTRES for
CALLM/CALLMT/RETM/TSETM). MULTRES is (count+1)*8.

Goes: `run_capacity`, `ensureRegisterCapacity`, `containsRange` checks on
return, `growRegisterWindow`, `->ret_runtime`, StackTop as a per-frame
extent. GC and exception entry compute the top as `cur_topslot` does.

### 5. Observation on ARM through the dispatch table

`lj_dispatch_update` / `->vm_inshook`: hooks swap the dispatch table; the
assembly VM stays the executor.

### 6. Opcodes LuaJIT does not have — done

`ABS`/`FLOOR`/`CEIL`/`ROUND` become fast functions. Globals: check whether
the dialect has a dynamic global table at all; if not, slot globals are a
language property and stay.

### 7. Frame-slot retag on return — done

Check whether anything reads a returned-from frame slot as a value; if not,
drop the retag.

## Design notes for the remaining steps (read before continuing)

Order: 4a (MULTRES as count) → 2+3 (C++ first, then TS, then ARM) → 4b (no window) → 5.

### 4a. MULTRES = (nresults+1)*8, as SAVE_MULTRES

Both compilers already encode the fixed count like LuaJIT: `CALLM A,B,C` C = fixed arguments,
`CALLMT A,D` and `RETM A,D` D = fixed count, `TSETM A,D` kn(D) = first array index. The
interpreters ignore those operands and read MULTRES as the end register. Change:
producers (open CALL return, open builtin result, `VARG` B=0, coroutine results) store the
count; consumers compute `fixed + count`. Sites: C++ `CallFrame::setTop/top/placeResultTop`,
`leaveLuaCall`, `executeBuiltin`, `executeVararg`, `prepareTableCall` (b == 0),
`executeSetMulti`, `DISPATCH_LABEL(CALLM/CALLMT/RETM/CALL scalar builtin)`; TS mirrors; ARM
`thread_multres` in calls.dasc (CALLM, CALLMT, RETM, VARG, ret_adjust, ret_special),
coroutine.dasc, fast_functions.dasc `->fff_adjust` label 7, tables.dasc BC_TSETM. The
EntryMultres control slot is opaque and unaffected.

### 2+3. One return path

Frame links (lj_frame.h):
- Lua (type 0): `FRAME_MARK|pc`, for a Lua function and for a builtin (fast function) alike.
  A builtin frame is told apart by its function payload being a builtin id (`frame_isff`).
- VARG (type 1): as now.
- PCALL (type 2): `delta` to the previous base and nothing else (LuaJIT `8+FRAME_PCALL`,
  xpcall `16+FRAME_PCALL` with the handler in the slot below). The frame below is the
  pcall builtin's own frame; its link holds the PC. The "index from bc[0] + slot" encoding and
  `frameCallLink(..., protection)` go.
- CONT (type 3): as now. New continuations for what LuaJIT does by host-stack recursion:
  `ErrHandler` (xpcall message handler finished: its result is the error, go on unwinding),
  `CloseUnwind`/`CloseThread`/`CloseJump` (a `__close` finished: go on). The error in flight
  sits in one extra slot below the control slots of such a frame.

Return (`->vm_return`, `->vm_returnp`, `->cont_dispatch`, `->fff_res`), one function
`returnValues(resultPtr, count)` looping on the link of the frame being left:
Lua → CALL word's A/B, restore caller; VARG → step to the real slot; PCALL → prepend true,
base -= delta, continue with that frame's link; CONT → by kind (nop, ra, condt/f, cat,
completion = FRAME_C, exception, error/close continuations, a thread's first frame = hand the
values to the resumer's `resume` frame and continue there).

Builtins: `ins_call` stores the link, the builtin runs with BASE = its arguments and leaves
`nres` values from BASE-1, then `returnValues`. `pcall` retags and calls
(`->vm_call_dispatch`); `resume`/`yield` leave their frame waiting; a metamethod that is a
builtin runs in the continuation frame `mmcall` built. Goes: `CallResultPlacement`,
`CallValueSource`, `DetachedValues`, `writeReturnValues*`, `finishOperatorResult`,
`m_returnedConcat`/`finishConcatReturns`, `CallFrame::receiver`, `transferResult`,
`FRAME_IMPLICIT_RESULT`, `FF_P`/`FF_X`, `->vm_returnp_ff`, `->fff_unprotect`.

Errors (`lj_err.c err_unwind`): walk frames down from the running one to the nearest PCALL
frame (stop at exception/completion frames as now). TBC values stay a per-thread list (Lua 5.5
tbclist; today's ClosingSlot records) and are closed on the way; then `->vm_unwind_ff`:
false + error at the pcall frame's BASE-1, `returnValues`. Protected records shrink to the TBC
list; `PCall`/`XPCallBody`/`XPCallHandler`/`CloseJump`/`CloseUnwind`/`CloseThread` kinds and
`PROTECTED_CALL_PARENT` go. Handler nesting is counted by the walk (ErrHandler frames).

### 4b. No window

After 2+3 the extent of a frame is framesize, or `base + fixed + MULTRES` at an open
consumer (`cur_topslot`). `run_capacity`, `ensureRegisterCapacity`, `growRegisterWindow`,
`containsRange` on return, `->ret_runtime`, `frameIsConcat`, the NARGS-in-extent between CALL
and FUNCF (pass NARGS as LuaJIT does: in a register / thread field read by bc[0]).

### 5. Observation on ARM

C++ hooks/observers/single-step are used by tests and `cpu_executor` only. `ArmState` gets a
static copy of the dispatch table (GG_DISP2STATIC); `lj_dispatch_update` equivalent points the
256 bytecode entries at `->vm_inshook`, which publishes PC-4, calls a C `dispatch_ins` (hook,
observer, single-step count) and jumps through the static table, or leaves with
ExecutionStopped. On ARM builds `runLoop<true>` is then not instantiated.

## Log

- 2026-12-17: plan written; step 0 done.
- 2026-12-17: step 1 done. `OpCode.CONCAT` (two RK operands) removed from the IR; `CONCATN` renamed
  `CONCAT`. The frame lies on the operand pair on TS, C++ and ARM; `ScalarWindow::metaFrame` is the
  lj_meta_* return value that `->vmeta_binop` enters. Transitional, until step 4: the caller's
  window extent after a detached return is position-derived except for a __concat frame
  (`frameIsConcat`), because the extent doubles as NARGS between CALL and FUNCF.
  Ran: `npm test -- lua` (0 fail), CTest x86 80/80, ARM on the Mini: 12 machine contract test
  files and 7 conformance suites, all pass.
- 2026-12-17: step 7 done. Both compilers treat a CALL as killing A and up, the GC reads a link
  slot as its function (`stackSlotValue`), nothing else reads a left frame slot. The retag is
  gone on return (C++/TS `leaveLuaCall`, ARM `BC_RET0`, `->ret_adjust`, `->ret_copy`,
  `->ret_special`) and on frame discard (`unlinkFrameSlot`, `frame_tag`). Same test set as step 1,
  all pass.
- 2026-12-17: step 6 done. `ABS`/`FLOOR`/`CEIL`/`ROUND` are gone from the ISA and the IR; the
  TS compiler no longer inlines `math.abs/floor/ceil/round` (the BIOS compiler never did), they
  are fast functions only. The dialect has no global table (`_G`/`_ENV` do not exist), so
  link-time global slots (`GETGL`/`SETGL`/`GETSGL`/`SETSGL`) are a language property and stay.
  Dropped test: `bios_math` "a linked two-operand clamp and unary math need no call windows"
  (asserted the absence of CALL words). Left alone, TS compiler only: `math.min/max` with two
  arguments as compare+select, `select('#', ...)` as VARARG; `MOVFI`/`MOVIF`/`MOVIS`.
  Same test set, all pass.
- 2026-12-17: step 4a done. MULTRES is the count of the open values, not their end register.
  `CALLM` adds C, `CALLMT`/`RETM` add D, `TSETM` copies that many from A (C++, TS, ARM). Stored
  as the plain count; LuaJIT's `(n+1)*8` form comes with the asm return path in step 2. The TS
  compiler now sets the fixed count where it emits the open consumer (`Instruction.fixed`), as
  lj_parse does; the encoder's backward scan for the producer is gone (it picked the wrong
  producer for a RET or CALLT moved behind the code by the `UCLO` rewrite, hidden while the
  interpreters ignored the operand). Tests: `npm test -- lua`, CTest x86 80/80, ARM VM on the
  Mini (12 machine contract files, 7 conformance suites), all pass.

## Step 2+3 implementation design (2026-12-17, decided after reading the C++ path)

Frames
- A builtin called by a CALL word gets a Lua-type link on slot A, as any callee. Its frame is told
  apart by the payload: a builtin id is below 256, no bc[0] lies there (`frame_isff`).
  BASE = its arguments, top = BASE + nargs. The scalar fast path in `CALL` stays linkless.
- PCALL link (type 2) = delta only: 1 for pcall, 2 for xpcall (handler at the pcall frame's
  BASE[0], function swapped to BASE[1], `ff_xpcall`). No control slot, no record index.
  A non-callable target gets a dummy frame with that link before the error is raised
  (`lj_err_optype_call`), so the pcall catches it.
- CONT link (type 3) as now. New continuation kinds `ErrHandler`, `CloseUnwind`, `CloseThread`:
  the error in flight sits in the EntryMultres slot (MULTRES is dead while unwinding).
  `FRAME_PROTECTED` goes. `CloseJump` is not needed: UCLO calls `__close` with a Nop
  continuation whose PC is the UCLO itself, so the word runs again for the next value.

One return path: `returnValues(link, slot, src, count)` loops on the link of the frame being
left; results always move down (dst <= src), so a return never grows the stack.
- Lua link: place per the CALL word's A/B, bind the caller view, done.
- PCALL: write true at src-1, base -= delta, go on with the pcall frame's link.
- CONT: Nop/Ra/CondT/CondF/Cat as now; ErrHandler: result is the error, go on unwinding;
  CloseUnwind/CloseThread: go on closing; completion: host values; a thread's first frame:
  thread dead, values (with true, not for wrap) are copied to the resumer's `resume` frame
  and the loop goes on there in the resumer.
- No host recursion: `returnValues` and the unwinder only *enter* frames. `settle()` runs a
  builtin frame that is the running frame of the active thread, until a Lua frame (or none)
  runs. pcall retags and enters its target; resume/yield switch threads and deliver through
  the waiting builtin frame (`resume` frame in the resumer, `yield` frame on top of the
  suspended thread). `FFH_TAILCALL` replaces the function in the frame slot and enters the
  BIOS Lua function in place. A builtin tail call copies down and keeps the frame's link,
  whatever its type.
- Builtin results: written from BASE-1 up (LuaJIT fast functions), first result held back
  until the builtin is done so a late error still finds the link.

Errors (`lj_err.c err_unwind`): walk frames from the running one. Completion/exception frame:
uncaught. `ErrHandler` frames passed count handler nesting. `CloseThread` frame: the thread
close catches. PCALL link: xpcall handler (unless OOM, already handled, or nesting limit) runs
as an ErrHandler frame on top; else unwind: close TBC entries of frames above the pcall frame
top-down (each `__close` a CloseUnwind frame on its owner), then false+error at the pcall
frame's BASE and `returnValues` through its link. Uncaught in a coroutine with a resumer:
thread Failed, false+error through the `resume` frame (wrap: tail call the BIOS wrap-error
function in the wrap frame). Otherwise the fault exception, after leaving a running builtin
frame.

Goes: `ProtectedCallKind` except the TBC entry, `ProtectedField::Wanted`/parent flag/handler
depth, `CallResultPlacement` (mmcall takes the continuation kind), `CallValueSource`,
`DetachedValues`, `writeReturnValues*`, `transferResult`/`ThreadField::CallBase/ReturnCount`,
`FRAME_PROTECTED`, `FrameControlSlot::Protected`, `frameCallLink` index encoding,
`FF_COROUTINE_ENTRY`.

Frame walks (user, 2026-12-17: no deviation from LuaJIT because the Studio asks for it): a
builtin frame is a frame in every walk and level count, as in `lj_debug_frame`. `FrameCount`
counts it, `FrameHeader` reports a builtin function without a PC. The Studio debugger and the
BIOS traceback adapt in their own code; tests that expect a stack without builtin frames change.
- 2026-12-17: step 2+3, C++ portable done (51bc5d807): `returnValues`, `settle`, `runBuiltin`,
  `startProtectedCall`, `runCoroutineTransfer`, `handToResumer`, `linkDetached`, `enterFrame`,
  `enterLuaFrame`, `unwindError`, `unwindToCatch`, `closeThread`, `invokeClose`, `closeScope`
  (cpu.cpp, interpreter/close.cpp, calls.inl). x86 machine contract tests pass except
  `bios_base` "error positions": the BIOS `error` (machine/bios/base.lua) counts levels with
  the old `protected` header flag and must walk real frames (builtin frame: code address 0).
  C++ `frame_scheduler_test` now expects pcall's frame in the depth. Open: TS mirror, BIOS
  `error`, ARM asm (fast functions, pcall, coroutine.dasc, `executeBuiltin` extern, mmcall,
  `switchThread` in dispatch.cpp), then cleanup (`ProtectedField` layout/names,
  `ThreadField::CallBase/ReturnCount`, `FF_COROUTINE_ENTRY`, `frameIsConcat`).
  Debug aid: scratchpad `machine_program.ts.diag` (helper that keeps the failing program set).
- 2026-12-17: step 2+3, TS mirror done (5bdded1d8). Same functions as C++ in cpu.ts,
  interpreter/close.ts, calls.ts, table_ops.ts (`invokeImplicit(cpu, continuation, method,
  receiver, operand?, assignment?, first, unread)`), concat.ts, comparison.ts, dispatch.ts
  (`settle` at the loop top). Frame readers: `FrameCursor.code`/`captureCount` (C++ too): a
  builtin frame has code address 0, no captures, and a frame called by one has call site 0.
  BIOS `error` walks real frames (index starts at `frame_count - 2`: frame_count's own frame is
  on top), the REPL owner frame likewise. Studio: `RuntimeStackFrame.function`, a builtin frame
  is named by its primitive (`__bmsx_error`).
  Ran: `npm test -- lua` (15 bundles), `machine` (909), `studio` (1215), `toolchain` (174),
  `hosts` (62) all pass; x86 machine contract tests (12 files) pass; CTest 80/80; conformance
  coroutines, frame-evaluation-parity, table-iteration, bios-float-parity, gc-stress,
  gc-pressure, terminal-parity pass (TS vs x86).
  Tests changed for the frame contract: `tests/helpers/frame_evaluation.ts` (`frame_count - 2`,
  suspended coroutine has 2 frames: its function and the `yield`; a suspended frame extends to
  the frame above it, so "reserved scratch above top" is gone; a pcall target has call site 0
  and the pcall frame below it holds the site), `tests/machine/firmware_frame_evaluation.test.ts`,
  `tests/machine/runtime_timing.test.ts` (pcall frame in the depth),
  `tests/studio/assistant_tools_test_runs.test.ts` (`__bmsx_error` frame on top of `error`).

ARM stage design (builtin frames in the asm interpreter), in two cuts.

Protocol (vm_arm.dasc fast functions): `ins_call` into a builtin stores the link at the frame
slot and sets BASE to the arguments; the handler's results lie from BASE-8 up; `->fff_res`
reads the link at BASE-4: a Lua link restores PC, reads the CALL word at PC-4 for A and B,
pads/sets MULTRES and restores BASE; any other link, or a consumed SAVE_PC, leaves through
the runtime. NARGS is kept for the runtime in `ScalarWindow::nargs` (handlers clobber CARG4).
INS keeps `op_call` in its opcode byte during a handler: shared table code tells the fast
function context from the opcode context by it.

Cut 1 (correct, all tests green on the Mini): frame at entry; `fff_res` in asm for a Lua link;
two externs: `ff_fallback` (publish the builtin frame, `CPU::settle`, resume) and `ff_return`
(results placed, leave through `CPU::returnValues`). pcall/xpcall, coroutine transfers and
returns through a PCALL link go to the runtime. `mmcall` uses `linkDetached`. `FF_P`/`FF_X`,
`vm_returnp_ff`, `fff_unprotect`, `call_builtin`, `switch_thread`, `run_metaFrame` go.
Cut 2 (LuaJIT asm paths back): `ff_pcall`/`ff_xpcall` enter the target with a PCALL link,
`->vm_returnp` in asm, coroutine resume/yield through the waiting frames.

## Result (2026-12-17)

All steps are done on `feature/luajit-parity-20261217` (master merged in, carts only).

- ARM cut 1 `546984b6f`, cut 2 `3b693d489`: as designed above. Coroutine resume/yield/wrap take
  `fff_fallback` (the runtime does what `lj_vm_resume` does); `coroutine.dasc` is gone.
- Step 4b `8e0bc4653`: the ARM loop keeps no capacity and compares none on return. The size
  field of the window is NARGS at function entry only. `CPU::armTopSlot` derives the top where
  the runtime is entered (lj_dispatch.c `cur_topslot`): CALLM/CALLMT/RETM/TSETM name their open
  values, an entered function or a fast function has its arguments, anything else the frame size.
  Lua 5.5 addition: a return that closes values is `UCLO -> RET` (`fs_fixup_ret`), and `__close`
  runs with the open results in place, so a `UCLO` takes the top of its target word. A scope
  end, `break`, `goto` or loop jump lands on a statement boundary, where no open consumer starts.
- Step 5 `5d0823c29`: one interpreter loop. A bound hook or an observer with points puts
  `lj_vm_inshook` in front of every word (`CPU::updateDispatch` = `lj_dispatch_update`,
  `CPU::dispatchIns` = `lj_dispatch_ins`): C++ swaps the dispatch row, ARM its dynamic table with
  the static entries behind it (`GG_DISP2STATIC`), TS and switch builds test a flag at the fetch.
  `runLoop<Instrumented>` and the `singleStep` parameter of `CPU::run`/`runCpuSlice` are gone: a
  step is a grant of one cycle. A fused pair (comparison+JMP, ITERN+ITERL) is one issue and one
  hook. Interrupt admission no longer differs between a hooked and a plain run.
- Cleanup `79f803e97`: `__ff_coroutine_entry` and its system bank slot, `ThreadField::CallBase`
  and `ReturnCount`.

Checks on the final tree: `npx tsc --build .` clean; `npm test -- lua` 2360 pass, 0 fail;
x86 CTest 80/80; machine contract tests (language, language_extensions, bios_base,
bios_coroutine, bios_load, bios_string, bios_math, cpu_exceptions, rom_table, rom_data, memory,
system) and the conformance suites coroutines, frame-evaluation-parity, table-iteration,
bios-float-parity, gc-stress, gc-pressure, terminal-parity against the x86 build and against the
ARM build under user-mode QEMU; the 64 CTest binaries of the ARM build under QEMU (2 fail on the
branch base as well: `bmsx_libretro_host_audio_output_tests` needs an ALSA device,
`bmsx_rompack_format_tests` assumes a 64-bit `size_t`); the changed C++ files pass
`-fsyntax-only` with the production GCC 10.2.

Test changed in this stage: `tests/cpp/frame_scheduler_test.cpp` took the store's PC from the
frame PC after three one-cycle grants. `ff_pcall` enters its target at bc[0], so on ARM the frame
stood before `FUNCF`; the test now names the target's bc[1].

Not done: production core (LTO) build and a run of `2024` on the Mini; save-state codec review
(the thread record lost two words); measurement.

## Follow-up decisions (2026-12-17)

The "left as is" list of the first result was decided point by point.

- Window model on the portable C++ loop and in TS (`leaveLuaCall` capacity compares,
  `ensureRegisterCapacity`, `bindHandover`): kept, a host implementation detail.
- `0fc7d0678`: bytecode is trusted. The portable memory opcodes no longer test the source
  register (nor clamp STWORDS); code built in RAM may make the emulator fail.
- `0fc7d0678`: the TS compiler no longer compiles `math.min/max` to a compare-select or
  `select('#', ...)` to a counting `VARG`; that `VARG` form is gone from the ISA and the three
  interpreters. Both compilers give the same call for the same source.
- `0fc7d0678`: builtin results lie above the arguments on the guest stack (`BuiltinResults(stack,
  top)`); no held first value, no GC-root hook for it.
- `5117ae7ef`: every Lua entry is `lj_vm_call`: pcall target, metamethod, coroutine body and host
  call start at bc[0] with the arguments as the window, on all hosts. An exception vector is the
  one exception: it is admitted whole (`completeEntry`, then bc[1]) so that its entry cannot
  trap; a full stack hard-halts with the original fault reason. The error value is the vector's
  argument.
- `5117ae7ef`: no PC history. `lastPc`, `runStart`/`runSource` (portable C++ and TS), the ARM
  window's `previous`, `m_currentInstructionPc` and the pending store's `instructionPc`/`nextPc`
  are gone; ARM keeps `resumeAt`, the address `->vm_resume` continues at. The instruction in the
  runtime is the word before the published frame PC, so EPC and a blocked store derive it and
  `ISNEXT` registers its closing value before it jumps. A tail-called builtin that faults now
  reports the frame it returns to, not a PC of the replaced frame. Save state: `lastPc`,
  `lastExecutionDomainId` and the two pending-store PCs removed (TS and C++ codecs).
  Consumers on frame PCs: Studio hover and fault frames, GTE history, libretro error report,
  boot profiler script.

Tests changed or dropped in the follow-up:
- dropped `tests/machine/compiler_call_abi.test.ts` 'a known select counts the open varargs
  without copying or calling' (asserted the removed `VARG` form);
- `lastPc` assertions removed from `tests/machine/runtime_timing.test.ts`,
  `tests/cpp/frame_scheduler_test.cpp`, `tests/cpp/gx_gte_test.cpp`; the benchmark runner no
  longer reports `currentPc`/`lastPc`;
- fixtures that write registers into a just-entered frame first issue its entry word
  (`completeEntry` in `tests/helpers/cpu_execution.ts` and `tests/cpp/support/host_entry.h`):
  runtime_timing, geometry_store_deadline, studio/frame_scheduler and their C++ twins;
- save-state codec tests follow the removed fields.

Checks on `5117ae7ef`: `npx tsc --build .` clean; `npm test -- lua` 2359 pass, 0 fail; x86 CTest
80/80; the 12 machine contract files and 7 conformance suites against x86 and against ARM under
QEMU; ARM CTest 64 run with the same 2 environmental failures; cpu.cpp, dispatch.cpp and the
save-state codec pass `-fsyntax-only` with GCC 10.2.

## Second follow-up (2026-12-17)

- `MOVFI`/`MOVIF` are gone from the ISA, the three interpreters and the move-kind operand of the
  toolchain's `MOV`. `blua32.float_bits` and `blua32.float_from_bits` are the fast functions
  `FloatBits`/`FloatFromBits` (boot primitives `__bmsx_float_bits`, `__bmsx_float_from_bits`;
  TS, C++ and ARM `ffunc`). Both compilers resolve the member to the function value: the TS
  compiler as a static builtin, the BIOS compiler as a host literal (an upvalue of the loaded
  chunk). The call itself is an ordinary call; the member is also a value now.
- `MOVIS` stays: it is the only operation that makes a String value of a string id read from
  memory (struct string field: `LDW` then `MOVIS`). A string load kind of the memory opcodes
  would fold the pair into one instruction; not done.
- `math.min`/`math.max` of two single values compile to a comparison and a move again in the
  TS compiler (O2 and up). It emits ordinary opcodes, so every host runs the same ROM; the
  BIOS compiler does not do it yet. The counting `VARG` stays removed.
- Exception vectors (bc[1], admitted whole): same code on TS and C++ (ARM enters vectors
  through C++), the entry is `completeEntry`, the slow path of `FUNCF`/`FUNCV` itself, so there
  is no second prologue. The manual does not state this entry rule yet.

Checks: `npx tsc --build .` clean; `npm test -- lua` 2359 pass, 0 fail; x86 CTest 80/80; the 12
contract files and 7 conformance suites on x86 and on ARM under QEMU; ARM CTest 64 run, the same
2 environmental failures; scalar.cpp, dispatch.cpp and cpu.cpp pass `-fsyntax-only` with GCC 10.2.

Still not done: production core (LTO) build and a run of `2024` on the Mini; measurement.
