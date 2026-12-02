# Component work ownership after the A7 optimizations

## Sequencing and scope

The six selected runtime optimizations were completed, committed and pushed
before this follow-up began. Closing checkpoint:
`3a39727ce2aaad4997c4677c7f4d33cb51a035df`; its complete remote tree
`0b06127f79e65dd8efdecf9150e12c4a11e5749f` was verified after a fresh fetch.

The user questioned why World and Space understand tick classes and program
batches, asked for UE5's approach, and explicitly permits new practices to
change cartlib and carts. Future carts and Studio are consumers too. The
normal execution path must not pay for unnecessary inspection or compatibility
requirements. This note records an ownership change, not a new Lua feature,
clock model, generic query language or per-component task scheduler.

## What the official UE5 sources establish

Epic documents three relevant owners. Actors/components declare tick functions
and their execution conditions. A level carries a `TickTaskLevel` registration
structure. The tick task manager receives a World and selected levels, queues
work and executes tick groups. Thus a World/Level knowing tick infrastructure
is normal; this does not require the container to interpret individual
gameplay component classes or evaluator representations.

Primary sources:

- [Actor ticking, UE5.6](https://dev.epicgames.com/documentation/en-us/unreal-engine/actor-ticking-in-unreal-engine?application_version=5.6): primary and additional tick functions, groups and prerequisites.
- [ULevel API, UE5.5](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/Engine/ULevel?application_version=5.5): level-owned `TickTaskLevel`.
- [Tick task manager API](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/FTickTaskManagerInterface): execution interface, per-level registration allocation and World/level frame inputs.
- [RegisterTickFunction](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/FTickFunction/RegisterTickFunction?lang=en-US) and [UnRegisterTickFunction](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/FTickFunction/UnRegisterTickFunction?lang=en-US): registration is explicit; unregistering does not cancel already scheduled work in the current frame.

UE5.5 also introduced automatic actor/component tick batching via
`tick.AllowBatchedTicks`. Epic explicitly supports manual batching as well.
`FTickFunction` exposes nested tick execution and enumeration for completion
tracking and debugging. Batching therefore need not erase the identity of its
participants. The public documentation does not establish its exact grouping
key or private storage layout; this change does not invent such a claim.

- [UE5.5 release notes](https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5-5-release-notes), `tick.AllowBatchedTicks`.
- [FTickFunction API, UE5.5](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/Engine/FTickFunction?application_version=5.5), `bAllowTickBatching`, `ExecuteNestedTick`, `ForEachNestedTick`.

Epic's separate [MassEntity overview](https://dev.epicgames.com/documentation/unreal-engine/overview-of-mass-entity-in-unreal-engine)
places data/storage in entity management and selection/algorithms in
processors and their queries. It also defers structural moves to processing
boundaries. This is a useful ownership analogy for BMSX's existing systems,
not evidence that ordinary actor ticks use Mass storage or that BMSX should
adopt archetypes, chunk migration or arbitrary regrouping.

## Selected BMSX owners

| Owner | Responsibility |
| --- | --- |
| World | Object/component lifetime, structural mutation barriers, committed Space selection and orchestration of the existing schedule. |
| Space | Active objects, visuals and ordinary active class views in one partition. A generic active-component visitor supports cold hydration. |
| SystemManager | System construction and the existing tick-function schedule; owns one `component_work` registry for the World's lifetime. |
| `component_work` | Requested executable component views, per-Space backing and admission/retirement routed by component class interests. |
| Concrete system | Requests its classes and membership masks. Input action effects supply their own evaluator-identity selector. |
| `dense_set` / `program_batch_set` | Dense membership and contiguous run maintenance algorithms. |

System constructors receive `new(world, work)`. A consumer retains
`work:active_view(component_class, membership_mask, program_key)`;
`program_key` is provided only for a consumer that actually executes shared
program batches. The same class/mask/selector identity shares the same view.
The frame body directly reads `view.components` and, for program batches,
the existing `program_ends`/`programs` arrays. It calls no registry API.

A program selector is pure, and its result remains fixed while a component is
admitted. Program replacement is a structural retirement/rebinding/admission
transition. Existing input components retire before teardown and bind before
admission. New cart owners follow that same rule; arbitrary mutation of a
currently admitted program key is not a supported rebind operation. This
explicit lifetime contract avoids program-key polling in the frame path.

Ordinary `world:active_component_view(class)` remains a world membership query:
collision, rendering and cart logic legitimately use active components even
when they have no scheduled work. These queries are not moved under the
execution registry. `world:active_tick_view`, Space's tick-class maps and the
component-class `tick_program` convention are removed together with their
consumers. No bridge retains the old owner.

The registry recognizes no built-in component classes or fixed list of
membership masks. A new cart system can request its own class/subclass and
mask through the same construction interface. Timeline's eight physical and
presentation lanes remain distinct from the two gameplay/frame schedules that
execute its system callbacks.

## Lifecycle and cost boundaries

World notifies the execution owner only at its existing committed boundaries:
new Space, selected Space, active component admission, clock/membership change,
and retirement. Both object migration and individual component retirement
remove old work membership before Space clears membership and before
`on_detach` tears down a program. Input admission still follows program
binding. Gameplay pause switches the bound schedule without rebuilding views.

A late view uses an existing class view's dense order if present; otherwise
Space visits only the requested class members of active objects. Creating a
view does not force an additional unfiltered class index. A new Space starts
empty, and `clear()` empties registered buckets through disposal while keeping
the retained handles and system instances alive.

Structural routing visits only interests associated with the cached class
inheritance chain, instead of scanning every clock family. Storage is bounded
by requested views, Space partitions and their actual memberships. Space
selection visits requested views and swaps their backing arrays; it does not
scan or regroup components. The program-set algorithm's cold swap-removal may
walk its affected run. Its cost is not claimed to be constant.

The existing dense order and adjacent program runs remain the execution order.
In particular, an intervening different program is not crossed merely to make
a larger batch. Input consumption, commands and events retain their ordering.

Studio and debugging consume published component identities, program bindings,
retained system/view metadata and normal machine inspection. The ownership
change introduces no debug-specific runtime, per-frame trace, expanded stack
promise or inspection materialization in evaluator loops. Inspection consumer
review and the owning runtime projection tests are part of validation.

## Validation status

The coordinated owner/consumer transition is implemented. Both independent
reviews found no remaining ownership or lifetime blocker. The old tick APIs
and component `tick_program` convention have no remaining code consumers.

- Owning machine selection: **36/36 passed**, no skips, 34.46 s. It includes
  batching, world construction/start, timeline lanes, input construction and
  FSM lifecycle.
- The new scheduled input test removes one component, disables another and
  requests a Space switch during an actual batch. The current group remains
  stable; the next group sees committed membership; subsequent updates and
  switching back preserve the required effect order.
- A new cart-defined class/subclass, mask `0x100` and system constructor work
  without adding any built-in class registration. Late hydration preserves an
  existing `1,3,2` dense order. New Spaces, inactive-partition changes and
  retained viewhandles after `clear()` are covered.
- The 64-instance, 16-update benchmark is unchanged: **312,216 batched guest
  cycles versus 443,576 individual cycles**, one versus 64 evaluator entries
  per update and zero steady heap growth. This is a guest-work measurement.
- Studio owning selection: **69/69 passed**, 12.30 s: generic runtime inspection,
  Actor Details, behavior inspection and progression/input projection.
  Existing generic inspection follows the new registry through the World
  object without guest execution or heap/cycle mutation. Actor Details still
  presents its existing lifecycle state; no executed-tick indicator or new
  tick dashboard is claimed.

- Additional movement/effect selection: **6/6 passed**, no skips, 11.64 s:
  spatial motion, fixed motion and action-effect traces. The fixed-motion
  fixture also used the current C++ CPU runner. These test the movement and
  effect semantics; constructor integration is supplied by the actual cart
  execution below.
- Current `cartlib_test` and `nemesis_s` debug ROMs built successfully with O3,
  and the existing `node-headless-tooling` product also built successfully.
  This verifies packaging/discovery of the new module. Nemesis configures all
  seven affected systems.
- Existing real-cart headless tests: **3/3 passed**:
  `publication_includes_lifecycle_completion`,
  `clock_resume_preserves_levels_not_modal_edges` and
  `intro_confirm_is_not_a_story_confirm`. The last case boots Nemesis and
  traverses its intro, story and title/input Spaces. This harness uses the TS
  interpreter; no additional native execution claim is attached to it.

The mutation-boundary unit fixture keeps its separately driven, view-free
schedule manager. Reconfiguring the live World manager alone would replace
its system list while leaving World's already-bound update functions pointing
at the previous configuration. The fixture therefore does not replace either
half of that live pair. Systems requesting component-work views use the
actual World-owned registry; the timeline fixture was migrated accordingly.

O3 ROM artifact identifiers:

| Cart | Artifact identifier | ROM bytes |
| --- | --- | ---: |
| `cartlib_test` | `58fe58f3f03f2ecb2b6bb93fdc7039e74cfd98c80c1d15817329de0b287f8e2b` | 2,821,548 |
| `nemesis_s` | `ffc4b56f7c6a470249c863b12d5da173fd4b2a36a043f457e0180df427bf6832` | 28,573,745 |

All tests use the actual 8 GiB gate. The sandbox cannot create the IPC socket
used by the `tsx` CLI wrapper, so the existing build entrypoints were run with
`node --import tsx` under `npm run test:exec`; no build/test framework changed.
The normal `npm run headless:test` commands executed the three cart fixtures.

Logs in the validation workspace are `a7-component-work-owning.log`,
`a7-component-work-studio-audit.log`, `a7-component-work-movement-effects.log`,
`a7-component-work-{cart-build,headless-build,nemesis-build}.log` and
`a7-component-work-{boundary-cart,input-clock-cart,nemesis-cart}.log`.

Implementation checkpoint `1d9af9311510e2d7768c18f74af04c23a084807f` is published;
its complete remote tree `3d0a28c02c93f838af99c6a32ce3ed326f3ec669` matched the
reviewed local tree after a fresh fetch. The closing checkpoint records these
final results and the verified fixture correction. No further production
change was needed after the 36 owning and 69 Studio tests.
