# BLua32 execution guarantees after LuaJIT

Status: both execution cores use the new format. The interpreter performance
work and full integration are still open. The pre-port notes below are
historical; see the cutover and interpreter-only measurements for current
evidence.

Goal: remove per-instruction bookkeeping and checks from the BLua32 interpreters
(C++ `CPU::runLoop`, TS `CPU.executeCode`) by giving BLua32 code the same
guarantees LuaJIT gives a prototype. The cycle tariff stays per instruction
(guest-visible contract); everything else moves to load time, function entry or
the dispatch table.

## What LuaJIT guarantees, and where

Read in `third_party/luajit/src` at the repository pin
`b82d612fe6d4d9901e63cb9fb9d7ddd201b03180` (`third_party/luajit.upstream`):

- `lj_bc.h` `bc_a/b/c/d/j`, `BCINS_ABC/AD/AJ` and `BCDEF`: fixed word
  fields and opcode-specific operand modes. `lj_bc.c` uses the generated
  `lj_bcdef.h`; `host/buildvm_lib.c` `BUILD_bcdef` emits the mode table from
  `BCDEF(BCMODE)`. The VM emitter uses the known opcode, not a kind flag in
  the executed word. For example `vm_arm.dasc` `ins_arithdn` emits the slot
  and constant loads for `ADDVN`, `ADDNV` or `ADDVV` at generation time.

- `lj_bcread.c` `bcread_bytecode` (283): a prototype's bytecode is copied once
  into `proto_bc(pt)` (host memory, owned by the GCproto), prefixed by
  `BCINS_AD(FUNCF, framesize, 0)`. No later decode, no invalidation, no lazy
  fill. The stored format is the executed format.
- `lj_bcread.c` does not verify bytecode. Slot bounds (< `framesize`) and
  branch targets (inside the proto) are established by the parser
  (`lj_parse.c`); loading foreign bytecode is trusted.
- `vm_arm.dasc` `ins_NEXT` (122-139): `ldrb OP,[PC]; ldr INS,[PC],#4;
  ldr OP,[DISPATCH,OP,lsl #2]; decode_RA8; decode_RD; bx OP`. Fields are
  decoded inline from the 32-bit word; there is no per-instruction refresh,
  page, slot or mode check.
- `vm_arm.dasc` `BC_IFUNCF` (~4697): one check per activation:
  `BASE + framesize` against `L->maxstack`, else `vm_growstack_l`.
- Variable-count results grow the stack where they are produced, not per
  instruction: `BC_VARG` copy-all (~4324, label 7), `vm_leave` result fill
  (~316-345), C-function entry (~4772). All call `lj_state_growstack`.
- Modes are dispatch-table state: `lj_dispatch.c` `lj_dispatch_update` (106)
  swaps dynamic dispatch entries for JIT/record/hook modes; `vm_inshook`
  (`vm_arm.dasc` 2048) counts `hookcount` in `global_State` (ldr/subs/str via
  `DISPATCH`), then re-dispatches via `GG_DISP2STATIC`.
- Execution state that changes per site is patched into the prototype's own
  bytecode: `lj_trace.c` 194-220, 385-391 (`setbc_op` to JLOOP/JFORL/ILOOP and
  back). Hot counters live in `DISPATCH` (`hotcheck`, `vm_arm.dasc` 205), only
  at FORL/LOOP/FUNCF.
- `lj_trace.c` `lj_trace_hot`, `trace_start` and `trace_stop`, and
  `lj_record.c` `rec_loop_interp` and `lj_record_setup`, use a hot loop or
  function-entry opcode and its prototype/PC to start a root recording.
  `lj_trace_hotside` counts exits of a trace separately. An arbitrary
  debugger-retargeted interior PC is not a trace root.
- `vm_arm.dasc` `BC_FNEW` loads the child from the function's KBASE and calls
  `lj_func.c` `lj_func_newL_gc`. That function checks GC and binds captures
  from the active frame or parent closure; bytecode does not carry a
  process-wide function number. BMSX's K-form uses a local constant whose
  linked value is the guest function-record address.
- Counters stay in memory off a pinned base register; no register-resident
  instruction budget. BMSX `instructionBudgetRemaining` via `this` already
  matches this.

## Pre-port BMSX guarantees (decoded-page model)

`Blua32RomFunctionDirectory::read` (`machine/cpp/machine/cpu/execution_image.cpp`,
TS `execution_image.ts`) verifies every non-mapped image at load:

- function TEXT extents are backed, aligned and do not overlap;
- WIDE pairs are complete;
- every branch target is an instruction head of the same function;
- no fallthrough past the end; comparison/ITERN skips stay inside.

Control transfers into a frame are admitted against the function:
RET/RFE `admitsFunctionPc` (`cpu.cpp` ~1827), frame redirection (`cpu.cpp`
~2819), image replacement (`cpu.cpp` ~444). Frame entry gives at least
`FunctionEntry::registerCapacity()` (`ArgumentPlacement::forEntry`,
`pushFrame`); windows only grow (`ensureRegisterCapacity`,
`growRegisterWindow`) for variable-count placement, like `lj_state_growstack`.

All production *images* are verified. `BLUA32_IMAGE_MAPPED_CODE_FLAG` is set
only by test helpers (`tests/helpers/blua32.ts` `prepareRawTestImage` when
`!verifiedControlFlow`; `tests/cpp/support/blua32_test_rom.h`
`mappedCode = true` default).

Production code outside verified TEXT does exist: the BIOS `load()` compiler
(`machine/bios/compiler/load.lua`, `bytecode.lua`
`write_instruction_words` through a `*u32`) writes BLua32 words and a function
record into RAM, then `CLOSURE` with an address register
(`bytecode.emit_closure_address_register`) latches that record
(`CPU::readFunctionRecord`, `romBacked = false`, `CLOSURE_LATCHED_PROTOTYPE`).
`admitsFunctionPc` admits any PC outside the installed ROM for such a record.
That code is unverified and stays writable while it runs; the write watch and
decoded-page invalidation exist for it.

LuaJIT equivalent: `lua_load` -> parser -> an immutable `GCproto` that Lua
code cannot address. BMSX equivalent: the latching `CLOSURE` is the
publication point. It prepares the function's code (bcread equivalent), owned
by the latched prototype. Unlike LuaJIT, later writes keep their effect; see
"Writable RAM code keeps its meaning".

## Per-instruction work to remove, and its replacement

| Current work | Owner today | LuaJIT equivalent | Replacement |
| --- | --- | --- | --- |
| `requiredSlots > registers.size()` per instruction | `runLoop` dispatch_instruction, TS executePage | parser bound + IFUNCF | verifier rejects `fixedRegisterExtent > registerCapacity()`; check deleted |
| `refreshState` load/test per instruction, lazy decode, re-decode | `runLoop` head, `decodeInstruction` | none: bc is final | code prepared once per function at image load; no refresh state |
| write/bank invalidation of decoded words | `invalidateDecoded*`, write watch | none: protos immutable | stays on the store path; sets `Refresh` dispatch on affected words |
| page-crossing test in `DISPATCH_NEXT`, `decodedPageForFrame` per fetch | `runLoop` | none: PC indexes proto bc | PC indexes the function's prepared code |
| instruction fetch faults (alignment, bus error) on a resident function | `dispatch_fetch` | none | admitted at control transfer (already) |
| fusion refresh | `refreshDecodedFusion` | none per instruction | decided once at preparation, patched like `setbc_op` |
| observer/hook | `Observe` dispatchOp, Instrumented loop | `lj_dispatch_update`, `vm_inshook` | unchanged in principle: dispatch state |

`mappedCode` images are removed: every image is verified. Raw test programs
publish a function directory like production images.

## Decision 2026-12-06: B, a directly executable encoding

### Why the current encoding needs a decode cache

Measured on release images (instructions, share with a WIDE prefix):
BIOS 28,193 (35.2%), pietious 100,704 (42.4%), nemesis_s 94,464 (41.8%).
GETFIELD, SETFIELD, LOADK, GETGL, CLOSURE and SELF are WIDE in every
occurrence: constant operands index the image-wide pool (B/C up to 32,761,
Bx >= 64k for 3,786 pietious sites). Register operands are small: max A is 96
in every image. Decode also validates constant indices, resolves GETGL through
the RAM global map, sign-extends RK selectors, merges 2/3-bit extension
fields and computes width, cycles and slot extent.

### Target format (from `lj_bc.h`)

- One fixed 32-bit word, LuaJIT layout: `OP(8) A(8) C(8) B(8)` or
  `OP(8) A(8) D(16)`; `bc_op/bc_a/bc_b/bc_c/bc_d` field extraction, jump
  `D - BCBIAS_J` (0x8000). No WIDE prefix, no extension bits, width always 1.
