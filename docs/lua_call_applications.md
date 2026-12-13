# Lua call applications: a call edge is not its interned target frame

Baseline `b2c79f19c`. This is part of B04, not completion of BT reparenting or
ActionEffect property authoring. Those UX endpoints remain open.

## Reference and owner contract (before implementation)

WALA's [ExplicitCallGraph](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/ipa/callgraph/impl/ExplicitCallGraph.java#L97-L118)
interns a method/context node separately from its
[caller-node/callsite target edges](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/core/src/main/java/com/ibm/wala/ipa/callgraph/impl/ExplicitCallGraph.java#L197-L228).
The relevant code was read, including its context interface. The applicable
principle is preserving edges independently of shared nodes; its Java analysis,
node caps and runtime argument validation are not BMSX implementation recipes.

The retained query uses the existing `SemanticQueryResults`, not a new Lens
cache. Salsa's [fetch path](https://github.com/salsa-rs/salsa/blob/e021c01d4939408c89c9325ad2426660117a8b32/src/function/fetch.rs#L28-L45)
was reread: refreshing and consuming a memo must still record a tracked read.
The worklist's site/owner lookup is a map, not a scan through every earlier
owner at that site. Result consumption is a retained lookup independent of the
number of callers; it does not enqueue every caller again on each warm read.

The live BMSX call worklist already keys evaluations by `(site, ownerFrame)`.
Instantiation owns actual-to-formal substitution and shares recursive frames.
But the contextual argument tuple is overwritten in one scratch array, and
the retained public navigation fact only has `(site, function declaration)`.
Neither a navigation fact nor the first inputs used to intern a frame accounts
for all incoming call applications.

The correction stays in the existing query-store:

- `SemanticInstantiationQuery.bindCall` produces the immutable contextual
  callee/argument/result terms together. Module calls consume their existing
  summary directly. Projected and instantiated inputs are bound once per work
  item, not on every dependency reevaluation.
- Static call selection and contextual inputs remain different representations.
  The summary producer retains the call's body owner. Demand indices select that
  same summary call, rather than copying it to append an owner. Otherwise a call
  found through an index fails the composition list's identity-based membership
  test. Contextual inputs are not passed to those static selection queries.
- `SemanticCallGraph` retains that work item's owner context and its applications
  to `(callee summary, callable term, target frame)`. A recursive edge is retained
  even when its target frame already exists and receives merged inputs.
- `callee`, incoming and outgoing remain declaration-navigation queries. A new
  internal semantic `callContexts` query retains the contextual tuples rather
  than taking a Cartesian product of independently resolved arguments.
- These are analysis contexts, **not runtime execution witnesses**. A positive
  instantiated frame can descend from a hypothetical body projection. Retained
  application edges preserve that ancestry; a positive number alone does not
  establish module-rooted execution. The projection/actual effect relation is
  not made disjoint by this change.
- The result belongs to this immutable workspace's query-store, not a global
  cache. Known callable applications do not constitute a closed callee set:
  unknown contributions and source-write occurrence queries are separate work.
- Warm `callContexts` consumers read the call work item's existing dependency
  node. New targets publish a changed query result; changes to callee inputs
  invalidate consumers before a later query happens to solve them.

No Lens consumer is allowed to use frame arrays or a single known target as an
authoring proof. This is a retained query representation, not a second source
evaluator, runtime API, guest allocation or cart-specific wrapper expansion.

## Evidence to collect

Independent fixtures: two wrapper applications with paired ids/definitions;
one source call under separate callers; nested closures and method receivers;
recursive inputs reaching an existing frame; anonymous/reassigned callees;
module and hypothetical contexts; retained identity on repeat queries and fresh
identity after workspace replacement. Existing navigation/dependency tests,
real workspace cold/warm cost and actual Studio Source/Undo routes remain gates.
