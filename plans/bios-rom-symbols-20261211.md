# Proposal: BIOS `global<const>` as ROM symbols (step 2 of `global`)

Status: accepted 2026-12-11 with three sharpenings from review. Step 1 (Lua 5.5
`global`, BIOS library declared `global<const>`) is in 96c9e22f4.

Sharpenings:

1. Constant folding is a general compiler property, not a BIOS special case.
   It is transitive and includes recursive functions.
2. A BIOS `global<const>` is protected program-wide, whatever its value's
   representation: `math = {}` is a compile error, `math.sin = x` is allowed.
   Constness is a language contract. Folding is an optimization.
3. ROM function identity is the function record address, however often the
   expression is evaluated.

Out of scope: a new CALL opcode, wrappers, run-time ABI versioning, immutable
namespaces.

Phases:

- **A, done:** `ValueTag.RomFunction` (point 2 below), in both machines, the
  JIT and the generated JS. Canonical closures are gone.
  `BLUA32_FUNCTION_STATIC` is renamed `BLUA32_FUNCTION_PROGRAM_ENTRY`: its
  only remaining meaning is "cop0.exec may start this". The compiler no longer
  sets it on `<const>` locals or const-module exports.
- **B, done:** transitive constant folding in the compiler (point 1 below).
  As built:
  - B1, machine: a pool constant may be a BuiltinFunction (payload < builtin
    count) or a RomFunction (payload = a published capture-free function
    record of the same image). Both validators (TS `image_validation.ts`,
    C++ `image_validation.cpp`) accept them. A cart constant naming a system
    record is phase C.
  - B2, toolchain: function constants are pool entries the linker writes,
    `{ kind: 'rom_function', protoId }` and `{ kind: 'builtin', id }`, loaded
    with LOADK. The proto is named by id, so a recursive function can name
    itself before its index exists. The optimizer treats these loads as
    opaque but hoistable. LOADK, not CLOSURE: CLOSURE reads the record on
    every evaluation, and the Mini runs the interpreter.
  - B3, compiler (`compiler/constant_bindings.ts` + `compiler.ts`): exact
    facts in declaration order, no fixpoint. A local is constant when it is
    never written (semantic `Ref.isWrite`) and holds a function without
    upvalues, a builtin, or an alias of either. Locals a body reaches are
    declared before it, so all are known when it is compiled. The exception is
    the function itself: a `local function f` is folded before its body only when every
    other outer reference captures nothing, and the compiler asserts zero
    upvalues afterwards. A nested read of a constant local is LOADK, so the
    nested function loses that capture and can fold in turn. The declaring
    function keeps its register. Mutual recursion through a forward-declared
    local is not folded: that local is assigned.
  - B4: boot primitives (`__bmsx_*`) cannot be assigned in a system program
    (compile error). The startup's own clearing is not an assignment.
- **C:** BIOS `global<const>` protection and link-time symbols (point 3 below).

## What a BIOS call costs today

A cart's `print(x)` is `GETGL slot; CALL`. The slot holds a closure in RAM,
which the BIOS created at boot. The closure points at the function record in
the BIOS ROM. GETGL is one load, so loading the callee is cheap. The callee
is not a link-time constant, though, and that blocks the compiler and the JIT.

The finding that shapes the design: **the BIOS library functions are not
capture-free.** `print`, `pairs`, `tonumber`, `assert` and `error` each capture
2-6 module locals, mostly builtin values (`select_args = __bmsx_select`) and
local helper functions (`stringify`). Of the 380 BIOS prototypes, 214 are
"static", but several of those still have captures. A closure with captures
has no link-time address, so there is nothing to call "directly".

## Proposal

1. **Builtins and capture-free functions are constants.**
   - `__bmsx_*` builtins have fixed ids (`spec/blua32/builtin.ts`). A `<const>`
     local initialized from one folds to a BuiltinFunction constant.
   - A `<const>` local function without captures folds to a function constant.
   - With both folds, most library functions stop capturing anything.
2. **A capture-free ROM function is a value, not an object.** Add a light
   function tag, Lua's `LUA_VLCF` for Lua code: tag + function record address.
   - No allocation, no canonical-closure lookup, no GC.
   - Equality is the address. The domain follows from the ROM range.
   - CALL builds the frame from the record. It never needs GETUP, because
     there is nothing to capture.
   - This replaces the canonical closures of capture-free static functions:
     `StaticClosureIndex`, its sweep/retire path and `staticClosureFromLatch`
     go away (in both machines).
   - RAM chunks from `load` keep closures: their record is not in ROM.
3. **BIOS `global<const>` with a constant value becomes a link-time symbol.**
   - The cart linker already reads BIOS function addresses
     (`readBlua32BiosImports`).
   - A cart read compiles to a constant load, and a call to `KLOAD; CALL`
     with a known callee, which the JIT can specialize.
   - A cart write is a compile error. `setglobal` faults on the name, through
     a const flag in the global-name table.
   - The slot keeps the same value, so `getglobal('print')` and identity stay
     right.
   - This is a BLua32 extension: in Lua 5.5, `global<const>` is per chunk.
     The BIOS is linked like C's libc, and the user chose this.
4. **No new call opcode.** With a constant callee, the existing CALL is the
   direct call. The frame model does not change.

## Out of scope / later

- Namespaces (`math.sin`): `math` is a mutable table, so `math.sin` cannot
  fold. That needs read-only BIOS tables or link-time namespaces for carts,
  as a separate decision.
- BIOS globals whose value is a table, or a closure over mutable state, stay
  ordinary slots. They remain `global<const>` within the BIOS chunk.

## Expected effect

- The interpreter's per-call cost barely changes: GETGL and KLOAD are both
  one instruction.
- The gains:
  - no closure allocation or host-map lookup for capture-free functions
    (`pcall(function() ... end)`, local helpers);
  - known callee identity for the compiler and the JIT;
  - carts cannot overwrite BIOS functions;
  - less machine code to maintain, because the canonical-closure index goes.

## Cost estimate

- The new tag touches about 30 `ValueTag.Closure` sites in 9 TS files and
  25 in 15 C++ files: interpreters, JS codegen, sljit JIT, GC, frames, `type`,
  `tostring` and table keys.
- The compiler gets constant folding for builtin and function locals.
- The linker gets BIOS symbol constants.
- The global-name table gets a const flag.
- Overall it is larger than step 1, and partly offset by what it deletes.