- Slots: at most 250 per function (`LJ_MAX_SLOTS`); the compiler reports
  "function or expression too complex" beyond it, as `lj_parse.c` does.
- Constants per function (`KBASE`, `PC2PROTO(k)` in `vm_arm.dasc` 549/2247):
  the function record names its own constant table; operands are function-local
  indices. String-keyed field operands are 8-bit (`TGETS`/`TSETS` C); beyond
  255 the compiler uses the register form, as `lj_parse.c` does for `TGETV`.
  `LOADK`/string/child-prototype constants use 16-bit D (`KSTR`, `KNUM`,
  `FNEW`).
- Operand kinds are opcodes, not RK sign bits: `ADDVN/ADDNV/ADDVV`,
  `ISEQS/ISEQN/ISEQP` style variants, so a handler never tests a selector.
- BMSX operations keep their meaning with kind in the opcode where a fourth
  field would not fit: e.g. memory access kind selects the opcode, C carries
  the scaled displacement; the system/cart global namespace selects the opcode
  instead of bit 19; `CLOSURE` from an address register is its own opcode.
- Jumps stay inside the function (16-bit biased D); a longer function is a
  compile error ("control structure too long"), as in LuaJIT.
- Cycle tariffs remain `BASE_CYCLES[op]` per guest opcode; operand-kind
  variants of one guest operation share its tariff.

### Measured fit (current release images, real per-function data)

Checked on the current builds of the BIOS, `2025`, `nemesis_s` and
`pietious` (2026-12-06).

| | BIOS | 2025 | nemesis_s | pietious |
| --- | --- | --- | --- | --- |
| functions | 532 | 1408 | 2114 | 2337 |
| max instructions per function | 1036 | 2758 | 2075 | 2005 |
| max stack slots | 84 | 97 | 97 | 97 |
| distinct constants per function, all uses: max | 126 | 364 | 259 | 247 |
| constants in 8-bit operand positions: p99 / max | 37 / 99 | 61 / 140 | 53 / 139 | 54 / 198 |

Two functions exceed 255 constants in total (2025 fn#1363: 76 in 8-bit
positions + 288 LOADK-only; nemesis_s fn#1602: 41 + 218), all through
`LOADK`. As in LuaJIT (`KSTR` D 16-bit, `TGETS` C 8-bit), the linker gives
constants used in 8-bit positions the lowest local indices; `LOADK` reaches
the rest through 16-bit D. With that rule every function of these images
fits. Beyond 256 constants in 8-bit positions there is no error: the
compiler loads the excess constant into a register and uses the register
form, as `lj_parse.c` does (`expr_index` 1814-1821: string key `<= BCMAX_C`
else `expr_toanyreg`; `bcemit_arith` 861: `ADDVN` only if `<= BCMAX_C`). The
only hard limit is 65,536 constants per function, as in LuaJIT
(`lj_parse.c` 1511-1512, "function at line %d has more than %d constants").

### Opcode table

Word: `op = w & 0xff`, `a = (w >> 8) & 0xff`, `c = (w >> 16) & 0xff`,
`b = w >> 24`, `d = w >> 16`, `j = d - 0x8000` (instructions, relative to
the successor). `K[i]` = `constPool[function.constantBase + i]`, verified
`i < function.constantCount`. `V` = register operand. One tariff per row.

| Group | Opcodes | Format | Replaces |
| --- | --- | --- | --- |
| moves | `MOV A D`, `MOVFI A D`, `MOVIF A D` | AD | `MOV` with C kind |
| constants | `LOADK A D`, `KSMI A D` (signed), `KBOOL A D`, `LOADNIL A D` (count), `LOADKR A D` | AD | `LOADK`, `KSMI`, `K0`, `K1`, `KBOOL`, `LOADNIL`, `LOADKR` |
| globals | `GETGL A D`, `SETGL A D`, `GETSGL A D`, `SETSGL A D` | AD | `GETGL`/`SETGL` with bit 19 |
| upvalues | `GETUP A D`, `SETUP A D` | AD | same |
| table read | `GETT A B C` (C=V), `GETFIELD A B C` (C=K string), `GETI A B C` (C literal), `SELF A B C` (C=K string) | ABC | `GETT` RK C |
| table write | `SETT`/`SETTK A B C` (A table, B key V, C value V/K), `SETFIELD`/`SETFIELDK A B C` (B=K string), `SETI`/`SETIK A B C` (B literal) | ABC | `SETT` RK B,C; `SETFIELD`/`SETI` RK C |
| table make | `NEWT A B C` (size hints), `SETLIST A D` | ABC/AD | same |
| arithmetic | `ADD SUB MUL DIV MOD IDIV POW BAND BOR BXOR SHL SHR` x `VV`/`VK`/`KV` | ABC | RK B,C |
| unary | `UNM`, `NOT`, `LEN`, `BNOT` `A D` | AD | same |
| concat | `CONCAT A B C` (V,V), `CONCATN A B C` | ABC | `CONCAT` RK |
| compare (skip next) | `EQ NE LT NLT LE NLE` x `VV`/`VK`/`KV`, `B C` | ABC | `EQ/LT/LE` RK with A flag |
| branches | `JMP A J` (A close level), `JMPIF A J`, `JMPIFNOT A J`, `FORPREP A J`, `FORLOOP A J`, `ISNEXT A J`, `ITERN A B C` | AJ/ABC | same, 16-bit J |
| calls | `CALL A B C`, `RET A D`, `VARARG A D`, `TBC A` | ABC/AD | same |
| closures | `CLOSURE A D` (D local constant index), `CLOSUREREG A D` (D register holding a record address) | AD | `CLOSURE` with C flag and address Bx |
| memory | `LD{W,U8,U16,U32,F32,F64} A B C`, `ST{...} A B C` (B base V, C displacement words), `STWORDS A B C` | ABC | `LOAD_MEM[_D]`, `STORE_MEM[_D]` with C kind, RK address |
| system | `MFC0 A D`, `MTC0 A D`, `RFE`, `HALT` | AD | same |

The function record gains `constantBase` and `constantCount`; the linker lays
out each function's constants contiguously in the image pool (duplicates
across functions allowed). The image-wide pool stays for `LOADKR`.
Function operands already name local constants; the linker resolves those
constants to guest function-record addresses. Global-slot operands are
patched by `globalSlotRelocs`. Deferred asset values are patched at the
final physical constant indices, including all duplicated entries.

116 guest opcodes; with internal dispatch ops (fusion, native tiers,
observe, refresh, invalid operand) well below 256. `WIDE` is removed. A
constant memory address uses a register (`LOADK`) first. F64 access tariffs
include the former `F64_ACCESS_EXTRA_CYCLES` in the opcode's own price.

### Prepared code

- Per function, a 4-byte-per-instruction host copy made at publication (ROM
  function at image load, RAM function at latching `CLOSURE`), like
  `bcread_bytecode`. Its op byte is the dispatch op and is patched for
  fusion, native tiers, observation and `Refresh`, like `setbc_op`. The guest
  word in ROM/RAM stays the architectural source.
- Mutable per-site feedback now in `DecodedInstruction::payload` (numeric
  types, call target), `fieldProofFeedback` and `nativeVisits` move to
  per-function side storage indexed by instruction, or are replaced by
  recorder observation as in LuaJIT; decided when the JIT consumers move.

### Producers and consumers that change together

ISA spec (C++/TS `instruction_format`, `opcode`, `image_format`), TS compiler
(`toolchain/ts/lua/compiler.ts`), BIOS compiler (`machine/bios/compiler/`),
linker and relocations (`blua32_linker.ts`), disassembler, verifiers
(C++/TS `execution_image`), both interpreters, decode-based JIT source
discovery/IR/recording, test ROM builders, and rebuilt ROMs.

## Former open decision: prepared code representation

Measured TEXT of release carts: nemesis_s 535,840 B (133,960 words, 2114
functions), pietious 573,628 B (143,407 words, 2337 functions), 2025 400,240 B.

- A. Prepare every function at image load into the existing 16-byte
  `DecodedInstruction` form (per-function array). Interpreter and JIT keep their
  operand model. Cost: ~2.3 MB host memory for pietious (+BIOS), always.
- B. Make the stored BLua32 encoding directly executable, like LuaJIT: fixed
  fields decoded inline in the handler, one mutable 4-byte copy per function
  (bcread equivalent) for patched dispatch. Cost: ~0.6 MB; requires changing
  the encoding, compiler/linker emitters, decoder consumers (JIT IR, source
  discovery), docs/spec, both interpreters.

