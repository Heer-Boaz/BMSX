# ROM tables: the runtime value of `module<const>` (2026-12-11)

Decision, agreed by the user on 2026-12-11 after a review round with ChatGPT:

- `module<const>` is the existing construct for "this module's exports are
  immutable". No new syntax (a proposed `rom` keyword was dropped).
- The runtime value of a const module, and of every nested table in its
  exports, is a ROM table: a new `ValueTag.RomTable` whose payload is the
  address of a table record in ROM, in the same way as `RomFunction`.
- All BIOS namespaces become const modules, so they are immutable: `math`,
  `string`, `table`, `utf8`, `coroutine`, `os` and `lua_compiler`. This is a
  deliberate BLua32 deviation from Lua 5.5. Carts can no longer patch the
  library (`string.trim = ...`).
- Const module constructors may use any key and value that can be stored in
  ROM, transitively: positional fields, integer, boolean and string keys.
- One data model with two evaluation times. Compile-time resolution of module
  exports, BIOS namespaces and nested ROM tables is one operation; a dynamic
  read of a ROM table is the same lookup at run time. Mechanisms that only
  exist because a const module had no runtime value are deleted (list below).
- Out of scope: inlining across images. A cart calling a BIOS function gets a
  known callee (LOADK + CALL), not an inlined body.
- Mutable singleton state of a module moves to `.bss`/`.data` where that is
  semantically right (as `math/random` already does). An exported function
  may still create objects and closures when it runs. Only the exported values
  themselves must be storable in ROM.

## The contract

| Operation | ROM table |
|---|---|
| `type(t)` | `"table"` |
| `t[k]`, `t.k`, `rawget`, `next`/`pairs`/`ipairs`, `#t`, `rawlen` | allowed |
| `t[k] = v`, `rawset`, `table.insert/remove/move/sort` on it | fault |
| `setmetatable(t, mt)` | fault; `getmetatable(t)` is nil |
| as `__index` of another table or of strings | allowed |
| equality, `rawequal`, as a table key | by ROM address |
| GC | no traversal, no marking |
| iteration order | the stored layout, as for any table (not specified) |

The write fault uses a new reason, "attempt to modify a read-only table". Reason
14 says "attempt to assign to const variable", which names a variable.

Storable in ROM: nil, booleans, numbers, Strings (final ids),
`RomFunction`, `BuiltinFunction`, system functions (cart side), nested ROM
tables, link values (asset addresses) and static storage addresses. A closure
or a heap table is never storable, so a ROM table cannot reach a GC object.

## What exists today (verified on master afb0f9e7e)

- **TDUP templates** (`toolchain/ts/rompack/blua32_table_template.ts`,
  `TableTemplate` in `machine/ts/machine/cpu/table.ts`) already hold a table's
  array part and hash nodes in ROM. They use the RAM storage layout, with chain
  links and final String ids, and `templateStringNode` looks a key up in them.
  The header holds `free` and `newIndexAbsent`, which are mutable-table
  bookkeeping. A ROM table keeps the node layout and the lookup, without those
  two fields. `NIL_MARKER_TAG = ValueTag.Table` stays valid, since RomTable
  is a different tag.
- **Table storage is RAM-only.** Every accessor reads through
  `readRamRecordWord` and `RAM_RECORD_WORD_MASK`. A ROM table therefore needs
  its own read path over the ROM view. It cannot pass through `TableRecords`.
- **Fast paths test the tag first.** For example GETFIELD/SELF test
  `valueTag(base) === ValueTag.Table` before the own-key probe, SETFIELD runs
  `tryOverwriteString` only for `Table`, and the generated JS in
  `compiled_block_table.ts` also guards on the tag. A RomTable never takes a
  RAM table fast path, so stores fault from the slow path with no new check on
  RAM tables.
- **String methods** go through a dedicated root, `gc.stringIndexTable`. The
  BIOS sets it with `__bmsx_set_string_index(string)`. It is a GC root and is
  saved in the save state. `table.ts:383` (`finishIndex`) and the generated-JS
  fast path (`compiled_block_table.ts:62`, which requires
  `vt(root) === Table`) read it.
