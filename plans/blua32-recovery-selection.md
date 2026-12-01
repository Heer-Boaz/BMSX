# Host-runtime recovery: repository-wide selection

Date: 1 December 2026. Status: **chosen recovery plan; the migration away from the
Lua-aware CPU/host runtime is cancelled by explicit user decision**. No production
recovery has been implemented yet. A1/A2/L1 and the remaining migration phases
have no active or paused execution status.

This document refines the scope of the [host-baseline audit](blua32-host-baseline-audit.md).
Reviewing the whole repository means filtering all changes by their cause and
applicability. It does not mean porting every newer file, test or feature removal.

## 1. Adopted recovery boundary

Use **`c6ce4c19cade0466a6879e2d218d0e53e15b7e83` as the coherent code baseline**
for the recovery, including its matching compiler, runtime, IDE, host scheduling,
test infrastructure and ordinary product consumers. Its heap state is in guest
RAM; its Table, allocator and GC algorithms execute in TS/C++.

Apply the independent correctness and optimization selections from the earlier
audit, and the small applicable product/tooling selections below. Restore the
baseline's cooperating owners together. Do not retain later software-window IDE
adapters, guest-only test transport, or removal of host GC cadence merely because
those changes live outside a directory called `cpu`.

Current master remains the source of the change inventory and historical evidence.
It is not the default implementation to preserve around an older CPU. Conversely,
a path being inside the core does not make it migration-only: the earlier audit's
constant-flow, dominator, native-frame and compiler-resource improvements still
need their semantic applicability checked and carried with matching regressions.

The recovery scope **excludes rebuilding R1/R2 managed records, homogeneous
arrays, Buffer and their new unsigned type support**. They are substantial new
features on the BIOS model, not corrections required to recover C. Their source,
contracts and evidence remain in existing history. Recover the baseline's matching
`runtime_bench` consumers; do not retain consumers of unsupported new types or add
temporary emulation wrappers. A later request to rebuild those features requires
one complete compiler/runtime/GC/image/debugger integration, with compiler-owned
representation transitions rather than mandatory source `box`/`unbox` rituals.

This is the adopted recovery contract. The user clarified that recovery is meant
to cancel the migration plan itself, not provide a temporary alternative before
resuming it. D1's strict language-independent RISC boundary and the A1/A2/L1 and
later migration sequence are withdrawn. C's Lua-aware CPU services are part of
the chosen architecture. The generic requirements on supported targets, data
ownership, bounded costs and idiomatic source remain hard requirements in
`AGENTS.md`; they do not carry the cancelled migration's type-system or ISA
prerequisites with them.

This decision does not establish that C is the fastest historical revision and
does not claim the recovery is already implemented. Current production code
remains R2 until the complete selected recovery is validated and integrated.
The next implementation is this recovery, not A1, A2, L1 or a resumed migration.

## 2. Scope and supplied inventory

