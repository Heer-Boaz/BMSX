# Execute BLua32 bytecode in place

Decided 2026-12-15. Base: `0aacd978c`. Reference: `third_party/luajit/src/`
`lj_obj.h` (GCproto, GCfuncL, MRef), `lj_parse.c`, `lj_func.c`,
`lj_dispatch.c` and `vm_arm.dasc`. Status: implemented on TS, C++ and
ARM32 and merged; see Status and Open below.

## Contract

1. A prototype and its bytecode are one allocation in guest memory.
   `IFUNCF/V` is `bc[0]`. The ROM linker and the BIOS compiler emit the
   final words, including `RET0/1`. The machine keeps no second copy.
2. `LFUNC.pc` is the guest address of `bc[0]`. Guest memory is one
   contiguous host range, so C++ and ARM translate with one fixed base
   and PC is a pointer, as in LuaJIT. Hosts place system ROM, RAM and
   cart ROM inside that range; no per-region table. Frames keep guest
   PCs, never host pointers.
3. ROM and RAM functions use the same entry and return path.
4. Bytecode is trusted, as in LuaJIT. No per-word runtime verification.
   Malformed ROM or overwritten RAM code may crash the host (accepted).
5. Observation and stepping switch the dispatch table, as in
   `lj_dispatch_update`. They do not patch code words.
6. Live compilation by the BIOS stays. It is ordinary game code, not only
   `load()`: cartlib AEM, timelines, input programs and `event_matcher`
   use `function_builder` and `compile_syntax`.
7. A RAM prototype is a GC object in the guest heap, like `GCproto`:
   header, bytecode and constants in one allocation. The collector marks
   it from `LFUNC.pc`, and its constants and child prototypes from it.
   ROM prototypes are not collected. The BIOS compiler has one primitive
   that builds prototypes and returns the root function
   (`__bmsx_closure`, compare `lj_parse.c:fs_finish` and `lua_load`).

Cycle budgets and grants remain: BMSX can stop inside Lua code.

## Formats (follow `lj_obj.h` and `lj_parse.c:fs_finish`)

Prototype, identical in ROM and RAM, one 8-aligned block:

| Offset | Field | LuaJIT |
|---|---|---|
| 0 | GC header word, GC link | `GCHeader` |
| 8 | `numparams` u8, `framesize` u8, 2 pad | same |
| 12 | `sizebc` (words, including `bc[0]`) | same |
| 16 | `gclist` | same |
| 20 | `k` (guest address of the constants) | same |
| 24 | `uv` (guest address of the upvalue list) | same |
| 28 | `sizekgc` | same |
| 32 | `sizekn` | same |
| 36 | `sizept` | same |
| 40 | `sizeuv` u8, `flags` u8, 2 pad | same, `trace` unused |
| 44, pad to 48 | | |
| 48 | `bc[0..sizebc)` | `proto_bc` |
| then | `kgc`: 4-byte object addresses, at negative indices from `k` | same |
| then | `knum`: 8-byte numbers, from `k` upwards | same |
| then | upvalue list, u16 each: `slot|0x8000` (`|0x4000` immutable) or parent index | same |

- `bc[0]` is `FUNCF` or `FUNCV` with A = framesize. `RET0` and `RET1`
  are emitted by the compilers. All four are ordinary ISA opcodes.
- A function value holds `pc`; `funcproto = pc - 48`. ROM function
  values need no directory. The image has no function table, no shared
  constant table and no upvalue table: every prototype carries its own.
- Constants are split as in LuaJIT. The opcode gives the type of a
  `kgc` entry (`KSTR`, `FNEW`, `TDUP`, string-key table access); numbers
  come from `knum` (`KNUM`, the VN/NV arithmetic forms). The tagged
  `LOADK` pool and its opcodes are removed; the opcode set is compared
  with `lj_bc.h` one by one.
- TypeScript holds guest memory as one `ArrayBuffer` over the whole
  guest range with one `Uint32Array` view; PC is `address >>> 2`.
  Measured in Node: 784 MiB buffer, RSS 43 MB. Browsers not measured.
- `ValueTag.Proto` is the GC kind of a RAM prototype and the tag of a
  child prototype constant. The collector marks a prototype from a
  closure and its constants from the prototype.