- **`module<const>`** exists. Four BIOS modules use it: `math/sin`,
  `string/float/decode`, `gpu/system_vram_region` and `tty/layout`.
  - Its exports must be static: `assertConstModuleExportsAreStatic`.
  - Nested named fields are namespaces, and a member read resolves to the leaf
    at compile time.
  - Using a const module as a value is a compile error, "Module root is
    compile-time only" (`failCompileTimeModuleRootRuntimeUse`).
  - Const module bodies never run: "const modules are compile-time symbol
    tables ... carry no runtime proto and are never statically initialized"
    (`compileLuaChunkToProgram`). A module with a run-time side effect
    cannot be const. `math/random` seeds its state in its body
    (`set_seed(random_state, *time_ms, 0)`). That seed moves to the BIOS
    start-up (`math.randomseed()` once, as Lua seeds at state creation).
  - The export values come from a syntactic pre-pass
    (`const_module_exports.ts`, `static_functions.ts`, `module_shape.ts`) that
    accepts literals, literal const locals, top-level functions, storage
    addresses and link values only. It does not accept another module's
    export (`cos = trig.cos`), a builtin (`copy = __bmsx_table_copy`) or a
    positional field.
  - Function exports must pass `assertStaticFunctionInstructionSet` (the June
    "systems lane": no tables, strings, globals, closures, varargs or
    concatenation; 19d204667). The model of that time (static protos without
    a heap) is gone: a capture-free function is a ROM function whatever it
    executes. The gate and `staticCallTargetScope` go, as agreed: no
    artificial limits on what an exported function does.
  - `StructTypes` (`static/constants.ts`) asks for exported constants lazily
    through `StaticBindings.value`, so it can read the new model. Const
    modules compile first, in dependency order (`orderLuaModuleBodies`
    exists), so an importer always sees a finished static table.
- **The export model has three parallel stores** per module:
  `exportConstValueByPathKey` (constants), `staticFunctionExportByPathKey`
  together with `exportProtoIdBySlot` (functions), and the export slots
  (`exportSlotsByPathKey`, `moduleExportEntries`). Export shapes are
  string-keyed only (`ModuleExportShape`, `visitNamedTableFields`).
- **BIOS function imports.** `BIOS_FUNCTION_MODULE_PATHS` (TS `spec/bmsx/bios.ts`,
  C++ `bios.h`) pins three BIOS modules to slots in the function table. The
  related code: `BiosFunction`, `BIOS_FUNCTION_EXPORTS`,
  `Blua32BiosFunctionExport/Import`, `biosImports.functions`,
  `resolvePinnedBiosFunctionIds`, `recordBiosFunctionImport` and
  `biosFunctionImportIndex`. Carts and the cartlib use it via
  `require('string/float/decode')` and `require('gpu/system_vram_region')`.
- **BIOS `global<const>` names** (phase C) are name records with a linked
  value. `readConstGlobals` reads them from the BIOS image. The 8 unlinked
  names are exactly the namespace tables and `load`.

### What the BIOS namespace functions capture today

Compiled BIOS at O3 (scratch script; capture lists are declaration names):

- Capture-free already: all of `math` except `random`/`randomseed`,
  `coroutine` except `status`, `compiler_api.load`, `os.clock` and most of
  the `os` helpers. `compiler/load.compile_chunk` and most of
  `syntax_factory` are capture-free too.
