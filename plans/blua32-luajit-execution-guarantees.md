# BLua32 execution guarantees after LuaJIT

Status: design, 2026-12-06. Nothing implemented yet.

Goal: remove per-instruction bookkeeping and checks from the BLua32 interpreters
(C++ `CPU::runLoop`, TS `CPU.executePage`) by giving BLua32 code the same
guarantees LuaJIT gives a prototype. The cycle tariff stays per instruction
(guest-visible contract); everything else moves to load time, function entry or
the dispatch table.

## What LuaJIT guarantees, and where

Read in `third_party/luajit/src`:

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
- Counters stay in memory off a pinned base register; no register-resident
  instruction budget. BMSX `instructionBudgetRemaining` via `this` already
  matches this.

## What BMSX already guarantees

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
