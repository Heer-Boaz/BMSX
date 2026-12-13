# Compiler host performance: profiles, hotspots and removal plan (2026-12-12)

Started from `tests/machine/compiler_slot_limits.test.ts` taking 37 s in the
bundled `lua` suite (about 20% of the suite's summed time). The cause was a
quadratic in function length. That is fixed. Profiling the real BIOS and the
two largest carts shows that the compiler as a whole is slow. Most of the time
does not go to code generation. It goes to IDE queries, debug metadata that
grows quadratically, a redundant value-flow analysis, and optimizer passes
that change nothing.

## Decisions (user, 2026-12-12)

- The work is compiler simplification. The speed-up has to follow from
  removing mechanisms, not from caching, pooling, invalidation or analysis
  managers.
- Debugger: show available locals, real captured upvalues and statically
  known constants. Uncaptured outer locals are not shown. Lexical shadowing
  must stay correct: evaluating `x` inside a function under an outer
  `local x` must not return the global `x`. Optimized-away and uncaptured
  values may be missing. No binding without a run-time value is
  materialized.
- `ValueKindFlowAnalyzer` is deleted completely. The flow-sensitive `&`
  diagnostic goes. Diagnostics for literals and statically known constants
  stay where they need no separate analysis. Closure-write facts move to
  the existing binding/capture analysis.
- The `getReference` fix went to master as its own commit. The ROM-table
  branch is finished separately. The redesign starts from master after
  that.
- Measure cumulative allocation, peak memory, host GC, scaling, compile
  time, bytecode size and guest performance.

## 1. Fixed: member names went through IDE definition lookup

Chain (CPU profile, 6000 lines `t.aK = t.bK`, 6.9 of 8.3 s in one function):

```
compileLocalAssignment → foldConstantLocal → ConstantBindingFacts.isWritten → facts()
  → walkLuaAst visits member.member (an IdentifierExpression)
  → LuaSemanticFrontendFile.getReference → classifyReference
  → WorkspaceSymbolResolver.resolveReference → resolveReferenceTargetsUncached
  → definitionTypes.lookupMember + getLuaWrittenDeclarations + appendUniqueSymbols
```

No compiler consumer needs this. The compiler reads only name bindings
(`lexical`, `global`, `implicit_self`, `map`, `reserved_intrinsic`,
`unresolved`). For a member reference the result was either discarded
(`getReferenceSymbolHandle` gives `null`) or misfiled: a member write is
recorded with a field `Decl` as target, so it could come out as `lexical`
with a field decl, or as `global`/`map` when the base path is unknown. The
IDE model makes every field write its own `Decl`, so "definitions of `t.a0`"
grows with the function. The cost was O(member refs × writes²).

Commit bd9ac8faa on master. Contract change
(`toolchain/ts/lua/semantic/frontend.ts`): `getReference`
returns the name binding an identifier reads or writes. A member or method
name binds no name, so it returns `undefined`. Both `ConstantBindingFacts`
walks already treat `undefined` as "not a binding".

| `t.aK = t.bK` lines, O0, bundled | before | after |
|---:|---:|---:|
| 1000 | 68 ms | 50 ms (cold) |
| 2000 | 180 ms | 61 ms |
| 4000 | 1170 ms | 48 ms |
| 16000 | — | 184 ms |
| 32000 | — | 424 ms (O3: 708 ms) |

The 32k-line profile is flat (GC plus per-node work). `compiler_slot_limits`
went from 37 s to 0.36 s in the bundled `machine` suite.

The IDE resolver keeps its own quadratic. `resolveReferenceTargetsUncached`
appends the exact-path writes with a linear `includes`, and `lookupMember`
costs about 80 µs per call at 6000 writes. Find-references on a heavily
written field is O(refs × writes²). That is an IDE hotspot with its own owner
(definition lookup), separate from the compiler.

## 2. Method

All timing is bundled (esbuild, `scripts/lib/node_test_bundle.mjs` options),
never tsx. The scratch harnesses, which are not in the repo:

- `rompacker.ts` bundled with an esbuild `onLoad` transform that wraps both
  `compileLuaChunkToProgram` calls in `blua32_image_builder.ts`. It runs N
  passes, re-parses every module each pass (syntax-keyed caches such as
  `bodyFacts` and the jump bindings must not carry over) and times only the
  compile call. `--force` with a scratch `--store-dir`/`--output-dir`.
- `--cpu-prof` over 10 warmed passes, summarised by self and inclusive time
  and by caller chains.
- An allocation profile through `inspector` `HeapProfiler.startSampling` with
  `includeObjectsCollectedByMajorGC/MinorGC` (the default heap profile shows
  only survivors).
- Optimizer counters: the same `onLoad` trick renames each pass or analysis to
  `X__orig` and wraps it. Calls are counted, and a pass is "unchanged" when
  its output instructions JSON-equal its input.
- Synthetic shapes through `compileLuaSource`, doubling the size to check
  scaling.

Machine: Intel Core Ultra 7, Node 22, WSL2.

## 3. Baseline after the fix (warmed, median)

| Program | Modules | Lines | Source | O3 | O0 |
|---|---:|---:|---:|---:|---:|
| BIOS | 61 | 11,451 | 364 KiB | 440–500 ms | — |
| pietious | 224 | 47,847 | 1495 KiB | 1.41 s | 0.71 s |
| nemesis_s | 217 | 43,399 | 1394 KiB | 1.30 s | — |

This is about 34k lines/s at O3 and 67k lines/s at O0, slow for this amount
of work on this core. Parsing is not included (pietious: about 84 ms per
pass).

Allocation: **about 2.2 GiB per pietious compile** (8.9 GiB over 4 sampled
passes), roughly 46 KB per source line. The optimizer accounts for about
1.4 GiB of it. GC is about 20% of the warmed build profile.

Cart compile at O3, share of compile time (pietious, 10 warmed passes):

| Part | Share | Notes |
|---|---:|---|
| `optimizeInstructions` | ~50% | mid-level ×2, SSA, inliner, cleanup ×9 |
| semantic frontend build | ~9% | binder, value graph, compile diagnostics |
| `buildStaticDebugScopes` | ~7% | 80% inside the IDE's `getVisibleDeclarationsAt` |
| `ValueKindFlowAnalyzer` | ~6% | `cloneState` of the whole state per statement |
| codegen and the rest | ~28% | |

At O0 the same cart still takes 0.71 s. The front end, codegen and debug
metadata are slow on their own.

## 4. Scaling probes (O3, `compileLuaSource`, bundled, warmed)

| Shape | 1000 | 2000 | 4000 | 8000 lines |
|---|---:|---:|---:|---:|
| straight-line member stores | 41 ms | 42 | 60 | 118 |
| top-level `local function`s | 39 ms | 114 | 325 | **1958** |
| loops | 45 ms | 86 | 222 | (too long) |
| branches / calls / locals | linear up to the function-length limit | | | |

Many top-level functions in one module is quadratic. The cause is section
5.2 (debug outer bindings, the `getVisibleDeclarationsAt` per function) plus
the `ValueKindFlowAnalyzer` state copies of section 5.3. 2000 nested `if`s
overflow the JS stack (PUC Lua caps syntax nesting at 200 with a diagnostic).
That is not a performance item, but it lacks a proper limit.

## 5. Removal plan

Principle: the compiler and Studio share parser, binder and bound facts. They
do not share queries. A compiler path never asks a position-based or
navigation query. Each analysis has one owner and one lifetime. No caching or
invalidation layers, pooling or heap tuning: allocate less and materialize
less.

### 5.1 Compiler-facing semantic surface (P0)

Done for `getReference` (section 1). The rest: `LuaSemanticFrontendFile`
mixes the compiler contract (`getDeclaration`, `getReference`,
`declarationValuesByDeclaration`) with IDE queries (completion, navigation,
`getVisibleDeclarationsAt`). Give the compiler a narrow bound-file type so an
IDE query cannot be reached from codegen. To investigate:
`collectSemanticCompileErrors` builds the IDE diagnostics through
`frontend.getFile` (about 43 ms per cart pass). Check which of that is a
compile error and which is editor-only.

### 5.2 Debug metadata as a lexical scope tree (P1)

Today `compileFunctionExpression` asks `getVisibleDeclarationsAt(line, col)`
for every function and stores **every** visible outer local in
`outerDeclarations`. `finalizeCode` turns each into an `OuterBindingDebug`
(location `null` when not captured). `compactUnusedUpvalues`,
`buildProgramSlotMaps`, the inliner (`inlineOuterBindings`, copied per inline
site), both symbol codecs (TS and C++), `ide/runtime/lua_inspection.ts` and
`blua32_diagnostic_scopes.ts` all carry them. The purpose is debugger name
resolution: an uncaptured outer local must still shadow a global of the same
name.

| Program | protos | outer-binding records | without location | local-slot records |
|---|---:|---:|---:|---:|
| BIOS | 535 | 31,264 | 31,160 (99.7%) | 6,155 |
| pietious | 2,313 | 73,209 | 71,179 (97%) | 16,558 |
| nemesis_s | 2,093 | 62,771 | 60,709 (97%) | 15,618 |

`buildStaticDebugScopes` has the same problem for static declarations. It
runs one `getVisibleDeclarationsAt` per distinct source position in every
proto (a full scope-chain walk with a name `Set`) and then filters to
`type`/`bss`/`data`/`rodata`. Its output is per-proto `visibleWordRanges`.

Target model (DWARF-like):

- Declarations are stored once (`lexicalDeclarations` already exists), in a
  scope tree with parent links and visible-from points.
- Each proto records its lexical parent proto and its definition word in the
  parent. An inline frame already has a callee function id and a call range.
- Captures are the upvalue descriptors that already exist, O(captures) per
  proto.
- The debugger resolves a name on demand: own locals at the PC, then the
  parent scope at the definition word, and so on. Shadowing follows from the
  tree. Static declarations are tree declarations with a kind.

To remove: `outerDeclarations` and its `getVisibleDeclarationsAt` and
`findLuaLexicalBindingAt('self')` calls, `OuterBindingDebug` with location
`null`, `inlineOuterBindings`, the outer part of `buildProgramSlotMaps` and
`compactUnusedUpvalues`, `buildStaticDebugScopes`'s `visibleAt`, the matching
codec fields (TS + C++) and their readers. With these gone, the compiler has
no line/column semantic queries left. The only other one,
`register_lifetimes.ts`, looks up the scope at an offset to find the function
owning a `blua32.closure` call, and it recognises that call **by name**. That
is the AGENTS.md "proven callee identity" rule, so fix it along with the
rest.

Decided: uncaptured outer locals are not shown. The tree only has to
answer "which declaration does this name resolve to here" for shadowing,
evaluated on demand.

### 5.3 Delete `ValueKindFlowAnalyzer` (P2, decided)

A structured value-kind dataflow runs on every function body, and
`analyzeStatementList` copies the whole state `Map` before **every
statement**. That is O(statements × locals in scope) time and allocation, and
quadratic for module-level code. Its consumers:

1. `isWrittenByNestedClosure`. It comes from `computeClosureWrittenSymbols`,
   a separate syntax walk that is not dataflow. That walk is repeated per
   function over all nested functions. Its owner is the binder:
   `ConstantBindingFacts` already walks every write once per module and knows
   which function each reference sits in.
2. `compileStringIdUnaryExpression`: the compile error "`&` expects a string
   value", which has **no test**. This is the only reader of the
   per-statement snapshots.

At run time `&x` on a non-struct operand is an identity ("x as a string,
unchanged"). A non-string passes through without a fault, which is already
what happens for every operand whose kind is `unknown` (parameters, table
reads, call results). The dataflow adds one thing only: rejecting a local
that is provably a non-string on every path. Literals and folded constants
can still be rejected from the compile-time value
(`evaluateCompileTimeExpression` already handles `StringId`) without any
dataflow.

The check is a compile error, so it must not depend on the optimization
level. It cannot move into the SSA IR, which does not exist at O0.

What unary `&` is today:

- Address-of for typed storage: `bss`/`data`/`rodata` symbols, struct fields
  and elements, typed pointer indexing. The compiler resolves it in
  `resolveStructAddress`, the static layer in `typedAddress`/
  `addressExpression`. Every unary `&` in BIOS, cartlib, carts and the Lua
  tests is this form, for example `&result.source[0]`, `&pose.world[0]` and
  the `bss` arrays `&frame_upload_command_words` and `&runtime_code_arena`.
- Otherwise a "string id" identity, `LuaUnaryOperator.StringId`. No Lua
  source uses it. One test pins it (`language_extensions.test.ts`, "& on a
  String gives the String"). It dates from the December 2025 VM, where a
  string ID was a separate cached key. Strings are interned values now.

Decided (user, 2026-12-12): `&` is address-of for typed, addressable
storage only. `LuaUnaryOperator.StringId` becomes `AddressOf`. A
non-addressable operand (`&"hello"`, `&123`, `&x` for a plain Lua local) is
always a compile error, decided by the address resolution that already
exists, independent of optimization level and flow facts. Everything that
exists only for the string-ID semantics goes: the `string_id` value kind,
its compiler branches, diagnostics and any IDE support. No deprecated
syntax and no transition path. The pinned test changes to expect the error,
and the language manual is updated in the same change.

### 5.4 Optimizer pipeline (P3)

Counters over BIOS + pietious: 2,848 functions, on average 51 input
instructions per `optimizeInstructions` call. A pass counts as changed when
its output instructions differ from a JSON snapshot taken before the call.
An earlier version of this table also counted "returned the same object" as
unchanged. That was wrong: `propagateValues` and `foldConstants` mutate in
place. These are exact counts; nemesis_s shows the same ratios.

| Pass | calls (per fn) | changed | of which in place |
|---|---:|---:|---:|
| `cleanupControlFlow` | 25,632 (9.0) | 2,742 | 8 |
| `eliminateDeadStores` | 14,240 (5.0) | 3,615 | 0 |
| `propagateValues` | 11,392 (4.0) | 3,107 | 3,107 |
| `simplifyCompareBool` | 5,696 (2.0) | 31 | 0 |
| `foldConstants` | 5,696 (2.0) | 144 | 144 |
| `reorderSegments` | 5,696 (2.0) | 3 | 0 |
| `inlineFunctionCalls` | 2,848 (1.0) | 483 | 0 |
| `applyGlobalOptimizations` (SSA) | 2,848 (1.0) | 503 | 0 |
| `scalarReplacePrivateTables` | 2,848 (1.0) | **0** | 0 |

Which pass builds which analysis (calls over 2,848 functions):

| Analysis | eliminateDeadStores | propagateValues | inliner | foldConstants | SSA | reorderSegments | scalarReplace | outside passes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `buildBasicBlocks` + `buildBlockGraph` | 14,240 | 11,392 | 6,489 | 5,696 | 5,696 | 2,900 | 1,580 | 4,566 |
| `computeBlockLiveOut` | 14,240 | | 2,833 | | 2,848 | | 790 | 4,566 |
| `computeBlockOpenUpvaluesIn` | 14,240 | | 3,656 | | | | | |
| `computeBlockConstantIn` | | 11,392 | | 5,696 | | | | |

`eliminateDeadStores` builds blocks, graph, liveness and open-upvalue
analysis on every one of its 5 calls per function. `cleanupControlFlow`
builds none.

Ablation (pass replaced by identity; the ROM builds are deterministic, so a
byte comparison is valid; delta in ROM bytes):

| Removed | BIOS | pietious | nemesis_s |
|---|---:|---:|---:|
| `scalarReplacePrivateTables` | identical | identical | identical |
| `reorderSegments` | identical | +16 | identical |
| `foldConstants` | +48 | identical | identical |
| `simplifyCompareBool` | +132 | +200 | +200 |
| the four above | +180 | +216 | +200 |
| `propagateValues` | **+26,936** | **+117,524** | **+109,372** |

Pipeline variants (warmed median compile time, ROM delta):

| Variant | BIOS | cart (pietious) | ROM delta BIOS / piet / nem |
|---|---:|---:|---:|
| current | 444 ms | 1365 ms | 0 |
| V1: no second propagate/dead-store/cleanup round inside the mid-level group | 406 | 1308 | +156 / +180 / +140 |
| V2: no final mid-level run after SSA | 378 | 1214 | +5,920 / +7,472 / +6,816 |
| V3: no mid-level run before inlining (O3) | 408 | 1234 | +380 / +1,048 / +884 |
| V1 + V2 | 373 | 1222 | +5,948 / +7,644 / +6,968 |

Reading:

- Only `scalarReplacePrivateTables` and `reorderSegments` are dead on real
  programs. `foldConstants` and `simplifyCompareBool` are close to it. Their
  own cost is small. Deleting them removes about 4 CFG builds and 2
  constant-in analyses per function.
- `propagateValues` is the workhorse, and the final mid-level run after SSA
  is worth 6–7 KB. The old local passes (January 2026, "O2 now does real
  work") and the later SSA layer are not duplicates. The old passes clean up
  after SSA (copies left by SSA destruction, dead stores). This is two
  stacked generations, not one dead generation.
- Origin: `propagateValues`, `foldConstants`, `reorderSegments` and
  `simplifyCompareBool` date from 2026-01-09/10. Scalar replacement dates
  from 2026-11-20 and targets guest heap allocations, not JIT-friendly
  bytecode.
- Dropping V1 or V3 changes little in bytes and saves about 5–10% compile
  time. The pass order is not tuned. The cost is structural rather than in
  any single pass.

Structural costs found in the code:

- Every pass rebuilds blocks, graph and bitset liveness from scratch and
  returns a new instruction array. Two of them mutate in place instead.
- The inliner recomputes `computeClosureInForInlining` (CFG plus closure
  dataflow over the whole function) after **each** inlined call, rescans from
  the top and copies the array per inline (`inlineCallAtIndex`). That is up
  to 64 full re-analyses per function.
- `propagateValues.invalidateCopiesUsing` rescans all copies, with chain
  resolution, until stable on every register write: O(copies²) per write.
- Allocation: `computeBlockLiveOut` 0.7 GiB, `buildBlockGraph` 0.57 GiB,
  `computeBlockOpenUpvaluesIn` 0.46 GiB per 4 pietious passes, plus the
  `Set`/`Map` churn.

Direction (no analysis cache or invalidation framework): one IR in which the
CFG is structural. The local propagation and dead-store work that SSA now
leaves to cleanup passes becomes part of SSA construction and destruction
(copy coalescing, dead-definition removal on the SSA graph). That makes the
mid-level group, and the analyses rebuilt inside it, disappear rather than
run faster. Delete the dead passes first. The validation for each step is
the ablation tables above: same or smaller ROM code, same tests green,
lower compile time and allocation.

### Order

1. Done: `getReference` contract (master bd9ac8faa).
2. Finish the ROM-table branch separately (`plans/rom-tables-20261211.md`,
   phase 6), then merge it.
3. From master: delete `ValueKindFlowAnalyzer`. Closure-write facts move into
   `ConstantBindingFacts`. Make `&` address-of only, with tests and manual,
   in the same change.
4. Debug metadata as a scope tree (5.2), through compiler, inliner, both
   codecs, inspection and diagnostic scopes in one change.
5. Optimizer: delete the dead passes, then restructure around SSA with a
   structural CFG (5.4).
6. Re-profile allocation and GC (5.5).

### 5.5 Measure every step

Per step, not only absolute compile time:

- warmed compile time for BIOS, pietious and nemesis_s
- the doubling probes of section 4, which must stay linear
- allocated bytes per compile (sampling with GC'd objects included)
- GC share
- debug-record counts (section 5.2 table) and symbol section size

Do not do: object pooling, a bigger heap, GC flags, result caches,
persistent maps for the flow state.

## 6. As built

Measured with the harnesses of section 2: warmed median of 12 passes,
O3, bundled; allocation from the sampling heap profile over 4 pietious
passes; GC share from `v8.GCProfiler` over the timed passes. The baseline
is master 9786a7769. Timing noise between runs is about ±5%.

Pre-existing failures on 9786a7769, unchanged by these steps: 8 rompacker
tests (`bios_linkage` ×3, `program_installation_assets`,
`source_rebuild_recipe` ×3, `system_rom_layout`), all "String index module
'string' is not a const module …" or the public-module header check.

### Step 1: `ValueKindFlowAnalyzer` deleted, `&` is address-of only

- `compile_value_flow.ts` is gone. `ConstantBindingFacts` records, in its
  one module walk, which locals a function other than the declaring one
  writes (`isWrittenByNestedClosure`). The facts are bound per compiler in
  the constructor, so a static module scope compiler has them too.
- `LuaUnaryOperator.StringId` is `AddressOf`. A non-addressable operand is
  "& requires typed storage." from `resolveStructAddress`, at every
  optimization level. The static layer no longer folds `&'s'` to `'s'`.
- ROMs (BIOS, pietious, nemesis_s) are byte-identical to the baseline.

| | baseline | step 1 |
|---|---:|---:|
| BIOS | 430 ms | 411 ms |
| pietious | 1385 ms | 1320 ms |
| nemesis_s | 1251 ms | 1200 ms |
| allocation per pietious compile | 2.13 GiB | 2.05 GiB |
| GC share BIOS / pietious / nemesis_s | 14.2 / 21.5 / 20.3% | 13.8 / 19.4 / 21.2% |
| `functions` probe 2000 / 4000 / 8000 lines | 114 / 364 / 1755 ms | 94 / 305 / 1302 ms |
| `methods` probe 2000 / 4000 / 8000 lines | 74 / 128 / 238 ms | 69 / 109 / 186 ms |
| `member`, `loops` probes | linear | unchanged |

The `functions` probe is still quadratic: that is section 5.2.

### Step 2: debug metadata as a scope tree

- A lexical declaration records its owner (`functionId`), its definition and
  its `scope`: the source range from after the declaration to the end of its
  block. A function publishes the declarations it has made so far when it
  compiles a child function, so each one is stored once. A static
  declaration records its `scope` the same way (a type: the whole block).
- There is no parent-proto link and no definition word. A declaration of an
  enclosing function covers all of a nested function's source or none of
  it, so "visible here" is: the owner is another function and the scope
  contains the position. A parent link would be a second copy of that fact.
  Shadowing is the same rule everywhere: among the declarations in scope,
  the one that became visible last wins.
- Captured upvalues come from the existing upvalue bindings. In an inline
  frame, `blua32CaptureLocation` finds the capture in the physical frame:
  its upvalue bound to the declaration, or the register slot of an enclosing
  function inlined on the same chain.
- Removed: `outerDeclarations` with its `getVisibleDeclarationsAt` and
  `findLuaLexicalBindingAt('self')`, `OuterBindingDebug`,
  `inlineOuterBindings`, the outer part of `buildProgramSlotMaps` and
  `compactUnusedUpvalues`, the per-proto static `bindingsByProto` and its
  `visibleAt`, the matching codec fields (TS and C++), and
  `register_lifetimes.ts`. A function now checks its own body for
  `blua32.closure`, skipping nested functions, and proves `blua32` through
  its resolved reserved-intrinsic reference. The compiler has no
  line/column semantic queries left.
- Studio shows captured upvalues only, as decided. The statics pane drops a
  static that a later lexical declaration shadows. The firmware directory
  keeps an uncaptured enclosing name without a location so it still shadows
  a global, and orders each frame's bindings by visible-from. A global
  static gets a per-frame copy only where it shadows an earlier binding of
  that frame.
- The "removed declaration" (null definition) case is gone from both codecs'
  tests. It was a hot-resume leftover.
- Release ROMs are byte-identical to step 1.

| | step 1 | step 2 |
|---|---:|---:|
| BIOS | 447 ms | 455 ms |
| pietious | 1371 ms | 1347 ms |
| nemesis_s | 1346 ms | 1167 ms |
| allocation per pietious compile | 2.05 GiB | 1.84 GiB |
| GC share BIOS / pietious / nemesis_s | 15.8 / 24.5 / 26.2% | 15.8 / 26.0 / 22.6% |
| outer-binding records BIOS / pietious / nemesis_s | 31,264 / 73,209 / 62,771 | 0 |
| debug ROM BIOS | 3,192,494 B | 3,029,246 B |
| debug ROM pietious | 31,603,923 B | 31,222,611 B |
| `functions` probe 2000 / 4000 / 8000 lines | 147 / 289 / 1028 ms | 83 / 97 / 157 ms |
| `methods` probe 2000 / 4000 / 8000 lines | 66 / 100 / 174 ms | 51 / 91 / 178 ms |

Both columns are from one session, 8 warmed passes each; the step-1 column
reran the step-1 bundle next to step 2. Whole-program times are within
noise. The `functions` probe is linear now.

Found on the way: the entry composition (`entryComposition`,
`composeLuaSource`, `entrySourceMap`, `LuaSourceMap` in module inputs) has no
production caller; only tests use it. A scope range that crosses from an
authored segment into generated glue maps back to generated coordinates.

### Step 3a: the dead optimizer passes are deleted

- `scalarReplacePrivateTables` (`table_scalar_replacement.ts`), the extra
  SSA run it triggered, and `reorderSegments` are gone. The table tests now
  check results at O0 and O3 instead of the absence of `NEWT`/`TDUP`.
- ROMs match the ablation table: BIOS identical, pietious +16 B,
  nemesis_s the same size.

| | step 2 | step 3a |
|---|---:|---:|
| BIOS | 455 ms | 409 ms |
| pietious | 1347 ms | 1164 ms |
| nemesis_s | 1167 ms | 1039 ms |
| GC share BIOS / pietious / nemesis_s | 15.8 / 26.0 / 22.6% | 14.2 / 23.1 / 18.9% |

### Step 3b: one SSA pass replaces the mid-level group

- Pipeline: O1 is `cleanupControlFlow`. O2 is cleanup, SSA, cleanup. O3 is
  cleanup, inlining, cleanup, SSA, cleanup. SSA runs once per function.
- Deleted: `runMidLevelOptimizations`, `propagateValues`, `foldConstants`,
  `computeBlockConstantIn`, `simplifyCompareBool`, and the value-numbering
  layer in `ssa.ts` (`computeValueNumbers`, `applyAvailableValueNumbering`,
  the dominator-scoped `NOT` table). That layer was dead. The
  `propagateCopies` run after it reset every non-copy result, so it only
  seeded loop phis. A phi whose arguments are only itself and one other value
  now becomes a copy directly. The `enableSccp`-style flags are gone too.
  Copy chains point at strictly dominating definitions, so the per-call
  `visited` sets in `resolveConst` and `resolveCopyRoot` are gone.
- The final SSA walk now does what `propagateValues` did. Constants go into
  RK operands, and strings go there too except for the `STORE_MEM_WORDS`
  source. A copy of a constant becomes a constant load. The decision follows
  the source, so it also covers registers that IRQ closures write. Every other
  operand reads the furthest copy source that still holds its value at that
  point. The trailing `eliminateDeadStores` then removes the copies.
- Two SSA bugs fixed:
  1. Phi placement skipped registers defined in only one block. It ignored
     the initial value, so a parameter reassigned on one branch kept no phi.
     Constants were the only consumer, so this stayed latent.
  2. Block 0 heads a loop when a function starts with `while`. Its phis lost
     the function-entry edge. With a constant assigned on every back edge,
     SCCP folded the loop condition for the first iteration too. Block 0 now
     gets no phis: the opaque initial value stands for the register there.
  `tests/machine/optimizer_value_flow.test.ts` covers both, and the
  `table.sort` cases in `bios_base` caught the second one.
- Codegen: a comparison used as a value is emitted in skip form
  (`KBOOL 1; CMP !wanted; KBOOL 0`), the shape the BIOS compiler already
  emits. `simplifyCompareBool` caught only 31 cases of the old
  `KBOOL; CMP; JMP; KBOOL` shape, because operand loads usually sat between
  `KBOOL` and the comparison.
- Inliner: the callee frame starts at the first argument, so the parameters
  are the argument registers. The parameter moves (`MOV base+i, base+i+1`) are
  gone. They formed shift chains that a single copy walk could only peel one
  link at a time.

Variants with the final SSA walk, codegen and inliner (same session, 8
passes; ROM bytes BIOS / pietious / nemesis_s):

| Variant | BIOS | pietious | nemesis_s | ROM |
|---|---:|---:|---:|---|
| old mid-level group kept after SSA | | | | 329,334 / 23,002,898 / 20,746,939 |
| SSA before and after inlining | 320 ms | 913 ms | 862 ms | 329,414 / 23,002,910 / 20,746,911 |
| **SSA once, after inlining (chosen)** | 292 ms | 827 ms | 730 ms | 329,498 / 23,003,098 / 20,747,055 |

Before the codegen and inliner changes, SSA alone left about 0.5–1 KB more
than the old group. Most of it came from shift chains of parameter moves and
from string constants kept out of RK operands.

Final, against step 3a (same session, back to back):

| | step 3a | step 3b |
|---|---:|---:|
| BIOS | 392 ms | 294 ms |
| pietious | 1129 ms | 837 ms |
| nemesis_s | 1066 ms | 769 ms |
| allocation per pietious compile | 1.78 GiB | 1.07 GiB |
| GC share BIOS / pietious / nemesis_s | 14.1 / 20.6 / 21.5% | 17.5 / 25.9 / 25.8% |
| ROM BIOS | 332,574 B | 329,498 B |
| ROM pietious | 23,009,206 B | 23,003,098 B |
| ROM nemesis_s | 20,752,519 B | 20,747,055 B |

The GC share rises because the other work shrank more. Allocation is down
40%. Left for later: `MOV a, b; MOV c, a` around loop-carried values. That
needs copy coalescing in SSA destruction or in `allocateFrameSlots`, not
another propagation round.

### Structural CFG: assessed, not built

CPU profile of the step 3b compiler (pietious, 5 compiles, inclusive ms):

| | ms | share of compile |
|---|---:|---:|
| compile total | 4668 | 100% |
| `optimizeInstructions` | 1593 | 34% |
| `applyGlobalOptimizations` (SSA, LICM, dead stores) | 875 | 19% |
| `inlineFunctionCalls` | 492 | 11% |
| of which `computeClosureInForInlining` | 379 | 8% |
| `computeInstructionLivenessAt` (slot maps 162, inliner 136, frame slots 85) | 384 | 8% |
| CFG construction and remapping (`buildBasicBlocks` 76, `buildBlockGraph` 45, `computeDominators` 17, `remapInstructions` 11) | 149 | 3% |

With the mid-level group gone, one function at O3 builds about six CFGs
instead of more than twenty. Blocks, graph, dominators and remapping now
cost 3% of compile time. A structural CFG IR would rewrite every pass,
including cleanup, the inliner, SSA, LICM, dead stores, frame slots and
the encoder, for at most that 3% plus some liveness reuse. The premise in
5.4 that rebuilt CFGs drive the cost no longer holds, so the IR rewrite is
not done.

The structural costs that remain are specific:

- The inliner rebuilds `computeClosureInForInlining` (CFG, closure
  dataflow, liveness) after each inlined call and rescans from the top
  (8%).
- `buildProgramSlotMaps` computes instruction liveness again after frame
  slot allocation, which has just computed it (3.5%).
- `computeBlockLiveOut` allocates fresh bitsets per call (0.4 GiB per
  pietious compile, the largest remaining allocator).

### Current state (f1ca38abe, after the generic-for ISA change)

Same repeat harness, 12 warmed passes, O3, median: BIOS **279 ms**
(baseline 440–500), pietious **768 ms** (1.41 s), nemesis_s **724 ms**
(1.30 s). GC share 17% / 25% / 23%.

Memory of one ordinary `rompack pietious` build (`--expose-gc`, two forced
collections before and after each compile, `--trace-gc`):

| | BIOS compile | cart compile |
|---|---:|---:|
| compile time (cold, single) | 441 ms | 896 ms |
| heap in use before | 68 MiB | 145 MiB |
| peak heap during compile (before a GC) | 126 MiB | 306 MiB |
| collections during compile | 29 scavenges | 68 scavenges |
| heap retained after compile and GC | 94 MiB | 259 MiB |

No old-generation collection runs inside a compile: the ~1 GiB allocated
per cart compile dies young. That costs CPU (the GC share), not resident
memory. The whole build peaks at 536 MiB RSS; 418 MiB were resident before
the cart compile (asset pipeline, BIOS). The `maxRSS` of the repeat harness
(about 1.5 GiB) comes from 12 back-to-back passes and is not a build figure.
Not yet explained: the cart compile leaves **114 MiB** more heap retained
than before it, about 2.4 KB per source line.

### Step 4. Inlining and virtual-register liveness

Paired local runs against 55cc328aa (compiler at f1ca38abe), Node 22.23.1,
bundled O3, two warmups followed by 12 fresh parses and timed compiles.
The BIOS row uses the Pietious build. GC share is the sum of V8 GC event
durations divided by timed wall time. Compare within this run, since the
baseline GC share differs from the earlier session.

| Median compile | Before | After | GC share before → after |
|---|---:|---:|---:|
| BIOS | 276 ms | 226 ms | 13.0% → 14.3% |
| pietious | 757 ms | 704 ms | 19.6% → 18.8% |
| nemesis_s | 744 ms | 649 ms | 19.5% → 19.5% |

All three ROMs matched byte for byte. The Pietious reduction is 7%,
close to the historical ±5% timing noise. Allocation moved more clearly.
Four separately sampled Pietious compiles (32 KiB sampling interval,
including collected objects) averaged **981 → 765 MiB** per compile.
The inclusive allocation under `computeBlockLiveOut` was 107 → 20 MiB.
The earlier 0.4 GiB estimate matches the **four-pass total** on this run.
`buildProgramSlotMaps` fell from 55 to 21 MiB inclusive. These caller
totals overlap.

- The inliner maintains ordered call indices across replacements. An
  expansion cannot introduce CLOSURE. Callers without one skip closure
  and open-cell dataflow entirely. Liveness uses the existing graph and
  runs only once a candidate needs the frame check. A replacement can
  change earlier live-outs, so the next round still rechecks candidates
  in order and rebuilds graph facts when candidates remain.
- Frame allocation and slot maps share the virtual frame's block solution
  even if allocation finds no remapping. Each still walks instructions
  backwards because the map needs final physical slots and word offsets.
- Block use, def and live-in occupy three flat packed arrays. After
  convergence use becomes live-out. Backward walks expand one reusable
  row, and loop optimization tests packed bits directly.

### What survives a single Pietious compile

A separate instrumented bundle called the compiler directly once per
image. Two forced collections at each boundary reproduced the increase
(149 → 264 MiB before the changes, 149 → 263 MiB after). A control with
the same objects still reachable showed that two collections were too
few to measure stable retention. The following steps are cumulative in
one run, with the original parsed modules kept alive.

| Probe | Heap used | Released |
|---|---:|---:|
| Before compiling | 149 MiB | |
| After compiling and two collections | 263 MiB | |
| Two more collections, no references changed | 237 MiB | 26 MiB |
| Another two collections | 237 MiB | 0 MiB |
| Reset semantic model bodyFacts | 186 MiB | 51 MiB |
| Reset LuaSourceLocations.ranges on the entry and modules | 177 MiB | 9 MiB |
| Release the compiled result | 151 MiB | 26 MiB |

These are marginal sizes in that order. The result shares source ranges
with syntax caches. Releasing it first in a separate probe freed only
16 MiB. The stable delta is about **88 MiB**, of which 2 MiB remains
unattributed. Cache resets were diagnostic only. Both caches have syntax
or source-generation lifetimes and can serve incremental consumers.

## 2026-12-13 — can the host share bindings like the BIOS? (4ab9dd5f6)

Partly. The TS compiler already looks up bound declarations and can reuse
scoped registers. Unlike the generators inside a cart, it starts with
authored source. A reference records a specific span, read/write, call,
receiver and value-flow information. Replacing all occurrences with the
same object would lose facts needed by diagnostics and Studio.

Two narrower opportunities emerged in bundled O3 cart builds:

| Count in one cart frontend | Pietious | Nemesis S |
| --- | ---: | ---: |
| Ref records | 64,387 | 60,823 |
| Lexical LuaBoundReference objects created on demand | 41,244 | 39,488 |
| Distinct declarations among those (summed by file) | 13,206 | 12,553 |
| Highlighting facts (annotationFacts) | 83,505 | 78,225 |

Counted snapshot file data and, separately, lexical classifications on
cache misses in createBoundFile during compileLuaChunkToProgram. The latter
cache is keyed by Ref, not storage. A codegen consumer that only needs the
lexical declaration should not need an additional object for every use.
That is an opportunity, **not** a measured saving. Preserve the distinction
between a reference's storage and its navigation target.

**Experiment only, no production change.** In a scratch bundle omit the
definition and identifier highlighting annotations in SemanticBuilder,
keeping references, scope data, binding uses and diagnostics. Both release
cart ROMs were byte-identical to their normal builds. Node 22.23.1,
esbuild node test options, O3, six fresh parses in each process, median
of the last four compile calls. Parsing and forced collections on either
side excluded from timing; sum V8 --trace-gc-nvp allocated bytes through
the closing collection, excluding asset processing. No Mini measurement.

| Cart | Gross V8 allocation | Compile ms |
| --- | ---: | ---: |
| Pietious | 393.27 → 380.77 MiB | 525 → 514 |
| Nemesis S | 368.73 → 357.20 MiB | 499 → 483 |

The allocation difference is about 3%. The timing samples overlap; do not
infer a reliable speedup. This experiment omits a required editor result
and is not a solution to ship. Derive highlighting on demand from written
occurrences at the existing semantic-token boundary rather than adding a
second binder mode. Preserve constructor identifier keys, quoted keys,
receiver bindings and incremental source-generation identity. The BIOS
percentages do not transfer to host compilation.

### 2026-12-13 — Use binder identities directly, project Studio answers on request

Compared the bundled compiler at `9884d7c11` with the implementation, both
reading the same cart sources at `1d7a46415`. Same six-pass method as above,
including a fresh parse before each measured compile. Allocation is gross
V8 traffic, not live memory or guest RAM.

| Cart | Gross V8 allocation | Compile ms |
| --- | ---: | ---: |
| Pietious | 391.93 → 371.73 MiB | 510 → 503 |
| Nemesis S | 366.09 → 348.57 MiB | 503 → 488 |

No separate highlighting stream, eager find-references index, resolved
require navigation list or parallel list of complete member accesses.
Incomplete members in recovered syntax have no reference, so only those
retain a separate receiver. Lexical lowering uses the binder's storage
declaration; it neither wraps every use nor rechecks scope via offsets.
Free names still need workspace resolution. The timing samples overlap.

Both O3 cart ROMs matched byte for byte. Compared per-file hashes of
highlighting plus completion receiver keys, operators and name paths at
references with receivers: identical for BIOS (63 files), Pietious (222)
and Nemesis S (215). This checks semantic queries, not the Studio UI.

### Separate guest change — generator locals

Against `acacd85a4`, `1d7a46415` replaces seven private symbol sets with
locals. Shared and indexed sets stay tables. In the action-state generator
the O3 source positions of these reads went from 149 GETUP + 158 GETFIELD
to 149 GETUP + 9 MOV. These are generator instructions, not the generated
runner. Each release cart shrank by 8,188 bytes.

With the same 3,600 input frames in the native execution benchmark, the
cart generator group executed 622 fewer instructions in Pietious and 427
fewer in Nemesis S, but allocated 116 more objects in each. After forced
collection at frame 3,600, occupied guest bytes rose by 1,272 and 1,144
respectively. Generated instruction counts stayed at 2,030 and 694.
Software images at frames 3,598–3,600 matched in both games. This is a
small startup/ROM trade, not evidence of a frame-time win on the Mini.

### 2026-12-13 — Static constructor calls in const modules

`module<const>` is the placement contract. A local `<const>` alone
prevents rebinding, not mutation of a newly allocated table. The evaluator
can now apply a non-recursive, single-return table constructor with static
arguments in its defining module's environment. Each invocation gets its
own table identity, including nested records. The caller owns those tables,
not other tables referenced by the result.

For imported BIOS functions only the linked image is available. The image
reader recognizes one fresh record (NEWT or TDUP), parameter moves and
field stores to that record, and a single-result return. It caches the
constructor by function address, never its result. No arbitrary guest
code runs at build time. An unsupported call is a compile error in a const
module, not a runtime initializer. Normal function bodies still create
writable tables. No new syntax, ROM format or runtime path.

Compared with `f3c8de6a1`, O3 native interpreter, same 3,600 host frames
and recorded inputs. Temporary execution/allocator hooks attribute objects
by PC to compiler/syntax_factory.lua:33–38. Occupancy is measured separately
by a forced collection at the end of the software run, not the high-water
mark or cumulative allocation.

| Metric | Pietious | Nemesis S |
| --- | ---: | ---: |
| Runtime generated_symbol objects | 266 → 10 | 257 → 5 |
| Physical bytes allocated by generated_symbol | 27,680 → 1,040 | 26,728 → 520 |
| Guest bytes occupied after collection | 2,392,168 → 2,328,360 | 1,698,160 → 1,646,200 |
| Release ROM bytes | 22,911,870 → 22,927,702 | 20,661,131 → 20,676,963 |
| Guest instructions generated by BIOS | 2,030 → 2,030 | 694 → 694 |

The remaining generated symbols come from variable-sized lists whose
elements need independent binding identities. The action-state generator's
symbol reads now use LOADK, not captured locals. Both machines passed the
ROM identity, mutation and dynamic construction cases at cart O0 and O3.

Software pixel hashes matched for all 3,599 displayed Pietious frames.
Nemesis S completed 3,599 rather than 3,598 ticks; the old missed tick was
on host frame 54. With recorded input, 1,638 of 3,599 same-frame hashes
matched. After collapsing consecutive repeated images, 1,090 consecutive
image changes match from index 277 to the end of the shorter sequence.
With neutral input after host frame 550, all 1,367 changes of the shorter
sequence matched in order, with one additional image in the old run. This
is not identical host-frame replay or a Mini performance measurement.