- Every capture falls into one of four kinds, each with a fixed remedy:
  1. **A `<const>` local holding an export of a module that is not const.**
     Examples: `check_integer = require('number/parse').checkinteger`, used
     by `table.insert/remove/move/unpack`, `string.rep` and `utf8.*`;
     `integer` in `math/random`; `concat` in `string.reverse`.
     Remedy: make the dependency a const module. The export becomes a link-time
     constant, which phase B folds.
  2. **A self-reference to the module's own table.** Example:
     `syntax_factory.index_path` uses `syntax_factory`. Remedy: in a const
     module the table is its ROM table constant.
  3. **A private constant data table.** Examples: `status_names` in
     `coroutine.status`, `literal_factory_by_type` in `syntax_factory.literal`.
     Remedy: a ROM table (see compiler phase, non-escaping const tables).
  4. **A local declared first and assigned later, for recursion.** Examples:
     `match_at` and `results` in `string/pattern_match`, `unpack_range` in
     `table`. Remedy: the compiler recognises a single direct assignment
     after the declaration as a known function (phase 3).
- The imperative builders (`table.insert = function ...`,
  `string.find = pattern.find`, `coroutine.close = close_thread`) become one
  return constructor per namespace.

## Phases

Each phase is in both machines (TS and C++), the interpreter and generated
code (generated JS, C++ JIT), as with `RomFunction`. Phase A of
`RomFunction` touched 148 files. This feature is of the same order.

### 1. Image format and validation

- ROM table record in `.rodata` (system and cart images): header with the
  array size and hash size (no `free`, no `newIndexAbsent`), then the array
  values, then the hash nodes in the RAM node layout. The validator checks the
  bounds, the chain links, valid String ids, and that every value is storable
  in ROM. A nested RomTable value must name a ROM table record. A
  RomFunction value must name a function record (system records allowed from
  a cart, as with constants today).
- The header stores the border (`#t`), decided 2026-12-11. The linker picks
  a valid Lua border once (deterministic, also for tables with holes). The
  runtime never computes it.
- `ValueTag.RomTable` in `spec/blua32/value` (TS and C++) and the new fault
  reason with its machine string.

### 2. Runtime

- Read paths:
  - GETFIELD/SELF/GETTABLE/GETINDEX: a RomTable branch after the RAM table
    test, so RAM tables pay nothing. Non-table receivers pay one compare, on
    a path that is already slow.
  - the `__index` chain in `finishIndex`, with a RomTable as an `__index`
    target, including `stringIndexTable`;
  - `rawget`, `next`, LEN/`rawlen`, `table.copy`, `table.unpack`,
    `table.concat` and `ipairs`. `table.copy` of a ROM table is a template
    copy (as TDUP).
- Write paths: SETFIELD/SETTABLE/SETINDEX slow paths, `rawset`,
  `setmetatable` and the table library raise the new fault.
- Value plumbing: `type`, `rawequal`, canonical key and hash (address), GC
  marking skips the tag, value snapshots in the Studio/IDE.
- Generated JS (`compiled_block_table.ts`) and the C++ JIT: tag guards, plus
  the string-method fast path accepting a RomTable root. Possible later in the
  JIT: a load from a RomTable with a constant key is a constant.
- The string index becomes a property of the system image (the address of the
  `string` ROM table, written by the system link). That removes the
  `stringIndexTable` root, its save-state field and the
  `__bmsx_set_string_index` builtin. The string-method paths (interpreter,
  generated JS, JIT) use the invariant directly: the string index is always a
  ROM table, and they keep no RAM-table case.

### 3. Compiler and linker: one static table model

- Replace `ModuleExportShape`, `exportConstValueByPathKey`,
  `staticFunctionExportByPathKey` and `exportProtoIdBySlot` for const modules
  with one static table value. Its keys are any storable key, and its values
  are a constant, a ROM function (proto), a builtin, a system function, a link
  value, a static storage address or a nested static table.
- The linker writes each static table as a ROM table record in `.rodata`. It
  writes function records, nested tables, link values and storage addresses
  as relocations. Strings get their final ids.
- A const module used as a value is a LOADK of its RomTable, and
  `failCompileTimeModuleRootRuntimeUse` /
  `failStaticFunctionExportRuntimeValue` go. Export slots disappear for const
  modules. Modules that are not const keep their slots: they are runtime
  state.
