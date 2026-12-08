# Callable uses: selection from retained bindings

Baseline `749278497`, 2026-09-12. This bounded use-discovery correction leaves
B04 open.

WALA's [DefUse](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/ssa/DefUse.java#L54-L86)
indexes uses by their value identity, separately from interpreting the
instruction. Its [demand flow graph](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/demandpa/flowgraph/AbstractDemandFlowGraph.java#L70-L110)
admits a body's constraints on demand. These are owner references, not a reason
to import Java SSA, whole-program reachability or optimistic unknown removal.

The live source query discovers named creator callers but misses a returned
callback invoked through a body-local binding. The function value, contextual
return assignment and local binding are already present in the shared value
relation. The query does not follow their *uses* to the retained callsites.
Scanning every function body or making ordinary member queries traverse all
reverse aliases would answer a different, much more expensive question.

The correction has three boundaries:

1. `SemanticDemandIndex` indexes exact callee uses for every retained static
   call. It does not discard uses because a particular old consumer wants only
   root/local candidates. That projection policy belongs to that consumer.
2. A shared callable-use query follows the assignment relation backwards from
   the requested function value and its known lexical creator contexts. It
   selects callsites, not function targets. Reverse rows and creator-frame
   extents are tracked dependencies; warm queries do not rescan the workspace.
3. `SemanticCallGraph` requests those sites in their owners using the existing
   callee solver. Only resolved callees instantiate applications. Templates
   select source sites; their arguments remain bound to actual owner contexts.

There is no second evaluator or alias graph. Inferred read answers are not
converted into reverse assignments. No member-name coincidence or shared scalar
value connects unrelated bindings. The query must not interpret a selected use
or a positive analysis frame as proof of module-rooted execution. Existing
projection ancestry remains explicit.

This closes neither all possible callable-use discovery nor the full source
origin contract. Writes not yet materialized by their owner, unknown calls,
dynamic member paths and application-specific completeness remain separate
questions. The source editor does not gain permission to mutate every matched
caller's definition. B03/B06 authoring and resource-owned origin consumers remain
gated.

Required evidence: a cold nested factory without caller prequeries; anonymous
local callbacks; alias cycles and later assignment facts; imported and unused
closures; exact template selection and bound arguments; unrelated bodies;
O0/O3 guest results, full language tests, actual Studio routes and paired cost.

## Implementation

`SemanticCallableUseQuery` uses the existing `SemanticQueryResults`, numeric
term identities, creator-frame extent and `values.firstReverse` dependencies.
Traversal storage and call deduplication are reused; a warm read returns the
retained answer. It does not walk syntax, call `resolveCallable`, materialize
writes, or publish effects. Missing incoming assignment rows are real tracked
inputs, not a reason to cache an empty answer permanently.

The exact callee index replaces the restricted caller index; it is not a
parallel per-feature index. The ordinary projection consumer still selects
externally addressable/direct-local candidates. Source-context demand consumes
the complete exact index. `SemanticTermStore.retainedTemplate` removes contextual
roots at the representation owner, preserving access kind and both indexed
operands. It consumes existing paths and retains negative path dependencies;
it does not manufacture a source path or turn a template into a value alias.

Site selection returns the original owner-bearing `SummaryCall`. The callgraph
uses the existing registration path for current and later owner frames. An
experiment making that entire path a one-shot admission missed a later frame
published directly by the instantiation owner. The existing regression test
caught it; the shortcut was removed rather than weakening the test. More precise
frame-admission scheduling would require a separate dependency/lifetime change.
