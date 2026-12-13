# What belongs to a cartlib instance?

Architecture review, not a new runtime or a language proposal. Keep Lua as
the single authored definition. Preserve small independent extension points:
add a state, task, effect, track or component without editing a common
interpreter. Share rules and immutable data. Pay per actor for identity,
mutable data and independent progress, not every possible action.

## Component census

Native C++ interpreter, O3 builds with 644a400da, commands mode (no host
rasterization). Separate replay from boot for each prefix of the same
3,600-step input at 600-step intervals. Collect once **after** the last
step, then visit GC objects. No probe on the simulated path. This measures
retained guest storage, not peak, churn, frame time or SNES Mini performance.
Both final snapshots are gameplay (Pietious room, Nemesis S stage with
enemies and projectiles), not exhaustive routes.

| At step 3,600, bytes unless noted | Pietious | Nemesis S |
|---|---:|---:|
| Heap occupied after GC | 2,303,672 | 1,630,304 |
| Component instances | 102 | 80 |
| Instance tables | 112,648 | 89,376 |
| ↳ 2D visuals, included above | 79,544 (48) | 33,392 (20) |
| ↳ 2D colliders, included above | 12,736 (8) | 41,392 (26) |
| Object component lists | 4,616 | 2,200 |
| Component views, bucket maps, sets and visual lists | 65,496 | 48,616 |
| ↳ Empty sets with their storage, included above | 47,344 | 33,256 |
| **Direct subtotal** | **182,760 (7.9%)** | **140,192 (8.6%)** |
| Separate: FSM runtime node tables | 40,472 (133) | 22,656 (70) |
| Separate: shared FSM definition tables | 117,136 (142) | 112,144 (136) |
| Separate: timeline entries | 37,992 (46) | 26,384 (32) |

Count physical allocator blocks for each table (GC prefix and record, array
and hash backing), once by guest address. Follow owner `_components` lists;
their members agreed with the set carrying `_owner_component_index`. Count
class and clock view records, `_active_components_by_class`, `_buckets`,
their sets, `items`, `indices`, program-run arrays and `_active_visuals`.
Do not recursively charge objects reached from component fields. This is
not the total cost of the scene: it excludes e.g. owner objects, class
definitions, global registration lists, event listeners, asset data, child
tables of the behaviors and geometry buffers. The separate rows are also
shallow. Instance bytes include useful payload, not just overhead.

SHA-256 prefixes: BIOS `5b6f46251fe0`; Pietious ROM `dc882cb35070`, input
`fd9e74e0aaa4`; Nemesis S ROM `1e02c75fa1a8`, input `2430eae69a7d`.

### The avoidable multiplication is in the views

[component_work.lua](../cartlib/world/component_work.lua) creates a set for
every requested clock view in every space, in both registration orders.
[world.lua](../cartlib/world/world.lua) and [space.lua](../cartlib/world/space.lua)
do the same for unfiltered class views. Each dense set owns two more
tables; program batches add three. Dense **iteration** is good. Dense
**provisioning** is a separate choice.

| Sets | Pietious | Nemesis S |
|---|---:|---:|
| Spaces × (clock + class views) | 10 × (18 + 3) | 7 × (19 + 2) |
| Nonempty at step 3,600 | 6 / 210 | 8 / 147 |
| Empty over the six samples, min–max count | 204–206 | 139–142 |
| Empty with zero item-array and item-hash capacity at step 3,600 | 197 | 126 |
| Physical bytes of those zero-capacity sets, including children | 45,360 | 28,040 |