- Recursion without source rituals: `local f; f = function ... end` (and
  `local a, b; a = function ... end; b = function ... end` for mutual
  recursion) binds a statically known function when the assignments follow
  the declaration directly and the names are never written again. Nothing
  can read the names before their assignment (creating a closure runs no
  code), so this is what `local function` means. The compiler recognises it
  generically; the BIOS source is not rewritten to please it.
- Folding is transitive: `m.a.b`, `m[1]`, and reads through never-written
  locals that hold a ROM table. `LocalBinding.constFunction` generalises to a
  static value covering functions and ROM tables.
- Non-escaping const tables: a `local t<const> = { ... }` whose contents are
  storable in ROM, whose binding is never written, and whose every use is an
  index read (`t[k]`, `t.k` as a value, `#t`) is placed in ROM. The proof is
  static and conservative: any other use disqualifies, including
  `local alias = t`, passing `t` to any function, using it as a key, and
  comparing it. No runtime guard, no deoptimization. That covers `status_names` and
  `literal_factory_by_type`. A use that passes it, stores it, calls a method
  on it or returns it keeps it a heap table. Placement cannot be observed:
  the table never escapes, so its identity and mutability are never seen. The
  compiler owns this storage choice, so no syntax is needed.

### 4. BIOS symbols across images

- The BIOS image publishes its public const modules by path, next to the
  global names, as name records whose value is the RomTable or RomFunction.
- A cart's `require('<BIOS module>')` and BIOS globals holding a RomTable
  resolve by reading the ROM table records from the BIOS ROM. No table
  contents are copied into import metadata. `Blua32BiosImports` gains a ROM
  reader, and `readConstGlobals` gains the RomTable value.
- Delete: `BIOS_FUNCTION_MODULE_PATHS`, `BiosFunction`,
  `BIOS_FUNCTION_EXPORTS`, `Blua32BiosFunctionExport/Import`,
  `biosImports.functions`, `resolvePinnedBiosFunctionIds`,
  `recordBiosFunctionImport` and `biosFunctionImportIndex`, together with the
  slot-pinning tests (`tests/rompacker/bios_linkage.test.ts` asserts and the
  `static_assert`s in `tests/cpp/blua32_media_test.cpp`). Rewrite those as
  contract tests.
- Public modules, decided 2026-12-11: the library namespaces plus the
  modules carts require today (`string/float/decode`,
  `gpu/system_vram_region`, `math/sin`). The BIOS image build designates
  them explicitly, as a list of paths: no syntax, no slots, no runtime
  permission check. Being const, being in ROM and being public are three
  independent properties: `number/parse` lives in ROM but only BIOS code can
  require it.

### 5. BIOS conversion

- `math`, `string` (with `string/base`, `pattern`, `format`, `pack`), `table`,
  `utf8`, `coroutine`, `os` and `compiler/api` become `module<const>` with one
  return constructor each. So do the dependencies the capture inventory names
  (`number/parse`, `utf8/projection`, `debug/frame_scopes` as far as
  exported). Forward-declared recursive locals are handled by the compiler
  (phase 3), not rewritten.
- `library.lua` keeps `global<const> math = require('math')`. After this
  phase the name record links a RomTable, so all 28 BIOS globals are linked.
- Record the deviation (immutable library, no patching) and its cost in
  `plans/lua55-complexity-review.md`.

### 6. Measurement and completion

- TS and C++ interpreters, small programs:
  - a string-method loop (`s:byte(i)`, `s:sub(...)`), which is the risk path;
  - dynamic ROM reads (`t[k]` and `pairs`) against the same data in a heap
    table;
  - a `math.floor` call loop, which is folded.
- Instructions from reset to cart start (namespace tables are no longer built
  at boot) and objects marked per GC cycle.
- Suites: `lua`, `machine`, `rompacker`, `studio`, both ctest builds. Then a
  Mini B-test of Pietious, Nemesis S and 2025 with the installed build.
- The save-state codec is updated once, at the end (string index root gone,
  new tag).

## Expected effect

- RAM table loads and stores are unchanged: every fast path tests
  `tag === Table` first.
