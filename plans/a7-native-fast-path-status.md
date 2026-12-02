# A7 native fast path: implementation and verification

## Basis and scope

The feature branch starts at `37fe22e16d45fbcb97f7632d4bb6f7b9ddc5aa1b`.
The target is `docs/plans/a7-native-fast-path.md`, with the user's explicit
refinements: rewind observes published CPU states, UI installation/pause waits
for a display boundary, and equal instruction progress after each tiny grant
is not a required interpreter/JIT contract. Lua values, effects, faults and
consistent published state remain required.

An interrupted executor lost the earlier local commits before publication.
This checkpoint restores the source from retained patches and agent summaries
on the same basis. Validation below refers only to the restored tree, not to
test results from the lost checkout. This is a recovery checkpoint; final
native, ARM and integration acceptance is still in progress.

## Implemented contracts

- The baseline already has one 16-byte hash-node layout in both languages.
  Trained own string hits now use the live slot, current count, key and non-nil
  value checks at every table size. Cold/stale own hits also cost only the
  opcode base. A semantic miss or hash mutation costs one fixed eight-cycle
  charge, independently of collision depth and cache warmth.
- C++, TypeScript and generated code use inline own-hit loads/stores and one
  shared semantic resolver per language. The old size gate, per-node tariff,
  native hash walker and returning native hash mutators are removed.
- Native data stores preserve history dirtiness without code-word watches or
  GC-color checks. Grants are excluded during Mark, MarkAgain and Atomic.
  The scalar collector barrier remains the owner during those phases.
- Native state and budget live in the entry frame; words, tags and RAM remain
  pinned. Proved integer/float chains retain cache registers. Private bounded
  compiler chunks share one grant and publish accumulated cycles, top and PC
  only at real exits. JavaScript integer facts come from definitions/constants.
- Long JavaScript spans split at semantic roots. Publication and source
  invalidation retire overlapping owners, including distant writes and newly
  demanded interior entries.
- Capture/restore rejects active grants. Settled mid-frame checkpoints remain
  valid; UI pause and hot resume use the stricter display-boundary contract.
  Fault inspection uses the published fault state without adding hot-path PC
  stores. The standalone machine traceback remains available.

## Decisions correcting assumptions in the plan

- Guest string/closure/table values retain their actual address domains.
  Literal strings can belong to ROM or a cartridge. Masking every payload
  into main RAM would change semantics. Fresh RAM record addresses are masked
  at admission; a retained field address is not repeatedly masked.
- The heap allocator guarantees eight-byte alignment. A 16-byte node can
  straddle history groups/pages. The native store marks both groups when the
  word and tag straddle, instead of assuming 16-byte alignment or changing
  every allocator consumer.
- A scalar semantic exit shares the interpreter's existing resolver. Duplicating
  a collision/metatable walker in each native region would retain two owners.
- Snapshot/rewind publication is distinct from UI installation admission. A
  blanket vblank-only rule for generic CPU mutations would invalidate legitimate
  device and settled mid-frame operations.
- Small-grant tests may compare different intermediate PCs across backends.
  Tests for exact semantic work or a specific published fault frontier remain
  precise; no additional hot bookkeeping is added solely for tiny-grant parity.

## Fresh validation at this checkpoint

All tests use the repository runner under its actual 8 GiB cgroup limit.
The sandbox needs a read-only cgroup2 mount in a private user/mount/cgroup
namespace; the limit is not increased or bypassed.

- TypeScript bulk costs, decoded operands and snapshot replay: 70/70 pass.
- JavaScript context, tables, linking and source graph: 54/54 pass.
- Long proved integer chain and source-owner regression: 2/2 pass.
- ActionEffect tracing: 4/4 pass. For 10,000 operations, trigger/activity
  cycles are 8,070,024 / 3,420,024 without tracing, 8,330,024 / 3,940,024
  unselected, and 10,110,024 / 7,460,024 recorded. Existing recorder-overhead
  ceilings remain enforced.
- Host C++ compilation has passed all core/JIT objects; tests and final link
  are still in progress. ARM measurement and full integration are pending.

The final update will replace this checkpoint status with completed evidence
and identify any remaining hardware-only measurement limits explicitly.
