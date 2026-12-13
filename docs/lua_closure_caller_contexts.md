# Closure creators and demanded caller contexts

Baseline `7d0b5a30b`, 2026-09-12. This caller-demand correction does not close B04.

## Contract before implementation

WALA's [scope-mapping instance keys](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/cast/src/main/java/com/ibm/wala/cast/ipa/callgraph/ScopeMappingInstanceKeys.java#L60-L117)
retain a function value's creator separately from its caller. Its
[lexical read constraints](https://github.com/wala/WALA/blob/f58f4d0893a9a022c4aa4f980b751e3159c42c13/cast/src/main/java/com/ibm/wala/cast/ipa/callgraph/AstSSAPropagationCallGraphBuilder.java#L385-L411)
consume the defining environment, not a similarly named current caller.
BMSX already has corresponding lexical frame ownership; it lacks part of
the *demand* needed to discover those existing contexts from a cold source read.

The independent returned-closure test previously established `left()` and
`right()` explicitly before asking about a call inside their common closure
body. Without those prerequisite queries it returns zero invoked heads rather
than two. The source ancestry consumer must not preseed a preferred query order.

Three owners remain distinct:

1. Instantiation projects captured bindings and materializes body effects.
2. The call graph discovers callers and schedules particular source sites in
   both already known and subsequently discovered owner frames.
3. The source ancestry query consumes those retained contexts and applications;
   it does not select callees or infer runtime execution from a positive frame.

Requesting a nested body must also request its lexical creator. Projecting
the creator's bindings does not perform that caller query. Module boundaries
expose a second distinction: reverse caller selection should consume the
existing call graph's known incoming sites, not reopen broad module aliases
just to discover a proven static callsite.

An initial experiment walked incoming callers for every body projection. It
passed the focused closure probes but increased the real symbol query from
319 to 612 frames and 955 to 3145 call evaluations. It is rejected: a member
value query and a query enumerating caller contexts do not ask the same question.

The implemented boundary is a tracked, demand-only caller-context query in the
call graph, invoked by `callContexts`. It follows lexical creators and known
incoming sites using the shared dependency/evaluation owner. Incoming fact
rows invalidate that demand, including empty rows and later discovered edges.
Its recursion uses retained query state, not a traversal cap. Site admission
is shared with ordinary callee queries so new owner frames receive the same
site request; a projected work item is not a substitute for that lifetime.

This is not permission to equate a may-call set with all possible execution.
**Remaining boundary:** a factory and its returned closure both used through
body-local aliases inside another function still require callable-use discovery.
The cold `localFactory` probe in `/tmp/bmsx-closure-discovery/cases.ts` records
that gap. It must not be hidden by pre-querying its uses, an all-body scan,
a test that enshrines the missing answer, or a module/cart-specific path.
The generic consumer must retain that uncertainty until the corresponding
use/dependency owner is implemented. B03/B06 authoring stays gated.

The subsequent [callable-use slice](lua_callable_use_demand.md) addresses these
body-local binding uses through retained assignments and exact callee sites.
It does not turn the original caller-query slice into a complete use/source proof.

Required evidence includes cold/warm queries, two captured environments,
nested/stored/forwarded/imported closures, uninvoked closures, cycles and late
incoming edges; the complete language suite and actual Studio flows; and
paired demand/performance measurements that include unrelated bodies.
