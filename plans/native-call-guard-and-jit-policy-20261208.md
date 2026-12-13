# Host work of calls, tables and strings; the native call guard; JIT policy (2026-12-08)

Base: `998b9e782` plus the working-tree change described in "The open-capture guard".
Tools and raw outputs are outside the repository (session scratchpad and
`~/.cache/bmsx/guest-profile-20261208/`). Instruction counts on ARM come from the LuaJIT
comparison harness (`tests/benchmarks/luajit_compare/`, QEMU `-cpu cortex-a7`); x86 counts from
callgrind with the compiler worker off; times from the SNES Mini with the production core
(worker on, LTO).

## Same Lua input on four engines (ARM instructions per item)

Per item after subtracting the same loop without the operation. No open capture on the thread.

| Operation | LuaJIT interp | LuaJIT JIT | BMSX interp | BMSX native |
|---|---|---|---|---|
| loop iteration (ADD + FORLOOP) | 36 | 6.7 | 88 | 8.8 |
| Lua call + return | 75 | ~0 | 343 | 8 |
| call with 3 arguments | 118 | 2 | 409 | 10 |
| method call through `__index` + field read | 309 | 2 | 703 | 130 |
| field read | 58 | 2 | 140 | 1 |
| cold caller, hot callee (250 call sites, no loop) | 109 | 143 | 409 | 878 |
| `{}` stored in an array | 407 | 115 | 732 | 596 |
| `{}` + 7 new string keys | 2,534 | 4,923 | 7,053 | 4,349 |
| constructor with 7 fields | 463 | 2,731 | 4,445 | 1,220 |
| `{a, b, c, d}` | 303 | 373 | 1,533 | 880 |
| append `t[#t+1] = i` | 228 | 75 | 577 | 311 |
| `string.format('%s.%d', …)` | 866 | 295 | 39,064 | 42,659 |
| plain `find` + `match` with two captures | 1,866 | 1,620 | 73,300 | 60,130 |

- Interpreter call + return: all 343 instructions are inside `runLoop` (CALL handler 96 + window
  switch 21, RET handler 126 + 21, the GETUP and two MOVs of the call site, dispatch).
- A new-key store without growth costs about 530 instructions ((4,445 − 732) / 7); NEWT's size
  hint already removes the rehashes (7,053 without it).
- `string.format` is 372 guest words, 11 Lua calls and 23 builtin calls per call; `find` + `match`
  1,341 words, 43 Lua calls, 85 builtin calls. The BIOS library in guest Lua is the cost, not the
  call path alone.
- The native method call is 130 instructions of generated code: the upvalue load, the missed probe
  in the object, the `__index` probe in the metatable, the probe in the class and the field probe
  are repeated on every lap. LuaJIT hoists them (2 instructions).

## The open-capture guard

Since `8b8341de9` (2026-12-07) a CALL refuses a callee register that is an open capture. The
interpreter fast path compares the highest open capture with the callee register
(`CPU::enterLuaCall`, `thread.openSlotTop() >= calleeBase`). The generated guards of the inlined
call (`sljit/inline_call.cpp`), the fixed resident call gate (`sljit/fixed_call_gate.cpp`) and the
closing JMP (`sljit/lowering.cpp`) tested `ThreadField::OpenHead != 0` instead: any open capture
on the thread. A cart's entry module runs its game loop forever, so its captured locals are open
on the main thread for the whole game. Every inlined call then left its trace, the callee ran as a
root trace of its own, and every return was a "Return / transfer / no-entry" stop (census on a
400-lap call loop: 225,850 stops in 16 frames, one per call). The LuaJIT comparison fixtures have
no open capture and did not show it.

LuaJIT reference: `lj_func.c` `lj_func_closeuv` (the open list is ordered by level, so its head
decides alone), `vm_arm.dasc` `BC_UCLO` (tests `L->openupval` before the call), `lj_record.c`
(`BC_UCLO` is not recorded: a LuaJIT trace has no closing jump). LuaJIT has no test at a call; the
frame-slot rule is the BMSX departure documented in `cpu_calls.inl`.

Change: `sljit/thread_layout.h` `emitOpenCaptureAtOrAbove` loads the head capture's slot address
and compares it with the callee register (call) or the closed level (JMP). A thread without an
open capture still takes one load. The TS backends had the same coarse test only at the closing
JMP (`Thread.hasScopeExitWork`); it now takes the closed level. Guest cycles are unchanged
(units per phase identical in the old core, the new core and the interpreter).

ARM instructions per lap, one capture open below the callee register:

| Fixture | before | after | BMSX interp | LuaJIT interp / JIT |
|---|---|---|---|---|
| call + return | 1,142 | 16 | 371 | 75 / ~0 |
| call with 3 arguments | 1,236 | 18 | 437 | 118 / 2 |
| method call | 1,322 | 138 | 731 | 300 / 2 |
| closing JMP per lap (capture below the level) | 830 | 25 | 153 | 68 / 75 (not compiled) |

