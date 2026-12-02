# Construction ownership evidence

## Changed owners

World consumes prefab defaults, authored Scene options and explicit overrides
directly into the final object identity. Placement still uses its existing
compiled pose owner. Initializers and constructors receive that object only,
after common metadata and effective placement are available. Component factories
already had the same owner contract. No merged options table or forwarded
construction context is retained.

The ordered batch preparation array remains necessary: every shell and valid
placement is prepared before any member is admitted, and parent-first linking
finishes before user hooks. Removing it would either publish a partially valid
batch or allocate shells twice. This change removes the intermediate options
graphs, not that required working set.

Pietious reuses one binding table per room. Authored pickups use their existing
Scene member id; procedural drops keep their explicit item id. Starcatch hooks
now consume the already-initialized owner fields like the other carts.

FSM definitions already share their immutable topology, evaluator and handler
data. Runtime leaf states no longer allocate an empty child map, and states
without declared `data` no longer allocate an empty mutable data table. Declaring
`data = {}` still requests a distinct empty mutable table for each instance.
Definition replacement creates/removes optional data and adds child storage at
that structural boundary. It preserves live state identities; reset restores
declared data and releases discarded references. No lazy per-frame storage
creation or extra mutation bookkeeping was introduced.

A newly added branch can receive its first child transition directly while its
parent remains active. The transition owner evaluates the target's entry guard;
with no previous child, there is no exit callback or history item to invent.
An independent review found this pre-existing leaf-to-branch rebind hole. It is
fixed at the transition boundary, without restarting the live parent or adding
per-frame checks. Studio fixtures that write mutable state now declare `data`.

## Allocation comparison

`tests/benchmarks/construction_ownership.ts` compares just these Lua owners with
their committed baseline `ecb204e4b17d0bf96fed19a5d0129b38ee89df30`, using the same
current compiler, CPU, dependencies and successful-reservation probe. It does not
compare whole runtime revisions or claim physical Mini timings.

The O3 kernels use 32 iterations after warming and settling stack capacity:

| Workload | Previous reservations | New reservations | Previous requested bytes | New requested bytes | Previous guest cycles | New guest cycles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Scene member spawn, separate overrides, immediate retirement | 448 | 384 | 43,776 | 40,320 | 326,520 | 324,536 |
| FSM instance with 16 empty leaf states, reset and dispose | 2,656 | 1,600 | 656,320 | 609,856 | 1,824,580 | 1,775,007 |

The Scene kernel removes two physical reservations per spawn. The FSM removes
33 empty tables per instance: 17 data tables plus 16 leaf child maps. Reserved
block bytes were respectively 46,656 -> 42,848 and 670,400 -> 619,808; these
include allocator rounding/placement, so owning assertions compare successful
reservation counts and requested bytes rather than incidental fragmentation.
Guest cycles include current semantic and collector charges. Net heap occupancy
is reported by the probe but is not used as proof of allocation elimination or
post-collection survival.

Reproduce under the existing 8 GiB gate:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c \
  'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
  a7-test npm run test:exec -- node --import tsx \
  tests/benchmarks/construction_ownership.ts \
  --baseline ecb204e4b17d0bf96fed19a5d0129b38ee89df30 --iterations 32
```

## Owning acceptance

The first selection passed 38/38 cases across `world_spawn_inputs`,
`world_construction`, `world_spatial`, `intrinsic_pose`, `fsm_entry_lifecycle` and
`fsm_reset_lifetime`. The follow-up passed 8/8 cases, including two new contracts:
optional FSM data creation/retirement on replacement and Scene overrides with no
additional successful reservations. Across those selections there are 40
distinct cases, with no failures or skips.

These cover effective inputs and caller ownership, lifecycle order, staged
parents and batch admission, reentrant construction, cancellation and teardown,
explicit false/zero inputs, shared nested value identity, state replacement,
history, reset and weak retention. Studio hierarchy traversal already uses the
retained child-id list, so an absent leaf map requires no fallback representation.

The final FSM/Studio selection passed **35/35**, with zero failures and skips:
`fsm_entry_lifecycle`, `fsm_reset_lifetime`, `fsm_hot_resume` and
`behavior_runtime_inspection`. It covers a guarded first child after live
structural replacement, unchanged parent identity/entry count, empty initial
history, subsequent ordinary exit/history, real source edits, retained runtime
inspection and rewind. Its log is
`/workspace/scratch/553f35ebbae5/a7-fsm-studio-integration.log`.

The completed integration passes all 1,834 machine cases with all four native
comparison runners enabled and no skips. Fresh O3 BIOS and production-cart
builds also pass, followed by eight real headless scenarios across Pietious,
Starcatch, Nemesis S and cartlib_test. The scene-order and Starcatch scenarios
exercise final-owner construction; the World fixture verifies that publication
includes completed lifecycle work. Exact commands and artifacts are in
[program and cart evidence](a7-program-definition-evidence.md). These results
do not establish the reported Mini regression's wall-clock improvement.