Today's lazy page cache costs ~25 B per touched word (16 decoded + 8 source/body
words + refresh byte) plus page directory and invalidation machinery.

## Writable RAM code keeps its meaning

Decision 2026-12-06: published RAM code stays writable; a guest write to it
still changes what executes. Immutability is not required to remove the
per-instruction work. The cost moves to the store path instead:

- The existing write watch stays. A store to published code sets the affected
  prepared words to an internal `Refresh` dispatch op (the
  `lj_dispatch_update` mechanism: state lives in what dispatch reads, not in a
  per-instruction test). Only a rewritten word reaches the re-decode handler.
- RAM code is verified per word when it is (re)prepared: slot bound against
  the owning function's `maxStack`, branch/skip targets inside the owning
  function's extent. A violating word gets a fault dispatch op, as
  `InvalidImageOperand` already does: deterministic and guest-visible, no
  run-time check.
- Per-word verification needs the owning function, so prepared code is owned
  per function (step 2). RAM function records are not checked for overlap;
  each function owns its own prepared copy.

## Order (one format: every producer and consumer moves in the same change)

1. ISA spec: final opcode table with operand kinds, formats and tariffs;
   per-function constant table in the function record; verifier rules
   (slot bound, branch/skip inside function, constant indices in range).
2. Producers: TS compiler, BIOS compiler, linker, disassembler, test ROM
   builders. `mappedCode` removed; raw test programs publish verified images.
3. Prepared per-function code and both interpreters: inline field decode,
   no refresh/page/slot checks; `Refresh` dispatch on watched RAM writes;
   per-word verification for RAM code.
4. JIT consumers re-keyed to function + instruction; per-site feedback moved.
5. Rebuild ROMs; owning C++/TS tests; head measurement (`head.py`); Mini
   window A/B.

Steps 1-4 form one integration; checkpoints in between are commits on a
work branch, not a delivered state.

## Status (work in progress on master, uncommitted; 2026-12-07)

Done (typechecks: `toolchain/ts/lua`, `toolchain/ts/rompack`):

- Spec: `bytecode.ts`/`bytecode.h/.cpp/_list.inl` (116 executable opcodes,
  `decodeOperation` to the semantic model; CLOSURE `D` = function-local
  constant index), `instruction_format` (LuaJIT layout), `opcode` (59 semantic
  operations; RK table describes the IR: GETT C, SETT B|C, CONCAT B|C),
  function record 40 bytes with `constantBase`/`constantCount`.
- TS compiler: `compiler/bytecode_encoder.ts` (per-function constant table,
  8-bit positions first; unencodable operands become LOADK words into
  scratch slots above the frame, as `expr_toanyreg`; jumps land on the first
  load; 250 slots; 16-bit J; GETGL/SETGL D relocated per word). IR keeps
  LOADK+symbolicReloc as static closure load; encoder emits CLOSURE A D.
  `Proto.constants: ProgramFunctionConstant[]`; object link carries only
  `globalSlotRelocs`.
- Linker: image pool = rodata-referenced constants, then each function's
  table; function constants resolve to record addresses (integer
  constants); tombstone = unassigned opcode `BC_COUNT` + `JMP -2`.
  `applyBlua32LinkValues` formerly used object-pool indices after the linker
  had reordered and duplicated constants into function tables. `buildImage`
  now records the final slots to patch. This preserves existing asset link
  values; LuaJIT has no BMSX asset linker. No tombstone, BIOS pinning, or Hot
  Resume policy changed.
- BIOS `load()` compiler: `bytecode.lua` emits AD/ABC/AJ words; compare
  uses negated opcode; constant indices > 255 load through KSMI+GETT;
  records write constant base/count 0. ISA module regenerated.
- TS disassembler on `decodeOperation`; `opcode_metadata` (OPCODE_NAMES,
  BC_NAMES, OPCODE_CATEGORY) regenerated.

TypeScript runtime now in the working tree:

- `execution_image.ts` checks ROM control flow at publication, rejecting
  out-of-function branches and skips, partial overlap and fallthrough from
  the final word, including final `HALT`. Identical extents are currently
  accepted: the existing Hot Resume linker can give multiple retired records
  one shared trap body, and BIOS export pins can share a body. This differs
  from a literal prohibition on all overlap; the linker policy was not
  changed to resolve that difference.
- `cpu.ts` and `closure.ts` latch `codeByteCount` for RAM records. Both record
  and code must be aligned in ordinary main RAM, with no RAM-function
  constants. `codeForFrame` uses `frame.functionAddress` to bind a ROM lane
  or a RAM record version in the owning image. ROM and RAM use the same
  generated-code path. Watched RAM writes retire affected regions and mark
  the relevant words for preparation; ROM install unpublishes the affected
  image until `replaceExecutionImages`. Replacement retires the old image's
  generated code and the facts derived from it (immutable-capture proofs,
  retained open slots); admission and relocation of live closures and frames
  belong to the debugger (Studio Hot Resume), through `writeClosureFunction`
  and `writeFrameExecution`.
- Each prepared version holds both verified words and the patched dispatch
  words, allocated on first use; the load-time ROM control-flow check is a
  separate scan. JIT consumers decode semantic operands lazily. New root
  compilation is counted at a function entry entered by a call or explicit
  entry retarget and at a backward branch. The current JS backend also
  counts actual generated-helper continuations separately. Neither that
  path nor TS's current operand-kind branches are evidence that its emitted
  code matches DynASM. Native emitted-code parity remains unverified.
- An unassigned opcode traps at zero price. A known opcode with an invalid
  operand pays its issue tariff, also under instruction observation. The
  F64 surcharge is included in `BC_CYCLES` for the two F64 operations.

Status before the C++ runtime cutover: all 116 spec rows compared against TS for format, tariff,
control classification and semantic decode at representative operand
bits. The C++ image reader, disassembler and opcode metadata consume the
new spec. The build of `bmsx_core` still fails in `execution_image.cpp` and
other CPU consumers of `WIDE` and `MAX_EXT_REGISTER_*`. C++ dispatch, JIT,
runtime test fixtures, TS↔C++ differential runs, ARM32 instruction counts,
the complete ROM rebuild and the matched host/Mini A/B are not complete.

## C++ port design (decided 2026-12-07)

The user asked for the native port to stay close to LuaJIT. Read for this:
`lj_dispatch.h` (`HotCount`, `hotcount_get`, `HOTCOUNT_LOOP/CALL`),
`vm_arm.dasc` (`hotloop`/`hotcall` macros at FORL/LOOP/ITERL/FUNCF,
`vm_hotloop`/`vm_hotcall`), `lj_trace.c` (`lj_trace_hot`, `trace_start`,
`trace_stop` patching the start opcode with `setbc_op`/`setbc_d`,
`trace_unpatch` restoring `T->startins`, `penalty_pc`, `trace_hotside`),
`lj_record.c` (`sload` specializes a slot to `itype2irt(&J->L->base[slot])`;
`rec_call_specialize` guards the live callee, or the prototype past
`PROTO_CLC_POLY`), and `lj_bcread.c` (`bcread_bytecode`).

Stage 1, interpreter (the build without `BMSX_ENABLE_NATIVE_BLOCKS`, a
supported product configuration):

- `execution_image.h/.cpp` mirror TS: `PreparedCode` per function (verified
  `base` words, dispatch `words`), `Blua32RomFunctionDirectory` with
  constant base/count, the load-time control-flow check and lazily created
  prepared code. `ramCode` holds latched RAM versions by record address.
  `DecodedInstructionPage`, `DecodedPageDirectory`, `decoded_instruction.h`,
  `cpu_decode.cpp` and `decoded_dispatch_list.inl` are deleted.
- `CallFrame::code` replaces `decodedPage`, bound by `codeForFrame` from
  `functionAddress`. The run loop reads `words[(pc - firstPc) >> 2]`,
  decodes fields inline and charges `DISPATCH_CYCLES[op]`. `Refresh` reloads
  the word after preparation. Fusion, observation and faults are dispatch
  ops in the same byte.

Stage 2, JIT, re-keyed to function + word:

- Hot counting stays in `NativeTraceHotCounts` (already the `lj_dispatch.h`
  table and `penalty_pc` cache). `HotCall` is selected only for word 0 and
  `HotLoop` only for backward JMP/JMPIF/JMPIFNOT/FORLOOP, as LuaJIT counts
  only at FUNCF and loop instructions.
- A finished root trace patches its start word to `Compiled`, with the trace
  in a per-function side table (`trace_stop`). Retirement restores the
  dispatch op from `base` (`trace_unpatch`).
