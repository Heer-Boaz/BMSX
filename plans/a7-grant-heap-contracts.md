# Bounded grants and private heap storage

## Basis and scope

Work starts from `e2c18306fc3c967bf064f5c9c271d04973d773eb` on
`feature/a7-grant-heap-contracts-20261202`. A fresh fetch confirmed master
at `fc77f7bb9`; that fix and the GC/construction follow-up are already
ancestors of the selected basis. The user owns the merge to master.

The user selected priorities 1 and 3 of the contract audit. Priority 2,
host-dependent guest slowdown through adaptive scheduling or discarding
queued host time, is rejected: a slower physical host must not select
different guest execution budgets. No scheduler or device-clock policy is
changed by this work.

## Execution contract

- Positive cycle credit admits a compiler-known group of at most 64 source
  instructions. Existing semantic exits can end a group earlier. Grouping
  uses source/control-flow facts, never measured host speed.
- The whole admitted group's existing guest charge is paid. Negative credit
  is retained, and another group cannot start until it has positive credit.
  Existing charges and boundaries for variable-sized operations remain.
- Private fallthroughs keep resident values on the continuing branch. Only
  an actual exit publishes registers and the completed PC/top frontier.
- Genuine faults, memory/device effects, interrupt handoff, execution
  observers, snapshot admission and helper publication retain their owners.
- Exact equality after every identical tiny grant is removed as a parity
  requirement. Tests compare completed work, explicit effects and valid
  resumable state, and exercise positive, zero and exhausted grants.
- This retains the already accepted backend differences in bounded yield
  granularity. It does not claim cycle-exact interrupt timing across tiers,
  and does not introduce throughput-adaptive console behavior.

## Heap contract and constructor design

The current allocator already sets the public RAM bus end at the heap floor.
Heap records live in RAM but ordinary guest bus accesses cannot inspect that
private storage. No new payload API, memory wrapper or runtime format is needed.

Cross-backend equality covers published language values and identities,
reachable state, public memory and device effects. It does not require
matching allocator cursors, hash backing bytes, unused capacity or inactive
frames. A restore still recovers its own captured RAM and runtime state
exactly; that is a different check from comparing two execution backends.

The user explicitly rejected preserving physical iteration order. Ordinary
`next`/`pairs` have the Lua contract: no specified order, including for numeric
keys. Order-sensitive cart/BIOS/cartlib behavior owns an explicit sequence.
Snapshots still restore their captured table state and iterator continuation.
See the [Lua reference](https://www.lua.org/manual/5.4/manual.html#pdf-next).

One immutable fixed-key recipe reserves the hash homes and prepares collision
chains. Construction traverses each chain once, skips nil fields, places its
first present field at the home and links the remaining present fields.
Absent fields occupy no live nodes. This removes scalar-layout imitation,
the full/nil route split, per-presence-mask caches and scratch-table simulation.
GC/history publication stays with the existing write owners.

## Owners and validation

| Owner | Work |
| --- | --- |
| Native compiler | Positive-credit admission, bounded groups, resident private fallthrough, native/IR/grant tests |
| JS compiler | Matching admission and source bound, local group charges, JS continuation and grant tests |
| Table construction | One immutable key recipe, nil-aware initialization, mapping/mutation/restore checks |
| Test contracts | Align completed work and verify semantic state without asserting whole private heap layout |
| Cartlib and Studio | Explicit FSM initial selection and direct descendant entry; matching source graph semantics |
| Integration | Preserve scheduler behavior, fault/IRQ/MMIO order, published state, replay and GC retention |

Tests run through the existing npm routes under the actual 8 GiB kernel
limit. In this sandbox the existing cgroup is mounted read-only in a private
user/mount/cgroup namespace. The verified `memory.max` is `8589934592`;
the limit and repository test gate are unchanged. Build workers are limited
to two, with one owner for each build directory.

## Progress

- Contract checkpoint: scope, fixed group bound, private heap boundary and
  observable iteration requirement recorded. Implementation is in progress.
- The host build is configured with native execution and the owning C++
  tests. No Mini wall-clock performance result is claimed.
- Implementation checkpoint: both generated backends use positive-credit
  bounded groups; native groups have ordinary guarded resume entries. The
  separate private/public-entry flags and prefix-sized admission are gone.
- The C++ test oracle now compares reachable published state and public RAM,
  allowing private backing differences. Table comparison uses mappings.
- Initial JS owning validation exposed an existing tariff difference:
  an exact integral Float key used the native array path but the scalar
  resolver charged a field miss. Both scalar owners now use the existing
  integer conversion for that same array key. The focused table/constructor
  JS selection passes 25 tests under the 8 GiB gate.
- The one-recipe constructor is implemented. Its C++ storage and native-image
  owning targets pass, covering all nil masks, later growth, own restore, GC
  retention and exact Float array-key tariffs. The same array-hit rule also
  applies in the shared read/write helpers; no separate JIT conversion path
  or runtime ledger is added.
- Native IR/block/link/compare, nominal tariffs and source-rewrite owning tests
  pass, including the 64-instruction boundary followed by a fused narrow/WIDE
  jump. CALL fixture updates and wider integration validation are in progress.
- The first wider JS selection ran 812 tests: 781 passed, 17 failed and 14
  were skipped by their existing conditions. The remaining failures are being
  investigated at their owning boundaries; this is not a green-suite claim.
- FSM initial selection now comes only from `def.initial`; neither hash order
  nor `_`/`#` name prefixes select it. A compound can be active without a main
  child, including with active concurrent regions. Explicit descendant paths
  enter their selected child directly, without running a default sibling's
  callbacks/timeline/history first. Existing path plans carry the selection;
  there is no new per-frame order or path ledger.
- Studio no longer invents an unresolved implicit-initial relation when the
  author omitted `initial`. Actual default consumers in fixtures/profiles are
  explicit. Pietious `world_transition` intentionally remains without a
  default, because its transitions already name their desired child.
- Pietious rock drops use the existing authored `room.rocks` sequence and look
  up saved drop data in the session map. The audit found no demonstrated need
  to sort IRQ/overlap/effect/timeline maps; those remain unordered.
- Fresh debug BIOS, Pietious, Studio and headless-tooling builds succeeded.
  The two session-rebind unit cases and three black-wait room-admission game
  cases passed using those matching new ROMs. The focused FSM lifecycle/reset,
  bookmark and state-graph selection passed 29 tests; recorder workloads kept
  their existing cycle/overhead limits. No Mini timing result is inferred.

This checkpoint is not a completed implementation or validation report.
