# Bounded grants and private heap storage

The subsequent [runtime ownership review](a7-runtime-ownership.md) replaces the
test catch-up mechanism described below and moves immutable constructor data
and native execution state to their proper owners. Its current checkpoint
status and validation are separate from this earlier delivery.

## Basis and scope

Implemented from `e2c18306fc3c967bf064f5c9c271d04973d773eb` on
`feature/a7-grant-heap-contracts-20261202`. A fresh fetch confirmed master
at `fc77f7bb9`; that fix and the GC/construction follow-up are already
ancestors of the selected basis. The user owns the merge to master.

Implementation and the integration checks below are complete. Physical Mini
performance remains unmeasured for this follow-up.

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

## Implemented changes

### Generated execution

Both generated backends use positive-credit bounded groups. Every native group
has an ordinary guarded resume entry. The separate private/public-entry flags,
prefix-sized admission charges and `planLinearGrants` are removed. A continuing
local edge transfers the existing register-cache state; it does not publish and
reload all registers at each source cut. A cold entry reads the actual published
values and checks its own requirements. It cannot inherit a predecessor's PC or
proof merely because that predecessor appears earlier in the compiled region.

The bound counts original instructions, including fused constructors and
compare/jump pairs. A narrow or WIDE fused jump cannot execute a 65th instruction
after exhausted credit. Invalidation still retires the whole source owner.
There is no dynamic instruction counter or new runtime admission ledger.

### Table construction and semantic comparison

The native record constructor uses the one immutable recipe described above,
including arbitrary nil combinations. Later generic inserts, deletes and growth
remain valid. Absent fields do not retain values through GC. Own snapshot/restore
and history retain their exact checks.

The shared C++ fixture oracle compares published reachable state and public RAM.
It compares table mappings and cardinality without asserting physical node order.
Its scope is fixtures with the same object identities, not general graph
isomorphism. Installed constant pools and ordinary/system name-to-slot maps are
also compared, including images without an active frame. A negative fixture
proves that corrupting these banks is detected while their saved base addresses
remain unchanged; private allocation and capacity differences remain allowed.
Direct generated/scalar comparisons align completed source work by
offering the scalar CPU one cycle at a time after the original offer; they do not
fund additional GC upfront. Scheduled runs keep their actual scheduler offers.

Validation also found an existing tariff discrepancy: generated array paths
accepted exact integral Float keys, while scalar resolution sometimes charged
an extra field miss. The scalar and shared table helpers now use the existing
integer-conversion rule for the same key. Tests retain Integer/Float, nil/false,
fractional/out-of-range and metatable distinctions. No new conversion path or
size-dependent accounting is introduced.

### Cartlib, carts and Studio

FSM initial selection comes only from `def.initial`. Neither hash order nor
`_`/`#` name prefixes select it. A compound may be active without a main child;
its local work, events and explicit concurrent regions still operate. Explicit
descendant paths enter their selected child directly, without first executing
a default sibling's callbacks, timeline, tags or history. Existing path plans
carry the selection only at entry. Already active ancestors are not re-entered.
A rejected descendant guard leaves its entered parent active and does not enter
the rejected child; no transaction or rollback contract is added.

Studio no longer publishes a fictitious `implicit-initial` relation when
`initial` is absent. Actual default consumers in fixtures and profiles name
their initial state. The cart source audit found one real compound without an
initial, Pietious `world_transition`; its explicit child paths intentionally
need no default.

Pietious rock drops traverse the existing authored `room.rocks` sequence and
look up saved drop data in the session map. This avoids turning hash order into
actor-admission order without adding a second order list. The audit found no
demonstrated need to sort IRQ, overlap, effect or timeline maps. No general
sorting or order-maintenance layer was added.

## Verification

All results below belong to this follow-up and use the unchanged 8 GiB test
gate. Older ARM instruction counts and Mini measurements in other reports are
historical evidence, not measurements of this branch.

| Check | Result |
| --- | --- |
| JS CPU, generated execution, tables, history, timing, save state and interpreter integration | 812 selected cases: 798 passed and 14 existing native-runner conditions skipped in the broad invocation. All 14 then passed with the freshly built C++ CPU32 runner, zero skips. Thus all 812 cases were exercised across these invocations. |
| C++ native host integration | All 49 selected executable targets built; 64/64 CTest checks passed on the final source and imagebank oracle. |
| Release with native compiler worker and diagnostic CPU slices enabled | Final rebuild and 4/4 owning targets passed with the same imagebank oracle: worker publication, backend diagnostic accounting, native blocks and native precompilation. |
| Shared table iteration conformance | 10 guest cases passed in both runtimes, including continuation after an actual save-state restore. |
| FSM lifecycle and reset | 9/9 passed on the final leaf-entry implementation. |
| Studio state-machine source and initial-state semantics | 18/18 passed. |
| FSM Hot Resume and recorder | All 14 cases passed across the original run and the two final recorder reruns; existing cycle and overhead ceilings were unchanged. |
| Studio behavior bookmarks and state graph | 20/20 passed. |
| Rebuilt BIOS, Pietious cart, Studio cart and Node headless tooling | All four built successfully. |
| Pietious session rebind and room admission with matching rebuilt BIOS/cart | 5/5 passed: authored rock order, progress preservation, admission before reveal, incomplete-room retirement and immediate vertical-edge entry. |
| TypeScript project checks | Machine and Studio passed. |
| Source hygiene | `git diff --check` passed. Removed admission fields and private-entry flags have no remaining generated-execution consumers. |

The bounded-group cases cover zero, tiny and exhausted credit, complete debt,
the 64-instruction limit, resident continuation over two groups, edited cold
entry values and source invalidation. The native integration selection also
covers nominal and variable tariffs, faults, IRQs, MMIO/ROM, GC barriers,
coroutines, compiler publication, history, save/replay and scheduler ownership.
Assertions about exact effect or fault frontiers are retained at their actual
semantic checkpoints; assertions about arbitrary tiny-grant prefixes are gone.

### Reproduce the test environment

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c '
  mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup &&
  exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"
' a7-test npm test -- tests/machine/cpu_compiled_blocks.test.ts
```

Use the same namespace prefix for `npm run test:exec -- cmake --build ...`
and `npm run test:exec -- ctest ...`. Both Release configurations enable tests
and native execution, with libretro, GLES2 and zlib disabled. The additional
configuration sets `BMSX_NATIVE_COMPILER_WORKER=ON` and
`BMSX_DIAGNOSTIC_CPU_SLICES=ON`. Builds use at most two workers.

The C++ integration filter is:

```text
^bmsx_(cpu|native|table_string_key|table_inspection|heap_reference|heap_floor|ram_history|frame_scheduler|geometry_store_deadline|runtime_save_state_codec)
```

The conditional JS checks use the built `bmsx_cpu32_tests` executable through
`BMSX_CPU32_RUNNER`. The existing table-iteration runner and ROM build scripts
use `node --import tsx` because this sandbox denies the standalone `tsx` CLI's
IPC socket. The scripts and memory gate are otherwise unchanged.

## Publication and performance boundary

The scope and implementation were published incrementally on the feature
branch. The user retains the merge to master. Publication uses an expected-head,
non-force update, followed by a fresh fetch and full-tree comparison.

No current ARM cross-toolchain, QEMU setup or physical Mini was available in
this executor. This follow-up establishes behavior, accounting and generated
execution ownership on the host builds. It does not establish a new Mini
wall-clock speedup, nor prove that the earlier remaining construction deficit
has disappeared. Physical measurements must use matching core, BIOS and cart,
and include construction in the timing window (`--timing-warmup 1`).