- The warm-block tier (`NativeWarm`, `NativeWarmBoundary`, page discovery,
  `prepareNativeBlock`) is removed. LuaJIT starts recording only from
  `lj_trace_hot` and `trace_hotside`. Recording at an interior continuation
  without a parent snapshot (the "cold-receiver" root) is removed. A side
  trace from a parent snapshot stays (`trace_hotside`).
- Per-word numeric and call-target feedback in `DecodedInstruction::payload`
  is replaced by recorder observation. Each recorded step carries the live
  operand tags and the live callee, as `sload` and `rec_call_specialize`
  do. No BMSX requirement needs feedback that survives a recording.

## TypeScript test migration

Removed the following old contracts and implementation-only tests. The list
groups cases from the same fixture rather than repeating each WIDE/backend
parameter combination.

| Tests removed | Why |
| --- | --- |
| `a7_fast_path.test.ts` | Exact generated source and register traffic, synthetic source owners, and demanded interior roots were not guest behavior. Admitted group charges and integer/float results are covered by execution tests. |
| `compiled_source_graph.test.ts` | Queued physical-page plan, boundaries, and source-window resets tested a deleted scheduler representation. |
| `cpu_boundaries`, `cpu_decoded_operands`, `cpu_cycle_costs`, `cpu_nominal_costs`, `cpu_compiled_compare`, `cpu_compiled_context`, `cpu_compiled_control`, `cpu_compiled_memory`, `cpu_compiled_words`, `cpu_compiled_heap`, `cpu_compiled_tables`, `cpu_compiled_table_write`, `cpu_gc_work`, `cpu_string_work`, `cpu_table_index_work`, `cpu_table_length_work`, `cpu_table_metamethods`, `ram_instruction_watch_retirement` | WIDE head/body, RK sign and high-register cases, unencodable bulk counts/hints, and unused bit variants no longer describe executable instructions. |
| `cpu_instruction_fetch_regions`, `cpu_mapped_execution`, `cpu_rom_control_flow`, `cpu_boundaries`, `cpu_compiled_blocks`, `cpu_compiled_compare`, `cpu_compiled_link`, `cpu_compiled_rom`, `cpu_compiled_control`, `cpu_superinstructions`, `cpu_interrupt_state` | Page-cache/chain identity, arbitrary cross-function or device-bus fetch, stale ROM bindings, and interior native-root promises are not part of per-function execution. Device select, image publication, RAM watch, exception and within-function continuation behavior remain covered. |
| `cpu_compiled_compare`, `cpu_frame_chain` | ROM-owned constants attached to RAM code, a frame PC outside its function, and access through an empty bus bank did not describe valid functions. |
| `cpu_compiled_memory`, `cpu_compiled_words`, `cpu_compiled_link`, `cpu_gc_incremental`, `cpu_string_method_trace`, `cpu_table_length_work` | Exact side-exit payloads, slot writeback, the shapes of region links and generated bodies, borrowed coroutine shells, and method-helper call counts were implementation details. An incomplete fixed source span is rejected before issue rather than committing a prefix of invalid code. |
| `cpu_compiled_table_write`, `cpu_table_index_work` | Duplicate primitive charging cases are covered by the dedicated bulk/table suites; iteration order is not asserted. |
| `compiled_history_sequence`, `compiler_register_lifetimes`, `compiler_table_shapes`, `struct_addressing`, `program_compiler.value_flow` | Replaced synthetic lanes, exact register/constant residency, and exact emitted sequences with replay, aliasing, indexing and addressed byte/word effects. |
| `blua32_linker`, `disassembler_index`, `intellisense` | Removed WIDE-prefix continuation/lookup expectations; single-word source and continuation mapping remain covered. |

Rewrote the retained CPU cases to publish real function extents and admit RAM
code from its own constant-free record. They exercise explicit completion,
fault PC and cost, effective device/RAM writes, grant debt and save/replay, and
retirement on a watched write. Linker and ROM tooling tests use real local
constant positions, resolved function values, and physical relocations.
BIOS call tests request 260 results via Lua `table.unpack` rather than a
260-literal fixed-register expression; the variable-result behavior remains
tested. Hot Resume tests await the edit result and observe install deferral
and retained resume, rather than asserting when the BIOS monitor must be at
its halt instruction during asynchronous admission.

## Validation before the C++ runtime cutover

| Command | Result |
| --- | --- |
| `npm run test:exec -- npx tsc --noEmit -p tests` | Pass. |
| `npm run test:toolchain`; `npm run test:rompacker` | 185/185 and 357/357 pass. |
| `npm run test:machine` | 1,579 pass, 28 skip, 1 fail. The affine image-catalog descriptor budget also fails on clean `55ecf80f6` (450,592 B baseline, 450,624 B here, limit 409,600 B). Kept the budget. |
| `npm run test:exec -- npm run test:studio` | 8,499 pass, 5 skip, 3 TODO, 3 fail. The live FSM Pause/Step, Actor published-frame picking, and Game viewport explicit-pause failures all reproduce on clean `55ecf80f6` with its own rebuilt debug BIOS and cart. |
| `npm run test:exec -- npm run test:hot-resume` | 120 assertions pass, including repeated cart and BIOS edits and recovery from a faulting init without reboot. |
| `npm run headless:test -- emptycart tests/carts/emptycart/bios_runtime_assert.lua` | Pass on a fresh debug `emptycart`. BIOS `compiler.lua` emits `CLOSUREREG` via `bytecode.emit_closure_address_register`. `linker.lua` writes zero constant base/count; the owning firmware-load tests execute the result in RAM. |
| `BMSX_TEST_NATIVE_BUILD_DIR="$PWD/build-cpp-tests" npm run test:symbols-parity` | 5 complete symbol graphs pass, byte-for-byte TS → C++ → TS. This is tooling, not runtime parity. |
| `npm run test:exec -- cmake --build build-cpp-tests --parallel 2 --target bmsx_blua32_tooling bmsx_symbols_conformance_runner` | Pass. Tooling links the same `bmsx_blua32_spec` as the core without depending on the CPU. A standalone linked disassembler walked every instruction of the four rebuilt release images. |
| `npm run test:exec -- cmake --build build-cpp-tests --parallel 2 --target bmsx_core` | Fails to compile old WIDE/extended-register CPU consumers. `bmsx_blua32_media_tests` also cannot build its old-format raw test ROM helper. |
| `npm run test:exec -- npm run audit:core-parity` | Reports differences; not a parity pass. |
| `git diff --check` | Pass. |

Release rebuilds: `npm run build:toolchain:bios -- --force` and
`npm run build:toolchain:cart -- <cart> --force`, inside `npm run test:exec`,
for `nemesis_s`, `2025`, and `pietious`. Disassembled words: BIOS 27,474;
`nemesis_s` 92,394; `2025` 69,189; `pietious` 98,551. This does not certify
all derived artifacts or a native ROM boot.

On identical comparison fixtures, the TS interpreter and the repository's
pinned LuaJIT x86-64 build both produced `1059840` for `scalar_loop`, `1059840`
for `field_loop`, and `1008355` for `actor_update_calls`. Compared the actual
LuaJIT `-bl` and `-jdump=im` output to the BMSX compiler's word listing. The
LuaJIT field trace guards and looks up the fields before the loop; the loop
keeps numbers in registers and stores the updated fields through the
resolved addresses. These observations do not count BMSX native instructions,
spills, calls or memory traffic. No ARM32 generated-code comparison, host
frame-time A/B, or physical Mini measurement was run against this tree.

## C++ runtime cutover (2026-12-07)

- Spec and tooling: executable `Bc` values, formats and issue tariffs match
  TS. The strict parity auditor compares both executable and semantic opcode
  order, disassembler names, register use masks and semantic prices. The
  legacy Bx-use, displacement-use and wire RK tables are gone. Semantic IR
  value references still distinguish positive slots from negative constant
  references; the interpreter does not consume that representation.
- Preparation: ROM control-flow admission is separate from lazy word
  preparation; HALT is not a terminal word. Prepared code is per execution
  image and per function version. RAM records latch the exact byte count,
  must be wholly in main RAM and have zero function constants. RAM and ROM
  use the same dispatch and trace publication; RAM writes withdraw affected
  entries before re-preparing the words. Retained activation layouts are
  checked on ROM republish. `codeForFrame` uses the frame's function address,
  not its PC's physical page.
- Interpreter: B/C/AD/AJ are selected by each opcode handler. Refresh reads
  the replacement word before extracting operands. The unassigned byte has
  zero issue charge; invalid operands take their original opcode's charge;
  the binary64 surcharge is already in `BC_CYCLES`. C++ uses computed dispatch
  on GNU compilers and a switch where label addresses are unavailable. TS's
  switch and JS-emitting backend do not run the SLJIT recorder or native gates.
