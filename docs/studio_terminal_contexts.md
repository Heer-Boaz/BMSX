# Terminal binding contexts

## Current public route

Studio Terminal is the full physical BIOS monitor, as on native C++.
`FRAMES` shows physical frame indices/function addresses/PCs; `LUA --FRAME INDEX
DEPTH SOURCE` evaluates that retained scope. Prefix hex indices with `0x`.
Firmware owns command history and the cart/session/frame selection in each
command. There is no Studio context picker or Lua-only console.

Programmatic debugger/agent evaluation remains at `RuntimeLuaEvaluation` and
uses the same BIOS loader. `studio_evaluate_frame(target, frame, source)` consumes
an opaque handle from the current `studio_read_runtime_stack` result. Its
context records a source-stop ID and installed location, never a guest Thread,
copied namespace or tooling image. Source install, Hot Resume and reset retire
that stop. Returning evaluation cannot resurrect it. A host pause or rewind
position is not a source-frame stop.

The records below describe successive prerequisite slices, including the
**removed** Lua-only frontend and its context picker. Their firmware, frame
binding and completion-boundary findings remain applicable; their old UI and
host transcript claims are historical. The current frontend and ownership
contract is [Studio Terminal](studio_lua_terminal.md).

## Implementation gate

The shared Terminal is an executor, not a second Lua interpreter. Context is
explicit in each evaluation receipt and historical input. Manual input defaults
to `cart`; the ordinary context picker also offers the persistent isolated
`session` namespace. Conversation requests always specify their context and do
not change the manual selection. Recalling source history uses the selected
context, like a debugger REPL; it does not secretly restore an older scope.

The BIOS loader without an explicit environment resolves unbound source names
to ordinary global registers. Lexical parameters, locals and upvalues still win.
An explicit environment table continues to select table-backed bindings. This
belongs in the compiler, not a metatable proxy or a Terminal-only rewriter.
`lua_compiler.compile_syntax` has the same rule; unbound generated lexical-symbol
identities remain errors, not stringified globals.

| Representation | TypeScript | C++ | Change |
| --- | --- | --- | --- |
| Source identifier | Firmware syntax name / lexical symbol identity | Same guest syntax | Binder distinguishes lexical, environment and ordinary-global access |
| Global name | Guest StringId captured in RAM chunk constants | Same StringId | Compiler emits calls to existing boot get/set primitives, never caller-image global ordinals |
| Authoritative value | CPU ordinary global ValueSlots | CPU ordinary global tagged Value vector | Unchanged; direct read/write, no copied namespace or writeback |
| Executable | Firmware RAM function record and closure captures | Identical records/captures | Existing MOV/CALL path; no new opcode or CPU state |
| Isolated session | Firmware-owned environment table | Same table | Explicit session context retains existing semantics |
| Selected frame | Installed source scopes + physical suspended frame | Native has no source-debugger frontend | Still separate work; never substituted with cart/session |

Affected execution callsites: firmware `semantic.bind_identifier`, compiler
`prepare_path_operands`, `emit_path` and `emit_assignment` run only during explicit
load/compile_syntax. Loaded ordinary-global accesses use the existing
`CPU.callBuiltinFunction` / `CPU::callBuiltinFunction` GetGlobal/SetGlobal cases:
one name lookup and encoded value transfer; first definition reserves a register.
`shell/repl.evaluate` selects the compilation environment on submission.
Studio `LuaTerminalSession.evaluate` and physical monitor command submission
carry explicit context. No changes to normal/instrumented opcode dispatch,
GETGL/SETGL, GETSYS/SETSYS, scheduler, renderer, or idle per-frame work.

Named accesses are dynamic at execution, including inside retained closures.
The compiler captures the immutable boot access primitives, not the mutable
public `getglobal`/`setglobal` variables. An assignment to those names cannot
redirect identifier lookup. The system register bank remains separate; `irq`
in cart context is the cart's ordinary binding, not the BIOS vector. This is not
a sandbox: explicit Lua execution can mutate globals and live objects, and
pre-error writes remain performed. Load without an explicit environment now
has ordinary-global semantics rather than rejecting all free names.

The physical monitor uses `LUA <source>` for cart globals and
`LUA --session <source>` for the isolated session. Both execute the same BIOS
compiler and REPL on TS and C++; there is no native host evaluator.

## Production references studied

