# Lua receiver binding: one lexical read/write route

Receiver identity and formal parameter bindings are separate compiler and
semantic-model responsibilities.

## Reproduced error and production references

```lua
local original = { initial = 11 }
local replacement = { updated = 22 }
function original:change()
    self = replacement
    return self
end
local result = original:change()
```

The binder resolved the write as a global declaration and the read as an
implicit receiver. This was not just an IDE query error: ordinary BLua
compilation at O0 and O3 left `result` pointing to `original` and wrote the
replacement to global `self` instead.

Lua's production parser inserts
[`self` as a local before the explicit parameters](https://github.com/lua/lua/blob/v5.4.8/lparser.c#L992-L1008).
Its [`singlevaraux` lookup](https://github.com/lua/lua/blob/v5.4.8/lparser.c#L435-L474)
finds locals/upvalues by lexical scope, for both expression and assignment
uses. BMSX follows that binding rule, without fabricating a written parameter
token or source declaration for an implicit parameter.

WALA likewise uses the same lexical storage key for
[reads and writes](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/cast/src/main/java/com/ibm/wala/cast/ipa/callgraph/AstSSAPropagationCallGraphBuilder.java#L384-L434).
Its [dispatch operator](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/ipa/callgraph/propagation/SSAPropagationCallGraphBuilder.java#L1715-L1797)
processes actual receiver/argument points-to contributions rather than treating
the spelling of a method as a call edge. The applicable distinction is binding,
value and dispatch, not transplanting WALA's Java IR into the Lua binder.

## Owning representations

| Owner | Contract |
| --- | --- |
| Builder scope | Its binding map holds the currently active declaration or implicit receiver per name. It does not allocate unused per-name stacks; historical source bindings remain in declaration facts and positional scope indices. The receiver retains the existing body-owned value source, with no fake `Decl` or syntax range. |
| Method entry | Insert the implicit binding first, then explicit parameters. Ordinary locals, parameters, nested methods and closures obey the same scope walk. |
| Identifier binding | Reads, assignment targets, single-name function definitions and function-name prefixes use one producer. There is no read-only `self` exception beside a global-write route. |
| `Ref.binding` | Retains the identifier's storage source, independently of the optional written declaration/navigation target. Declaration sources are retained once per declaration rather than recreated for each read. |
| Summary | Binding-write references classify both named and implicit parameters. A written receiver has an ordinary local binding initialized from its immutable entry value; an unmodeled RHS still counts as a write. |
| Scope queries | `implicitSelfValue` belongs to the declaring method only. Lookup follows lexical shadowing instead of returning an inherited cached receiver value. |
| Prototype query | Match an owner once and consume its existing `TermRelation` adjacency list, rather than repeating the same location walk for each outgoing prototype edge. No new cache or truncated search. |
| Compiler / Hot Resume | Existing `implicit_self` references, receiver locals, captured cells and capture-layout correspondence consume the corrected binding. No new register representation, runtime metadata, cell migration or compatibility path. |

The three receiver/path/scope stacks and the second identifier-write resolver
are removed. Source annotation ranges still refer to actual written uses.
Updating a function signature does not invent a declaration for a function
assigned to the implicit binding.

## Method dispatch and demand planning

The old binder also replaced `self:method()` with the original method-owner
path and could publish that path's declaration as a direct target, including a
post-binding namesake lookup. Rebinding `self`, or calling the method with a
different explicit receiver, invalidates that assumption. Those paths are
removed; the existing value/summary query resolves method receivers instead.

Removing that shortcut exposed a selector limitation: effect-call relevance
could propagate through one unresolved receiver call, but would not propagate
its name to another such hop. Thus a real `outer -> relay -> write -> _write`
chain stopped before its field write. The demand owner's existing fixed point
now closes candidate relevance transitively, using one name set instead of
separate selectable/propagating sets. Candidate selection does **not** publish
callee facts or instantiate namesake functions. Those remain query-engine
operations after callable resolution, on the actual call context.

This is not a new exclusive-callee proof. The possible-value query remains
flow-insensitive: after reassignment it can report both the entry and
replacement receiver's methods. Source authoring must not treat that set as
proof of exact runtime control flow. The broader hypothetical-composition
boundary documented in B04 remains open.

## Measured prototype-query correction

The first implementation passed functional gates but increased the real Nemesis
symbol query from **229.1 to 333.8 ms** in four paired processes. CPU profiles
located most of the extra work in repeated location walks below prototype
lookup, not the candidate-name fixed point. The queried relation contained
215 edges but only 72 distinct owners. Looking up every edge separately walked
the same owner's alternatives again for each target.

The member-query owner now uses the relation's existing first/next adjacency
index: match each distinct owner once, then collect all its targets. This applies
the per-receiver lookup distinction illustrated by
[WALA's instance-field constraints](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/ipa/callgraph/propagation/SSAPropagationCallGraphBuilder.java#L967-L982).
It does not add a cache over recursively growing location results, remove
prototype contributions, or restore the incorrect binder target shortcut.

## Remaining boundaries

- B04 still needs explicit hypothetical versus instantiated query contexts,
  source occurrences, unknown contributions and completeness contracts.
- The compiler prototype-id collision from the earlier function-source slice
  remains separate; no suffix-on-collision or runtime repair was introduced.
- Lens recognition and structural edit admission are unchanged. This removes
  a generic producer error; it does not complete cross-file authoring or
  authorize arbitrary graph reparenting.