- Trace roots: pinned LuaJIT `vm_arm.dasc` (`ins_NEXT1/2/3`, `hotloop`,
  `hotcall`) loads and advances one word and dispatches by its low byte;
  `BC_ISEQN/ISNEN` selects the constant operand in the handler. `lj_bc.h`
  defines the packed fields/modes; `lj_bcread.c:bcread_bytecode` builds the
  prototype bytecode span and `lj_func.c:lj_func_newL_gc` consumes its child
  prototype. C++ patches the per-function dispatch copy, like
  `lj_trace.c:trace_stop/trace_unpatch`, but keeps guest ROM/RAM immutable on
  behalf of the JIT. Public entries come from a hot true activation or a
  taken backward branch. Side traces resume from the parent guard snapshot
  (`trace_hotside`); a cold interior continuation is not another public root.
  The existing host-only libretro startup/restore warm-up remains bounded
  and compiles verified system function entries. It is not a new adaptive
  tier or a guest feature.
- During validation, C++ native capture incorrectly passed ROM-local global
  indices to the physical bank, and suspended concatenation included the
  continuation flag in the destination mask. Fixed those at native capture
  and `CallResultPlacement`, respectively. The F64 native path also stopped
  adding the surcharge a second time. No further linker or Studio Hot Resume
  changes in the C++ handoff.

Test cleanup: removed WIDE duplicate cases from the C++ numeric, budget,
string and table cases. The native FSM still compares nine checkpoints,
exact guest tariffs, evaluator bindings and the Lua-observed effects in four
backends; it no longer requires a particular evaluator to get its own native
trace or retain a specific region pointer. C++ nominal-price tests execute
priced work rather than compare a duplicate literal opcode table or require an
exact native grouping. C++ comparison tests retain typed outcomes, tariffs and
image-local constants across republish; page/bus-end fetches, WIDE skip width,
ROM constants borrowed by RAM code, and exact link/region internals are not
current comparison contracts. Shared-stack replay keeps fixed/open results,
object rooting and restoration, not host pointers or exact backing sizes.

### ARM32 evidence

Same pinned LuaJIT tree (`b82d612fe6d4d9901e63cb9fb9d7ddd201b03180`), Cortex-A7
QEMU, eight warmups and one marked call. All three checksums match on both
engines (1059840, 1059840, 1008355). This is dynamic A32-vs-Thumb-2 instruction
and memory evidence, not a physical wall-time comparison. The BMSX native run
published no new trace and evicted none inside the measured windows.

| Fixture | Executed instructions BMSX / LuaJIT | Read events | Write events | Nonsequential successors |
| --- | ---: | ---: | ---: | ---: |
| Scalar loop | 8,061 / 9,217 | 887 / 654 | 552 / 387 | 748 / 725 |
| Field loop | 14,498 / 11,267 | 1,520 / 1,176 | 2,644 / 2,421 | 752 / 719 |
| Actor calls | 882,011 / 540,749 | 209,349 / 140,947 | 60,242 / 36,368 | 29,823 / 5,867 |

BMSX's generated scalar-body loop runs 5,674 instructions; the LuaJIT trace
body runs 7,178. In the field case, both traces hoist the key/node and type
checks out of the repeated body. The BMSX body at guest `0x4b94` keeps distinct
value/tag stores, reloads a spilled field address from `[sp,#0x84]`, and
subtracts/checks guest cycle credit. LuaJIT's A32 loop at `0x00e1ffb4` carries
numbers in registers with ordered overflow exits and field value/tag stores;
it does not meter guest instructions or run a scheduler. The actor delta is
mostly in generated bodies (849,626 vs 525,466 instructions). In BMSX's
marked window ~12.7k instructions are in scalar dispatch, ~1.7k in snapshot
restore, ~1.3k in inline-frame materialization and ~1.3k in semantic return;
shared mapped gates account for ~1.1k. Thus call/return escape handling exists
but overhead outside generated regions does not explain most of the gap.

The compiled ARM32 interpreter comparison is separate from those traced windows:

| Path | Pinned LuaJIT (`lj_vm.o`) | BMSX (`CPU::runLoop`, Thumb-2) |
| --- | --- | --- |
| Plain arithmetic | `ADDVV` loads two register values with `ldrd`, checks their numeric tags, then performs the add and dispatches the next opcode. | `ADDVV` extracts B and C from the fetched word and loads both slots. `ADDVK` instead loads the second operand from the function pool. No operand-kind branch; value tags still select numeric semantics. The dispatch reads the opcode's tariff and checks the remaining guest credit. |
| Compare and skip | `ISEQN` loads its numeric constant from KBASE and folds the following jump displacement into its successor selection. | `EQVK` loads B from the slots and C from the function pool, then either leaves the successor or skips one full word. Deferred equality publishes the frontier and calls the metamethod path. This preserves the BLua32 skip instruction contract and the separate issue price of a taken successor JMP. |
| Loop backedge | `JMP` adds the biased D displacement; `LOOP`/`FORL` own hot counters and `vm_hotloop` saves state for the recorder. | `JMP` adds the biased displacement and handles an encoded lexical close. Prepared backward edges select the hot path, so a plain forward JMP does not check the recorder's hot counter. |
| Call and return | `CALL` checks the callee tag and enters via its prototype. `RET` reads the saved frame link and copies result slots. | `CALL` and `RET` publish the BLua32 frame frontier before the actual `executeCall`/`executeReturn` calls. They then rebind the function version as needed. This moves the charged continuation, return range and interrupt-visible frame state across the CPU helper boundary; it is not a second operand decode. |

The BMSX dispatch loads one prepared word, extracts its opcode with `uxtb`,
indexes the dispatch row and branches to the handler. It also loads and stores
guest budget state; the compiler spills some dispatch state to the host stack.
LuaJIT keeps its next bytecode pointer in an ARM register and advances it with a
post-indexing load. Neither uses a general per-instruction operand-kind decoder.

### Matched cart measurements

Baseline `55ecf80f6`, candidate production tree `3acb4fffc`, each with its own
fresh BIOS and carts. The local host and the physical SNES Mini both used the
direct libretro host and GLES2, with no audio or rewind. Only the Mini run was
paced. Both discarded the first 200 guest ticks. Run logs checked that every
fixed guest-tick window completed. Time below is the host's measured
`retro_run`, not time sleeping until the next display deadline.

| Local x86-64, three paired runs | Measured ticks per run | Median of run means in ms (run-mean range), base → cutover | Median p99 bucket, base → cutover | Worst max-frametime in ms, base → cutover |
| --- | ---: | --- | --- | --- |
| `nemesis_s` | 905 | 1.801 (1.692–1.879) → 1.739 (1.623–1.848) | [3,4) → [3,4) | 10.794 → 9.731 |
| `2025` | 5,925 | 1.556 (1.367–1.633) → 1.544 (1.440–1.601) | [3,4) → [3,4) | 10.802 → 25.228 |
| `pietious` | 2,055 | 1.449 (1.448–1.581) → 1.434 (1.413–1.634) | [3,4) → [2,3) | 22.118 → 17.299 |

The desktop mean changes are within repeat spread. The `2025` desktop long
frame is real in this set; its cause has not been attributed. The unpaced
desktop run has no missed-deadline measurement.

| Physical Mini, two AB/BA repeats | Measured ticks per run | Run-mean range in ms, base → cutover | Exact p99 range in ms, base → cutover | Worst max-frametime in ms, base → cutover | Relative to 20.096 ms period: overruns / missed deadlines, base → cutover |
| --- | ---: | --- | --- | --- | --- |
| `nemesis_s` | 905 | 4.347–4.368 → 4.226–4.231 | 8.722–8.867 → 8.119–8.365 | 27.675 → 23.848 | 4 / 6 → 3 / 5 |
| `2025` | 1,365 | 4.184–4.187 → 4.217–4.236 | 6.783–6.880 → 6.439–6.569 | 11.990 → 11.192 | 0 / 0 → 0 / 0 |
| `pietious` | 2,055 | 5.192–5.349 → 5.335–5.365 | 8.324–8.540 → 8.551–8.596 | 17.255 → 15.306 | 0 / 0 → 0 / 0 |

No presentation was dropped. Exact Mini p99 is the nearest-rank value from
the retained slow-frame samples, not the rounded histogram bucket. Nemesis
improved both runs but still exceeded its frame period. `2025` traded a
slightly higher mean for lower tails; `pietious` had a slightly higher p99
and lower max. The windows are not a claim about all gameplay or about audio.
Clover was restarted and staging files were removed after the trials.

