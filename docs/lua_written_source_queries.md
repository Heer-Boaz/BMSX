# Written-source queries

Implementation boundary, starting at `88257f807`.

## Reference and contract

Roslyn's [ValueTracker](https://github.com/dotnet/roslyn/blob/0c14b7cb5e382318c4322e29e045f48b11c641ca/src/Features/Core/Portable/ValueTracking/ValueTracker.cs#L73-L133)
follows written definitions, assignments, parameters and returns through bound
operations. Its [operation collector](https://github.com/dotnet/roslyn/blob/0c14b7cb5e382318c4322e29e045f48b11c641ca/src/Features/Core/Portable/ValueTracking/ValueTracker.OperationCollector.cs#L25-L44)
does not turn navigation targets into an execution proof. The tracked item keeps
its own document and source span. BMSX likewise needs a source query over retained
language facts, distinct from canonical value/location identity.

The first query exposes **written contributions**, not an exclusive runtime value
or an execution trace. It preserves the use expression, every actual write and
its function-body owner. Equal literals remain separate source occurrences.
Unknown computations and implicit result lanes remain explicit contributions;
neither a missing definition nor a cycle becomes a known empty result.

Queries must not re-bind an identifier from its spelling, re-run a Lens-local
evaluator or recover syntax from an interned literal. `readLuaExpressionSource`
consumes the existing reference binding/receiver, owned-expression identity and
typed literal syntax. Calls and indexers without a complete reference record
retain their producer's source in `readValuesBySyntax`. The literal conversion
is shared with the binder, not independently implemented in the query.

The existing declaration-write index is published rather than rebuilt for each
query. There is no new index entry for each identifier, member, literal or owned
constructor. In particular, an unknown iteration value still has a written loop
binding: the source query follows that binding without changing the may-value
solver's unknown iteration value.

Cache source queries on the immutable workspace that owns the binder facts.
Do not flatten a chain's transitive sources at every node: that would copy a
quadratic number of origins. Retain a source graph and traverse its reachable
nodes once when collecting origins. Calls and access paths keep their actual
language representation until their respective query owners supply evidence.

This query alone does not complete B04: correlated call applications, unknown
member/callee contributions, multi-resource consumers and latency remain gates.
In particular, a written initializer is not proof that an imported API field is
immutable, that an assignment has executed or that an object is used only once.
The Lens must not infer those guarantees from a one-element source result.

## Implemented boundary

- `WorkspaceSymbolResolver.writtenSources` is lazy and belongs to one immutable
  workspace. Written-source tracking does not activate the may-call solver or
  introduce a Lens-specific cache. New snapshots also replace negative answers;
  unchanged file facts remain shared, not re-bound by the query.
- Expression uses, declaration writes, formal/receiver entry inputs and expression
  transfers are distinct nodes. Each retains its actual file and binder entry.
  Reassigning a parameter or `self` does not erase its incoming input.
- A unary minus directly on a numeric literal is one written value occurrence,
  including through ordinary declaration aliases. The source trace retains the
  signed AST and does not evaluate arithmetic or alter the may-value solver's
  unknown unary result. Negation of a name, calls and other computed expressions
  remain boundaries. This lets source editors read authored negative numbers
  without adding their own literal/provenance bypasses.
- Global storage contributions include all declaring files. This does not merge
  same-named locals or property paths, select lifecycle writers by name, or execute
  a function body. A captured write retains its body owner even when uncalled.
- Known and unknown logical operands remain separate inputs. Builtin transfer
  facts come from the binder, not another builtin-name matcher in the query.
- Cyclic dependencies remain edges in the source graph; an iterative trace visits
  each reachable node once. `terminals` is not a completeness or runtime-exclusivity
  certificate. Modules, access paths and ordinary call results remain explicit
  boundaries pending their respective origin/publication queries.
- Incomplete `options.` syntax no longer aliases the value of `options` in the
  binder. Completion still receives the real receiver through `memberAccesses`.
  The recovery expression produces unknown, not a fabricated member value.

No registration recognition or authoring gate is widened in this slice. It does
not supply context-correlated origins for factory calls, module publication,
member writes or generated trees. B03 reparent and B06 property editing are still
the UX goals, not replaced by this source query.