The precise guard costs 8 instructions per inlined call while a capture is open, 1 on a closing
JMP without one.

Saturated frame on the SNES Mini, ms above an idle frame:

| Phase | JIT before | JIT after | interpreter |
|---|---|---|---|
| arithmetic loop | 0.9 | 1.0 | 7.3 |
| field reads | 0.8 | 0.3 | 7.3 |
| call, empty callee | 19.8 | 0.6 | 8.0 |
| call, 3 arguments | 17.3 | 0.4 | 7.0 |
| method call | 17.8 | 1.7 | 9.5 |
| 250 straight-line calls in a hot unit | 15.1 | 0.7 | 7.1 |

## Real games

x86, Pietious, million instructions attributable to guest CPU execution (interpreter loop,
tables, heap/GC, strings, builtins, generated code, JIT compile, record and transitions). The
last column leaves compile out, as with the worker.

| Core | startup, frames 50–95 | without compile | play, frames 900–1100 | without compile |
|---|---|---|---|---|
| interpreter only | 279.0 | 279.0 | 89.8 | 89.8 |
| JIT before the fix, hot 56 | 408.0 | 317.1 | 103.5 | 92.9 |
| JIT fixed, hot 56 | 426.9 | 317.2 | 78.1 | 60.1 |
| JIT fixed, hot 560 | 319.2 | 286.1 | 78.4 | 62.6 |
| JIT fixed, hot 2800 | 304.8 | 293.5 | 68.7 | 61.5 |
| JIT fixed, hot 8000 | 289.6 | 289.3 | 88.1 | 75.2 |
| JIT fixed, hot 20000 (nothing compiles) | 289.7 | 289.5 | 100.2 | 100.2 |

"hot N" is `NativeTraceHotCounts::HotLoop` with `PenaltyMin` scaled alike (experiment builds;
the repository value is 56). Startup at hot 56: compile 109.7 M for about 400 traces, transitions
74.0 M for about 32,000 native-to-interpreter episodes. A JIT core that compiles nothing still
does 4% (startup) and 12% (play) more work than the interpreter-only core.

Interpreter-only startup window by owner: interpreter loop 104.5 M, table stores and lookups
78.5 M, allocation and collection 68.8 M, strings 18.3 M, builtins 8.9 M.

SNES Mini (two or three runs each; run-to-run spread of the play average is about 0.4 ms):

| Core | Pietious startup, 32 frames | frames over 20 ms | Nemesis S startup | Pietious play avg | Nemesis S play avg |
|---|---|---|---|---|---|
| interpreter only | 533 ms | 7–8 | 302–306 ms | 6.4–7.1 ms | 5.4 ms |
| JIT before the fix, hot 56 | 668 ms | 14 | 346 ms | 7.1–7.8 ms | 5.9 ms |
| JIT fixed, hot 56 | 670 ms | 14 | 347–354 ms | 7.0–7.8 ms | 5.9–6.1 ms |
| JIT fixed, hot 560 | 614 ms | 9–10 | 316 ms | 6.8–7.4 ms | 5.8–6.1 ms |
| JIT fixed, hot 2800 | 577 ms | 9 | 315 ms | 6.7 ms | 5.7–6.0 ms |
| JIT fixed, hot 20000 | 566 ms | 8 | 315 ms | 6.5 ms | 5.5 ms |

Late play windows on the Mini (Pietious frames 1700–2100, Nemesis S 600–980, both before the
end of the recorded input; two runs). "main" and "process" are the CPU time of the main thread and
of the whole process in the 32 slowest frames.

| Core | Pietious avg | main / process | Nemesis S avg | main / process |
|---|---|---|---|---|
| interpreter only | 6.23 ms | 7.7 / 8.3 ms | 5.43 ms | 6.8 / 7.4 ms |
| JIT fixed, hot 56 | 6.69–6.74 ms | 8.5 / 9.9 ms | 6.00–6.41 ms | 7.9–8.2 / 11.1–11.4 ms |
| JIT fixed, hot 2800 | 6.55–6.58 ms | 8.1 / 8.9–9.1 ms | 5.71–5.73 ms | 7.4 / 9.1–9.2 ms |
| JIT fixed, hot 20000 | 6.43–6.45 ms | 8.0 / 9.0–9.1 ms | 5.45–5.46 ms | 6.9 / 7.5 ms |

The main thread's CPU time equals its run time in every core: it does not wait for the worker,
it does more work. The worker is still compiling in late play (`--profile-native-compilation`,
hot 56: Pietious 34 regions in 400 frames, Nemesis S 157 in 380; main-thread discovery 0.005 and
0.027 ms per frame). Live generated code at hot 56 is 2.19 MB (Pietious) and 1.60 MB (Nemesis S),
at hot 2800 1.14 and 0.83 MB; late regions emit 80–87 bytes of ARM code per source instruction.