Desktop flags: `--video sdl --backend gles2 --hidden-window --no-audio
--input-timeline <cart-timeline> --timing-warmup 200 --timing-report
--guest-ticks <1105|6125|2255> --rewind off`. Mini: same host interface with
`--video fb --paced-timeline --guest-ticks <1105|1565|2255>
--profile-native-compilation --profile-execution`; 2025 used the shorter
fixed input window. The Mini cores were ARMhf Release LTO, with the native
worker and CPU-slice diagnostics on; both passed the target ABI check. Desktop
used the Release core with synchronous compilation. Scripts, exported binary
hashes and raw per-run timings are under the evidence directory below.

#### Physical Mini startup retest (ticks 1–160)

The table above is **post-warmup only**. In particular it excludes the
first-use frames measured in [the earlier Pietious comparison](native-continuation-stitching.md),
whose pre-change startup max was 70–76 ms. The earlier, longer `2025` run
at `114519173` also recorded a 52.934 ms call at host frame 4,586, beyond
the short `2025` Mini window above. Neither older result is an A/B against
the cutover.

Retested the same two ARMhf binaries without rebuilding them. A was built
from clean `55ecf80f6` (core SHA-256 `ebd185b79543842bc61f690b5550f4a8ebc214780692896fa4758fed1a991961`),
B from the cutover production tree `3acb4fffc` (`5e6d283ab5b4c4384a5a5a28ae5b0e5a51ef735edf138232fc8aae536ad1fc8a`).
The device hashed the core, BIOS, cart, input and host on every run. One
direct host, fresh process and save directory per run, same audio-off
GLES2 route and AB/BA ordering; `--timing-warmup 1 --guest-ticks 160`.
Pietious used the earlier first-use input; the other two inputs retain all
events below the endpoint and no later events. All twelve runs reached
the 160-tick endpoint and the startup measurements each contain 159
host calls. The governor read `performance`, with 1.2 GHz at each start.

| Cart | Run-mean range (ms), A → B | Exact p99 range (ms), A → B | Max-frametime range (ms), A → B | Over-period / missed / dropped totals, A → B |
| --- | --- | --- | --- | --- |
| `pietious` | 7.555–7.695 → 6.204–6.237 | 51.842–52.498 → 40.971–41.967 | 64.757–68.319 → 43.231–43.587 | 39 / 50 / 43 → 36 / 44 / 27 |
| `nemesis_s` | 5.317–5.430 → 4.804–5.062 | 40.837–40.852 → 32.728–34.113 | 52.648–52.759 → 35.772–37.090 | 11 / 17 / 8 → 10 / 12 / 7 |
| `2025` | 5.425–5.563 → 5.139–5.255 | 38.544–41.256 → 29.501–31.476 | 39.081–41.320 → 37.399–41.767 | 10 / 14 / 10 → 10 / 22 / 19 |

A's startup peak in both Pietious and Nemesis was absolute guest tick
54→55. B's Pietious maximum moved to 70→71; B's Nemesis maximum was still
at 54→55. Both improved on the startup measures; `2025` missed more
deadlines and dropped more presentations despite a lower p99. This does
not measure package loading before `retro_run`, nor the full late `2025`
route. The startup logs and command lines are retained under
`~/.cache/bmsx/bytecode-mini-validation.FrtHvM/cold-check.psR4TE`.
Clover was restarted and staging files were removed.

### Which proofs the JIT uses today

The handoff specifies function-local constant ranges, verified instruction
words, and zero function constants in writable RAM functions. It does not
establish that every proof is consumed once across interpreter, recorder
and generated code.

- **Fixed K operands already avoid a runtime constant-count check.** Pinned
  LuaJIT's `lj_bcread.c:lj_bcread_proto` constructs a prototype's constant
  backing, `lj_obj.h:proto_knumtv/proto_kgc` has only debug assertions under
  `lj_def.h:check_exp`, and `lj_record.c:lj_record_ins` emits numeric/string
  IR constants. BMSX's `verifyInstructionWord` checks literal bounds during
  preparation; C++ `captureImageConstants` collects the referenced immutable
  values for emission and TS `JavaScriptRegisterCache` emits constant tags
  and bits as JavaScript literals. The ARM scalar body
  actually uses `addw …,#3` and `addw …,#5` with no constant-pool load or
  count check in the backedge. `LOADKR` is different: BLua32's typed static
  data lowering supplies an index read from memory, not a bytecode K field.
  The existing dynamic instruction still checks it against the image pool.
- **A bound fixed-layout proof is not fully reused.** `Blua32RomFunctionDirectory::read`
  verifies ROM control flow; `refreshWord`/`verifyInstructionWord` recheck
  the same jump/skip bounds on first preparation. That is cold work, not a
  repeated loop check. Separately, `NativeLowering::emitPublicEntry` emits a
  fixed slot-window check: the ARM scalar trace above begins by loading the
  run-state capacity, comparing it with `8`, and branching to replay. It
  does not repeat on that trace's local backedge. Audit this separately from
  real stack growth and inlined-frame capacity (`lj_asm.c:asm_tail_link` /
  `lj_asm_arm.h:asm_stack_check` in LuaJIT).
- **Immutable backing is different from mutable memory.** LuaJIT's
  `lj_record.c:rec_idx_key` guards the facts the trace needs about a live
  array or hash slot; `lj_opt_fold.c` hands repeated accesses to the
  memory-optimization passes. BMSX likewise cannot discard the effects of
  the live bus aperture, MMIO or code write watches. The TS scalar dispatch
  still lands arithmetic variants in one arm and selects register vs constant
  in `arithmeticLeft/Right`; C++'s ordinary handlers split the operand modes.
  That TS difference does not explain the native Mini timings.

No causal link from these gaps to the warm cart results has been measured.
The generated ARM field spills and actor instruction gap above are separate,
measured costs; the broader optimization work in
[the LuaJIT implementation plan](luajit-implementatieplan.md) remains open.

### Interpreter-only A/B against pinned LuaJIT

