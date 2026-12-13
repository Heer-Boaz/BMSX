# Host cost per guest operation toward LuaJIT (decided 2026-12-07)

Problem: the host cannot keep up with the guest during construction bursts
(Pietious/Nemesis S/2025 boot and stage setup). Evidence and per-handler ARM
counts: [frame-spike-measurement-20261207.md](frame-spike-measurement-20261207.md).

Decision (user, 2026-12-07): remove every host-cost contract listed there,
except one. Heap records stay in guest RAM, addressed by guest address
(save states and rewind depend on it). Frame state does not need a mirror
for save states: a state may be captured at a safe boundary instead.

## Order

1. BIOS asset loader (cartlib/bin, cartlib/rom_dir). Done: position-passing
   decoder with presized tables (`table.create`, Lua 5.5 / LuaJIT
   `table.new`, new builtin 45 in TS and C++), names via
   `string.from_bytes`, id hashing four bytes per `string.byte` call (a
   memo was measured useless: each id is hashed once). Pietious boot, 12 s,
   TS profile: bin 1.41 M -> 0.97 M guest cycles, rom_dir 0.82 M -> 0.66 M,
   whole boot 19.84 M -> 19.22 M. Tests: emptycart bios_runtime (table.create),
   pietious_bin_decode_equivalence (old vs new decoder on every payload and
   metadata block of both ROMs), nemesis_s water_tape / harbor_animation /
   stage_window, pietious_aem_completion. Mini host A/B not yet measured
   (device unreachable after the old-ROM copies filled its tmpfs).