- Static namespace reads fold. Today `math.random(...)` is GETGL + GETFIELD
  (a hash probe) + CALL; afterwards it is LOADK + CALL. Counts in the source,
  shown as cartlib / Pietious / Nemesis S / 2025:
  - namespace reads: 138 / 76 / 70 / 19;
  - of which `local x<const> = math.x`-style caches: 48 / 19 / 20 / 8;
  - most frequent: `math.random` 55, `string.format` 29, `string.byte` 27,
    `table.sort` 19, `table.copy` 18.
- The cached locals fold to constants, so the functions that use them stop
  capturing them. Those functions become capture-free (RomFunction, no closure
  allocation at module load) and candidates for inlining within the cart.
- Dynamic reads of a ROM table cost a hash probe like a RAM table, over the
  ROM view. String-method calls keep the same lookup, provided the generated
  code and the JIT accept a RomTable root. That is the measurement gate.
- Boot no longer builds the namespace tables and their converted dependencies,
  and the GC marks fewer objects. Both are small; they will be measured, not
  assumed.

## As built

Progress notes, newest last. Each entry names the commit.

- 8cdf02a3e, 0159aeb7e: plan and decisions.
- e0ab81a1c: const module bodies never run; the systems-lane opcode gate goes.
- 95557f873: phases 1 and 2. `ValueTag.RomTable`, the border in the record
  header, shared lookup/border code in `spec/blua32/static_table`, in-place
  reads and the read-only fault in TS and C++ (interpreter and generated code).
- ad14781ee: phase 3 core and phase 4:
  - `static_value.ts` holds the one static value model (`StaticValue`,
    `ProgramStaticTable`, `SystemStaticTable`). `passes/const_module.ts`
    evaluates a const module's top level without running it: local
    functions, `<const>` locals with static values, `local a, b` followed
    directly by `a = function`/`b = function`, storage declarations and the
    return. Anything else is a compile error that names the module and, for
    a table, the field.
  - Deleted: `const_module_exports`, `static_functions`, `module_shape`,
    `static_proto_contract`, `spec/bmsx/bios.{ts,h}`, export slots,
    `exportProtoIdBySlot`, `moduleExports`, `staticFunctionIdBySlot`,
    pinned BIOS function slots, `export_proto` and `bios_function` constants.
  - Public modules: the image header gains word 96, the address of a static
    table record that maps each public module path to its value (0 when
    there is none), instead of the name records phase 4 described. A table
    keyed by path needs no new record kind, and the validator's table-record
    check covers it. The header is 100 bytes.
  - A cart compiles against `ProgramSystemView`, which reads the BIOS ROM
    tables in place with `staticTableGet`. Nothing is copied into import
    metadata.
  - The linker collects static table records transitively from live
    constants, TDUP templates, linked globals and the module table, so a
    ROM table that dead-code elimination dropped is not written. Link values
    inside ROM tables are patched by `applyBlua32LinkValues` like constants.
  - Decisions made while building, open for review:
    - A compile-time read of an absent key folds to nil, as the run-time
      read does. The old "Module 'x' has no export 'y'" compile error is
      gone, so a typo in an asset name now reads nil instead of failing the
      build.
    - A `<const>` local bound to a const module holds the value in a register
      (LOADK), as every constant local does, so the debugger shows it; at O3
      the load is dead when every read folds.
    - The `__bmsx_*` boot primitives stay readable only until the startup
      clears them, as before: test programs bind them in a module.
- 2c98587e5: the rest of phase 3:
  - `matchForwardFunction` (constant_bindings) recognises `local a, b`
    followed directly by `a = function ... end` or `function a() ... end`,
    one statement per name. The const module evaluator and ordinary function
    bodies use it. The defining assignment is not a write. When no body of
    the group captures anything outside the group, every name is a constant
    before any body compiles, so the group folds like one recursive
    `local function`; otherwise each assignment is a `local function` of its
    own.
  - `local t<const> = { ... }` is a ROM table when every use of `t` reads an
    entry (`t.k`, `t[k]` as a value, `#t`, nested functions included) and
    every key and value is known. A nested constructor or function entry
    disqualifies, since it would be a value of its own that could escape.
    Known-key reads fold; the register holds the RomTable for the others, and
    a nested function loads it with LOADK instead of capturing it.