The earlier 5× figure was **ARM instruction visits**, not elapsed time:
the [prior scalar field-loop capture](lua55-complexity-review.md#string-fields-the-instruction-does-not-own-a-mutable-hash-slot)
recorded 1,189,361 BMSX versus 222,479 LuaJIT instructions. JIT-on cart
timings do not answer that question. Here A is `55ecf80f6`, B is the
cutover `3acb4fffc`, each with its own `-O3` Lua compiler and native blocks
**off** at build time. LuaJIT is the repository pin with `-joff`. No debug
hook, runtime history, rendering or audio. The shared Lua source, eight
warmups, checksums, and BMSX guest debits match. These are isolated function
calls, not frame times.

| Lua input | Physical Mini wall time (ms): A, B, LuaJIT | B vs A wall time | B / LuaJIT wall time | QEMU ARM instruction visits: A, B, LuaJIT | BMSX guest cycles (A = B) |
| --- | --- | ---: | ---: | --- | ---: |
| `scalar_loop` | 0.473, 0.283, 0.071 | −40.3% | 3.99× | 364,696; 259,076; 44,207 | 8,224 |
| `field_loop` | 1.397, 1.043, 0.310 | −25.3% | 3.36× | 1,177,068; 987,452; 234,775 | 84,034 |
| `actor_update_calls` | 40.221, 31.171, 5.510 | −22.5% | 5.66× | 32,248,244; 28,079,273; 4,370,899 | 2,014,310 |
| `pietious_collect_events` | 6.458, 5.735, 1.806 | −11.2% | 3.18× | 4,315,182; 3,979,896; 1,177,372 | 155,548 |

Physical wall time is the median of nine alternating measurements, at
1.2 GHz on one Mini CPU core using the ARMhf SDK (`check_abi.py` passed).
The existing comparison harness limits the call with write markers; a
test-only clock sampler at those two boundaries records wall and thread CPU
time, with no counting plugin active on the device. For the field loop the
wall-time ranges are 1.378–1.423, 1.019–1.098 and 0.304–0.407 ms; the
thread CPU medians are 1.391, 1.037 and 0.305 ms. The empty calibration was
17, 19 and 19 µs wall, not subtracted. QEMU counts were obtained separately
with the existing ARM instruction/transaction plugin, one marked call per
input. GCC 15.2/Linux ARMhf produces those counting-run ELFs; the physical
builds use the Mini SDK GCC 10.2. These are not hardware instruction counters.

The executed Thumb-2 fetch-to-dispatch strip at `0x415886..0x4158c0`
is 22 instructions, including five spills to `[sp,…]` and the separate
tariff store. It ran 11,274 times in `field_loop` (248,028 visits, **25.1%** of
B's whole invocation). It reloads the function's base and word pointer,
subtracts/reshifts the guest PC to a word index, and keeps both the word
and successor bookkeeping live across dispatch. Pinned LuaJIT
`vm_arm.dasc:ins_NEXT1/2/3` loads the opcode, advances a live bytecode
pointer with a post-indexed load, extracts A/D and branches through the
dispatch table. It has no guest-cycle tariff. The old BMSX path loaded the
decoded row and its refresh and slot admission state; those checks are
gone from the repeated BMSX path, but removing them did not produce the
same ARM dispatch shape.

The exclusive field `runLoop<false>` count dropped from 1,042,747 to
807,099 (includes inlined operations, not just dispatch). Memory reads
dropped from 405,262 to 316,604, but writes rose from 103,820 to 145,317;
LuaJIT used 94,095 reads and 12,506 writes. B still spends 76,800 visits
in the out-of-line `TableRecord::stringNode` and 59,508 in
`tryOverwriteString` on that input. On the Pietious input the loop saves
321,728 exclusive visits while `mspace_malloc` stays at about 138k and
`TableRecord::resize` at about 137–138k. The measured remaining work is not
a single constant-count check or a JIT issue.

The TypeScript result depends on how the harness is loaded. Direct `tsx`
execution reported a field-loop slowdown, 4.295–4.346 → 5.980–6.017 ms;
its V8 sample profile spends substantial time in the module's opcode/enum
getters, and the separate write-count probe records one frame-PC store per
invocation in both builds. With the **same driver and ROMs** bundled using
the Node release bundler flags, the field loop improves, not regresses.
Four paired runs pinned to one host CPU, Node v22.23.1, nine batches of 32
calls after 64 warmups; ranges of per-run medians (ms), A → B:
scalar 0.060–0.064 → 0.060–0.064, field 0.206–0.242 → 0.178–0.188, and
Pietious 0.896–0.913 → 0.852–0.888. The comparison README now reproduces
the bundled run. This is neither a browser nor a game-frame comparison.

`trace:opcodes` previously used the deleted decoded dispatch list. The
opcode and decision reporters now use the same executable `Bc` and internal
tables as the CPU. The scalar and native GNU table sizes match the actual
ARM ELFs; the Python report tests pass. No gem5 executable was available,
so this is not a fresh gem5 cycle capture.

Raw evidence, commands and timing ranges: `~/.cache/bmsx/bytecode-interpreters.XKQeC6`.

### Validation scope

Both C++ core configurations build. Focused CPU/tariff/memory/strings/tables
runs passed 25 distinct CTests in each configuration, including branch and RAM
rewrite/replay, diagnostics, heap floor, controller/frame timing and geometry;
a worker-enabled build with native exit tracing also built its replay tool and
passed the RAM-code test. The six owning TS suites using the real C++ runners
passed 49 cases each with native code enabled and disabled. Firmware FSM
conformance passed at O0 and O3 in both TS and C++ tiers.
`npm run test:runtime-replay` passed both cross-core traces, the native host
rewind path and the libretro pause/rewind/save-load ABI. `npm run test:gc-stress`
passed eleven guest cases and live-collection rewind in both backend pairs.
`npm run test:gc-pressure` is not a pass: the cutover TS interpreter did not
reach the pressure barrier within its existing fixed grant schedule; the
clean baseline reached it but failed the emergency-collection assertion.
An independent longer diagnostic offer advanced to the barrier (6,824,412
guest cycles on the baseline, 9,662,412 on the cutover). Afterwards the
cutover guest failed the weak self-key assertion; the baseline reached its
return with that diagnostic schedule. The cutover is not stuck at a PC, and
the original grant, weak reachability and memory assertions were not relaxed.
The 384-entry table literal above the new 255-index immediate boundary is a
concrete follow-up for lowering: the pinned `lj_parse.c:expr_table` emits a
template `TDUP` for constant fields, or packs array/hash size in `TNEW`'s D;
the BLua32 emitter currently emits separate stores for those fields. This
checkpoint does not change the format again.

The full C++ suite is not a pass: older C++ test sources still name deleted
encoding and page-cache structures. Keep valid behavior tests and migrate
them rather than reintroduce compatibility. The C++ throughput `--comparisons`
smoke runs passed in both configurations. The broader CPU-execution benchmark
still has a pointer-workload fault reproduced on the baseline; its filtered
register workload also fails the current driver’s whole-runtime byte equality
gate. Those are not ARM32 harness failures.

Fresh artifact store and clean export (`~/.cache/bmsx/bytecode-rebuilt.vDX1Nn`):
Release and debug BIOS and 62 of 65 tracked carts rebuilt in both modes. The
three remaining build failures also reproduce on `55ecf80f6`:
`iterators_manual` and `loops_manual` assign read-only loop variables;
`repeat_scope_probe` fails cart lint for a duplicate initializer. No old-format
file was retained in that export, and existing local exports were not deleted.

The old C++ cross-page link fixture is replaced by one independently funded
loop that takes both paths and checks effects, RAM source rewrite, and replay
on each backend. Heap floor and geometry exercises use real function entries
instead of requesting artificial compiled entries at interior PCs. Diagnostic
workloads warm the real producer and count completed work without relying on
code-view pointer identity or one native entry per Lua helper.

Evidence for these runs: `/tmp/bmsx-native-continue.FrtHvM`.

## C++ interpreter dispatch loop toward `ins_NEXT` (2026-12-07, uncommitted)

LuaJIT reference read: `vm_arm.dasc` fixed registers (`KBASE` r5, `PC` r6,
`DISPATCH` r7, `BASE` r9, `INS` lr) and `ins_NEXT1..3` (post-indexed
`ldr INS, [PC], #4`, table load, `bx`, no per-instruction test);
`lj_dispatch.c` `lj_dispatch_update` (mode bits select the dynamic table;
`DISPMODE_INS` fills every entry with `lj_vm_inshook`/`lj_vm_record`/
`lj_vm_profhook`, otherwise the static table is copied back) and
`->vm_inshook` (count hook decremented only in hook mode, then re-dispatch
through `GG_DISP2STATIC`); hot counting only at `FORL/ITERL/LOOP/FUNCF`.

Changes (`machine/cpu/cpu.cpp` run loop, `cpu_dispatch.inl`,
`jit/trace_recording.h`, `spec/blua32/opcode.h`, `bytecode.h`):

1. Issue tariff is a constant of each handler label (`BC_CYCLES` constexpr),
   not a table load at dispatch.
2. `const u32* ip` is the live word pointer (LuaJIT `PC`: the word after the
   issuing one); `pc/nextPc/previousPc/index` per-instruction locals are gone.
   Guest PCs are derived only when published. `lastPc` stays exact without a
   per-instruction store: transfers record `branchSource` (issuing PC) and
   `branchTarget` (first word of the new straight-line run); the predecessor
   of `ip` is `branchSource` at the run start, otherwise `ip - 1`.
3. `canReuseFrame` is gone. An exit request (observer, pending final mark)
   selects an exit row whose every entry runs `dispatch_exit` (un-issue the
   fetched word, publish, leave), as `DISPMODE_INS` installs `vm_inshook`.
   Native builds: third row of `NativeTraceRecording` (mode bits combined in
   `selectDispatch`, exit overrides record as hooks override recording in
   LuaJIT). Non-native computed builds: a local row pointer. Switch builds
   (non-GNU) keep a flag in `DISPATCH_NEXT`: a switch has no row to swap.
   `DISPATCH_NEXT` tests only the grant.

Rejected: a loop-local budget synchronized at publish/resume. On Thumb-2 the
local is spilled (eight callee-saved registers, already oversubscribed) and
the count got worse than step 2; reverted.

QEMU Cortex-A7 counts, B-era ROMs, one measured call, host instructions
(checksums and guest cycles identical to B in every step):

| fixture | B | 1 tariff | 2 ip | 4 exit row |
|---|---:|---:|---:|---:|
| scalar_loop | 259,076 | 260,079 | 210,839 | 199,553 (−23.0%) |
| field_loop | 987,452 | 984,361 | 838,837 | 806,041 (−18.4%) |
| actor_update_calls | 28,079,273 | 27,992,603 | 25,770,276 | 25,304,143 (−9.9%) |

Step 5, rewind history as a mode (as the native tier already did): the
interpreter records its thread window once per history epoch
(`Thread::recordWindowWrites`, formerly `recordNativeWrites`, now shared) at
fetch and at every RESUME (stack moves reset the epoch), and
`SET_REGISTER_FAST` uses the admitted store (`ValueSpan::setAdmitted`)
instead of `set` with its per-store `historyWritesArmed` test.
Instrumented execution keeps the recording store.

| fixture | B | 5 admitted stores |
|---|---:|---:|
| scalar_loop | 259,076 | 169,317 (−34.6%) |
| field_loop | 987,452 | 724,609 (−26.6%) |
| actor_update_calls | 28,079,273 | 24,327,494 (−13.4%) |

MOV (handler + tail) 36 → 30 host instructions. Tests: nojit 82/82 and
native 77/77 fresh CTest (including `ram_history`, `cpu_save_state_replay`,
`libretro_save_state`, both rewind recording policies, the migrated exact
grant scenarios), `npm run test:runtime-replay` PASS.

`cpu_exact_grant_test.cpp` migrated to the current contract: Bc tariffs,
per-function `PreparedCode` entries (warmup publishes the function entry
only), RAM code through `installRamFunction`, a transfer after HALT, native
skipped-division loop as one bounded group (as its non-skip case already
was). The per-word numeric feedback scenarios (adaptive/copied/native
arithmetic profile) were removed with their registrations: that mechanism no
longer exists. 9/9 scenarios pass in nojit and native builds.

Step 6 (item 1), typed admitted stores: `ValueSpan::setAdmitted` stores
through `AdmittedWord`/`AdmittedTag` so a register store no longer forces a
reload of the frame's span pointers. scalar_loop 169,317 → 160,114,
field_loop 724,609 → 727,688, actor_update_calls 24,327,494 → 24,341,584.

Step 7 (item 3), `FrameField::Top` is MULTRES only. LuaJIT read:
`lj_gc.c` `gc_traverse_thread` (marks to `th->top`, nils above it in the
atomic phase) and `gc_traverse_frames` (each Lua frame to `framesize`);
`lj_snap.c` `lj_snap_restore` "Compute current stack top" (exact
`frame + snap->nslots` only before `BC_CALLM/CALLMT/RETM/TSETM`, otherwise
`curr_topL`). LuaJIT never tracks a highest-written slot; MULTRES is a
register written by open producers and read by open consumers.

Contract now, in every owner: Top is written only by open producers (CALL or
VARARG requesting all results, RET into such a CALL, open builtin results)
and read only by open consumers (open-argument CALL, open RET, open
SETLIST); elsewhere it is unspecified. The GC scans the running frame to
`base + capacity` and its atomic Clear stage nils everything above, so a slot
is always live-or-nil (C++ `gc_heap.cpp`, TS `gc_heap.ts`; the old
`min(Top, capacity)` bound would wipe live registers under the new contract).
Removed: the interpreter's per-store `registerTop`/`publishedTop` (C++
`SET_REGISTER_FAST`, TS `executeCode`), `extendTop`/`topAfter` in helpers
(table, concat, comparison, memory, calls), SETLIST's trailing Top write, the
native compiler's `NativeFrameTop::written` floor lattice (exit planning,
`emitLinkedTop`, leave gate, `guardFrameTop`, return gate `max`, dispatch
widenings, `NativeStringSliceEquality::top`), and the JS tier's per-exit
`registerTop`/`resetsRegisterTop` and generated `T` local. `extendTopBit` /
`FRAME_EXTEND_RESULT_TOP` / `CALL_RESULT_EXTEND_TOP` renamed to the implicit
invocation marker (`implicitBit`, `FRAME_IMPLICIT_RESULT`,
`CALL_RESULT_IMPLICIT`). Native returns store the receiving extent
unconditionally (exact for an open request, dead otherwise: cheaper than a
test). `getFrameRegisterCount` is the window capacity (IDE fault view lists
the whole window).

