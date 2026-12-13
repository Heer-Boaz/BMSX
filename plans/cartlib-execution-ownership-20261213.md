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
  transitions, required history, per-owner bindings and explicitly mutable
  data. A stateless inactive choice needs no actor-local object. Don't
  merely defer the same tree until first visits; after visiting every state
  the cost must still follow actual storage needs.
* **Design gate:** callbacks currently receive a state, including a candidate
  before a guard succeeds. Determine where identity escapes and where data
  survives exit. Never reuse a mutable callback object so an old reference
  silently becomes another state. Preserve `state.data` in the Pietious door
  and Nemesis S story, parent history, direct descendant entry, concurrent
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