- (this commit) phase 5, the BIOS conversion:
  - The const module evaluator runs the top level one statement at a time,
    as a sequential evaluation of compile-time values. It accepts:
    - `local` with or without values, where a local without a value is nil;
    - assignments to top-level locals and to fields of tables the module
      itself creates;
    - `function t.a.b()`, `function t:m()` and `function a()` for a local;
    - storage and struct declarations;
    - the return.

    Calls other than `require`, global targets, compound assignment,
    `<close>` and control flow are errors. A field of a table the module did
    not create, such as another module's table, cannot be assigned. Function
    bodies see each local's final value. This replaces the forward-function
    pattern match in the evaluator, so the ordinary
    `local M = {}; function M.f() end; return M` idiom is a const module.
  - `local x<const> = require('m')` of a module whose body runs is a runtime
    module alias inside a const module. Function bodies read that module's
    root slot, and the read marks the module static, so its body runs before
    use (`debug/frame_scopes` from `coroutine`, `compiler/arena` from the
    linker). `compiler/arena` now uses `__bmsx_setmetatable`, because it can
    initialise before `library.lua` installs the globals.
  - Every library module, its dependencies and the BIOS compiler are
    `module<const>`. `string.lua` builds one table out of `string/base`,
    `pattern`, `format` and `pack` instead of patching `string/base`.
    `tostring` moved into its own const module, `base/tostring`, which
    `base` and `string/format` share. The random generator is seeded in
    `library.lua` by `math.randomseed()`, as lmathlib's `luaopen_math`
    does. Before, `math/random`'s top level did it.
  - Public modules: `compiler/api`, `coroutine`, `gpu/system_vram_region`,
    `math`, `math/sin`, `os`, `string`, `string/float/decode`, `table`,
    `utf8`.
  - The string index is a property of the system image:
    - header word 100 holds the address of the table record that string
      values index (0 for none), and the header is 104 bytes;
    - the BIOS build names the module (`stringIndexModule: 'string'`), and
      the validator requires a table record of the system image;
    - publishing the system image stores the address in
      `RomTables.stringIndex` (TS and C++).

    Gone: the `__bmsx_set_string_index` builtin (`RawLen` moved to id 12,
    46 builtins), the CPU's string index state with its GC root and
    save-state field, and `markRootHead`. The heap called that through the
    CPU only to mark its own root.
  - JIT (C++): on a string receiver the recorder looks the entry up in the
    ROM table and records a terminal probe that holds the entry. Lowering
    emits that probe as a constant, as it already did for a proved-absent
    field. A GC entry is a trace root. TS generated code compiles per block
    and has no trace, so it reads the entry from `tb.rom.stringIndex` at run
    time.
  - Library namespaces are read-only: writing `math.x` or `rawset(string, ...)`
    faults. The deviation and its cost are in
    `plans/lua55-complexity-review.md`.
  - Tests: cartlib tests outside cartlib and the hand-written BIOS module
    lists are removed. Test programs find their modules by following
    require (`tests/helpers/required_modules.ts`). The input controller C++
    test now expects the intensity clamp that TS and C++ both implement.
    Cases that patched a library table are gone or changed:
    - `wrap_close_ownership` replaced `coroutine.close`;
    - `public_names` replaced `lua_compiler.load`;
    - `lua_index_chains` set a metatable on `string`.

    `gc_stress` `closure_lifetime` now captures a value. Since 2f003f10e a
    capture-free function is a light RomFunction that no weak slot can lose,
    and that broke the vector on master before this branch.
  - Already failing before this change, unchanged: `frame-evaluation-parity`
    faults on 2c98587e5 in `scoped_types`, `static_storage_identity`,
    `named_scopes` and `physical_header` ("assertion failed!").