- The BIOS linker builds a prototype with one atomic host primitive.

Removed with this change because LuaJIT has no counterpart: the ARM
`SPECIAL` row (fixed-call, GETUP/SETUP and register-chain variants) and
the `REGISTER_BLOCK_WORDS` deadline rule.

## Opcode set (compare `lj_bc.h` BCDEF)

| BLua32 now | Becomes |
|---|---|
| `LOADK` | `KSTR`, `KNUM` |
| `LOADKR` | `MOVIS` (word to String); a rodata string field holds the String address |
| `KSMI`, `KBOOL`, `LOADNIL` | `KSHORT`, `KPRI`, `KNIL` |
| `GETUP`, `SETUP` | `UGET`, `USETV`, `USETS`, `USETN`, `USETP` |
| `GETT`, `GETFIELD`, `GETI` | `TGETV`, `TGETS`, `TGETB` |
| `SETT`, `SETFIELD`, `SETI` and their K forms | `TSETV`, `TSETS`, `TSETB` (value is a register) |
| `SELF` | removed: `MOV` + `TGETS` |
| `NEWT`, `TDUP`, `SETLIST` | `TNEW`, `TDUP` (kgc template), `TSETM` |
| arithmetic VK, KV, VV for every operator | VN, NV, VV for add, sub, mul, div, mod, idiv; `POW` and bit operators VV only |
| `CONCAT`, `CONCATN` | `CAT` |
| EQ/LT/LE with VK, KV, VV, skip-next | `ISLT`, `ISGE`, `ISLE`, `ISGT`, `ISEQV/NEV`, `ISEQS/NES`, `ISEQN/NEN`, `ISEQP/NEP`, each fused with the following `JMP` |
| `JMPIF`, `JMPIFNOT` | `IST`, `ISF`, `ISTC`, `ISFC` |
| `FORPREP`, `FORLOOP` | `FORI`, `FORL` |
| `CALL` with B = 0, `CALLT` | `CALL`, `CALLM`, `CALLT`, `CALLMT` |
| `RET` | `RET`, `RETM`, `RET0`, `RET1` |
| `VARARG` | `VARG` |
| `CLOSURE` | `FNEW` (kgc prototype) |
| `CLOSUREREG` | removed: the prototype primitive returns the root function, as `lua_load` does |
| (none) | `FUNCF`, `FUNCV` |

Unchanged, no LuaJIT counterpart: `MOVFI`, `MOVIF`, `TBC`, `ERRNNIL`
(Lua 5.5), slot globals, `LD*`/`ST*`/`STWORDS`, `MFC0`, `MTC0`, `RFE`,
`ABS`, `FLOOR`, `CEIL`, `ROUND`, `HALT`. Not taken: `LOOP` and the I/J
forms (no trace compiler), `KCDATA`, `FUNCC` (builtins are not Lua
frames). `ISNEXT`/`ITERN`/`ITERL` keep their run-time check: LuaJIT
despecializes by patching the bytecode, which ROM does not allow.
`kn` holds any
non-collectable Value (numbers, ROM functions, builtins, ROM tables).

## Status (update at every checkpoint)

2026-12-16. TypeScript toolchain done and type-checks (`tsc --build
./toolchain/ts/lua ./toolchain/ts/rompack`); nothing runs yet.

- spec: `bytecode.ts` (opcode set, BCMode tables, names, prices),
  `image_format.ts` (prototype layout, header without function, constant
  and upvalue tables), `value.ts` (`ValueTag.Proto`), `machine_strings.ts`.
- compiler: `bytecode_encoder.ts` lowers the unchanged IR (header word,
  compare/test + JMP, CALLM/CALLMT/RETM/TSETM from the open producer,
  split kgc/kn); `blua32.closure` intrinsic and its optimizer paths removed.
- rompack: `blua32_linker.ts` writes prototypes into TEXT, rodata string
  fields hold String ids; `blua32_image.ts` walks TEXT; `disassembler.ts`
  is BCMode-driven; `blua32_firmware_module.ts` exports every opcode.

