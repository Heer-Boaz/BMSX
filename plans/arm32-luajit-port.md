# ARM32 interpreter: source map for review

Compare [the vendored VM](../third_party/luajit/src/vm_arm.dasc) (Git tree
`08b6b9343928584ba1e650c3b56d0187a258ed05` of `third_party/luajit`) with
[the BMSX backend](../machine/cpp/machine/cpu/interpreter/arm32/). Names
below are search anchors in those two directories. A passing guest case
does not establish that the same code runs.

## What to compare

| LuaJIT source | BMSX source | Relationship and differences to check |
|---|---|---|
| `src/host/minilua.c`, `dynasm/dynasm.lua`, `dynasm/dasm_arm.*` | `machine/cpp/cmake/arm32_vm.cmake`, `buildvm.c` | Uses the vendored tools directly. The host ELF assembly writer is a subset, not LuaJIT's full buildvm. `offsets.cpp` uses the target compiler's layout. |
| `src/host/buildvm.c:sym_insert`, `buildvm_asm.c:emit_asm_label`, `vm_arm.dasc:.globalnames` | `buildvm.c:sym_insert/emit_asm_label`, `vm_arm.dasc` | Sort PC and named labels from DynASM, omit private _Z labels and size hidden ELF functions from adjacent offsets. Inspect an unstripped ARM binary with e.g. `arm-linux-gnueabihf-objdump -d --disassemble=bmsx_fff_res`. Use `bmsx_BC_` for ordinary opcodes, `bmsx_BC_CHAIN_` for chained ones, `bmsx_ff_` for fast functions. A symbol covers one block up to the next label, not every continuation taken by that opcode. |
| `vm_arm.dasc:6,250,4814`, `dynasm/dasm_arm.h:dasm_link` | `vm_arm.dasc:.section code_op, code_sub` | DynASM places opcode bodies before the separate fast-function, continuation and shared subroutine section. BMSX retains a single AAPCS entry at offset zero and one EHABI unwind record. |
| `lj_dispatch.h:GG_State`, `lj_dispatch.c:lj_dispatch_init`, `lj_bc.h:lj_bc_ofs` | `scalar_window.h:ArmState`, `dispatch.cpp:ArmState::ArmState`, `buildvm.c:bmsx_bc_ofs` | The assembler emits 16-bit offsets. Build the target addresses once per CPU and access the adjacent VM fields at negative DISPATCH offsets. No duplicate hook/JIT table: BMSX observation uses the portable loop. |
| `vm_arm.dasc:21–38,115–148`, `ins_NEXT1..3` | `vm_arm.dasc`, `ins_next1..3`, `ins_decode` | Replicated byte/word fetch, dispatch lookup, A/D decode, indirect branch. Same MASKR8 (r4), KBASE (r5), PC (r6), DISPATCH (r7), BASE (r9) and operand registers. RA/RB/RC decode byte offsets with the same shifted ANDs; counts and frame records still use slots. r8 holds the guest grant rather than LREG. Guest debit, block stops and observed/refreshed instructions are additional work. |
| `BC_MOV`, `BC_KNUM`, `ins_arithpre`, `BC_TGETS`, `BC_IFUNCF`, `BC_RET_Z` | `scalar.dasc:reg_load/ins_arithpre`, `tables.dasc:tgets`, `control.dasc:branch_next`, `vm_arm.dasc:vm_enter` | Load KBASE on entry, transfer and resume. Read constants directly from r5. BLua32 uses tagged eight-byte slots for string and number constants alike. The prototype is addressed from DISPATCH for frame links, guest PC translation and varargs, not derived from a header preceding the words. |
| `BC_CALL`, `ins_callt`, `BC_IFUNCF`, `BC_IFUNCV` | `calls.dasc`, `lua_target`, `call_entry`, `link_frame`, `relocate`, `enter` | Fixed arguments stay in place. The variadic loop moves formals, clears old slots and pads missing arguments. BLua32 has no function-header opcode: entry is part of CALL. Prepared-code lookup and the packed caller index replace the host PC in a link. |
| `vm_growstack_l` (396), `lj_state.c:lj_state_growstack` | `calls.dasc:vm_growstack_l`, `dispatch.cpp:ScalarWindow::growStack` | Save before growth, reload BASE, retry entry with callee and argument count retained. BMSX publishes the caller before installing the link; the register reservation and GC belong to the guest heap. Pending atomic marking requires published entry. |
| `vm_growstack_c` (391), `fff_fallback` label 5 | `fast_functions.dasc:vm_growstack_c/fff_retry`, `dispatch.cpp:ScalarWindow::growStack` | On a known open byte range or pair, grow the actual receiver, reload BASE, function and argument count and retry the fast function. Do not reissue ITERN or resolve __call again. BLua32 does not pre-reserve LUA_MINSTACK for arbitrary C code. The published fault debit includes the builtin. A pending atomic phase completes through the runtime. |
| `BC_VARG` (4297), especially label 7 | `calls.dasc:BC_VARARG`, `ScalarWindow::growStack` | Copy arguments from below the upper link. Preserve the source delta and slot bounds across growth, reconstruct pointers from relocated BASE. BLua32 also exposes the argument count as a separate operand. |
| `BC_FORI`, `BC_IFORL`, `vmeta_for` (904), `lj_meta.c:lj_meta_for` | `control.dasc:BC_FORPREP/BC_FORLOOP/vmeta_for`, `numeric_for.cpp` | Use the step sign to select the comparison and terminate on signed overflow. The external coercion applies Lua 5.5 bounds: an integer initial value and step keep integer iteration, and an out-of-range limit can reject entry. Use its entry decision instead of redispatching FORI. |
| `math_round` (1379), `ff_math_abs` | `scalar.dasc:math_round/ABS`, `fast_functions.dasc` | Left-align the significand, split off the discarded bits and use the sign to adjust floor/ceil. Keep the small-magnitude, nonfinite and signed-limit paths in ARM. BLua32 has only one binary32 word; above the signed limit no fractional bits remain. ROUND uses the first discarded bit for ties away from zero. Integer ABS wraps rather than promoting on overflow. |
| `lib_math.c:math_abs`, `lj_lib.c:lj_lib_checknumber/lj_lib_checknum`, `fff_fallback` | `fast_functions.dasc:math_retry/fff_checknum`, `value.cpp:checkMathNumber` | Retry ABS, FLOOR, CEIL or ROUND after numeric coercion. Unlike LuaJIT dual-number abs, a string enters as a float, including a spelling such as "-3". Unlike FFH_RETRY, return that operand in CARG12, not an overwritten argument slot: the same body serves a register opcode whose input can stay live. Keep the effective CALL (including ITERN) and charge only once. |
| `BC_RET`, `BC_RETV2_Z`, `vm_returnp` (259), `ff_pcall`, `ff_xpcall` (1217) | `calls.dasc:link_frame/vm_returnp`, `calls.inl`, `calls.ts` | Follow the vararg delta and read A/C from the caller. Direct Lua bodies use the ordinary stack with a protected link; xpcall exchanges target and traceback. Reserve the first result for true before copying and padding. No helper call or second stack record on this ARM path. Unlike LuaJIT, nil below the link identifies pcall, a function identifies xpcall, an Integer names a runtime continuation. |
| `lj_frame.h:frame_ispcall`, `lj_err.c:err_unwind/errfunc` | `frames/thread_record.h:FrameCursor`, `interpreter/close.cpp` and TS counterparts | Walk links to the nearest protected body, runtime catch or host boundary. The traceback is a live stack root. Guest code may suspend: a Lua 5.5 close continuation keeps the catch slot as a stack index, not a pointer. Builtin/implicit targets, nested protected builtins, pre-entry faults and active error handlers still need runtime records. |
| `vm_return` label 8 (333), `BC_RET_Z` | `calls.dasc:admit_results/vm_growstack_ret`, `Thread::reserveRegisterWindow` | Grow, reload the relocated base and resume result placement. LuaJIT needs this for padding C results. BLua32 also has dynamically sized Lua receivers: keep both bases as a delta and reserve before overwriting either link. Both normal and protected returns can use this path. |
| `BC_UCLO`, `BC_FNEW`, `lj_func.c` | `control.dasc:BC_JMP`, `vm_arm.dasc:check_open`, `calls.dasc:BC_CLOSURE`, `CPU::newLuaFunction` | Direct calls to close the open prefix and bind captures. BLua32 also has close methods and writable BIOS load records. |
| `BC_USETV` (3535), `lj_gc.c:lj_gc_barrieruv` | `scalar.dasc:BC_SETUP`, `GcHeap::writeBlackClosedValue` | Store through the cell reference, then test black, closed and collectable. BMSX delegates the target color to the collector: it marks on remark, otherwise it requeues the cell. Global banks use `writeRoot`, not LuaJIT's environment tables. |
| `BC_TSETM` (4057), `lj_tab_reasize` | `tables.dasc:BC_SETLIST`, `TableRecord::writableArray` | Copy pairs up to MULTRES. Resize and rejoin the same loop. Unlike LuaJIT, BASE can move in the allocator. Record a watched range and apply the table barrier before copying; neither action is repeated per element. |
| `BC_CAT`, `cont_cat` (562), `BC_CAT_Z`, `lj_meta.c:lj_meta_cat` | `calls.dasc:BC_CONCAT`, `BC_CONCATN`, `cont_cat`, `BC_CAT_Z`, `interpreter/concat.cpp` | Put the first returned value after the unread prefix and re-enter the same suffix operation without reissuing CAT. BLua32 counts operands, so shorten C in INS only. The noncontiguous two-source form and the last pair use `cont_ra`. Another Lua method can enter directly through `vmeta_binop`. If it cannot issue its first word, publish the interrupted RET instead of attributing the stop to a second CAT. |
| `BC_TNEW`, `BC_TDUP`, `BC_TGETV`, `BC_TGETS`, `BC_TSETS`, `BC_ITERN`, `lj_tab.c` | `tables.dasc`, `hash.dasc`, `iteration.dasc`, `values/table.cpp` | Shared allocation, probes, chain traversal, newkey and barrier. Inspect RAM and ROM separately; not all lookup or metamethod paths are native. |
| `BC_ISNEXT`, `BC_ITERN`, `BC_ITERC` (4178), `ff_next` | `iteration.dasc`, `calls.dasc:check_call`, `fast_functions.dasc:non_lua` | Walk array then nodes by index, or copy state, control and callable to the CALL window. The builtin uses the same fast-function row as CALL. As in `vm_IITERN`, consume the adjacent ITERL displacement directly for a key or skip it on exhaustion. BLua32 also permits unpaired instructions, arbitrary result counts and a Lua 5.5 closing slot. Consume only a prepared ITERL of the same A, at its own PC and debit. Stepping and observed instructions dispatch separately. |
| `vmeta_call` (875), `lj_meta.c:lj_meta_call` (517) | `calls.dasc:vmeta_call`, `ScalarWindow::metaCall`, `table_ops.cpp:prepareTableCall` | Save the caller, resolve the method and shift arguments in the shared runtime helper, reload the function and re-enter CALL. Lua 5.5 permits chained receivers. The stack can move. A count beyond the B operand or pending atomic collection finishes on the published frame without repeating lookup. |
| `vmeta_tgetv` (604), `vmeta_tsetv` (669), `lj_meta.c:lj_meta_tget/tset` | `tables.dasc:vmeta_tget/vmeta_tset`, `table_ops.cpp:ScalarWindow::metaGet/CPU::storeTableIndex`, `TableRecord::finishIndex/resolveAssignment` | One extern per slow read, returning a value pointer or null for a call. The pointer names the VM lookup slot, not a node: results can come from guest ROM. SELF retains the original receiver even after forwarding. ARG5 carries the probed hash slot on stores. The C++ store path itself writes the value or prepares the call. |
| `vmeta_comp`, `vmeta_equal`, `vmeta_arith_vn/nv/vv`, `vmeta_len`, `lj_meta.c` | `control.dasc`, `scalar.dasc`, `comparison.inl`, `table_ops.cpp` | Pass the original operands. Comparisons return false, true or a transfer. BLua32 may skip a non-branch instruction. |
| `lj_meta.c:mmcall` (111), `vmeta_binop` (823), `vmeta_tsetv` | `table_ops.cpp:ScalarWindow::mmcall`, `calls.dasc:vmeta_binop/vmeta_newindex/link_pc` | Prepare continuation, function and operands at the caller's top. ARM installs the return PC and enters IFUNCF/IFUNCV. BLua32 uses four guest control slots and passes the prepared prototype through the dispatch state instead of returning a new BASE. Fixed callees need space only for formal arguments. Stack growth, unprepared methods and builtin/table targets enter through the runtime. |
| `cont_dispatch` (532), `cont_ra`, `cont_nop`, `cont_condt/f` | `calls.dasc:cont_dispatch`, `control.dasc:cont_jump/ins_compare` | Restore the caller from the real link, supply nil for zero results, store, discard or branch on the first result. Rejoin vmeta_comp for a matching predicate. Read D directly for a plain JMP, not for a closing or observed word. BLua32 saves a guest receiver and interrupted MULTRES, not a host continuation pointer. RET and JMP can stop at separate guest boundaries. |
| `lj_gc.c:lj_gc_step_fixtop`, `SAVE_PC` | `vm_arm.dasc:save_vm`, `dispatch.cpp:fixArmStack`, `gc_heap.cpp:step` | Save PC and BASE before allocating. Publish the live guest frame at collection or fault. Guest stack relocation and C++ exception unwind differ from LuaJIT's C frame. |
| `fff_restv`, `fff_res1`, `fff_res` (1459), `fff_fallback` (1961), `lj_lib.h:FFH_RES` | `fast_functions.dasc`, `calls.inl:executeBuiltin`, `cpu.cpp:runBuiltinFunction`, `builtins/builtin_values.h` | Synchronous handlers place selected results over the callable and return nresults+1 in CRET1. Reload BASE, shift by three and compare to the caller's requested count. ARM pads nil and continues at PC without re-entering the frame. BLua32 selects with C, only open calls set MULTRES, and a discard must not overwrite the caller. Protected, implicit and growing destinations still require runtime placement. Zero means runtime completion or transfer here, **not** LuaJIT's retry. |
| `lib_string.c:string_byte`, `lib_base.c:select` | `fast_functions.dasc:ff_results`, `cpu.cpp:runBuiltinFunction`, `builtins/string_library.h:StringRange` | A byte slice and a selected argument tail do not materialize a result list. The runtime can write either range at the receiver and return FFH_RES. Unlike upstream, ARM also handles multiple bytes and integer select directly. |
| `ff_string_sub` (1783), `lib_string.c:string_sub`, `lj_lib.c:lj_lib_checkstr/lj_lib_checkint` | `fast_functions.dasc:fff_checksub/ff_sub_range`, `StringRange::checkSub` | The runtime only coerces the string and raw endpoints. Rejoin the ARM range operation with str/start/end in CARG1/CARG3/RB. Unlike FFH_RETRY, use the three host scratch words, not writes to inspectable guest registers. Integer conversion must be exact. Capture both indices before formatting a number can move the argument stack. Keep the source ID for an allocating slice; a full slice retains the original ID. |
| `ff_tostring` (1106), `lj_strfmt.c:lj_strfmt_number` | `fast_functions.dasc:ff_tostring`, `values/value.cpp:internNumber` | Return strings unchanged, format and intern numbers through a collecting extern. The native formatter writes BLua32 int32/binary32 text. The BIOS owns the public tostring function and method call. |
| `coroutine_resume_wrap` (1251, loop 5), `coroutine_yield` (1364), `vm_resume` (420), `vm_returnc` (272) | `coroutine.dasc`, `calls.dasc:BC_RET`, `dispatch.cpp:ScalarWindow::switchThread` | First entry, suspended resume, yield and the bottom-frame RET share the indexed pair-copy loop. Save the receiver, switch stacks, prepend success on yield or RET, adjust results and dispatch the resumed PC. Unlike LuaJIT, BLua32 stores the resumer in guest RAM, not in nested host C frames: a snapshot may separate resume and yield. The runtime owns the initial detached frame, physical stacks, exception/closing boundaries and rewind. |
| `ff_pcall/ff_xpcall` → `vm_call_dispatch`, `coroutine_resume_wrap` label 7 → `vm_returnp` | `cpu.cpp` / `cpu.ts:invokeProtectedTarget`, `runBuiltinFunction`, `returnToResumer` | A protected builtin enters the same builtin dispatcher as an ordinary call. A suspended implicit open receiver names its protected record, not a MULTRES window. Prepend the resume status inside the protected tuple: a failing thread can produce `true, false, error`. This is runtime control flow on ARM too, **not** an assembly-to-assembly transfer. Test the actual primitives: the public BIOS wrappers introduce a Lua frame. |