Main-thread PMU counts on the Mini (Cortex-A7 raw events, user space, multiplexed and scaled;
`LD_PRELOAD` counter opened before `main`). The window is the difference between a run to the
window's end and a run to its start, per frame, mean of two rounds:

| Game, core | cycles | instructions | IPC | L1I refills | L2 refills | branch mispredicts |
|---|---|---|---|---|---|---|
| Nemesis S, interpreter only | 5.72 M | 1.52 M | 0.27 | 19.5 k | 9.7 k | 25.5 k |
| Nemesis S, JIT hot 56 | 6.86 M | 1.33 M | 0.19 | 24.8 k | 13.4 k | 19.2 k |
| Nemesis S, JIT hot 2800 | 6.20 M | 1.42 M | 0.23 | 23.5 k | 11.7 k | 22.5 k |
| Pietious, interpreter only | 7.17 M | 2.84 M | 0.40 | 15.8 k | 10.3 k | 46.1 k |
| Pietious, JIT hot 56 | 7.87 M | 2.59 M | 0.33 | 20.4 k | 13.1 k | 38.0 k |
| Pietious, JIT hot 2800 | 7.95 M | 2.63 M | 0.33 | 16.2 k | 11.6 k | 37.1 k |

Compiled code removes 7–13% of the main thread's instructions and adds 13–38% L2 refills; the
cycles rise by 8–20%. The whole frame runs at 0.2–0.4 instructions per cycle in every core, so
on the A7 memory traffic, not the instruction count, sets the frame time. x86 instruction counts
(callgrind) do not predict the Mini for this reason. Not yet separated: the share of the
generated code's footprint, of the region data read at entries and exits, and of the worker
compiling beside the main thread in the shared 512 KB L2.

Reading: the guard was the whole cost of a native call, and saturated call loops are now 4–15
times faster than the interpreter on the Mini. The two games do not spend their frames in such
loops. On the Mini each step towards compiling less made both games faster, at startup and in
late play, and the interpreter-only core is the fastest everywhere. Instruction counts on x86 put
the main-thread CPU work in play a third below the interpreter; on the Mini the main thread does
more work with compiled code, not less.

## Decisions (2026-12-09, user)

- The SNES Mini core is built without native blocks. The measurements above are the reason:
  on the A7 the compiled code's memory traffic costs more than the instructions it saves, for
  these games at startup and in play. Work on the Mini goes to the interpreter (TS and C++).
- Table constructors with constant keys get a template instruction modelled on LuaJIT `BC_TDUP`,
  with a tariff of its own.
- `string.format`, `string.find` and `string.match` become host builtins with fixed tariffs.
- The open-capture guard fix is committed.

## Open findings

- Native record constructors charge too little. `keep[i] = { 7 fields }`, 256 laps: the
  interpreter debits 176,164 cycles per call, the native tier 45,092 (688 against 176 per lap:
  eight 64-cycle stores are missing). Owners: `jit/ir/record_fusion.cpp`, `jit/ir/region.cpp`
  (`baseCycles`), `jit/ir/exit_planning.cpp`, `sljit/table_allocation.cpp`.
- `npm test -- frame-evaluation-parity` fails in the TS compiler ("function or expression too
  complex"); `npm test -- gc-stress` fails on the TS interpreter with fault reason 1 before the
  native runner starts. Both fail without the change above.

## Checks run

- `npm run test:exec -- ctest --test-dir build-cpp-tests -R` for `bmsx_cpu_shared_stack_tests`
  (also in `build-cpp-tests-interpreter`), `bmsx_cpu_compiled_link_tests`,
  `bmsx_cpu_save_state_replay_tests`, `bmsx_cpu_table_metamethod_tests`,
  `bmsx_cpu_nominal_costs_tests`: pass.
- `npm test -- tests/machine/cpu_compiled_scope.test.ts cpu_shared_stack.test.ts
  cpu_compiled_continuation.test.ts cpu_compiled_blocks.test.ts cpu_frame_chain.test.ts
  cpu_published_state.test.ts`: pass.
- `npm test -- coroutines` (interpreter build), `coroutines --compiled` and `table-iteration`
  (native release build): pass.
- `npm test -- machine`: all files pass (0 failures). `npm run test:exec -- ctest --test-dir
  build-cpp-tests`: 107 of 107 pass.
- New tests: `capturedCalleeRegisterInWarmLoop` (C++; fails on the compiled path when the guard
  compares with `>` instead of `>=`) and the scope-level test in `cpu_compiled_scope.test.ts`
  (fails on the same mutation of `hasScopeExitWork`). `capturedCalleeRegister` is called again,
  funded from the price table.
- Not run: `npm test -- suite`, the conformance suites other than those named, the toolchain,
  hosts and studio areas.