Both compilers must emit these, end to end with the handlers (decided
2026-12-16): `USETS/USETN/USETP` when an upvalue is assigned a constant
(lj_parse.c bcemit_store), `ISTC/ISFC` for `a and b` / `a or b` whose
left operand is already in another register (lj_parse.c bcemit_branch,
jmp_patchtestreg). TS compiler: done (b225ac11a) — SETUP with a constant
in C, JMPIF/JMPIFNOT with C != 0 copying B to A. Liveness knows both
cases: a temporary target is a definition, a local target is also read
(it keeps its value on the fall-through).
BIOS compiler: done (2026-12-16); the system ROM builds with it.

BIOS compiler (`machine/bios/compiler`), as `lj_parse.c`:
- `codegen.lua` interns strings in kgc and numbers in kn per function;
  `compiler.lua` compiles a nested function where the expression occurs
  (`parse_body`) and puts its prototype in the parent's kgc for `FNEW`.
  `linker.lua` and `arena.lua` are gone.
- A prototype description is `{ words, kgc, kn, uv, numparams }`: `words[1]`
  is `FUNCF`/`FUNCV` with the frame size in A, kgc holds strings and child
  descriptions, uv the encoded u16 records.
- One host primitive, `__bmsx_closure(description, upvalues)`
  (`BuiltinFunctionId.Closure`), builds the prototypes as GC objects and
  returns the root function with `upvalues` as its closed upvalues
  (compare `lua_load` setting `_ENV`). NOT implemented in a machine yet.
- A value that is not a string, number, boolean or nil (the environment
  table, the global accessors, external-scope closures, `function_builder`
  literals) is an upvalue of the root function, read with `UGET`; nested
  functions pass it down through ordinary upvalue records. No constant
  pool, no hidden capture.

C++ machine (2026-12-16, `2896758bf`, `7eec0211f`): done except ARM32
and the C++ tests.
- One reserved guest range (`memory/guest_space`); `ip` is a host pointer
  into it; function values hold the pc; the execution domain follows from
  the pc (`pcDomain`), so closures and frames carry no image.
- `PreparedCode`, closure pages, latches, RAM code watches,
  `verifyInstructionWord`, Refresh/Observe codes are deleted. Observation
  selects the instrumented loop (`runLoop<true>`).
- `Proto` is a GC kind; `__bmsx_closure` is `builtins/prototype.cpp`.
- Tooling (`rompack/tooling`) and the libretro error report read
  prototypes in place.
- Check used: `bmsx_libretro_host` with an input timeline that captures
  frames 30/120/300/590, master against this branch. `cartlib_test`,
  `bricklane`, `emptycart` are pixel-identical. `2024` is identical at 300
  and 590; at 30 and 120 its typewriter text is a few characters behind
  (boot takes more guest cycles; measure after the last phase).
  `bmsx_program_runner` is not a cart harness: with the real BIOS it stops
  as soon as the CPU waits for an interrupt with no deadline (on master at
  frame 0).

TS machine, IDE, tests, scripts (2026-12-16, through `d00e57a4e`): done.
- Checks that ran green: `npm test -- lua` (machine 908, toolchain 174,
  rompacker 305, hosts 62, studio 335), CTest in `build-cpp-tests` (73),
  the conformance suites `terminal-parity`, `frame-evaluation-parity`,
  `bios-float-parity`, `pow-parity`, `heap-allocator-parity`,
  `symbols-parity`, `geometry-parity`, `geometry-runtime-migration`,
  `coroutines`, `gc-stress`, `gc-pressure`, `table-iteration`,
  `runtime-replay`. `tsc --build .` is clean.
- `scripts/audit_core_parity.ts` is red on master too (179 lines); on this
  branch it reports fewer findings and none that this work adds.
- Mini: a static ARM `bmsx_execute_rom` of the portable interpreter
  (`build-arm-tests`, host `arm-linux-gnueabihf-g++`, `-static`,
  `-DBMSX_ENABLE_ZLIB=OFF -DBMSX_ENABLE_GLES2=OFF`) reserves the guest
  range and gives the x86 output for the BIOS ROM. The libretro core in
  RetroArch is not checked yet.