| Reference | Revision |
| --- | --- |
| Coherent host-runtime baseline C | [`c6ce4c19cade0466a6879e2d218d0e53e15b7e83`](https://github.com/Heer-Boaz/BMSX/commit/c6ce4c19cade0466a6879e2d218d0e53e15b7e83) |
| Production/design endpoint inspected by the first audit | [`c196feb0c1c72dd2510992a48fd7cd38585eea60`](https://github.com/Heer-Boaz/BMSX/commit/c196feb0c1c72dd2510992a48fd7cd38585eea60) |
| Master and user-inventory endpoint verified for this review | [`28f6f2e5341e1ff0ad871eac4da40bd0949fa5e4`](https://github.com/Heer-Boaz/BMSX/commit/28f6f2e5341e1ff0ad871eac4da40bd0949fa5e4); adds only the first audit |

The uploaded `inventory.txt` has SHA-256
`de40e1763aadaba96191bb3ad321a9e81db485973fe2e05b34e7141aee156bae`.
Its 37 outside-core, 188 mixed and 94 tests/docs entries were resolved against
local Git and all belong to C..28f6, with no duplicate listed commits. The file
lists those 319 entries; the remaining 299 are the reported core-only group.
Git independently confirms **618 non-merge commits**, or 619 including one merge,
in C..28f6. The earlier audit's 618 total commits ended at c196, one commit earlier.

| User's path group | Count | How to use it |
| --- | ---: | --- |
| Core only | 299 | Inspect for transferable corrections/optimizations as well as migration work. |
| Mixed | 188 | Separate the actual feature/fix from changes required by the new runtime. |
| Tests/docs | 94 | Classify by protected behavior, not date or folder; this bucket also includes the VS Code task change. |
| Outside core | 37 | Check causality; most listed IDE/Studio/host changes follow the migration. |

The endpoint diff was also obtained locally, without GitHub's 300-file compare
limit: **1,903 change records with rename detection**, or **2,019 changed path
names with renames represented as a deletion and an addition**. These counts
describe inventory coverage, not independently valuable changes and not a
line-by-line certification of every patch. No additional full path dump or
per-commit benchmark dossier is required.

## 3. Graphics and audio: already present versus genuinely newer

The complete source trees below are identical at C and c196. They also remain
unchanged at 28f6, which is documentation-only. Equality was checked using Git
tree objects, not inferred from commit subjects.

| Directory | Shared tree SHA |
| --- | --- |
| `machine/ts/render` | `0929bce86e1a696b9592008fb01615e80455a359` |
| `machine/cpp/render` | `768f3257f29723602be310b49f2f577312c7725f` |
| `machine/ts/machine/devices/gx` | `bc6b44174e990b8e6b6fb55e8b39fb5cc4594e21` |
| `machine/cpp/machine/devices/gx` | `2f586ab202f8830ef819a48f3928ebebb9fc1153` |
| `machine/ts/machine/devices/audio` | `c6c014cc36718b5bcc4a83e1bc6ef55940e7f0de` |
| `machine/cpp/machine/devices/audio` | `e55a384e520c4e1ebebe1937ebfd49a086c5d7b3` |
| `machine/ts/audio` | `0208955d6a183323a423b3be4a32311ba0ecd536` |
| `machine/cpp/audio` | `2db8a96b0994fcf8bce01f24ecc5d19f138500a3` |
| `machine/ts/spec/gx` | `97f69e62c210a712cee294cdefe12e4a61a677ce` |
| `machine/cpp/spec/gx` | `fe8b8f0c164052d50dc6213ddf2c6899aa7dcee7` |
| `machine/ts/spec/audio` | `7f7d8188c41f94339df42ceba1ea19eb03638a61` |
| `machine/cpp/spec/audio` | `c7a3b3262d1c2b01d477cfa6b3459195c5a5335b` |

There were real renderer defects. Concrete repairs already present in C include:

- [`ec377f00cc9e`](https://github.com/Heer-Boaz/BMSX/commit/ec377f00cc9e5ff2b7cb1107981298f9adb2a222): WebGPU dependency chunks used a three-vertex assumption for six-vertex textured rectangles. The consumer now uses the producer's primitive vertex count.
- [`82837a9d208f`](https://github.com/Heer-Boaz/BMSX/commit/82837a9d208ffca5424e2b446e1d1a796de31946): PCRTC CSR FLUSH/RESET skipped elapsed GPU-work synchronization and could discard already-started work. The corrected owner catches up before applying the stream action.
- [`26e546f183f8`](https://github.com/Heer-Boaz/BMSX/commit/26e546f183f83f3e0bdcaf3560b9613ca9b42687): texture/CLUT feedback and aliased rendering preserve stable source contents within a primitive across the software and GPU backends.

The B..C interval also already includes contiguous software GX fill spans
([`da522443df9a`](https://github.com/Heer-Boaz/BMSX/commit/da522443df9a261c21b7d0c063e7e99c003a4b91))
and BADP header-index saturation/precomputed nibble transitions
([`eea752aa26d4`](https://github.com/Heer-Boaz/BMSX/commit/eea752aa26d4570e9a6fa9c4ee7b654193c3745a)).
The latter changes decoded audio, not a separate PCM-decoder repair.

The later browser addition is specifically **Canvas2D presentation of the existing
software renderer**, not the original software GX implementation. Retain the
factory/backend pair from
[`307663575aa7`](https://github.com/Heer-Boaz/BMSX/commit/307663575aa7fdbeb8843b2a2050933fff186e17),
plus the browser pixel regression added inside the mixed
[`fbaaa204ed60`](https://github.com/Heer-Boaz/BMSX/commit/fbaaa204ed60e8c1cbe52df81198d61c6a27884b)
commit. That test disables WebGPU/WebGL2 and checks the actual Canvas2D pixels;
extract the relevant test hunk, not the entire mixed commit.

The user reports a further uncommitted backend fix in their other working tree.
Its diff was not supplied in the inventory and is not present in the inspected
Git revision. Preserve and inspect that exact patch before integrating this
bundle; do not claim it has already been recovered or reconstruct it from a label.
The other reported uncommitted constant-pool/test/IDE changes are described by the
user as BIOS-model work and are excluded from this recovery selection.

Identical renderer sources do not prove integration under a changed scheduler.
Keep the baseline's matching device/host timing and verify presentation, restore
and actual pixels after integration. There is no source basis for re-porting an
unknown collection of post-C rasterizer fixes.

## 4. Selected changes outside the recovered core

| Change | Recovery disposition | Complete owning boundary |
| --- | --- | --- |
| Browser software presentation, `307663575` | Include. | Factory, Canvas backend, actual-pixel regression and the user's separate backend patch when available. Existing headless/software GX owners are already in C. |
| VS Code launch/tasks, [`7156d2de0`](https://github.com/Heer-Boaz/BMSX/commit/7156d2de0e753b5839041ba41272391cb40dd119) | Include the useful workflows. | `.vscode/launch.json`, `tasks.json`, `extensions.json` together; reconcile command names with the recovered build. This is not a BIOS-ABI test change. |
| Compact symbols, [`3eaac380d`](https://github.com/Heer-Boaz/BMSX/commit/3eaac380d1758158a680270b8ce1dfd5afcca0d9) | Adapt the compact encoding to the recovered metadata. Already selected by the first audit. | Producer, TS/C++ readers, source/inline maps, symbol tests and real production debug-ROM capacity/source-lookup coverage. No second decoder or compatibility/version mechanism; rebuild generated images. |
| Cycle-cost analysis, [`44c9ca59d`](https://github.com/Heer-Boaz/BMSX/commit/44c9ca59df13e99a37609c08476d15dc481fe935) | Include the decoder reuse and WIDE/text-word reporting for the recovered ISA. | Analyzer plus the matching opcode decoder/cost table. Preserve meaningful Table/call categories. Static cost totals are not execution measurements. |
| Hardware construction documentation move, [`1d411e75b`](https://github.com/Heer-Boaz/BMSX/commit/1d411e75bbbc4cee6ccd2327ee42552d306a1036) | Preserve the relocation and its assets/tool paths. | Hardware documentation, CAD/build/release references. This is not approval to rewrite the manuals or declare them authoritative. |
| Inspector heap-replacement lifetimes, [`1e4283127`](https://github.com/Heer-Boaz/BMSX/commit/1e4283127f92dc16a1ca6f427f4e6f423adfc1b3) | Adapt the independent identity correction. Already selected by the first audit. | Baseline heap lifecycle and inspector tokens; ordinary pauses must not retire live identities. |
| Generated case-name quoting, [`65d58b644`](https://github.com/Heer-Boaz/BMSX/commit/65d58b64482878155b6ade28c90d02e70c19d83a) | Exclude with the newer runners; no demonstrated baseline defect. | The patch only changes `unit_test_entry.ts` and `integration_test_driver.ts`, which are new owners. Baseline `GuestFixture.bind` passes case names directly through `stringPool.intern`, without regenerating Lua string literals. |
| World-owned mutation ticket, `d6db40f19` / `057403bf7` | Exclude the change/revert pair. | No net feature to recover. |

The VS Code bundle refers to `.vscode/carts.txt`, which is not tracked and is
ignored by the current `*.txt` rule. No generator for that exact file was found
in the tracked sources. This does not establish that it is absent from the
user's checkout; the recovered launch workflow must account for its input rather
than claiming fresh-checkout reproducibility from the JSON files alone.

Compact symbol encoding reduces stored debug data and serialization allocation.
Its decoder still reconstructs dense per-PC maps. Do not claim that it eliminates
all runtime symbol memory. The production-ROM regression must use actual recovered
modules, not require the newer guest allocator/table modules just to reuse its
fixture names.

### Mixed commits need the same filter

[`864ebd6a4`](https://github.com/Heer-Boaz/BMSX/commit/864ebd6a41f1cc562425cbd80cf2b51f8925d74b)
is mostly a new System reset/IRQ/managed-entry recipe adaptation. The baseline
already rebuilds with its installed optimization, trace and preload choices;
that whole recipe bundle is not automatically needed. A separate small compiler
hunk replaces `static:${fn.symbolHandle}` identities containing parser-local span
units with exported linkage/source correspondence. The baseline has that exact
old identity expression. Extract and verify that applicable correction alongside
the baseline live-rebuild consumers rather than importing the whole migration.

Similarly, later fixed-clock reset and rewind patches arose during pinned BIOS
activations. Their user-visible properties (safe reset, exact replay rejoin) still
matter, but they are not automatically proven defects in C. Start with C's owning
tests and transfer a later regression only where it exposes a baseline-relevant
case. Do not introduce the guest continuation machinery to obtain its fixes.

## 5. IDE, hosts and tests follow the restored ownership model

Many of the 37 outside-core commits change debugger windows, Hot Resume,
host-injected calls, Actor Lab, fixture transport and Libretro GC cadence to follow
the new execution model. The current source even disables live Hot Resume and
makes formerly active tools read-only. Those removals are not independent
improvements to impose on a recovery that restores the old cooperating owners.

Recover C's matching IDE/tool capabilities, host scheduling and tests as one
coherent product baseline. Verify its live rebuild, evaluation, source stepping,
inspection and actor operations through their existing owner tests. Apply a later
bug correction only when its old consumer and observable failure are identified.
Do not install current software-window stepping on old CallFrames or restore only
an old menu entry while leaving its required runtime service absent.

For example,
[`a1b515c1c`](https://github.com/Heer-Boaz/BMSX/commit/a1b515c1c79689bd753583a3123019cf60323b19)
removes off-clock host GC/presentation coordination because guest firmware took
over VBlank work. Retaining that change around C's host runtime would lose part of
the old cooperation contract. Restore the corresponding core and frontend owners
together; do not combine both cadence mechanisms.

**Tests are selected by the contract they protect.**

1. Baseline CPU/runtime/IDE tests return with their owners, including relevant
   tests deleted during the migration. The user's separate cleanup of BIOS-model
   tests is not a reason to delete the recovered owners' tests.
2. Tests solely asserting the guest allocator, software call windows, reserved
   former opcodes, or new record/array layouts retire with those excluded owners.
3. Regressions for selected independent compiler/native defects, compact symbols,
   inspector identities and Canvas pixels travel with their fixes. A newer date
   does not invalidate these tests.
4. Existing observable contracts—Lua results/errors, roots/barriers/weak behavior,
   save/replay, both sockets, debugger behavior, video/audio and ROM limits—remain
   covered by tests using the actual recovered production model. Do not preserve
   duplicate host-reference and production algorithms just to satisfy a retired
   port-equivalence fixture.

The bounded/sharded Linux/Windows test infrastructure already exists in C.
The inspected `test.sh`, `test_cgroup.py`, `test-windows.ps1`, Windows job runner,
Node-area/suite/headless runners, `build_node_tests.mjs`, `.github/`, `extensions/`
and pixel-parity script have no endpoint changes. Preserve their existing memory
limits. Reconcile `package.json`, CMake and test registrations with the actual
selected tests; neither endpoint's test count is an acceptance goal.

The newer self-driving fixture architecture is not a required product port. In
particular, importing it solely to retain its case-name quoting fix would
reintroduce migration work without a baseline need.

## 6. Baseline and performance claims: use the right evidence

C is a defensible engineering selection because it is a coherent guest-RAM /
host-algorithm point immediately before the allocator guest port. It has not been
shown here to be the fastest historical revision or a guaranteed frame-time fix.
No three-version build campaign is required to make that scoped choice.

The quoted **649,000 cycles per room** is not a valid recovery acceptance threshold.
The historical calibration commit
[`ef4496ef9`](https://github.com/Heer-Boaz/BMSX/commit/ef4496ef9a819c5cbc2f2b982b24f10d7d7a8b33)
reports an old Pietious ledger of **659,837 cycles / 159,307 instructions**. It
reprices the **same ledger** to **1,436,755 cycles**, without claiming a faster or
slower executor. The proposed older candidate A (`aa1a4f285`) already includes
that calibration. A million-cycle room therefore does not identify a RAM-heap
regression.

The approximately 35 ms statement refers to separately profiled room frames
(33.467 ms average wall time). The cited PUC comparison in
[`587d66edf`](https://github.com/Heer-Boaz/BMSX/commit/587d66edf0ab8ad4adab129f706060cf095fac28)
uses a supplied Table/call benchmark and is explicitly not whole Pietious or a
simultaneous PUC A/B. It cannot establish equal Pietious room performance.

The current published R2 benchmark is **272,663,371 cycles** for a different
`runtime_bench` experiment: two 512-row constructions/resets, updates, live
collection, clearing and another collection. See
[the workload](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/tests/benchmarks/blua32_redesign/world.lua)
and [its result](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/plans/blua32-redesign-reports/R2/comparison.json).
Comparing that total to one old Pietious room neither establishes a factor-1000
regression nor isolates the mutator/heap representation.

Further verified qualifications:

- B (`4774b7226`) itself reports a physical-Mini Nemesis A/B; “B has never been
  measured” is too broad. It is not a matched Pietious room measurement.
- B..C contains **54 commits**, including renderer/audio/hash improvements and
  correctness work, not only an accounting block. Keep C's coherent final charging,
  continuation and bounded-work arrangement rather than peeling off prices alone.
- The successful String-key lookup charge begins beyond node 64, but misses pay
  beyond the home node and ordinary allocation assists charge actual collector
  work. “Only edge cases; almost no ordinary cost” is not established.
- Small hashes already use 11-byte slots in B; larger hashes retain 14-byte slots.
  One stress run's physical/logical occupancy ratio is not a universal layout tax.
- The current native replay runner's `tick=` is `scheduler.lastTickSequence`, not
  a cycle counter. See [the runner](https://github.com/Heer-Boaz/BMSX/blob/c196feb0c1c72dd2510992a48fd7cd38585eea60/tests/cpp/cart_play_runner.cpp#L87).
  Guest ticks/cycles also do not by themselves prove host deadline behavior.

The practical check is the normal completed recovery validation: identify the
cart/source/input and completion boundaries, verify the result, and report actual
completed work, guest-cycle deltas and existing host CPU/wall/deadline observations
together. Separate construction, steady play and transitions. If no comparable
reference exists, call these observations rather than a measured improvement
ratio. Investigate a missed target from its responsible work, not from an arbitrary
cycle threshold.

## 7. Concrete implementation and completion sequence

1. **Prepare an isolated C-based recovery tree.** Keep current master and the
   user's other working tree intact. Capture the exact uncommitted browser fix
   before any worktree cleanup. Existing R1/R2/L1 checkpoints remain historical
   feature sources, not dependencies to merge.
2. **Restore the coherent product and apply the selection.** Use C's matching
   owners and test infrastructure; port the earlier audit's applicable correctness
   changes first, then its chosen optimizations and the small independent bundles
   in this document. Extract mixed commits by semantic change. Do not add a
   selectable second runtime or compatibility layer.
3. **Validate the changed contracts, then the integrated product.** Run owning
   compiler/native/GC/symbol/IDE regressions through existing bounded npm routes;
   check launch/build registrations and real production ROMs. Exercise browser
   software pixels and the existing graphics/audio, reset, save/rewind and socket
   contracts as integration coverage. Reuse an existing Pietious replay covering
   construction, play and room transitions; do not first build A, B and C for a
   historical performance tournament. Physical-Mini claims require a real target
   run and are reported only if performed.
4. **Review and publish the completed target tree as a forward change.** A recovery
   branch based on C must not be blindly merged into later master: ordinary merge
   semantics can retain the intervening migration. Integrate the verified complete
   target tree in a commit whose parent is the then-current master, preserving all
   history and any intervening unrelated work. Update the implementation status
   under the already adopted recovery architecture. Verify
   the published tree after a fresh fetch; never force-reset master to the old SHA.

This source review ran no builds, tests, replay or benchmarks. It changes only
planning documentation. Existing measurements are attributed historical evidence;
no fresh recovery correctness, performance or renderer result is claimed.