Empty now does not mean never needed. These are costs, not promised savings.
[Bevy QueryState](https://github.com/bevyengine/bevy/blob/451aa55b11f5b854a43f7776ed2d309b95f80f38/crates/bevy_ecs/src/query/state.rs#L693-L718)
records matching storage on structural discovery. Borrow that distinction,
not the archetype system:

1. Keep requested views and their class interests independent of storage.
   An unpopulated pair has no private set. Systems read an empty sequence.
2. Admit the first matching member at the structural boundary. Publish the
   dense arrays to the selected view there, including program runs. A late
   view discovers existing matches in the established iteration order.
   A space switch selects existing storage, never rescans actors.
3. Keep used capacity when the last member leaves. No allocate/free loop
   when a clock toggles. No lazy construction in the system's iteration.
   Measure first admission during gameplay as well as steady use.
4. Preserve class inheritance, simultaneous clocks, swap-removal and batch
   order. Exercise registration in either order, a first match in an already
   selected space, movement between spaces, delayed mutation, disable,
   re-enable and removal. Compare both heap and guest work on the same inputs.

Don't replace the component API with a general ECS. The owner lists are
small. [Defold sprites](https://github.com/defold/defold/blob/9b39425f5a208cce92dd7e0982461c3b2a43efb0/engine/gamesys/src/gamesys/components/comp_sprite.cpp#L123-L190)
show specialized data with compact lifecycle flags and separate collection
membership. Don't copy its fixed pool capacity. Here visuals carry attachment,
presentation, combined local and world transforms. At the final sample both
input transforms were identity on 45/48 and 17/20 visuals. This does **not**
prove they never animate or that their world transform is identity. Check
where local state is genuinely needed before specializing. A 64-node hash
doesn't shrink just because a few flags disappear. Check collider geometry
and pose invalidation separately; they are not visual attachments.

## Behavior systems: borrow mechanisms, not a framework

### FSM — change the unit of instantiation

The [2026 census](blua32-managed-fields-20261213.md) is a different workload.
Walking the first match's active children and concurrent branches found
22 roots and 22 active children among 714 nodes. Of 684 four-reference
nodes, 662 were inactive. This is **not** per-player recompilation. It is
recursive construction of a second tree in [state.new](../cartlib/fsm/fsm.lua).
By contrast, at the end of the other replays 133 and 70 runtime nodes
referred to 119 and 66 distinct definitions. Optimizing only the instance
tree will not eliminate their substantial definition costs.

* [QP/C QMsm](https://github.com/QuantumLeaps/qpc/blob/f1ae3e5f7a68a87fec624cc181e91921e8677f13/src/qf/qep_msm.c#L217-L245)
  dispatches from a current state through shared parent links. For parallel
  paths, borrow [HFSM2's active-child selection per region](https://github.com/andrew-gresyk/HFSM2/blob/d286577be5771f740c67a8061d0b7f4ee302e4b7/development/hfsm2/detail/root/registry_2.hpp#L94-L103),
  not its entire registry. A parent without a selected child and concurrent
  regions are valid; one global leaf index is insufficient.
* Keep topology, handlers, transition plans and frame evaluators on the
  definition. Give an actor a machine with its active selections, queued
  transitions and per-owner bindings. A stateless inactive choice needs
  no actor-local object. Don't
  merely defer the same tree until first visits; after visiting every state
  the cost must still follow actual storage needs.
* **Design gate:** callbacks currently receive a state, including a candidate
  before a guard succeeds. Determine where identity escapes and where data
  survives exit. Never reuse a mutable callback object so an old reference
  silently becomes another state. Preserve the Pietious door timing,
  Nemesis S slide identity, direct descendant entry, concurrent
  dispatch order, reentrant events, tags, live rebind and completion ownership.
  Update transition observation and suspended readers with the owner, not
  by maintaining a second tree for tools.

### BT — keep the local precedent

[Unreal's BT instancing policy](https://dev.epicgames.com/documentation/en-us/unreal-engine/behavior-tree-node-reference-in-unreal-engine)
separates shared nodes, agent blackboard and node-specific memory. Our
[execution layout](../cartlib/behaviour_tree/execution_layout.lua) already
assigns slots, can return no state, and allocates records for tasks that
need them. [Task compilation](../cartlib/behaviour_tree/task_program.lua)
can use a stateless tick directly. Keep that extension model and the latent
wake-up path. Don't force FSM transitions to behave like BT evaluation.

### ActionEffects — distinguish permission from running work

[Unreal Gameplay Effects](https://dev.epicgames.com/documentation/en-us/unreal-engine/gameplay-effects-for-the-gameplay-ability-system-in-unreal-engine)
distinguishes immutable effects, execution and active duration. Here
[grant_effect](../cartlib/actioneffects/actioneffect_component.lua) creates
a record even for an effect without a timer. The final samples had just
three and two grant records. Keep the existing periodic list. Don't erase
cooldowns, independent grant/revoke, state filters or nested activation
counts in pursuit of a small saving.

### Timelines — count independent playback, not definitions

[Godot AnimationPlayer](https://github.com/godotengine/godot/blob/f2547cfeeaad81e43a4537c58ee5b27f2eaa19d7/scene/animation/animation_player.h#L65-L100)
separates current playback and blends. [Ozz SamplingJob](https://github.com/guillaumeblanc/ozz-animation/blob/744eb9d99f606eda849acb0b1204f7a3dc20bca1/include/ozz/animation/runtime/sampling_job.h#L50-L83)
separates animation data from sampling context. Our
[timeline component](../cartlib/timeline/timeline_component.lua) schedules
active entries but allocates transport at registration. At the final samples
0/46 and 4/32 were playing. A stopped timeline can still be observable via
`get`, seek, resume, manual play and completion binding. Separate those
requirements from costly optional evaluation state. Don't pool transports
solely because two FSM states are exclusive: playback can outlive state
exit, and different actors must advance independently.

## Decision

For Pietious/Nemesis S first remove the space × view storage requirement.
For 2026 first settle FSM identity and eliminate the mirrored instance tree.
Keep BT and effects intact. Reassess transforms, shared definitions and
playback storage against measurements before proposing a VM representation
change. No mandatory typing, new graph format or shared execution engine
follows from these measurements.

## Implementation and measurements (2026-12-13)

**P0 (5cac517a2)** — Class and clock interests share the structural
[component work owner](../cartlib/world/component_work.lua). A selected
unpopulated view points to an empty sequence. Admission, not iteration,
allocates its first bucket. Switching spaces publishes existing arrays.
Empty buckets with prior use keep their capacity. At step 3,600 after P1
there were 13 and 21 buckets (6 and 8 populated); no empty bucket had
zero item capacity. Previously there were 210 and 147 buckets.

**P1 (514bd054a)** — One [definition](../cartlib/fsm/fsm.lua) carries
topology, registrations, paths, event handlers and frame evaluators.
[Execution](../cartlib/fsm/execution.lua) numbers only the root, regions,
declared data and owner-bound inputs/targets. The root is slot 1, not a
second object. A visit never adds a state record. A region owns its current
child and bounded history; a queued request retains its origin, not a
cursor. An explicit descendant suppresses intermediate defaults. The main
branch enters before concurrent branches and leaves after them.

Identity for observation is (machine, definition), not a different table
for every leaf on every actor. Stateless callbacks can receive a shared
definition. Per-actor writes belong in declared `state.data`, not arbitrary
fields of the callback argument. A retained data record keeps its identity
across sibling visits and compatible rebind by authored path; entering a
compound resets its interval. The recorder, Actor Lab and Behavior Lens
follow that model. Rebind releases active bindings, not playback, and does
not replay entry. Inspector suspension partway through rebind was not
tested. No VM, BT or ActionEffects representation changes.

### Native runs

Same C++ interpreter and BIOS, O3 carts. From boot, 3,600 steps / 3,599 ticks,
input word stream SHA-256 prefixes `fd9e74e0aaa4b45e` and `2430eae69a7d6ed0`.
Commands mode, three runs per row; timings are medians, not device estimates.
Temporary instrumentation of the native runtime execution benchmark and
heap allocator, not a production counter. Peak is the high-water occupied
guest heap after allocations/resizes. Volume counts successful allocation
block sizes plus positive size deltas on resize, not internal allocator
copies. Cycles are consumed CPU slice cycles, not scheduled wall cycles.
Sample GC counters **before** the final forced collection for retained bytes.

| Cart / revision | Retained B | Peak B | Volume B | CPU cycles | GC steps | GC ms | Scheduler ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Pietious baseline | 2,303,672 | 2,883,392 | 4,361,632 | 103,897,528 | 160 | 1.471 | 196.77 |
| P0 | 2,249,496 | 2,869,000 | 4,309,680 | 103,719,657 | 155 | 1.290 | 203.17 |
| P0 + P1 | 2,182,776 | 2,869,824 | 4,198,672 | 103,597,270 | 155 | 1.358 | 192.54 |
| Nemesis S baseline | 1,630,304 | 2,222,608 | 3,780,496 | 112,814,597 | 100 | 1.250 | 149.81 |
| P0 | 1,598,256 | 2,107,688 | 3,740,288 | 112,637,394 | 92 | 1.318 | 150.87 |
| P0 + P1 | 1,561,816 | 2,101,152 | 3,634,240 | 112,618,939 | 92 | 1.276 | 151.48 |

Three collections throughout. No convincing general GC-time or frame-time
win. Pietious peak even rose 824 B relative to P0. Final ROM files were
4,268 B smaller each. The physical SNES Mini did not respond over SSH:
p99, maximum frame time, budget overruns and missed deadlines remain open.

Separate software-rendered replays: P0 matched all 3,599 hashes per
cart. P1 still matched all of Nemesis S. For Pietious the presentation at
step 71 first appeared at step 70; 922/3,599 hashes matched at equal times.
The first 92 distinct consecutive images matched in order, then gameplay
also diverged. No-input control: 3,554/3,599 same-time matches, all 57
images in order after collapsing repeats. At step 3,600 the gameplay
runs agreed on the multiset of all 22 machine IDs and root selections,
including director/room and player/quiet. This is not pixel equivalence;
neither randomness nor a timing shift alone was proven to explain gameplay.

### 2026: cost of another constructed match

Same [captured cartridge, BIOS and scene constructor](blua32-managed-fields-20261213.md).
Recompile the test dependency closure in the separate 2026 worktree with
the P0 cartlib sources including the prior FSM, then with P1. No cart
branch edits. These are simultaneous resident scenes, not live matches
all advancing gameplay. The paired P0 number supersedes the earlier
393,360 B comparison for this experiment.

| TS guest probe | P0 | P0 + P1 |
|---|---:|---:|
| After collection before any match, B | 539,320 | 521,304 |
| After one / two / three, B | 949,664 / 1,343,576 / 1,742,240 | 793,144 / 1,048,496 / 1,308,416 |
| Increment one → two, B | 393,912 | 255,352 |
| Of that, direct state record tables incl. backing, B | 125,648 | 11,896 |
| State records including 22 roots | 714 | 30 |
| All additional live tables | 1,662 | 844 |
| After disposing three and eight serial create/dispose cycles, B | 549,056 | 531,048 |
| Warm constructor, median host ms | 7.25 | 4.26 |
| Simultaneous creations completed before OOM, automatic GC | 7 | 11 |

Constructor timing brackets the cup and scene call in the TS headless
runner; discard six warmups, measure 24 creations, collect outside timing
at the checkpoints, exclude disposal. Separate capacity run with normal GC
and no disposal: the eighth / twelfth construction ran out of heap. Even
collecting after every construction, P1 failed on the twelfth with
3,366,672 of 3,571,712 B occupied after eleven. This is a working-set
limit, not evidence that a different collector would fit another match.
The 12 contact and 5 special cases passed with the replacement.

### P2: where ROM works

A TS guest probe used a `module<const>` returning a two-state nested table,
a string transition and a capture-free entry function incrementing the
actor's counter. Compiling it with `state_definition.new` and dispatching
to just one of two machines succeeded. The existing
[const module pass](../toolchain/ts/lua/compiler/passes/const_module.ts)
can supply read-only blueprint tables and ROM functions. This does **not**
put the compiled definition in ROM. Registration creates parent/root
links, execution layouts, closures over bindings and the mutable path
cache. For example, Nemesis S's kerk blueprint takes its update from
a runtime enemy class. Moving its literal wholesale into a const module
is not a static evaluation of that class. Prefer static blueprints where
the inputs already qualify; do not retain another ROM copy of every
runtime plan or introduce a second authored format. No ROM migration
or ROM-related heap saving is counted here.

### P3/P4: physical field census after both changes

Post-GC, direct tables including their real array/hash blocks, not
recursive sizes. Counts exclude inspection annotations.

| Sample | Pietious | Nemesis S |
|---|---:|---:|
| Visuals | 48 / 79,544 B | 20 / 33,392 B |
| Visual hash slots 64 / 128 | 46 / 2 | 19 / 1 |
| Both visual inputs identity | 45 | 17 |
| Colliders, all 64 slots | 8 / 12,768 B | 26 / 41,408 B |
| Collider occupied fields | 40–41 | 38–41 |
| Timeline entries, all 32 slots | 46 / 37,936 B | 32 / 26,384 B |
| Playing entries only | 0 / 0 B | 4 / 3,304 B |
| Evaluation contexts | 22 / 2,248 B | 18 / 4,032 B |
| Output receiver tables | 17 / 856 B | 20 / 1,136 B |
| Distinct program tables referenced | 39 / 32,136 B | 32 / 26,376 B |

* Visuals have 39 common fields including 12 authored/mutable attachment
  and presentation coefficients and 12 derived local/world coefficients.
  A 48-field sprite still needs more than 32 slots after removing just
  the two input transforms. Identity at one instant is not lifetime proof.
* Colliders carry 12 local/world coefficients, revisions for invalidation,
  lifecycle flags, owner/index, geometry references, layer and mask. All
  26 Nemesis colliders include 34 common fields; 23 have local bounds and
  three have sprite-specific references and flips. Measure a whole shape
  crossing the 32-slot boundary, not a few boolean deletions. Retain the
  derived geometry needed by collision queries.
* All transports share 18 fields before optional context and output binding.
  Separate program-derived timing/evaluator selection from independently
  mutable position, direction, rate, completion and bindings. An inactive
  transport still has identity and seek/resume semantics. Removing only
  evaluation context does not reach 16 slots. A future change must measure
  direct dispatch cost too: rate changes currently select an updater.
  The program totals are not extra per-instance storage to add to each
  entry. No transform or playback implementation was changed here.

## Review follow-up: dispatch, rebind, storage and input

The implementation above describes 514bd054a. Superseded details:

* f02409e85 removes machine reset. Resetting selections without leaving
  the active states unbalanced effect ownership. Ordinary compound entry
  still initializes its own region.
* fcd05058f removes the history rings and pop API. No cart still used
  them. The former freeze use case now stops the gameplay clock rather
  than discarding and reconstructing the active selection.
* The [December 2025 TypeScript dispatch](https://github.com/Heer-Boaz/BMSX/blob/defac72a860e59f77ce5280dea420c88425179ca/src/bmsx/fsm/state.ts#L1447-L1508)
  protected individual handlers. Its [migration](https://github.com/Heer-Boaz/BMSX/blob/defac72a860e59f77ce5280dea420c88425179ca/src/bmsx/fsm/fsmlibrary.ts#L155-L218)
  could select a new initial child without running entry. Neither is
  the desired lifecycle. A live leaf gaining children now keeps no
  selection until explicit navigation or ordinary re-entry.
* A compiled path knows its source and starting region. A machine stores
  one list of plan references, including requests appended during entry.
  Collect requests for a whole event before changing selection. In request
  order, a committed exit cancels remaining requests sourced inside the
  exited branch; rejected transitions and independent regions do not
  cancel each other. Compare [Qt transition selection and conflict handling](https://github.com/qt/qtscxml/blob/dev/src/statemachine/qstatemachine.cpp#L515-L674).
  We do not implement a general SCXML conflict resolver.
* 8ca697156 removes the 12 input edges attached to 23 player states.
  These set held flags immediately overwritten by the same update's
  authoritative sample. The 69 repeated definition arrays occupied
  12,912 B and 23 binding arrays 4,240 B, excluding state records.
  The input evaluator itself was already cached. Keep direct input
  transitions for state-specific commands. No ActionEffects changes.

Same 3,600-step native runs as above. Relative to 514bd054a **both**
software replays match all 3,599 frame hashes, not a claim about the
earlier pre-P1 Pietious recording. The two isolated regressions (effect
balance in parallel dispatch and leaf-to-region replacement) also passed.

| Cart, after review | Retained B | Peak B | Volume B | CPU cycles | GC steps |
|---|---:|---:|---:|---:|---:|
| Pietious | 2,147,864 | 2,836,072 | 4,108,256 | 101,303,799 | 153 |
| Nemesis S | 1,558,432 | 2,094,808 | 3,654,408 | 112,639,816 | 92 |

Nemesis S allocation volume rose 20,168 B even though retained bytes fell.
No device timing inference. In the 2026 TS probe the first two occupied
values were 788,632 and 1,039,280 B, an increment of 250,648 B.

## Review follow-up: remove state.data

Callbacks, including guards on compound states, receive the shared definition,
never a private execution slot. Slots hold selections and owner-bound inputs
or targets. There are no defaults to copy, clear or migrate on rebind.

* Pietious manually advances two state-bound timelines (`auto_tick = false`).
  Losing contact resets the push. The thirtieth consecutive push opens the
  door. Passage takes 24 updates, including blocked movement; its playhead
  selects the walking pose. Completion transitions directly without a
  synthetic event. Compare [Godot's explicit AnimationMixer advancement](https://github.com/godotengine/godot/blob/f2547cfeeaad81e43a4537c58ee5b27f2eaa19d7/scene/animation/animation_mixer.cpp).
* Nemesis S binds each panel to its entry callback once. Panel identity
  is not elapsed time. The existing clips still drive playback.

Same native runs as above, relative to 4e891f751. Both software replays
matched all 3,599 frame hashes. The room test separately exercises the
interruption and collision cases; a guest probe visited all nine panels.

| Cart | Retained B | Peak B | Volume B | CPU cycles | GC steps |
|---|---:|---:|---:|---:|---:|
| Pietious | 2,148,504 | 2,837,832 | 4,100,016 | 101,286,870 | 152 |
| Nemesis S | 1,555,192 | 2,093,072 | 3,647,464 | 112,592,449 | 92 |

This is an ownership change, not a blanket memory saving. Pietious retained
640 B more and peaked 1,760 B higher; Nemesis S retained 3,240 B less.
These replays do not measure the SNES Mini.

## P4: separate frame dispatch from playback

The compiled program selects frame traversal once and owns frame duration
and playback evaluation. Generated child transports capture the evaluator
from that same program. Keep the direct scheduled updater and the effective
last frame and duration on each playback: rate, initial positioning and a
shorter prefix can differ between two users of one program. A stopped
entry retains its identity and position. Only explicit target and rate
overrides need storage beyond the current binding and the unit-rate default.

The minimum component entry now has 13 fields instead of 18. At the end
of the native replays 35/47 Pietious and 12/32 Nemesis S entries occupied
16 hash slots instead of 32. The others still needed or had grown to 32.
Direct entry storage went from 38,760 to 25,304 B and from 26,384 to
21,792 B respectively. These are not whole-heap savings.

| Cart, same native runs vs f1f6d7699 | Retained B | Peak B | Volume B | CPU cycles | GC steps |
|---|---:|---:|---:|---:|---:|
| Pietious | 2,136,272 | 2,824,128 | 4,057,480 | 101,284,995 | 152 |
| Nemesis S | 1,551,864 | 2,117,376 | 3,620,776 | 112,622,751 | 94 |

Both replays matched 3,599/3,599 software frame hashes. CPU cycle changes
were below 0.03%, not a measured device speedup. Nemesis S peak increased
24,304 B. The per-step trace showed collection three starting at step 3472
instead of 3396. By 3430 the baseline had swept down to 1,508,648 B;
the new run still held 2,090,920 B before the allocation burst at 3472.
Both completed three collections. No GC policy changes.

The manual-prefix test exercises independent lengths, resume and subsequent
full playback. An isolated 2026 build with the keeper migration from
2a7608e76 passed keeper, restart, celebration and special scenarios. No
changes to that worktree were required.

### Why the P4 Nemesis S peak rose

The trigger is the next **logical** heap charge versus the collection
target, not the physical allocator high-water mark. After collection two
the target was 1,844,220 B before P4 and 1,855,464 B after P4. At step 3396
the respective charges were 1,845,377 B (already crossed) and 1,841,693 B
(13,771 B below target). At 3471 the P4 charge was still only 1,847,661 B;
the allocation burst at 3472 took it to 1,867,047 B. This accounts for
the extra unswept garbage at peak despite lower retained bytes. The target
depends on the preceding live estimate and physical headroom; see
[LuaHeap](../machine/cpp/machine/cpu/heap/lua_heap.cpp) and its
[TS counterpart](../machine/ts/machine/cpu/heap/lua_heap.ts).

## P3 follow-up: 2D visuals and colliders

[Defold sprite transforms](https://github.com/defold/defold/blob/9b39425f5a208cce92dd7e0982461c3b2a43efb0/engine/gamesys/src/gamesys/components/comp_sprite.cpp#L1886-L1903)
skip local composition for identity placement. Here attachment and
presentation are independently editable. Identity coefficients are class
defaults; writes belong to the instance. Without an authored or edited
local basis or origin the corresponding world coefficients come directly
from the owner. Once needed, the local product survives owner motion.
Editing can grow the component table, not a second transform object.

A collider invalidates its consumed owner revision on local edits. Its one
geometry writer consumes a dirty bit rather than comparing two pairs of
revisions. Sprite source changes and the strip's own source revision remain
independent. Origin-only changes never rewrite transformed geometry.

| Native sample | Pietious | Nemesis S |
|---|---:|---:|
| Direct visual bytes, before → after | 79,528 → 47,280 | 33,384 → 21,096 |
| Visuals using 32 hash slots | 38/48 | 14/20 |
| Direct collider bytes, before → after | 12,760 → 7,392 | 41,416 → 21,456 |
| Colliders using 32 hash slots | 7/8 | 26/26 |

Same 3,600-step native comparison against dcd22979d. Both carts matched
all 3,599 software frame hashes. No GC changes or physical Mini measurement.

| Cart | Retained B | Peak B | Volume B | CPU cycles | Collections / steps |
|---|---:|---:|---:|---:|---:|
| Pietious | 2,098,488 | 2,793,168 | 3,982,304 | 100,870,392 | 3 / 149 |
| Nemesis S | 1,517,944 | 2,030,312 | 3,345,256 | 111,719,688 | 2 / 56 |

Nemesis S did not start its third collection within this input window;
this is not evidence that the game no longer needs it. Retained bytes
are still measured after a forced collection.

## Follow-up: publish FSM definitions, don't migrate running actors

This supersedes live FSM rebind and the two manual Pietious door transports
above. The TS and C++ runtime save codecs restore RAM and CPU state, not
deserialized actor properties that need reconnection to Lua definitions.
Publishing a name now changes only future machines. Existing machines keep
their definitions, subscriptions, selected regions and playback. To adopt a
different layout, recreate the actor. Studio can still inspect the registry.
Explicitly defining a new clip under an existing Timeline ID (e.g. 2025
transitions) stops the old clip and creates fresh playback, not a transfer
of position, targets or callbacks.

A consecutive push count belongs to the door; passage steps belong to the
player. Each resets on state entry. Door poses, event tracks and playback
with independent clocks still use Timelines. The room 107 test exercises
interrupted contact, blocked movement and the player's actual FSM transition.

Native O3 comparison with the component sample above, same inputs, 3,600
steps. Both carts matched all 3,599 software frame hashes. Deltas cover the
whole change, not isolated counters. No physical Mini timing.

| Cart | Retained B | Peak B | Volume B | CPU cycles | Collections / steps |
|---|---:|---:|---:|---:|---:|
| Pietious | 2,091,192 | 2,784,944 | 3,950,832 | 100,847,461 | 3 / 148 |
| Nemesis S | 1,515,872 | 2,028,344 | 3,324,496 | 111,700,726 | 2 / 56 |

Empty receiver lists fell from 16 and 14 to zero. This does not resolve
the three stale receiver references in stopped Nemesis S title/story clips.

## Follow-up: BT programs and ActionEffect grants

Publishing a BT or effect no longer enumerates world components. A BT keeps
its evaluator, memory and blackboard for the component lifetime. A grant
keeps its definition and cooldown through detach/attach; state paths belong
to the attached owner. A new grant uses the current definition.

The BT compiler previously wrote slot numbers into authored key descriptors.
That could retarget an old blackboard without touching the old component.
Slot resolution now belongs to the compiled layout; evaluators and observers
still capture dense indices. Studio resolves shadowed watch names when
inspecting a suspended board, not in the guest.

Native O3, same 3,600 steps against 119bb577c, all 3,599 frame hashes matched
per cart. No measured Mini result or material CPU speedup.

| Cart | Retained B | Peak B | Volume B | CPU cycles | Collections / steps |
|---|---:|---:|---:|---:|---:|
| Pietious | 2,090,968 | 2,784,496 | 3,988,880 | 100,846,648 | 3 / 148 |
| Nemesis S | 1,515,664 | 2,028,040 | 3,345,376 | 111,700,395 | 2 / 56 |

Volume increased by 38,048 and 20,880 B respectively. A temporary native
allocator probe grouped by caller attributed +38,184 and +20,904 B to hash
storage in TableRecord::resize (+293 and +205 allocations respectively).
It did not identify which Lua keys caused the resizes. Pietious already
showed +37,128 B net volume by step 67. No allocator changes.
