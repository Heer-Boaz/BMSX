# Lua completion: demand scope before cross-edit caching

2026-09-16. Baseline: `bff12a1dc`. This investigation concerns the Lua
language service shared by Studio completion and navigation, not guest execution.

## Production comparison

The following repository heads were fetched and their implementations inspected
on 2026-09-16. The links pin the examined code rather than following `main`.

| Implementation | Observed ownership and computation | Consequence for BMSX |
| --- | --- | --- |
| [VS Code completion provider](https://github.com/microsoft/vscode/blob/0cb5d323cfabb50d8b06f33b8615dac66c2b52b5/extensions/typescript-language-features/src/languageFeatures/completions.ts#L761) | The editor delegates `completionInfo` to its language service. | Changing the editor widget or moving this work to a worker would not correct an oversized semantic query. |
| [TypeScript completion](https://github.com/microsoft/TypeScript/blob/cf8cf4f6c17ada5e920949ad984791ceb9ce06df/tsc/internal/ls/completions.go#L1004), [expression cache](https://github.com/microsoft/TypeScript/blob/cf8cf4f6c17ada5e920949ad984791ceb9ce06df/tsc/internal/checker/checker.go#L7682) | Member completion obtains the receiver's type and enumerates its properties. The checker retains expression results on node links. The current checked implementation is under `tsc/internal`, in Go; earlier BMSX notes linked historical TypeScript sources. | Cache a result under its actual expression/semantic owner. A reverse search relation is not the receiver's value or type. |
| [LuaLS completion](https://github.com/LuaLS/lua-language-server/blob/7a73c7889c1ec981dfd76fba38f5096379f62f99/script/core/completion/completion.lua#L680), [field lookup](https://github.com/LuaLS/lua-language-server/blob/7a73c7889c1ec981dfd76fba38f5096379f62f99/script/vm/field.lua), [node compilation](https://github.com/LuaLS/lua-language-server/blob/7a73c7889c1ec981dfd76fba38f5096379f62f99/script/vm/compiler.lua#L2719) | Completion asks for the parent's fields. Node compilation follows variable/global/source relationships and retains results by source object; it installs a node before recursive compilation. | Demand receiver values and their fields through existing query owners. Preserve the distinction between search candidates and resolved values. |
| [rust-analyzer item tree](https://github.com/rust-lang/rust-analyzer/blob/fa88768e772857f332bc8383e3a1c5a4212f9a6e/crates/hir-def/src/item_tree.rs#L12), [body inference](https://github.com/rust-lang/rust-analyzer/blob/fa88768e772857f332bc8383e3a1c5a4212f9a6e/crates/hir-ty/src/infer.rs#L1075) | Declaration structure provides an invalidation barrier against body edits; inference is a tracked query keyed by body identity. | Separate reusable declarations from body-dependent results. Lua writes performed inside functions can change other objects, so Rust's boundary cannot be copied without tracking those effects. |

These are architectural comparisons, not timing comparisons against running
VS Code or LuaLS on this cart. The BMSX changes below follow from our own
reproductions and traces; the production code supplies the ownership model.

### Cache invalidation is not, by itself, the demonstrated defect

[LuaLS's version watcher](https://github.com/LuaLS/lua-language-server/blob/7a73c7889c1ec981dfd76fba38f5096379f62f99/script/vm/node.lua#L515)
clears its node cache on file version events, with an optional delayed path.
Its [general VM cache](https://github.com/LuaLS/lua-language-server/blob/7a73c7889c1ec981dfd76fba38f5096379f62f99/script/vm/vm.lua#L82)
also observes the global version. TypeScript's current
[program reuse](https://github.com/microsoft/TypeScript/blob/cf8cf4f6c17ada5e920949ad984791ceb9ce06df/tsc/internal/compiler/program.go#L304)
separates reused program inputs from checker initialization.

BMSX already retains unchanged bound files and unchanged query answers. A new
semantic universe after an edit does cost work, but that alone does not establish
that persistent semantic caches are the correct first repair. Reusing a wrong
dependency graph would retain its incorrect answers and unnecessary work.

## What the trace proved

The real query is completion on `motion:` in
`carts/nemesis_s/enemies/noot.lua`. Baseline analysis instantiated 1,542 calls.
Tracing admissions showed text rendering, binary decoding and FSM code generation
becoming involved. Some construction dependencies are legitimate; their names
alone are not evidence that they can be removed.

One specific edge was demonstrably wrong: `compile_definition_transitions(self)`
acquired `text_component.render_visible_glyph_rows` as an additional callee.
Function identities had not collided. The candidate path was:

```text
forward-declared local -> nil -> projected renderer field
                      -> renderer method -> function body
```

Two defects combined:

1. Static/projected field writes called `connectTerms(value, field)`, while its
   scalar rule assumes `connectTerms(storage, value)`. This created outgoing
   edges from `nil`, numbers and booleans to unrelated storage. Equal scalar
   contents do not establish a shared object location.
2. `retainStaticCallTargets` promoted the candidate graph's reachability into
   `directTargetsByCall`. The call graph then treated those candidates as bound
   targets, retaining false call facts and instantiating unrelated bodies.

A second independent reproduction uses two functions stored into one variable:

```lua
local function first() return {} end
local function second() return {} end
local selected = first
selected = second
first()
```

The baseline reports both functions as callees of `first()`. This proves the
candidate/proof problem independently of scalar field writes. The conservative
analysis may retain both values for `selected()`; that does not make `first()`
call `second()`.

## Implemented ownership repair

`SemanticDemandIndex` now retains selection candidates separately from lexical
direct targets. Effect/name/forwarding selection still uses candidates. Only
bound references and the existing forward value resolver can establish actual
call applications. The candidate list reuses the direct list when it adds
nothing, and copies it only when additional candidates exist.

Field relations now consistently run from storage to the assigned value. The
existing scalar rule consequently prevents reverse traversal from scalar values
without new per-query checks. No solver cap, cart exception or runtime heap path
was introduced; snapshot/cache lifetime is unchanged.

Regressions cover both false-callee examples, scalar writes at module and
receiver scope (`nil`, `false`, `0`, `''`), and retained alias-chain resolution.
The alias-chain test checks the resolved query result rather than requiring the
selection index itself to assert a callee. Actual applications, not only
navigation labels, are checked for the shared-function example.

## Why the previous optimization trials did not help

The cache-entry trial changed allocations on cache misses but retained roughly
the same 147,000 dependency nodes and 531,000 edges. It did not remove the
underlying unnecessary analysis. The shared indexed-storage join trial added
dependencies instead: about 156,000 nodes and 622,000 edges, with worse latency.
Both were removed. Their measurements are historical local experiments, not
claims about the production references.

The successful change reduces incorrectly selected work at its owner. It does
not make every completion instant: 245–368 ms is still material latency, and
each edit still constructs new summaries and demand indices. The next justified
investigation is to measure construction versus demanded body analysis after
this repair, then design stable per-file/body inputs and effect invalidation if
construction dominates. Retaining old numeric term IDs or copying the monotone
solved graph across edits is not a valid incremental design. Further query
pruning likewise needs a demonstrated irrelevant dependency, not a time budget
or a list of known cart functions.