2. Calls, interpreter protocol after `vm_arm.dasc` BC_CALL/IFUNCF/RET:
   - done: no callee re-validation (`objectRecordAddress`/
     `dlmalloc_is_object`); `asClosure(value)` is the payload in TS and C++,
     also in the JIT call gates and coroutine entry. actor_update_calls
     23.14 M -> 22.09 M ARM instructions (-4.5%), checksum and guest cycles
     unchanged. Side effect to fix in step 5: GCC now outlines
     `TableRecord::stringNode` (59 instructions per call in that fixture);
   - done: prepared code and execution image reached from the closure
     without a per-call domain lookup or image latch: a call inside the
     latched domain reuses its image, a ROM prototype is a direct index
     (`closureVersion` / `closureVersionLane`), the image is latched only on
     change, and a same-domain return is one inline compare
     (`resumeFrameBank` / `switchFrameBank`). actor_update_calls
     22.09 M -> 20.56 M ARM instructions (cumulative -11.1%);
   - done (2c-1): the call/return path is straight-line code. Per-
     instruction ARM counts showed the 13 control-word stores were not the
     cost; the structure was: a FrameEntryControl marshalled through the
     stack into out-of-line initializeControl, and out-of-line
     acquireFrame/reserveFrame/Thread::write/publishDepth/leaveFrame/
     resumeFrameBank/hasControlFlag. Now inline with cold slow paths
     (bindNextFrame, growFrameStorage); a frame field read is one load off
     the bound control pointer (LuaJIT reads frame slots off BASE) instead
     of the four-instruction RAM-port path; RET takes LuaJIT BC_RET's shape:
     one Flags read, the root test is the missing caller node, results are
     copied inline, and protected/completion/thread-root/operator receivers
     leave for executeSpecialReturn. Protected is a frame-type bit
     (FRAME_PROTECTED, LuaJIT FRAME_PCALL): the word is written only for a
     protected target, and RET, the JIT return runtime and the sljit return
     gate test one Flags mask. LT/LE compare integers inline and leave for
     strings (BC_ISLT/vmeta_comp). The structural inlining is C++ host code
     generation; the Protected contract changed in TS and C++.
     actor_update_calls 20.56 M -> 17.89 M ARM instructions (cumulative
     -22.7%), field_loop 663.5 k -> 643.0 k; checksums and guest cycles
     unchanged. The harness's Ubuntu cross gcc enables
     -fstack-protector-strong by default (the Mini's Debian gcc-10 does not),
     so canary checks in pushFrame/executeReturn are harness-only cost;
   - done: frame entry/exit (C++) stores the depth, stack top and control
     words as plain stores followed by one history-epoch test
     (Thread::publishFrame -> recordWindowWrites) instead of a write-watch
     or history test per word: all lie in the window the C++ backend marks
     once per epoch, none is bus RAM. TS records history per write and has
     no window mechanism. TableRecord::stringNode is explicitly out of line:
     GCC's budget shift inlined it into runLoop, where it spilled ~20 values
     per GETFIELD (field_loop 643 k -> 686 k). actor_update_calls
     17.89 M -> 17.34 M (cumulative -25.1%), field_loop 642.9 k;
   - frame state: guest RAM already owns it (13-word FrameField control
     record per frame; host CallFrame nodes are views). The cost is writing
     13 words plus thread depth and stack top per call. LuaJIT writes one
     (the PC link) and derives the rest: caller base and wanted results from
     the caller's CALL word, framesize from the proto, MULTRES VM-wide,
     frame kind in the PC link's low bits. Save states at a safe boundary;
   - RET: special frames (protected, completion, resumer) as frame-type bits
     tested once, not RAM reads on every return.
   - done (frame continuation, C++): after a Lua-to-Lua CALL/RET the
     callee's first (or the caller's next) word is dispatched from
     dispatch_rebind_frame without the outer-loop fetch, as ins_call /
     BC_RET's ins_next do (vm_arm.dasc). Domain change, unbound code, the
     run's target depth and the HALT latch keep the full path. The register
     planes are loop locals (`regs`, LuaJIT's BASE) loaded with ip, so
     handlers no longer read them through `frame`. Placing the continuation
     in CALL/RET themselves made GCC 10 spill `frame` in every handler (MOV
     16 -> 17); with the shared block plus `regs` the production handlers
     are HEAD's size (MOV 16, GETFIELD 48, ADDVV 39). TS keeps one JS loop
     call per frame (its frame locals are the loop's arguments): no change.
     Runner (GCC 14 Thumb): actor_update_calls 15.58 M -> 15.38 M, but
     field_loop 546.6 k -> 557.4 k and scalar_loop 107.0 k -> 112.7 k
     because the grant spills there: ip, word, op, budget, frame, code,
     image and two planes exceed the callee-saved registers. Step 4 (one
     8-byte slot, one BASE) removes a plane. Mini 30-tick burst, production
     core, three interleaved runs (medians): 2025 256.5 -> 252.7 ms,
     Nemesis S 247.3 -> 245.8 ms, Pietious 626.9 -> 640.8 ms (run spread
     ~20 ms on both cores): neutral within noise. x86 not measured.
     Measured per call+return before this (runner): ~545 ARM instructions
     (pushFrame ~200, rebind+fetch ~140, executeReturn ~96, CALL/RET ~80,
     publish ~32) against ~45 for LuaJIT; in the Pietious burst the call
     path is ~11% of samples. pushFrame is a long tail (placement ~30,
     control words ~25, prologue ~30, admission ~15, ...), so the
     structural fix is steps 2c-2 and 4 together (decided 2026-12-07):
     frame as a link word in the value stack, 8-byte slots, BASE in a
     register, inline call/return.
3. Interpreter tariff per statically bounded group (basic block), like the
   JIT grant contract, instead of load/sub/store/test per instruction.
4. One 8-byte register/stack slot instead of separate tag and payload lanes
   (interpreter, JIT, GC scan, TS).
5. Done (dispatch shape): cpu.cpp is built as ARM code with
   --param=max-goto-duplication-insns=24 on 32-bit ARM GCC, like LuaJIT's
   ARM-mode VM: each handler ends in its own ins_NEXT-style dispatch instead
   of a branch to one shared Thumb block that ORs the interworking bit.
   ARM count: actor_update_calls 17.34 M -> 16.34 M, field_loop 643 k ->
   589 k. SNES Mini wall time, gcc-10 static runner, five interleaved runs
   (+-0.01 s): field_loop 2.17 -> 2.10 s, actor_update_calls 2.96 -> 2.79 s.
   Done (grant register): the scalar loop charges a loop-local budget and
   the member is its published copy (stored by publishScalarFrontier,
   loaded at fetch/RESUME), as the frame PC already was. Every path that
   lets a helper read or debit the grant publishes first. This replaced the
   per-handler `charged` copy and DISPATCH_NEXT_CHARGED. ARM: the budget
   lives in fp; MOV 18 -> 16 instructions; actor_update_calls 16.34 M ->
   15.76 M, field_loop 589 k -> 549 k. Mini, three interleaved runs
   (identical each round): actor_update_calls 7.31 -> 7.24 s (-1.0%),
   field_loop 2.78 -> 2.73 s (-1.8%). x86-64 (GCC 15, WSL): the local is
   spilled to the stack (five free callee-saved registers; rbp is the frame
   pointer), so a charge is still a memory RMW and the publish/load syncs
   are extra: runLoop +0.5% / -0.7% instructions (callgrind), wall time
   +0.6-0.8% over eight alternating runs. Kept: the Mini is the binding
   budget; the x86 register shape is open below.
   Remaining handler state: pinned RAM base, KBASE-style constant pointer,
   lane pointers (MOV still loads both register-plane pointers from the
   frame and the dispatch row from the stack), fewer live values; on x86
   the loop has one shared dispatch tail (max-goto-duplication has no
   effect there) and spills the grant.
6. Write watch and history recording as dispatch state: no test per record
   write while disarmed.
7. Guest loads/stores to RAM/ROM without the full bus path; MMIO and
   unmapped addresses keep bus semantics.

Each step: TS/C++ parity, LuaJIT source cited in the code, ARM count against
pinned LuaJIT, Mini burst A/B.

## Burst re-measured after steps 2-5 (SNES Mini, 45917112c)

Same fixture as the baseline (empty timeline, `--guest-ticks 30`, release
core with JIT + compiler worker), three runs:

| cart | baseline run_ms | now run_ms |
|---|---|---|
| Pietious | 605 / 605 / 657 | 629 / 631 / 685 |
| Nemesis S | 259 / 261 / 282 | 252 / 251 / 254 |
| 2025 | 266 / 283 / 284 | 267 / 269 / 264 |

The interpreter steps cut the fixtures' ARM instructions by about a third
(actor_update_calls 23.14 M -> 15.76 M) but leave the burst within run
spread. Two reasons, both found afterwards:

1. The fixtures and Mini A/Bs used the comparison runner (native blocks
   off, no LTO). The production core (native blocks, LTO, gcc-10) had a
   different loop: branchSource/branchTarget and targetDepth held three
   callee-saved registers, so `ip`/`word`/`op` were spilled and every
   handler branched to one shared 9-instruction dispatch with five stack
   accesses (MOV 32 instructions). LTO also dropped
   max-goto-duplication-insns. Fixed: branch tracking and the run target
   depth are CPU members (m_runStart/m_runSource/m_runTargetDepth), and
   cpu.cpp is compiled with -fno-lto. Production MOV 16 instructions with
   its own 5-instruction dispatch, 94 dispatch tails. Mini burst, five
   alternating runs, old/new core: Pietious 642/634 ms, Nemesis S 258/259,
   2025 266/266: no measurable change.
2. The perf-overflow sampler lost its re-arm after frame 55: frames 56-73
   had zero samples, so the earlier "breakdown" described frames 51-55
   (cart start) only. Replaced by a CLOCK_MONOTONIC POSIX timer sampler
   (1 ms, SIGEV_THREAD_ID to the main thread): 722 samples for 724 ms.

Pietious frames 52-74 with the timer sampler (684 samples, main thread
about 95% user time, almost no system time or page faults):

| category | share |
|---|---:|
| interpreter (runLoop 20.5%, call/return, publish, recording) | 32% |
| table (stringNode, newKey, resize, reinsertMapping, setOwn) | 17% |
| GC (traceTableEdges, step, markRecord) | 11% |
| JIT code 8% + gates/exits 7% | 15% |
| libc (mostly GPU pass), Mali, host gfx | 12% |
| allocation (dlmalloc, dispose_chunk) | 5% |
| other | 7% |

Cart start (frame 51, 43 ms): image activation, see the constant
resolution note above.

## Step 2c design: frame words written per call

Remaining per call+return outside the dispatch loop (actor_update_calls,
after 2b): pushFrame 93, executeReturn 43, initializeControl 35.5,
writeReturnValues 18, Thread::publishDepth 17, leaveFrame 16.5,
publishScalarFrontier 15, Thread::write 14, reserveFrame 11.5,
resumeFrameBank() 11, hasControlFlag 6, acquireFrame 4.5.

`FrameEntryControl::writeWords` stores 13 words per activation; the thread
record gets FrameDepth and StackTop. LuaJIT (`vm_arm.dasc` ins_call,
BC_RET*, `lj_frame.h`) stores one: the PC link in the callee's frame slot,
with the frame type in its low bits. Field by field:

| field | LuaJIT source | stored only when |
|---|---|---|
| Closure | func slot | always |
| Pc | PC (saved at the next call) | always |
| StackBase | BASE | always |
| Flags (bank, kind) | frame type bits | always |
| Function | `LFUNC->pc` -> proto | never: closure prototype |
| CallSite | caller PC - 4 | never: caller's Pc - 4 |
| StackCapacity | `pt->framesize` | the window grew past the prototype |
| ReturnBase/Count | caller's CALL word (RA, RB) | implicit/builtin-initiated entry |
| VarargBase/Count | FRAME_VARG delta | vararg prototype |
| Protected | FRAME_PCALL type | protected frame (flag bit) |
| Top | MULTRES (VM-wide) | open producer (unchanged) |

Readers (C++ interpreter, JIT admitted frames, GC frame scan, debugger
builtins, save state, TS) derive the field through one accessor per field,
which tests the flag. RET then reads Flags once and takes the fast return
unless a special-frame bit is set.