- Tests dropped (old ISA or implementation detail): `tests/cpp/cpu32_test`,
  `cpu32_context`, `cpu32_memory`, `cpu_branch_replay`,
  `cpu_decoded_operand`, `cpu_exact_grant`, `cpu_nominal_costs`,
  `cpu_save_state_replay`, `cpu_shared_stack`, `cpu_string_work`,
  `cpu_table_index_work`, `cpu_table_metamethod`, the two CPU benchmarks,
  `support/cpu_execution_parity.h`, `ram_function.h`,
  `number32_cpu_fixture.h`; `tests/machine/grant_schedules`,
  `ram_instruction_watch_retirement`; mapped-page binding, invalidator and
  code-watch cases in `cartridge_card` (TS and C++), `ram_history`,
  `memory_bus_fault`; `heap_floor` "instruction fetch follows the live
  floor"; constant-table corruptions in `rom_image_validation` and
  `system_controller`; "function text above the text span" in
  `rompack_format` and `blua32_image.decode`; `cpu_interrupt_state`
  "unmapped CLOSURE records hard-halt" and "register block retires across
  GPUREAD"; the price pin in `module_export_lowering`; the
  `protectedDepth() == 1` assert in `frame_scheduler` (pcall of a Lua
  function is a frame type, there is no record until it fails).
- Failures that master has too and that are fixed here: `debugger.test`
  (a frame behind a tail call), `terminal-parity` (a third cart frame),
  `bmsx_numeric32_tests` (did not link `numeric.cpp`).

ARM32 (2026-12-16, `89f23a217`, `c5ed0393b`): done.
- `arm32/*.dasc` runs the ISA from guest memory: PC is a host pointer,
  KBASE comes from the prototype header (`ScalarWindow::kbase` crosses the
  boundary both ways), compare + JMP is one issue, BC_CALL links the frame
  slot and dispatches through `BC_IFUNCF`/`BC_IFUNCV` with NARGS in a
  register, BC_RET reads the link once. Protected returns (`vm_returnp`)
  and coroutine returns stay in assembly. Detached (continuation) frames,
  stack growth, a window that must grow on return and a tail call of a
  builtin hand the unissued word to the portable handlers (`->done`).
- The prepared-code bank, closure-page binding, `dispatchIns`,
  `protectedEntry` and `growStack` are deleted.
- A pcall or metamethod entry completes the frame before the grant is
  tested (stops at bc[1]), like the runtime entry of the portable loop;
  an ordinary CALL can stop at bc[0] in both.
- Checks on the Mini (static ARM runners over ssh,
  `BMSX_TEST_NATIVE_BUILD_DIR`): `coroutines`, `frame-evaluation-parity`,
  `table-iteration`, `bios-float-parity`, `pow-parity`, `gc-stress`,
  `gc-pressure`, `terminal-parity`; the CPU-driving C++ tests
  (`frame_scheduler`, `heap_floor`, `heap_reference`, `system_controller`,
  `libretro_save_state`, table and string pool tests).
- Production core (builder image, GCC 10, LTO, `BMSX_ARM32_DISPATCH=ON`)
  with `bmsx_libretro_host` on the Mini: `2024`, 600 frames, no fault,
  `core_without_present` avg 3.27 ms, max 10.4 ms. The guest range
  reserves inside the libretro host too. One run, no master baseline.
