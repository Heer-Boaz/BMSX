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

Table iteration is observable. A constructor must preserve its visible
sequence, including collisions, absent fields and later mutations. Native
compilation becoming available must not silently change `next`/`pairs` order.

The selected constructor design keeps a compile-time placement for the full
fixed-key record. A constructor with nil values writes directly to its actual
backing storage in scalar insertion order, using the precomputed key homes.
There is no per-presence-mask layout cache or repeated scratch-table layout
simulation. The fast full-record case remains direct, and GC/history
publication stays with the existing write owners.

## Owners and validation

| Owner | Work |
| --- | --- |
| Native compiler | Positive-credit admission, bounded groups, resident private fallthrough, native/IR/grant tests |
| JS compiler | Matching admission and source bound, local group charges, JS continuation and grant tests |
| Table construction | Immutable key recipe, direct nil-aware initialization, mapping/iteration/mutation/restore checks |
| Test contracts | Align completed work and verify semantic state without asserting whole private heap layout |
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

This checkpoint is not a completed implementation or validation report.