- [Lua parser lexical/global resolution](https://github.com/lua/lua/blob/master/lparser.c):
  lexical resolution precedes global lowering. BMSX lowers to its authoritative
  registerfile rather than copying Lua's table storage model.
- [Lua interactive loader](https://github.com/lua/lua/blob/master/lua.c):
  expression-first compilation and protected execution, not source substitution
  after execution failure.
- [VS Code REPL](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/common/replModel.ts)
  and [expression evaluation](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/common/debugModel.ts):
  the frontend submits an expression and explicit selected frame to the executor;
  it does not implement scope resolution itself.
- [LLDB expression declaration resolution](https://github.com/llvm/llvm-project/blob/main/lldb/source/Plugins/ExpressionParser/Clang/ClangExpressionDeclMap.cpp):
  frame declarations are a separate compiler/debugger binding contract. This is
  the reference for subsequent frame-context work, not evidence that it exists.

## Selected-frame declaration contract

Before adding frame evaluation, the installed compiler symbols must distinguish
declaration mutability from physical location availability. `isConst` is a
required declaration fact on local slots and captured-local origins. It means
Lua `<const>` binding, not a frozen table, a constant-propagation result, or an
assertion that an optimized register is writable. A mutable declaration may
still have no live location. Inlining, source mapping and transitive captures
preserve this fact from the defining declaration. Dirty editor text does not
replace installed metadata.

| Representation | TypeScript | C++ | Execution impact |
| --- | --- | --- | --- |
| Authored binding | `LocalBinding.kind` -> required `isConst` on `LocalSlotDebug` | Consumes the same compiled symbols; no second compiler | Emitted once during compilation |
| Inline local | Remapped register and unchanged declaration flag | `Blua32LocalSlotDebug::isConst` | Tooling metadata only |
| Captured binding | `CapturedLocalDebug.isConst`, shared by upvalue binding indices | `Blua32CapturedLocalDebug::isConst` | Cell representation unchanged |
| Installed symbols | `Blua32SymbolsImage` binary serialization | Explicit symbols encoder/decoder | Read at tooling load, not by opcode dispatch |
| Inspection entry | `RuntimeLuaFrameBinding.isConst` -> `InspectedEntry.isConst` | No native Studio inspection frontend | On-demand suspended reads only |

Affected callsites: `FunctionBuilder.declareLocal` and `resolveUpvalue`, optimizer
`buildInlineExpansion`, symbol encode/decode, `runtimeLuaFrameScopes`, and
`InspectionValues.read`. Source-map and linker record propagation retain the
field. There are **no affected gameplay hot-path callsites**: CPU normal/debug
dispatch, closure allocation, upvalue closing, GC, scheduler, renderer, guest
compiler and firmware monitor are unchanged. No per-instruction check, new
runtime state, scope copy, or extra guest read is introduced.

The ordinary Scenario Lab property tree displays `<const>` on bindings; shared
runtime/test conversation results carry the boolean. Table children do not
inherit it. Globals have no lexical declaration flag in this contract.
This follows the separation in the
[Debug Adapter Protocol variable hints](https://github.com/microsoft/debug-adapter-protocol/blob/main/specification.md#types_variablepresentationhint)
and LLDB's declaration/location checks linked above, without adopting a second
protocol or a host evaluator.

This is a prerequisite, **not an implementation of selected-frame evaluation**.
That evaluator must bind exact installed locations, respect shadowing and
unavailable locals, and define escaped-closure lifetime. It must be admitted at
the selected stop, not after silently finishing the active IRQ. Native named
frame evaluation also needs firmware-readable binding metadata; host symbols
alone are not native Terminal feature parity. Normal compiler named registers
are monotonically allocated (`popScope` removes names, not slots), but repeated
inline invocations and loop activations still make an indefinitely retained
raw frame/register index an incorrect lexical capture model.

## Physical frame-evaluation gate

The next layer executes against a pinned ancestor on the evaluator's own guest
thread. It is not evaluation on an independently resumable coroutine. Lua's
[debug library](https://github.com/lua/lua/blob/master/ldblib.c) and
[physical local access](https://github.com/lua/lua/blob/master/ldebug.c) read/write
the real stack; VS Code JS Debug's
[frame evaluator](https://github.com/microsoft/vscode-js-debug/blob/main/src/adapter/evaluator.ts)
passes an explicit frame to the execution owner. BMSX keeps name resolution out
of the CPU and does not copy their generic temporary-name or global-hoisting
fallbacks.

| Data | TypeScript | C++ | New owner behavior |
| --- | --- | --- | --- |
| Thread | Tagged `Thread`, `frames` | Tagged `Thread*`, `frames` | Existing guest/GC representation |
| Local location | Physical frame index and register index; `ValueSlots` | Same indices; tagged `Value` register window | Boot get/set primitives transfer raw values directly |
| Upvalue location | Selected frame closure cell, open or closed | Same closure cell | Existing open/closed cell datapath, no synthetic capture |
| Frame count | `thread.frames.length` | `thread.frames.size()` | Raw stack depth, not a source stack |
| External binding | Guest descriptor: index, upvalue, available, is_const | Identical guest table | Compiler resolves after own lexical names, before globals/environment |
| Evaluation lifetime | Firmware scope holds guest thread until protected evaluation returns | Same firmware/GC | Expiration clears thread; escaped closures error, never access a reused frame |

Affected runtime callsites are the five new cases in
`CPU.callBuiltinFunction` / `CPU::callBuiltinFunction`: `FrameCount`,
`GetFrameRegister`, `SetFrameRegister`, `GetFrameUpvalue`, `SetFrameUpvalue`.
Upvalue writes reuse `copyRegisterToUpvalue` / `writeUpvalue`. Only generated
external-binding accesses call them, through firmware scope accessors. They add
no allocation to the primitive datapath. Compiler bind/prepare/emission and
`shell/repl.evaluate` change at explicit submission. Scope/accessor closures are
allocated once per frame evaluation; execution uses ordinary CALL/RET and the
existing scheduler. Normal/debug dispatch loops, frame push/pop, GC traversal,
save-state encoding and render loops gain no scope check or metadata lookup.
Boot installation/retirement now includes five more private primitive slots;
that cost is paid at startup, not per frame or instruction.

These are trusted firmware primitives, captured before boot registers are
cleared, not a public raw-slot debug API. The admission owner must supply valid
installed locations for exactly the selected suspension. A scope owns references
to locations, never copied local values or writeback. Const/unavailable binding
errors are compilation errors, including inside a nested function. A nested
public `load` still has its normal global/environment semantics. A closure may
escape; only its later access to an expired frame binding fails. A value copied
explicitly into a new evaluation-local variable has ordinary Lua lifetime.
Pre-error writes remain real.
The REPL captures its loader and protected-call primitive during firmware
initialization. Assigning to the public `pcall` or `lua_compiler.load` binding
changes that guest binding, not the evaluator's execution/protection mechanism.

A physical slot is not a deoptimization promise: optimized caller instructions
may no longer reload a source value, and an eliminated assignment has no
writable source location to reconstruct. The eventual installed-symbol
admission must respect this. Fixture-owned parameter locations below prove the
datapath, not a native source resolver.

The borrower must keep the selected activation pinned until scope closure.
Protected return/error closes the scope; cancellation, abort, frame relocation,
rewind and external coroutine closure require the execution admission owner to
retire that borrow before changing the stack. This is an explicit owner
obligation, not an instruction-loop stale-frame check. That public admission
lifecycle is not implemented by the core scope alone. The coroutine fixture
suspends and resumes a pinned activation; it does not authorize arbitrary
concurrent execution against its frame.

The firmware core alone does not admit a Studio frame handle or discover native
frame names. Those consumers remain gated on at-stop admission, shared binding
metadata, and target/lifetime tests; there is no public tool `frame` context
until that full route exists.

## Capture-location producer gate

Live inspection found a missing producer fact: the optimizer lowers an inlined
`GETUP`/`SETUP` to a caller register or caller upvalue, but previously retained
only local-slot locations. Capture identity must survive that lowering and
subsequent upvalue compaction. It is not valid for evaluation to reinterpret a
missing captured name as an ordinary global.

The existing physical diagnostic directory is the eventual firmware-readable
metadata owner; no second source-symbol database belongs in the CPU. Before
extending that directory, the compiler must emit correct capture locations for
physical and logical inline frames. LLVM's
[location-list producer](https://github.com/llvm/llvm-project/blob/main/llvm/lib/CodeGen/AsmPrinter/DwarfDebug.cpp)
keeps declaration identity separate from optimized locations; Lua's
[local lookup](https://github.com/lua/lua/blob/master/ldebug.c) consults the
function's debug metadata at the selected PC. BMSX does not adopt synthetic
temporary names or manufacture values for eliminated locations. VS Code JS
Debug's [evaluator](https://github.com/microsoft/vscode-js-debug/blob/main/src/adapter/evaluator.ts)
likewise selects an explicit frame rather than substituting global evaluation.

| Representation | TypeScript/toolchain | C++ tooling | Execution effect |
| --- | --- | --- | --- |
| Capture origin | Existing `capturedLocals` declaration index | Same symbol index | Not a same-name search |
| Located capture | `CaptureSlotDebug`: origin, register/upvalue location or explicit absence, inline call chain | Mirrored symbol record | Compiler remaps with GETUP/SETUP lowering and compaction |
| Register availability | Final instruction-word liveness intervals | Same intervals | Reuses the existing liveness pass |
| Inspection binding | Binding carries its physical location, independent of Locals/Upvalues presentation | No native Studio frontend | Reads the selected actual register/cell only on demand |

Affected callsites are compiler `finalizeCode`, `buildInlineExpansion`,
`compactUnusedUpvalues`, `buildProgramDebugPoints`, metadata source mapping,
linker capture relocation, symbols encoding/decoding and explicit frame-scope
inspection. CPU dispatch, frame push/pop, closure layout, GC, scheduler,
save-state format, renderers and firmware execution receive no change. Debug
metadata cannot keep an otherwise unused runtime upvalue alive.

Implemented: required capture-slot metadata for physical and nested inline
frames, exact call-chain mapping, final liveness, origin relocation and native
symbol encoding/decoding. The ordinary inspector, hover and shared conversation
frame/value tools consume these locations. Dead captures retain their names and
constness without retaining cells. Removed functions have no current capture
scopes, while their physical closure layout remains separately described for
Hot Resume. Debug ROMs must be rebuilt; there is no old-symbol fallback.

A regression also established that folding after inlining can remove the high
end of the remapped register window. The liveness producer now leaves those
locations empty instead of interpreting an out-of-window bitmap access as live.
This corrects both ordinary inline locals and register-backed captures without
enlarging the guest frame or running another liveness pass.

These records describe lowered captures, not a deoptimization or complete
source-language evaluator. They do not reconstruct compile-time constants that
never acquired a captured cell. Firmware-readable named scopes and at-stop
frame-evaluation admission remain separate gates, including that lexical
coverage; the public Terminal still has only cart/session contexts.

## Firmware-readable scope gate

The diagnostic directory in each physical ROM owns its packed names and
locations. Extend that producer, not the CPU with host symbols or a source-name
service. The firmware resolver consumes exact function address, PC and logical
inline depth. Declaration visibility is distinct from register liveness: an
unavailable inner declaration must still shadow an available outer one.

References studied before implementation: Lua's `luaG_findlocal` in
[ldebug.c](https://github.com/lua/lua/blob/master/ldebug.c) resolves an actual
activation using prototype metadata; LLDB's
[DWARFDebugInfo](https://github.com/llvm/llvm-project/blob/main/lldb/source/Plugins/SymbolFile/DWARF/DWARFDebugInfo.cpp)
indexes debug information separately from execution; MAME's
[debugcpu.cpp](https://github.com/mamedev/mame/blob/master/src/emu/debug/debugcpu.cpp)
keeps debugger symbols outside CPU instruction execution. BMSX uses its existing
ROM directory and boot-primitive mechanism instead of adding another VM.

| Data | TypeScript producer/runtime | C++ / shared firmware | Hot-path effect |
| --- | --- | --- | --- |
| Function/frame/binding records | Installed linked symbols lowered to raw directory words | Identical offsets/constants; BIOS reads ordinary ROM | ROM construction only |
| Visibility/live locations | Half-open function-relative word intervals; exact inline chains | Binary search of the same interval records | Explicit scope lookup only |
| Names | Interned UTF-8 directory bytes | Existing BIOS UTF-8 decoder | Decode only for requested scope |
| Frame header | Existing thread frame: function address, PC, call-site PC, completion-latch flag, execution domain | Same raw frame fields | One boot primitive, no metadata in CPU |
| Scope descriptors | Firmware name -> index/upvalue/available/const | Same compiler external-scope records | No copied guest values or writeback |

Affected callsites: ROM-builder and Hot Resume tail diagnostics production;
`CPU.callBuiltinFunction` / `CPU::callBuiltinFunction` for one raw header read;
BIOS scope resolution on explicit request. No opcode-loop branch, frame field,
GC edge, snapshot field, scheduler work or renderer change. Boot retirement
includes the new private primitive. Scope lookup must not change cartridge bus
selection to inspect another domain. Public frame evaluation remains gated on
complete lexical coverage and pinned-stop admission/cancellation.

## Outer lexical-name ownership gate

Physical capture layout is not a complete lexical environment. Lua's
[`singlevaraux`](https://github.com/lua/lua/blob/master/lparser.c) distinguishes
compile-time constants from values needing an upvalue, while LLVM retains
[declarations without locations](https://github.com/llvm/llvm-project/blob/main/llvm/lib/CodeGen/AsmPrinter/DwarfDebug.cpp)
for optimized-out variables. Installed frame evaluation must likewise distinguish
an absent name (eligible for global resolution) from a lexical declaration with
no physical location (not eligible). A debugger must not allocate extra captures
or recover a value from an unrelated caller frame to close this gap.

The compiler publishes binder-selected outer local/parameter/receiver
declarations at each function's definition, independently of its machine upvalue list. Existing
capture-origin metadata becomes lexical-declaration metadata; outer-binding
locations refer to it, while physical `upvalueBindings` still describe only
actual cells and retained Hot Resume prefixes. This is a representation change,
not an alias or a second name-denial table. Source mapping, inline lowering,
relinking, firmware diagnostics and ordinary inspection consume that owner.

| Data | TypeScript/toolchain | C++ / firmware | Execution effect |
| --- | --- | --- | --- |
| Visible outer names | Binder visibility and declaration identity at function definition | Installed lexical declarations and outer locations | Compilation only; no source walk during execution |
| Actual closure cells | Existing prototype descriptors and upvalue bindings | Unchanged physical closure descriptors | No new captures, GC edges, frame slots or heap values |
| Missing location | Explicit null plus empty word intervals | Existing diagnostic unavailable descriptor | Firmware compiler rejects lexical access, never substitutes a global |
| Name/source identity | Source-mapped declaration, independent of capture demand | Mirrored symbols codec and shared ROM directory | On-demand inspection only |

Affected callsites: `FunctionBuilder.compileFunctionExpression`/`finalizeCode`,
inline expansion/upvalue compaction, compiler source mapping, symbol relocation
and encoding, diagnostic directory construction, and explicit frame inspection.
No CPU, scheduler, save-state or renderer hot-path callsite changes. Complete
`Program` comparisons must verify that metadata does not change emitted code,
constants, stack requirements or physical captures.

Static `.bss`/`.data`/`.rodata` and type names do not own local registers and are
not included in this local/parameter/receiver representation. Their evaluation
semantics and coverage remain an explicit gate before public frame context; do
not infer full dialect coverage from the outer-local tests. The installed ROM
and symbols consumers must be rebuilt together for the new metadata schema.

## Static-storage identity gate

The next coverage audit found an existing producer error: distinct lexical
`.bss` declarations named `value` in one module produce two storage records but
the same relocation spelling. The linker chooses the first record by name, so
writing the inner declaration changes the outer one. `.data` and `.rodata` use
the same faulty lookup. A static inspector must not encode these wrong addresses
as authoritative locations.

LLVM LLD resolves a relocation through its actual
[symbol-table index](https://github.com/llvm/llvm-project/blob/main/lld/ELF/InputSection.cpp),
not by searching for the first equal display name. BMSX's compiler now likewise
retains each declaration's section-symbol ordinal through address lowering and
constant relocation. A symbol's label is presentation/layout-token data, not a
lookup key. Module export analysis already retains the binder's declaration
identity and must keep doing so; no new name-mangling convention or fallback is
needed. This does not migrate static memory during Hot Resume: static storage
still follows the accepted physical section layout.

| Representation | TypeScript owner | Native C++ contract | Execution effect |
| --- | --- | --- | --- |
| Static declaration | Compiler binder handle and section-symbol index | No native source compiler / unlinked object consumer | Compilation only |
| Address relocation | `ProgramConstValueReloc.symbolIndex`, indexed within the named section | Native consumes the already linked image | Constant-time direct lookup at link time |
| Final address | Existing numeric constant and raw memory instruction | Identical ROM constant/address words | No new CPU branch, metadata, allocation or save-state field |
| Static placement | Existing section offsets, extents, alignment and layout token | Existing RAM/ROM windows | No migration or runtime repair |

Affected callsites are `recordBss`/`recordData`/`recordRodata`, the four static
address emitters (including `.data` load address), and `resolveConstValues` at
link time. There are no changed CPU, firmware dispatch, scheduler, renderer or
GC hot-path callsites. Validate actual shadowed storage on both runtimes, section
initialization, module exports and unchanged linked ROM bytes for non-colliding
programs before publishing static locations to Terminal/inspection.

## Type/value semantic boundary

A bound `struct` declaration is a compile-time type, not a runtime global slot.
Reading, writing, calling, exporting or selecting a member through that type as
a Lua expression is a semantic error at the identifier's authored location.
The shared semantic frontend owns this diagnostic for both ordinary Studio and
the source compiler. A real local or parameter with the same spelling still
shadows normally. Type syntax, static storage, table keys and strings are not
runtime uses of a type declaration.

Reference studied before this slice: Clang's
[CheckDeclInExpr / BuildDeclarationNameExpr](https://github.com/llvm/llvm-project/blob/main/clang/lib/Sema/SemaExpr.cpp)
reject non-value declarations at the semantic expression boundary, before
lowering a value reference. BMSX uses its existing bound declaration kind and
workspace resolver; it does not add spelling deny-lists, synthetic variables or
runtime checks. Semantic errors precede static module export analysis so the
same invalid identifier keeps its source-mapped diagnostic in either module lane.

| Representation | TypeScript/toolchain owner | Native C++ contract | Execution effect |
| --- | --- | --- | --- |
| Declared type | Immutable binder `Decl.kind === 'type'` and symbol identity | Consumes already compiled ROMs, not source declarations | No runtime type object or register |
| Expression name | Existing identifier reference and workspace declaration lookup | No native source compiler | Diagnose before lowering |
| Diagnostic | Shared frontend source range; compiler applies existing source maps | No machine metadata change | None |

Affected callsites are semantic identifier/constant-write diagnostics, scalar
declaration resolution and the compiler's semantic-to-module-analysis boundary.
Identifier resolution returns its existing symbol ID directly without allocating
navigation target arrays; constant-write diagnostics reuse the resolver's
declaration index rather than rebuilding one. Normal/debug CPU dispatch, guest
firmware compilation, frame accessors, scheduler, renderer, GC and save-state
encoding have no changed hot-path callsites.

This diagnostic change did not repair the separate layout cache keyed by struct
spelling. The scoped-layout slice below supplies lexical declaration identity
and declaration-owned constant resolution, including forward type references.
Static/type frame metadata remains separate work. No new Terminal context is
exposed by the diagnostic change.

## Scoped static type layout gate

Clang's [record layout cache](https://github.com/llvm/llvm-project/blob/main/clang/lib/AST/RecordLayoutBuilder.cpp)
is keyed by the defining declaration; its
[name lookup](https://github.com/llvm/llvm-project/blob/main/clang/lib/Sema/SemaLookup.cpp)
selects declarations in their lexical namespace before asking for a layout.
The old BMSX program-wide spelling cache instead lets a nested `shape` replace
its outer layout. Resolving an outer field with the consuming function's scope
can also select that function's nested field type.

`StructTypes` resolves type syntax through lexical struct declarations and
caches layout by the binder's symbol identity. Type declarations retain their
existing forward visibility throughout a body, now including block bodies;
ordinary Lua value names remain source-ordered. Root type publication follows
the immutable workspace's declaration order, not code generation order.
Dimensions are compile-time source facts: `StaticConstants` reads their actual
bound constant initializers and static module exports in the declaration's file,
never the consumer's register bindings. It uses existing semantic source/import
facts and numeric operations, not a runtime evaluator or temporary captures.
Relocated addresses/link values cannot be compared as literal tags. Unknown
call-result lanes remain unknown; explicit nil/false constants retain normal
short-circuit semantics. This does not relax BLua's constant-initializer rule.

| Representation | TypeScript/toolchain | Native C++ | Hot-path effect |
| --- | --- | --- | --- |
| Type identity | Bound `Decl.id`, lexical scope and defining syntax | No source compiler | None |
| Array dimensions | Immutable source constant facts and existing module export values | Receives final address/offset words | No guest evaluation |
| Layout | Declaration-keyed size/alignment/field table | Same linked data and instructions | None |
| Storage | Existing section symbol ordinal and resolved declared type | Existing raw memory accesses | No ABI change |

Changed callsites are compiler type/field/array lowering, storage declaration
resolution and `sizeof`/`offsetof` folding, plus an on-demand semantic declaration
index. CPU dispatch, debugger dispatch, firmware loader, registerfiles, GC,
scheduler and renderer are not type consumers and receive no new work.
Validate disjoint/nested scopes, forward dependencies, module ordering, constant
ownership, actual typed-memory reads/writes and native ROM execution before
publishing these layouts to frame inspection/evaluation.

### Scoped-layout validation (2026-09-24)

- The focused bundle passes 97 tests, including 47 scoped-layout/constant cases
  and four semantic snapshot/index tests. The original 28-case repro bundle had
  23 failures before the owner correction. O0/O3 cover nested/disjoint types,
  declaration-owned field types/constants/imports, forward dependencies, inferred
  storage lengths, typed memory reads/writes, recursion and unresolved dimensions.
  Numeric comparisons against symbolic relocations are rejected in either order.
- Shared syntax can belong to different files without merging declaration IDs.
  Retained function bodies consume their snapshot's position/parent tables;
  replacing/removing a global type does not alter older snapshots. Repeated
  queries do not revisit declaration syntax or activate value-inference work.
- All 22 O0/O3 firmware frame vectors pass on TS/C++, with identical complete
  final states and suspended/save-restored coroutine states. The new vector
  invokes a precompiled typed-storage callback through frame evaluation and
  compares it with an ordinary guest call. This is **not direct type/static-name
  evaluation**. Physical BIOS HID Terminal parity also passes.
- Full Lua: 2,707 pass, one skip. ROM suite: 185 pass. The 45 assistant integration
  tests pass on software/WebGL2/WebGPU. This is automated runtime/transport
  evidence, not live-model reasoning, personal-phone testing or a newly exposed
  frame-context UI.
- Rebuilt BIOS/Nemesis debug ROMs and three non-colliding benchmark ROMs are
  byte-identical to the committed compiler's output. Browser Studio and Node
  tooling were rebuilt in release/debug configurations. Product typechecks pass;
  the tests project retains the same 95 baseline diagnostics after position
  normalization. Strict architecture audit reports zero issues; core parity,
  changed-file indentation and `git diff --check` pass.
- Ten alternating warmed fresh-source compile/link samples per version measured
  9.09/9.12 ms for 256 primitive storage declarations, 26.17/28.57 ms for a
  96-struct/typed-callback fixture, and 224.26/221.63 ms for the production firmware
  fixture (before/after). The synthetic type-heavy case has measurable tooling
  cost; this is not a universal compilation-speedup claim. Layout/storage caches
  and the once-per-file syntax index add no normal guest execution work.

Remaining at that boundary: static/type diagnostic metadata, public selected-stop
admission, cancellation and replacement/rewind borrow retirement, native frame selection, and ordinary
conversation frame-context admission remain open. This slice corrects the source
layout producer; it does not advertise those unfinished capabilities.

## Installed static-name gate

LLDB's [declaration lookup and variable locations](https://github.com/llvm/llvm-project/blob/main/lldb/source/Plugins/ExpressionParser/Clang/ClangExpressionDeclMap.cpp)
and LLVM's [scoped static-variable DIEs](https://github.com/llvm/llvm-project/blob/main/llvm/lib/CodeGen/AsmPrinter/DwarfCompileUnit.cpp)
keep a declaration, its scope and its linked location separate. BMSX must not
pretend that `.bss`/`.data`/`.rodata` names occupy frame registers or that a struct
name is a guest value. This slice publishes static names from the immutable
binder and actual section-symbol indices. Final source/inline positions determine
lexical visibility before source mapping; the linker alone supplies addresses.
Each proto retains its actual bound semantic file through final metadata assembly.
Display paths are not file identity: aliased paths and shared syntax do not select
another module's declarations. The shared global publication is stored once, not
repeated for every frame. Only actual frame-name collisions need a lexical override.
Normal locals/outer bindings shadow that publication; exact lexical static names
then select the binder's answer, including a static declaration shadowing a local.

| Representation | TypeScript/tooling | Native C++ / shared firmware | Execution impact |
| --- | --- | --- | --- |
| Static declaration | Tagged type/storage declaration and source definition | Same required symbols record | No frame register/capture |
| Storage location | Existing section symbol ordinal, linked to raw address; inspection returns the exact word and hexadecimal display | Same address word | No value copy or guest memory read during inspection |
| Visibility | Coalesced instruction-word intervals and logical inline depth | Same symbols/packed intervals | Computed once by tooling |
| Global static names | One declaration-index publication per image | One packed binding prefix | Resolved only on explicit frame inspection/evaluation |
| Type name | Non-value declaration marker, no address field | Same absent optional location; compiler rejects a runtime expression use | Never falls through to an ordinary global |

Changed callsites: final compiler metadata production, source-map propagation,
linker address relocation, TS/native symbols codecs, diagnostic-directory packing,
`runtimeLuaFrameScopes`/`InspectionValues`, and explicit firmware scope resolution
and external-binding reads. CPU dispatch, frame layout, closure capture, GC,
scheduler, renderer and save-state formats receive no new hook or state. Existing
ROM/symbol producers and consumers must be rebuilt together, without an old-schema
fallback. This is named-location coverage, not a promise that the limited BIOS
loader accepts source-compiler typed-memory syntax or that public frame admission
is already implemented.

## Pinned-stop admission gate

Ordinary guest mutations have a quiescent admission: finish active exception
handlers, then optionally rendezvous with a guest-owned mutation boundary.
Frame evaluation instead needs explicit at-stop admission. Finishing an IRQ
before reading its selected locals changes the requested activation. The two
contracts must not share an implicit exception-drain policy.

References inspected before this implementation: VS Code JS Debug's
[explicit call-frame evaluation](https://github.com/microsoft/vscode-js-debug/blob/main/src/adapter/evaluator.ts),
LLDB's [call plan and controlling completion boundary](https://github.com/llvm/llvm-project/blob/main/lldb/source/Target/ThreadPlanCallFunction.cpp),
and Lua's [physical local lookup](https://github.com/lua/lua/blob/master/ldebug.c).
Only the ownership applies: no temporary global hoisting, machine snapshot
rollback or copied locals. The debugger retains its outer stop presentation
while its explicit completion call owns execution.

| Representation | TypeScript | C++ / shared firmware | Hot-path effect |
| --- | --- | --- | --- |
| Admission | Explicit quiescent or at-stop guest-call request | Existing physical completion entry; native conformance injects the same named firmware call | Per submitted call only; no public native frame selection |
| Pinned activation | Existing thread, physical frame index and inline depth | Same raw frame/header primitives | No new CPU/frame/save-state field |
| Retained source stop | Tooling-owned thread/PC/domain/inline-depth/reason | No native source-debugger owner | Only call entry and completion |
| Named evaluation | BIOS resolves installed names before compilation | Same firmware and diagnostic words | Explicit evaluation only |
| Values and mutations | Actual frame registers/closure cells | Actual tagged registers/closure cells | Existing access primitives; no namespace copy or rollback |

Affected callsites: `scheduleRuntimeGuestCall`, debugger control-plan admission
and completion, explicit source-stop transitions, and the BIOS REPL entrypoint.
Normal/instrumented opcode dispatch, frame push/pop, scheduler, GC and rendering
gain no branch, symbol lookup or allocation. This gate is not public Terminal
frame admission: cancellation/unwind borrow retirement, replacement/rewind,
native selection and conversation/UI authority still need end-to-end proof.

Call admission also now precedes the physical completion-root push. A quiescent
call's Continue suppression belongs to the original stopped caller instruction.
Previously it was bound to the newly pushed evaluator, so resuming afterwards
could immediately stop again before advancing the caller. At-stop admission
deliberately creates no such suppression: it retains the source stop, and only
the user's subsequent Continue suppresses that instruction. An inner breakpoint
belongs to the running call; discarding its plan cannot present an outer stop
whose physical completion boundary has not returned.

Validation:

- Six new O0/O3 regression cases fail against `cfd7ea028`'s guest-call owner in an
  isolated bundle, without reverting the checkout: four show exception-drain
  admission instead of a call above the selected IRQ, and two show suppression
  attached to the evaluator rather than the caller. All pass with this owner
  correction. The focused debugger/Terminal/control-plan bundle has 48 passing
  tests, also covering queued revocation, nested evaluation breakpoints and plan
  discard without an implicit stack unwind. Evidence:
  `/tmp/pinned-stop-negative.log` and `/tmp/pinned-stop-unit-final.log`.
- The rebuilt BIOS and real Nemesis cartridge pass the ordinary Terminal browser
  workflow on software, WebGL2 and WebGPU. The added admission-core probe stops
  the cartridge's actual `cartlib/irq.lua` dispatcher, evaluates `flags` and a
  retained cart ancestor's `cartlib_render_commands` through installed firmware
  names, and checks every ancestor PC, active exception depth, exact result tuple,
  inspection expiry and continued pause. An initial probe incorrectly targeted
  the BIOS boot IRQ; the live cartridge installs its own IRQ vector. This was a
  test-target correction, not a runtime retry/fallback. Captures at
  `/tmp/pinned-stop-terminal-*-pinned-irq-stop.png` visibly retain the dispatcher
  source stop. This is automated private-admission evidence, **not** a public
  frame-context UI or conversation capability.
- The 30 O0/O3 firmware vectors pass TS/C++ parity, including full retained states
  before/after a named injected completion call and full final state. Protected
  errors preserve earlier writes, escaped frame closures expire, and missing
  symbols/wrong inline scope report explicit errors without trying cart globals.
  The physical BIOS/HID Terminal parity workflow also passes. No C++ product
  runtime, CPU dispatch, frame layout or save-state representation changed.
- Full Lua: 2,745 pass, one skip; ROM suite: 185 pass. The 45-test assistant
  bundle passes, including ordinary cart/session Terminal conversations,
  source/debugger tools, Scenario Lab and behavior/Actor inspection. This uses
  the real browser/server/Codex process with a scripted model fixture; it is not
  live-model reasoning or evidence of a public selected-frame tool.
- Product typechecks and browser/Node tooling release/debug builds pass. The
  tests project retains the same 95 diagnostics after position normalization.
  Strict architecture audit reports zero issues; core parity and
  `git diff --check` pass. The indentation check still lists the same five
  unchanged baseline files recorded in the preceding layout slice.
- Ordinary quiescent calls keep their original completion observer; only
  at-stop calls create a retained-stop observer/record. All changes are on
  explicit admission/completion paths, with no CPU, scheduler, render or GC
  hot-path edits. The BIOS debug image is 16,753,440 bytes, 13,232 bytes larger
  than before this slice, within the unchanged 16 MiB limit. These are ownership
  and representation costs, not an assertion of faster gameplay.

## Frame-scope retirement gate

An evaluation's scope is a guest resource owned by that evaluation, not a
property added to every CPU frame. Closing a coroutine bypasses the normal
return continuation in `shell/repl`; its accessors must be retired before the
closed activation can be reused. The previous captured-thread-only scope had no
retirement endpoint for that path. The firmware now owns a weak-key registry of
active scope records; public `coroutine.close`, including `coroutine.wrap`'s
failure cleanup, retires that thread's scopes. Wrap retains the private close
function, as in Lua's [coroutine library](https://github.com/lua/lua/blob/master/lcorolib.c),
not a dispatch through the replaceable public `coroutine.close` table slot.
A rejected close of a running thread does not retire its still-live scopes. Weak keys matter: the registry
must not itself root an otherwise unreachable suspended coroutine.
The accessors retain a separate lifetime record, not the compiler's scope/name
index. Their lifetimes differ: a returned closure may retain an expired accessor
long after compilation data should be collectible. A regression reproduced the
retention when those records were combined; splitting them costs one small guest
record per explicit evaluation, not per accessor call.

References re-read before implementation: Lua's
[upvalue and to-be-closed lifetime owners](https://github.com/lua/lua/blob/master/lfunc.c),
LLDB's [call-plan teardown](https://github.com/llvm/llvm-project/blob/main/lldb/source/Target/ThreadPlanCallFunction.cpp),
and VS Code's [frame-scoped evaluation](https://github.com/microsoft/vscode-js-debug/blob/main/src/adapter/evaluator.ts).
These establish explicit ownership; they do not justify adding source metadata
to CPU frames, polling frame identities on each accessor, or restoring machine
snapshots. Lua's general `__close` language feature is not introduced merely to
close a debugger resource. Nor is an unused closure/upvalue used as a synthetic
frame-lifetime token.

| Representation | TypeScript / IDE | C++ / shared firmware | Execution cost |
| --- | --- | --- | --- |
| Active scopes | Same BIOS-owned registry; no shadow host table | Ordinary saved weak-key guest table | No idle/per-frame scan |
| Scope lifetime | Guest scope record: thread and owning physical frame index | Same raw thread/index and table fields | Registration and retirement only |
| Accessor authority | Read the scope's thread field; nil means ended | Same firmware | No frame-count/identity/revision validation |
| Coroutine close | Shared BIOS library retires that thread's scopes | Same library around the existing physical close primitive | Explicit close only |
| Stack/source replacement (remaining) | Evaluation/debugger owner must retire the affected scopes before invalidating their locations | Native monitor remains firmware-owned | Cold ownership boundary, no rollback |

Normal/instrumented opcode dispatch, call-frame push/pop, GC, upvalue closing,
and snapshot words must remain unchanged. Registry records and accessors are
ordinary guest state. Host-side scope retirement must consume that owning
representation directly, not reconstruct local tables or execute arbitrary Lua
cleanup after a fault.

## Public frame admission and retirement

Implementation contract, verified against the current owners before editing:

| Representation | TypeScript Studio | C++ / native Terminal | Owner / affected callsite |
| --- | --- | --- | --- |
| Selected suspension | One immutable `SourceDebugger.stop` record; an injected call yields and republishes that same record | Physical BIOS exception entry pins its ancestors | Actual source stops and explicit evaluation admission only |
| Selected frame | Installed `RuntimeStackTraceFrame`, physical index and inline depth, paired with the stop | Explicit physical index and inline depth within the exception-entry stack | Context picker / inspection handle / monitor command, never a copied namespace |
| Execution | `LuaTerminalSession` admits shared `repl.evaluate_frame` at-stop | Monitor invokes the same firmware entry | Ordinary completion call or guest CALL; no alternate evaluator |
| Active borrow | Firmware `debug/frame_scopes.active` weak-key table of guest records | Identical saved guest table | Completion and coroutine close already retire scopes |
| Source replacement | IDE clears active scope threads before installing new locations | No native source installer | `installBlua32Revision`, including AEM installs |
| Failed injected call unwind | Retire that thread's scopes at/above the removed physical frame | Firmware owns native protected return/close | `applyPreparedHotResume`, before `abortCompletionCall` |
| Restore / reboot | Source selections expire; restored guest scopes remain ordinary saved state | Same guest save-state contract | Existing state replacement owners; no wholesale retirement on restore |

There are no new CPU fields, opcodes, dispatch branches, per-access host lifetime
checks, or renderer/scheduler hot-path callsites. The instrumented source matcher
allocates a stop record only on a real hit, never on misses. Stack/name discovery
is on-demand. Pause retains execution and borrows; it is not abort or rollback.
Continue, source replacement and restore invalidate old source-stop selection.
A successful frame evaluation returns to the same stop but invalidates all value
inspection handles, because its writes are real.

Production references: [VS Code JS Debug frame evaluator](https://github.com/microsoft/vscode-js-debug/blob/main/src/adapter/evaluator.ts)
and [LLDB function-call plan](https://github.com/llvm/llvm-project/blob/main/lldb/source/Target/ThreadPlanCallFunction.cpp).
We use explicit frame admission and plan-owned completion, not their global
hoisting, register restoration or unwind rollback mechanisms.

Native entry correction: hardware exception vectors use physical static function
records, not closure captures from `main.lua`. The monitor must read its boundary
itself. `FrameHeader` therefore also returns the existing `isExceptionFrame` bit
as its sixth guest result (TS `boolean` tag, C++ `Value` boolean). Both
`CPU.callBuiltinFunction(FrameHeader)` implementations expose the raw latch; no
frame state, dispatch loop or save-state format changes. `monitor.enter` reads
headers once, before enabling IRQs, and retains the nearest exception index.
The physical monitor command accepts only ancestors below that boundary.

## Public recovery workflow: relocation ownership

The real browser frame-evaluation/restore/Hot Resume workflow exposed a wrong
owner assumption: the relocator treated every frame in an edited execution
domain as linked ROM code. Firmware `load` emits RAM function records in that
same domain. The existing `blua32FunctionIndexAtAddress` distinguishes them;
only linked records get a relocation entry. Child callsites, exception EPC and
nested-NMI saved EPC follow that already classified parent entry. An unmapped
continuation in a linked function remains a rejection before any writes.

| Representation | TypeScript | C++ | Change |
| --- | --- | --- | --- |
| Function / PC / callsite / EPC | raw physical words | same raw words | none |
| Linked image membership | toolchain function-table index, or -1 for RAM records | no IDE relocator | consume the existing index in IDE relocation |
| Frame evaluation lifetime | BIOS scope records in guest heap | same firmware and saved heap | no new metadata |

Callsites are `admitHotResume` and ActionEffect source installation's existing
relocation preparation. This is explicit-install work, not instruction dispatch,
frame rendering, inspection polling or a new per-frame scan. No mirrored machine
change is required. References reviewed: [VS Code frame evaluator](https://github.com/microsoft/vscode-js-debug/blob/main/src/adapter/evaluator.ts)
and [LLDB call-plan lifetime](https://github.com/llvm/llvm-project/blob/main/lldb/source/Target/ThreadPlanCallFunction.cpp).
BMSX keeps its physical call/firmware-scope ownership; it does not adopt LLDB's
saved-register restore mechanism.

The second reproduced failure was an accepted Hot Resume leaving its retained
Terminal control plan suspended. `applyRuntimeDebuggerHotResume` now releases
that pause, like the source stop, without discarding the plan or its observer.
Rejected edits never reach this transition.

Recovery validation (2026-09-24):

- The complete recovery workflow passes on software, WebGL2 and WebGPU:
  `node tests/conformance/runtime_replay/browser.mjs --studio-frame-recovery dist/bmsx-bios.debug.rom dist/nemesis_s.debug.rom /tmp/frame-recovery-final.png`.
  Inspected screenshots include the real BIOS fault, preserved write `73`,
  expired accessor and successful evaluation after history branching.
- `hot_resume_ram.test.ts` uses real BIOS `load` on O0/O3, two active RAM call
  frames, an NMI and nested IRQ/NMI. Full CPU snapshots retain all raw RAM
  continuation/callsite/EPC words through ROM relocation. Existing rejection
  tests still require unmapped linked continuations to reject before writes.
- Full Lua suite: 2778 passed, 1 skipped. Assistant suite: 48 passed through the
  real native app-server with a deterministic model fixture, not live inference.
- Existing `--studio-execution-operations` passes on all three renderers too:
  build rejection, nested init, physical init faults, deferred repair and reset.
- Frame evaluation TS/C++ parity: 42 O0/O3 cases with full snapshots. Actual
  BIOS/HID Terminal parity also passes. No C++/CPU/firmware change in this slice.
- IDE/browser/Node typechecks and release/debug browser/Node tooling builds
  pass. Tests-project typecheck has the same 95 normalized baseline diagnostics.
- Strict architecture audit: zero issues; core parity audit passes. Indentation
  check retains its five pre-existing file warnings; `git diff --check` passes.

Failure evidence before the fixes: `/tmp/frame-recovery-first.log` (RAM code
misclassified as a replaced ROM continuation) and `/tmp/frame-recovery-second.log`
(accepted installation retained the old evaluation pause). Final workflow log:
`/tmp/frame-recovery-all-backends.log`.
