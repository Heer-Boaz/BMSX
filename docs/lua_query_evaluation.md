# Lua query consumption and demand-index maintenance

2026-09-11. Baseline `22aadb129`. This follows the shared dependency/index
foundation in [Lua query dependencies](lua_query_dependencies.md). It changes
the language query owner, not Studio feature caches, immutable binder facts,
cartlib or the machine. The stronger correlated source query in
[B04](lua_written_source_queries.md) remains open.

## Production references and ownership

- Salsa's [query fetch](https://github.com/salsa-rs/salsa/blob/e021c01d4939408c89c9325ad2426660117a8b32/src/function/fetch.rs#L28-L45)
  refreshes the memo before reporting the tracked read. This is the relevant
  consumption boundary: an absent/stale answer is not the result its caller
  consumes. BMSX retains its own monotone cycle approximations; this is not an
  implementation of Salsa's entire revision or cycle algorithm.
- WALA's [fixed-point worklist](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/util/src/main/java/com/ibm/wala/fixedpoint/impl/AbstractFixedPointSolver.java#L235-L247)
  schedules users of changed inputs. Its [definition/use index](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/ssa/DefUse.java#L42-L76)
  illustrates indexing the immutable relation once instead of repeatedly
  scanning every body. BMSX applies those principles to prototype join rows
  and static candidate relevance, not WALA's SSA or heap representation.
- TypeScript's [checker links](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/compiler/checker.ts#L2916-L2926)
  and [structured members](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/compiler/checker.ts#L14952-L14980)
  keep derived answers with their semantic owner. Its [document registry](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/services/documentRegistry.ts#L315-L340)
  shares source records by version. Source-record sharing is not permission
  to reuse a solved checker answer in a different program.

### Consumed query results, not cache misses

`SemanticQueryEvaluation` distinguishes three cases:

1. A current result records the caller's dependency immediately.
2. An in-progress query records the dependency before returning its retained
   approximation. Self and mutual cycles remain real dependencies.
3. A stale query is evaluated and publishes its complete approximation before
   the caller records consumption. If its inputs changed during evaluation,
   its result remains unsettled and so does the consuming parent.

An evaluation still records its starting input revision. Publishing a changed
answer wakes consumers, not the producing query itself unless a real cycle
leads back. A previous query edge must not invalidate an evaluating parent
before that parent has consumed the refreshed child in this evaluation.

The shared dependency owner therefore keeps an evaluation capture on query
reads. Fact-row dependencies retain ordinary deduplicated edges; they do not
need a timestamp for every read. Each edge is stored once: fact edges in a set,
query edges with their last consumption capture. Repeated reads have a fast
last-reader path. Invalidation schedules work and never evaluates synchronously.

The graph still conservatively retains old fact dependencies and query edges
for the snapshot lifetime. This does not claim minimal dependency replacement,
cross-edit invalidation or Salsa-style red/green verification. No timeout,
recursion cap or missing-state rescue path participates in convergence.

### Complete member answers and indexed refinement

`SemanticMemberQuery` owns one complete read for `(base term, member name)`.
It retains value and declaration columns and publishes their changes together.
These columns are not zipped: a possible value need not have a declaration.
An empty answer is a result with dependencies, not an uninitialized cache.
Interning a query key does not create a member storage path.

`LuaSemanticQueryStore.allMembers` is itself a tracked aggregate over member
queries. A later field demand can discover inputs that change an earlier field
answer; the aggregate must finish that work before retaining its own answer.
An untracked concatenation followed by an array copy cannot establish this
contract.

Prototype owner/source indices now use `SemanticQueryWorklist`, shared with
call processing. Each newly retained source row is indexed once. Later input
changes queue the affected row, not another scan/refinement of the entire
prototype relation. Source joins subscribe to an owner's targets even when its
current location answer is empty. Derived joins only accumulate existing
term/fact identities; they remain distinct from assignments and execution facts.

### Static demand selection

`SemanticDemandIndex` retains positive and negative static callee selections
by callee term. Repeated callsites do not repeat the same alias traversal.
Receiver aliases are traversed independently of member-path existence; only
producer-retained member paths are consumed. The selector never manufactures
`alias.member` storage to cross an unwritten intermediate alias.

`SemanticEffectIndex` indexes writers and reverse candidate edges once from
completed summaries. A demanded effect name walks that index to a fixed point,
including cycles and unnamed bodies. Only requested bodies then compute and
retain their dependency-call slice; demanding one body does not slice every
body in the workspace. Named candidates remain selection-only. Only the
existing proven-callee/instantiation route publishes execution effects.

The identity owner also consumes an already-interned raw root when obtaining
its canonical root. Repeating the string-key lookup and constructing unused
encoded source keys served no consumer and has been removed. No source-object
identity cache or second encoding layer replaces it.

## Source edits and the remaining boundary

The project already shares unchanged immutable `FileSemanticData` between
snapshots. The added edit/remove/reintroduce fixture proves that an unchanged
consumer uses the new provider while older snapshots retain their exact old
declarations and source ranges.

Solved term IDs, union roots, contexts and monotone relations still belong to
one snapshot. Reusing them after an edit requires versioned semantic inputs and
retraction of outputs whose producers disappeared. Salsa's [memo revisions](https://github.com/salsa-rs/salsa/blob/e021c01d4939408c89c9325ad2426660117a8b32/src/function/memo.rs#L166-L233)
and stale-output handling illustrate why an extra map keyed by source object
or workspace revision is not that architecture. This slice does **not** add
cross-edit reuse of solved inter-file facts or strengthen the broad may-query
into an exclusive/correlated source proof.

## Callback parameters returned by another call

The dependency index follows a result's producing call when deciding whether
a callback depends on a function parameter. For example, `local callback =
select_action(action); callback(target)` retains the dependency on `action`
through `select_action`'s arguments and callee. The previous traversal stopped
at that result, so the selected callback's writes could disappear from member
navigation and completion.

This uses the existing result-call index and parameter-dependency worklist.
It selects candidate work only: ordinary callee resolution and instantiation
still own the callback's actual argument bindings and effects. It adds no
runtime work or global same-name callback rule. The public frontend regression
also checks that an unrelated writer does not contribute members. Broader
prototype-registration and shared-key completion remain separate problems;
this correction does not establish complete factory inference.