| fixture | B | 6 typed stores | 7 MULTRES only |
|---|---:|---:|---:|
| scalar_loop | 259,076 | 160,114 | 147,776 (−43.0%) |
| field_loop | 987,452 | 727,688 | 689,754 (−30.1%) |
| actor_update_calls | 28,079,273 | 24,341,584 | 23,182,521 (−17.4%) |

Checksums and guest cycles identical to B. MOV is 16 handler + 8 dispatch
host instructions (was 30 in total); left in the handler: the grant
read-modify-write and its reload after the `u8` tag store.

Tests rewritten to the contract: extent assertions removed; open requests
assert MULTRES; parity compares the whole window, not `[base, base+Top)`.
Fixtures that relied on extent semantics were malformed Lua bytecode and
were fixed rather than accommodated: open RET/CALL without an open producer
(`cpu_compiled_calls`, `cpu_value_placement_cycles`), dropping a GC root by
lowering Top (`cpu_gc_work` now nils the register), and `gx_gte_test`
restoring CPU state without RAM (it passed only because the exception
vector's open RET copied ten registers back into the interrupted frame).
Ran: nojit 82/82 and native 76/76 fresh CTest, `npm run test:runtime-replay`
PASS, TS: 29 Top-touching machine files 444 pass/0 fail (6 skipped), 13 further
`cpu_*`/`compiled*`/`heap*` files 50/50, `cpu_value_placement_cycles` and
`cpu_string_method_trace` pass;
`affine_visuals` "large image catalog" fails identically without this change.
`native_ir_test.cpp` (unmigrated) was moved to `NativeFrameTop::exact()`.

Stack writes: field_loop 145,317 → 89,972. The dispatch tail is now
`mov; ldr r3,[sb],#4; str (word spill); uxtb; ldr (table from stack); ldr;
orr; bx` (8, of which 2 are spill traffic and 1 a register shuffle).

### Step 8: test the charged grant, not the member

The `u32` payload store of `AdmittedWord` shares `int`'s alias set, so the
DISPATCH_NEXT test after a register store reloaded `instructionBudgetRemaining`.
`DISPATCH_CHARGE` now also leaves the charged value in a loop-local `charged`
(dead outside one handler, so a scratch register, unlike the rejected
loop-local grant), and `DISPATCH_NEXT_CHARGED()` tests it. Only handlers whose
body cannot debit the grant again use it (26: moves, constants, globals,
upvalues, arithmetic, NOT/BNOT/UNM, conditional jumps, numeric FOR, ISNEXT,
ITERN's fall-through, TBC's nil path); anything that can reach a builtin,
metamethod, CALL, close or an extra charge keeps DISPATCH_NEXT, so a further
debit still stops the run before the next issue. Rule 8 in the runLoop comment.

| fixture | B | 7 MULTRES only | 8 charged grant |
|---|---:|---:|---:|
| scalar_loop | 259,076 | 147,776 | 143,163 (−44.7%) |
| field_loop | 987,452 | 689,754 | 682,069 (−30.9%) |
| actor_update_calls | 28,079,273 | 23,182,521 | 23,136,295 (−17.6%) |

MOV: 14 handler instructions plus the branch, no grant reload.

Rejected (measured): dropping the `word` local so handlers re-read `ip[-1]`.
GCC then spilled `ip` (fetch = stack load + post-indexed load + stack store;
every handler a stack load of `ip` before `ip[-1]`): scalar_loop 153,924,
field_loop 709,214, actor_update_calls 23,516,943. Documented in the runLoop
comment. The remaining tail cost (`word` spill, row pointer from the stack,
Thumb bit `orr`) is register pressure on Thumb-2's eight callee-saved
registers, not a dispatch-structure issue.

Step 8 tests run: nojit 81/81 and native 76/76 freshly linked CTest,
`npm run test:runtime-replay` PASS (C++-only change; TS untouched).


Remaining per-handler overhead in a MOV (≈30 host instructions; LuaJIT ≈8):
- grant: load/subtract/store of `instructionBudgetRemaining`, then reload and
  compare (6). It is reloaded because the register stores alias it;
- `frame->registers` words/tags pointers reloaded after every store (`ldrd`
  twice): the `u8` tag store is a character-type store and aliases everything;
- `ValueSpan::setEncoded` → `recordPrivateValueWrite` history-watch test on
  every register write (5: `ldr m_ram; cbz; ldr; lsls; bpl`);
- `registerTop = max(...)` (3) and the word spill/reload (2).
These belong to the value-slot store contract and the grant representation,
not to dispatch; they are the next measured targets.

Tests run: nojit 72/72 and native-blocks 67/67 freshly linked CTest tests;
`npm run test:runtime-replay` (replay, cross-core default/javascript, host
and libretro rewind) PASS. Not runnable: 30 C++ test sources still in the
pre-cutover encoding (`cpu_boundary`, `cpu_exact_grant`, `cpu_compiled_*`,
`native_*`, …); their binaries in `build-native-cpu-blocks` are stale and
were excluded. TS run loop not yet restructured (parity open).