- Found on the way: reset walked the frame links after `installAndReset`
  had replaced the code they name (Studio reboot never returned; the `lua`
  suite's studio area hung, so the earlier "green" count was partial).
  Reset now drops every frame at once (`Thread::dropFrames`).
  `npm test -- lua` is complete and green: 2357 tests.
- `carts/2026` (master, other session) builds with the new compiler; its
  70 test files give the same outcome per file on master and here
  (38 pass, 32 fail on both).

Continuation frames and cleanup (2026-12-17, branch
`feature/eip-arm-cleanup-20261216`):
- A metamethod's frame is LuaJIT's continuation frame on TS, C++ and ARM:
  the slot below the frame slot is `[cont|PC]` (payload = continuation,
  header = `FRAME_MARK | pc`), the link is the distance to the caller's
  base (`frame_prevd`, `frame_contpc`). The continuations `cont_nop`,
  `cont_ra`, `cont_condt`, `cont_condf`, `cont_cat` read their operands
  from the caller's instruction at PC-4. The stored receiver placement
  (two slots) and the absolute caller base are gone.
- ARM: `->cont_dispatch` with the five continuations, `vmeta_binop`
  linking `[cont|PC]`, and `BC_CALLT` label 5 (tail call of a builtin with a
  Lua frame below) are translated from `vm_arm.dasc`.
- Still handed to the portable handlers (`->done`), as LuaJIT calls C for
  the same: stack growth (`lj_state_growstack`), a window that must grow
  on return, faults, `TBC`/closing scopes, bus and MMIO accesses, returns
  into runtime-owned frames (host completion, exception, protected
  record), and a builtin tail call from a frame with such a link.
- Removed or renamed: the C++ `OPCODE_SCALAR_REGISTER_READS` and
  `OPCODE_WRITES_REGISTER_A` tables (`opcode.cpp`; the TS compiler keeps
  its own), `CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR` (no raiser),
  `CARTRIDGE_FAULT_FUNCTION_DIRECTORY` -> `CARTRIDGE_FAULT_TEXT` (BIOS
  text `TEXT`), `MappedPageWriteWatches` -> `HistoryPageWrites`
  (`history_pages`), `RomTables` reads at guest + address without a
  per-image bind, `shrinkStack` reads the framesize itself (no callback).
- ARM coverage: the machine contract tests (`tests/machine/language`,
  `language_extensions`, `bios_*`, `cpu_exceptions`, `rom_table`,
  `rom_data`, `memory`, `system`) run their programs on the ARM VM on the
  Mini through the ssh bridge, next to the conformance suites. A language
  case covers metamethod continuations and builtin tail calls.

Open:
1. Measure `2024` boot timing and per-frame host cost against master on
   the Mini (several runs each); check the guest-range reservation in
   browsers and in RetroArch.
2. Save-state codec review once the format settles.

## Deviations from LuaJIT

- Two images (system, cart): globals and static tables are chosen by the
  pc's address range. LuaJIT has one image.
- MULTRES is the end register (top), not a count.
- A function value holds the pc of bc[0] (a ROM function) or a Closure
  record that holds it; LuaJIT always has a GCfunc. A ROM function needs
  no heap object, which is the point of a ROM.
- The frame link is a slot header, not a second stack slot (`LJ_FR2`):
  a slot is tag + 32-bit payload, so the function address and the link fit
  in one. A protected or detached link names the resume position as an
  index from the caller's bc[0] plus the receiver slot, because a
  metamethod or host entry has no CALL word at PC-4.
- A continuation frame keeps one slot more than LuaJIT's `[cont|PC]`: the
  MULTRES it interrupted, because a Lua 5.5 `__close` can run between an
  open producer and its consumer. `cont_cat` keeps the length of the
  unread prefix beside the continuation; LuaJIT takes it from the frame's
  position on the operands, and a BMSX frame lies above the caller's
  registers.
- Every instruction is charged against the grant (`ins_next cost`); the
  grant stop replaces LuaJIT's hook check. Observation and single step run
  the instrumented portable loop, not a second dispatch table.
- kn entries are 8-byte tagged Values (integer or float), not doubles.
- `vm_returnp` writes true on the receiver, not below the results: with
  A = 0 the slot below is the variadic frame marker.
- `USETx`, `ISTC/ISFC`, `TSETM`, `CALLM/CALLMT/RETM`, `VARG`, `FUNCF/FUNCV`
  follow `lj_bc.h`. Not taken: `ITERC` (ISNEXT cannot patch ROM code, so
  ITERN tests the iterator at run time and calls it otherwise),
  `JFORI/JLOOP/JFUNC` (no JIT), `KCDATA`.

## Address-space gate

Physical SNES Mini, Linux 3.4, standalone static ARM binary. Reserve
0x31000000 bytes `PROT_NONE`, then map 4 MiB RAM and the 22,114,648-byte
Pietious ROM at their guest offsets and touch every page. Passed. VmSize
803 MB, VmRSS 25.9 MB, page tables 36 kB. A second equal reservation also
fit. Inside `bmsx_libretro_host` with the production core it reserves and
runs `2024` (2026-12-16). RetroArch itself is not checked.
