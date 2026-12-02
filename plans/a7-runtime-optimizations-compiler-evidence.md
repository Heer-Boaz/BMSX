# Compiler evidence for the selected A7 runtime optimizations

## Scope

Evidence collected on 2026-12-02 on `feature/a7-runtime-optimizations-20261202`,
based on `bd514f89e3e525e6f086e8bca2b209006684c260`. The compiler now promotes
private fixed-field Tables across branches and loop backedges. No language
syntax, type annotation, object-identity rule or runtime opcode was added.

Owners are `toolchain/ts/lua/compiler/optimizer/table_scalar_replacement.ts`
and the existing O3 pipeline in `optimizer/index.ts`. The owning regression
file is `tests/machine/compiler_scalar_replacement.test.ts`.

## Proof and representation

The CFG worklist follows a fresh NEWT identity through register copies. A join
retains that identity only when every reachable incoming path agrees. A mixed
alias, capture, return, unknown use or object passed to an uninlined callee
retains its real allocation. Re-executing an allocation site is allowed only
when a previous instance is no longer live through another alias.

Each used fixed field receives ordinary compiler-register storage. NEWT
initializes those fields to nil; SETI/SETFIELD snapshot their RHS into that
storage at the original instruction; GETI/GETFIELD read it. Existing SSA,
liveness and frame allocation handle joins, loop-carried values and physical
slot sharing. No runtime shape cache, field map or escape-analysis object is
allocated. RHS evaluation and possible faults stay in their original order.

LEN is folded only when the CFG proves a dense sequence boundary at that
particular use. Differing or unknown boundaries retain the aggregate. Removed
instructions that occupy a comparison/iterator skip slot retain a one-word
placeholder so the skip cannot silently consume a different instruction.

Known callees already accepted by the existing inliner participate in the
same CFG proof. This includes branches inside a proven local helper; it does
not infer callee identity from a name or require a new annotation.

## Semantic proof boundaries versus current compiler limits

### Observable identity and strong references

Identity exposed through other objects, captures, arbitrary calls, returns or
unknown table operations is a semantic boundary. The pass also accounts for
references stored in fields that are never explicitly loaded. A live private
container can keep such an object alive even if its only later use is `#t`.
Collection, weak-table reads and callbacks can observe that lifetime.

A forward CFG analysis tracks whether a container may already hold a reference
at an observation point. Borrowed register-liveness vectors identify which
container aliases remain live there. Such a container stays materialized;
this adds no runtime bookkeeping. A call before the first reference store
does not prevent promotion. In particular, both an explicit collector call
and an external LEN invoking a collecting `__len` metamethod are covered.
Each weak-root regression was observed failing before the corresponding proof
was added, then passing for O0/O3 on the interpreter and generated JavaScript.

### Call-window placement

The current compiler represents CALL as killing its complete scratch suffix,
and `allocateFrameSlots` keeps its argument/result windows in their existing
ABI positions. Appending a scalar location above that CALL base therefore
does not make the value live across the call. The pass rejects those promotion
candidates. Open argument/result tails likewise prevent adding scalar storage
to the implicit window. It does not insert a new call wrapper or duplicate
argument/result transport to conceal this restriction.

This is a compiler-owner limit, not a Lua requirement. A coherent extension
would let the frame allocator place call windows around live virtual values
and lower their parallel argument/result copies with coalescing. Captured
cells, open tuple cardinality, debug locations and continuation positions
would need the same owner transition. Weak-reference observability remains a
separate semantic proof requirement even with that stronger allocator.

## Allocation evidence

The new tests warm each closure, collect, warm the frame capacity again and
instrument successful heap reservations through the existing
`profileWarmGuestKernel` helper. They run the same source at O0 and O3, with
both the interpreter and generated JavaScript. They check results for counts
0, 1, 2, 19 and 128, zero optimized reservations/bytes and unchanged stack
capacity during the measured window.

The following diagnostics are for 128 iterations on the interpreter:

| Workload | O0 reservations | O0 reserved bytes | O3 reservations / bytes | O0 guest cycles | O3 guest cycles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Conditional fields, nested loop, fresh nil fields | 320 | 15,880 | 0 / 0 | 60,163 | 26,187 |
| One aggregate carried around a runtime loop | 2 | 88 | 0 / 0 | 16,273 | 6,433 |
| Known nonescaping helper with branches | 257 | 11,296 | 0 / 0 | 29,607 | 8,347 |
| Dense array lengths and branch merges | 256 | 9,224 | 0 / 0 | 21,279 | 6,939 |
| Stored RHS followed by source reassignment | 256 | 9,240 | 0 / 0 | 17,695 | 7,707 |

Reservation counts include actual storage/closure/frame reservations, not
just surviving Table records. O0 versus O3 also includes existing O3 passes;
the complete cycle difference is not attributed solely to this new pass.
These are deterministic guest-work measurements, not Cortex-A7 wall-time
results. The assertions target allocation elimination and observable results,
not an exact cycle budget for different execution backends.

## Checks and reproduction

Final compiler owning gate: **62 passed, 0 failed, 0 skipped**. This includes
the native scalar runner's frontend-produced images and the existing optional
native comparisons in the register-lifetime suite. The eight new tests include
the five measured kernels plus aliases/overlapping generations/captures,
RHS effects/faults/exposed weak identity, and retained weak referents across
explicit collection and length metamethods.

```sh
BMSX_CPU32_RUNNER="$PWD/build-a7-host/bmsx_cpu32_tests" \
unshare --user --map-root-user --mount --cgroup --fork sh -c \
  'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
  a7-test npm test -- tests/machine/compiler*.test.ts

npm run compile:toolchain
```

The test command uses the existing enforced 8 GiB gate. The private read-only
cgroup namespace makes that existing limit visible in this sandbox; it neither
raises nor bypasses the limit. The toolchain typecheck also passed.