## Not equivalent

- `vm_inshook` (2050–2075) restores both INS and OP for static redispatch.
  BMSX restores both in the portable handlers (`opcodes.inl` and `opcodes.ts`).
  A sparse observer replaces the opcode in the dispatch copy, not the
  source. Fetch that word before invoking the observer: it observes the
  admitted instruction. There is no Lua hook yield or tracing.

- As in `coroutine_resume_wrap` label 9, yield and bottom-frame return can
  grow the resumer and continue the copy. `switchThread` publishes status
  before a collecting reservation and roots the source until it can reload
  BASE. Argument overflow on resume still goes to the runtime as upstream.
  Implicit destinations and error delivery also use the runtime.
  There is no separate `coroutine_wrap_aux` builtin in BLua32. The BIOS
  wrapper in `machine/bios/coroutine.lua` closes a failed thread before
  propagating its error.
- In the generated A32 dispatch table, the only ordinary bytecodes whose
  initial address is `done` are STWORDS, MFC0, MTC0, RFE and HALT.
  These are BMSX bus and processor-control operations. This is **entry**
  coverage only. In particular CALL, RET and vmeta_call still exit on
  unprepared code, some protected transitions or a pending GC atomic
  phase during stack growth.
- The builtin row is not LuaJIT's library surface. For instance LuaJIT's
  `assert`, `pairs`, `ipairs`, `tonumber` and `math_min/max` fast functions
  have no corresponding native entry in BLua32. Inspect `machine/bios/base.lua`
  and `machine/bios/math.lua` when comparing those programs. Being in the
  BIOS does **not** by itself justify additional instructions.
  Conversely, the normal runtime entries for error, coroutine creation,
  status and yieldability, table creation, packing and concatenation,
  random draws and seeding correspond to LuaJIT C functions, not missing
  ARM handlers. See `LJLIB_CF` in `lib_base.c`, `lib_table.c` and
  `lib_math.c`. This classifies dispatch, not the work inside them.
  `FF_CoroutineRunning` is a BMSX addition: LuaJIT implements it in C
  (`lib_base.c:584`).
- LuaJIT's BC_CALLT/BC_CALLMT reuse a frame. BLua32 does not have those
  bytecodes. An open CALL followed by RET is not an equivalent port.
- This is the interpreter, not LuaJIT trace recording, JIT compilation or FFI.

## Acceptance after the port

Use the [matched QEMU harness](../tests/benchmarks/luajit_compare/README.md)
with LuaJIT compilation disabled. Check identical work and results first.
For each excess, identify the actual instruction sequence, its execution
count and the observable console requirement it implements. An existing
layout, a compiler choice or a passing test isn't that proof. Treat any
unexplained excess as an implementation defect. Physical Mini frame times
are a separate check, not a substitute for this comparison.
