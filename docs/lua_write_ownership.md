# Lua write ownership: the body is not the destination

2026-09-10, baseline `0c27e89f6`. Second producer correction for
[B04](lua_written_source_queries.md), following
[distinct function-body/return ownership](lua_function_source_ownership.md).
This does **not** complete source provenance or API-call certainty.

## Reproduced ownership failures

```lua
local selected = 0
local function left() selected = 11 end
local function right() selected = 22 end
```

The binder used one value list per destination declaration, without the body
containing each write. Summaries selected those lists by the declaration's
lexical owner. Consequently the two setters had no assignment aliases of their
own, while module aliases included `0`, `11` and `22` before instantiating either
function. Equal writes in different functions were also coalesced into one fact.
Nested functions could donate their writes to the outer function declaring the
destination. This is not a question of matching a cartlib registration spelling.

The same inference was wrong in the opposite direction:

```lua
local api<const> = {}
local function install() api.selected = { from_function = true } end
api.selected = { from_module = true }
local selected<const> = api.selected
return selected.from_module
```

The first mention of `selected` was inside `install`. The declaration-based
filter therefore omitted the later module member write. The public workspace
resolver returned no members for the local `selected`; it now finds
`from_module` in this independent fixture.

## Production implementations studied

- [TypeScript `bindContainer`](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/compiler/binder.ts#L1010-L1061)
  separates ordinary function-body control flow from the enclosing flow. Merely
  binding a body does not make its writes part of the enclosing execution.
- [LLVM `AnalyzeGlobals` / `AnalyzeUsesOfPointer`](https://github.com/llvm/llvm-project/blob/d44c6a2b2527b7a93b7927a271fce5f584305afa/llvm/lib/Analysis/GlobalsModRef.cpp#L274-L334)
  records a store under the containing function even when the destination is a
  global. [`AnalyzeCallGraph`](https://github.com/llvm/llvm-project/blob/d44c6a2b2527b7a93b7927a271fce5f584305afa/llvm/lib/Analysis/GlobalsModRef.cpp#L490-L507)
  propagates those function effects through calls.

BMSX applies this ownership distinction to its existing binder/summaries. It
does not copy TypeScript's IIFE special case or add LLVM IR/alias analysis to
Lua, and this slice does not introduce a complete control-flow analysis.

## Implemented representation

| Owner | Contract |
| --- | --- |
| `SemanticBuilder` | Each `DeclarationValueEntry` retains its destination, modeled source, relation and containing `flow`. `undefined` flow means module evaluation. Equal values deduplicate only within that body and relation. |
| File facts | The flat declaration-value facts include all bodies with explicit ownership. Module member writes are separate from each function flow's `members`; a declaration's first mention cannot steal a later write. |
| Builder indices | The declaration index supports member-declaration lookup and dies with the builder. The later [written-contribution correction](lua_assignment_contributions.md) removes per-body value deduplication: actual written occurrences survive; summaries deduplicate term values. |
| `FunctionSummaryStore` | Partition value facts by their actual flow once, then compile each summary's own values. No per-function whole-file value scan or declaration-scope assignment filter. |
| `WorkspaceValueIdentityIndex` | Only module-owned constant-value facts may establish context-independent unions. No scan of every function's declarations to guess assignment ownership. |
| `SemanticDemandIndex` | Module aliases select module-owned writes. Module member facts need no declaration-scope filter. Existing inferred receiver-shape projection remains here, not duplicated in the binder. |
| `SemanticInstantiationQuery` | Existing frame publication consumes the corrected summaries. Instantiating one setter cannot import the other setter's assignment through a shared destination list. |

The obsolete declaration-to-summary assignment-owner index, binder projection
flag set and end-of-bind value flattening/mapping pass are removed. The facts
remain host source tooling; cartlib, runtime, physical ROM ABI and C++ execution
are unchanged. Declaration identity still serves binding/navigation; it is not
an execution context.

## Still open: hypothetical projection is not execution evidence

The original public-query counterexample still matters:

```lua
local first<const> = { first = true }
local second<const> = { second = true }
local selected = first
local function install() selected = second end
return selected.first, selected.second
```

Querying possible members of `selected` still returns both names without any
call to `install`. The incorrect module-owned assignment fact is gone, but
`SemanticCallGraph.activateDependencies` can compose the setter, and
`SemanticInstantiationQuery.compose` publishes projected aliases into the same
value relation. This is **not fixed by the producer correction**. Thus a
possible-value result, even with correct write owners, is not a reaching-write,
exclusive-callee or complete source-origin proof.

Before the stronger B04 query, hypothetical body analysis and call-instantiated
effects need an explicit context contract. Filtering out inconvenient global
aliases in Lens, using `instantiatedCalls` as a certainty flag, or dropping
all captured assignments during composition would not establish that contract;
the latter would also lose useful analysis inside uncalled bodies. Preserve the
existing navigation query's actual scope while designing the stronger relation.

The subsequent [receiver-projection correction](lua_query_dependencies.md)
separates projected receiver-writer selection from module writes and makes the
navigation projection request explicit. It also retains projected lexical table
writes. That fixes name-demand publication ownership, not the shared-relation
counterexample above; the stronger analysis-context contract remains open.

This slice also does not retain every written value occurrence, model every
unknown value or return lane, prove statement ordering, broaden recognition,
or alter source-edit admission. B03 and the remaining B04 contracts stay open.
