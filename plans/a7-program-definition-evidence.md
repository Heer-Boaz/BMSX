# Shared input definitions and retained HUD playback

## Scope and ownership

This change implements the construction-work part of the GC regression follow-up.
It does not change opcode prices, heap-size accounting or collector policy. The
measurements below are guest work and actual successful heap reservations; they
are not a prediction of the Mini's wall-clock improvement.

`cartlib/input/actioneffect/compiler.lua` now admits an immutable source definition
before it creates an instance. Admission sorts the bindings, resolves static mode
descriptions, lowers effects and operand indices, derives queue/latch capacities,
and compiles one evaluator. Subsequent instances perform only player/clock/owner
binding and retain that plan. They share the evaluator and immutable operands.
The former effect-descriptor reconstruction, shape array, shape comparison and
automatic detection of edits to a reused source table are deleted.

The identity cache has weak keys and values. Every live instance holds its
admitted definition strongly through `program.definition`; an abandoned
definition, including a selector that captures that definition, can be collected.
A completely retired and collected plan can be admitted again if its authored
source is later reused. There is no permanent cache of abandoned runtime code.

An input source may use `function(owner, params)` for a pattern that is instance
data. The library resolves it during binding, and `configuration.params` supplies
the optional instance parameters. Reactivation retains existing bindings;
retire/rebind/readmit resolves replacement parameters. Effect operands remain
ordinary immutable source values, including closures; they are not implicitly
called as selectors. Helper function identities are captured at definition
admission. Replacing a module method requires admission of a new source definition
to change the generated program; it does not invalidate already admitted code.

The existing component removal/addition boundary performs this transition without
changing a retained batch while it is executing. Studio's input projection shows
the immutable source, instance parameters, installed bindings and shared plan.
Source editing remains ordinary source editing; an installed instance changes
through explicit lifecycle readmission, not through a hash, version counter or
per-frame source inspection.

The Pietious player now exports one module-level input definition, and each seal
uses the same prefab input factory with `owner.command` selected at admission.
Starcatch's `actions.input` and Nemesis S's `cheat_input_program` already have the
required shared ownership and need no rewrite. No cart must invoke a compiler or
declare representation facts.

Keyboard command strings also share their immutable numeric sequence and prefix
data. A bound matcher captures that sequence and its own progress/reset state.
The cache distinguishes submit-on-Enter from immediate completion. Matching adds
no cache lookup or definition check to the frame path.

## Timeline and HUD behavior

`timeline_component:play` accepts a positive integer `frame_count` selecting a
prefix of a discrete frame program. Admission changes only the playback entry's
`last_frame` and `duration_ms`. The program, compact frame descriptor, tracks and
three evaluators remain shared. Authored track coordinates are preserved: a
prefix clips playback rather than rescaling the source. Seeking, seeking to the
end, looping and normal completion consume the entry's selected boundary. A play
without `frame_count` restores the full authored boundary. Invalid or continuous
prefix requests fail at playback admission; there is no new per-frame check.

The event, tag and nested-sequence evaluators use the entry's boundary on an
actual wrap. They do not traverse the unused authored tail. Tag wrap ordering is
now one coherent cycle: all ending frame/time segments, retained-tag reset, then
the new origin segments. An interval whose authored end lies outside the prefix
does not synthesize that end event, and its retained tag cannot leak into an
origin callback. Ordinary non-wrapping paths have no additional prefix guard.
Shortening a running prefix with `rewind = false` and `snap_to_start = false`
uses the existing cold seek reconstruction if its current head lies outside the
new boundary.

Pietious's health and weapon meters each use one compact `timeline.range(97)`
program. Each UI owner retains its two playback-option records and two parameter
records. A health/weapon change updates `from`, `direction` and the selected frame
count and starts the existing entry. Restarting a partly displayed meter starts
from its displayed value. The meters retain separate parameters and completion
state. The existing compact range representation remains O(1); this change removes
program/evaluator reconstruction, not an expanded frame array.

Arbitrary frame builders remain supported for definitions whose actual frame
contents change. The nested dynamic-frame registration regression still exercises
that distinct behavior. HUD length changes no longer use it.

## Measurements

All measurements use the actual guest compiler/runtime and the existing
`profileWarmGuestKernel` helper. It warms execution, collects, warms any shrunken
thread capacity again, then counts every successful `heapAllocator.allocate`
reservation during the measured call. Requested bytes describe the logical
allocation demand. Physical bytes include allocator rounding/fragmentation and
can differ for identical demand. Net retained heap alone is not used as evidence
of no allocations.

| Workload | Reservations | Requested bytes | Physical bytes | Guest cycles |
| --- | ---: | ---: | ---: | ---: |
| 64 input admissions, zero static effects | 384 | 33,344 | 35,968 | 82,712 |
| 64 input admissions, 64 static effects | 384 | 33,344 | 35,912 | 82,712 |
| 64 Pietious HUD health animations, retained program/options | 0 | 0 | 0 | 3,253,807 |
| 64 equivalent meter animations through the real dynamic frame-builder path | 1,216 | 96,000 | 104,016 | 3,486,872 |

The input measurement also records exactly two definition compilations total,
one for each authored definition, despite all warm-up and measured admissions.
Increasing the immutable effect list from zero to 64 adds no instance allocation
or admission work. The remaining six reservations per instance belong to its
binding/program records and storage.

The meter control uses the former construction pattern through the still-valid
dynamic frame-builder implementation, including fresh playback options and
parameters. Both routes run real timeline evaluation to completion. The retained
HUD route removes all 1,216 reservations in this 64-play workload and uses about
6.7% fewer guest cycles; most remaining work is the same frame callbacks.

The existing 64-instance input batch benchmark remains 312,216 versus 443,576
guest cycles for 16 updates, with one versus 64 evaluator entries per update.
The batched path now also checks actual reservations: zero reservations and zero
bytes, independently of unchanged retained heap size.

## Owning checks

Commands run under the repository's genuine 8 GiB gate:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c 'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' a7-test npm test -- \
  tests/machine/input_program_definition.test.ts \
  tests/machine/program_batches.test.ts \
  tests/machine/input_component_construction.test.ts \
  tests/machine/timeline_playback_range.test.ts \
  tests/machine/timeline_registration.test.ts \
  tests/machine/timeline_compile_cache.test.ts \
  tests/machine/cartlib_words32.test.ts \
  tests/studio/progression_runtime_projection.test.ts
```

The source-editor owner was also checked with the same gate:

```sh
npm test -- tests/studio/lua_program_source_commands.test.ts
```

The initial combined owning invocation passed **32/32**, with zero failures and
zero skips (37.27 seconds). The log is
`/workspace/scratch/553f35ebbae5/a7-program-definition-tests.log`.
The source-editor file's **36/36** cases also passed in the preceding invocation.
These are separate owning selections; earlier exploratory reruns are not counted
again as additional coverage.

Independent review then found the clipped-prefix wrap issue described above.
After fixing its event/tag/child owners and adding a real wrap regression, the
direct owning command passed **3/3**, with zero failures or skips (10.09 seconds):

```sh
npm test -- tests/machine/timeline_playback_range.test.ts
```

The same genuine 8 GiB gate was used. The result is retained in
`/workspace/scratch/553f35ebbae5/a7-program-prefix-tests.log`. The complete machine
integration subsequently passed **1,834/1,834**, with zero failures and zero
skips, with all four native comparison runners enabled. It includes the three
current prefix cases; these counts overlap the owning selections and must not be
added together as unique tests. Its log is
`/workspace/scratch/553f35ebbae5/a7-gc-machine-integration.log`.

Tests cover explicit replacement after helper
rebinding, per-owner state paths/latches/players, queue delivery order, structural
batch barriers, keyboard overlap and independent reset, cache collection,
independent playback prefixes, loop/seek/completion boundaries, actual Pietious
meter code and Studio readback without advancing the guest. They do not measure
the Mini's wall-clock performance.

## Production builds

The current BIOS, host overlay atlas, headless tooling and four affected carts
were rebuilt through the existing npm-gated entrypoints. `node --import tsx`
executes the same builder sources without the standalone tsx launcher's IPC
server. Every command below used the same `unshare`/read-only-cgroup prefix shown
above; the repository gate verified the real 8 GiB kernel limit.

```sh
npm run test:exec -- node --import tsx scripts/rompacker/rompacker.ts --mode bios --skiptypecheck -respath ./machine/bios/res --debug -O3 --force
npm run test:exec -- node --import tsx scripts/render/generate_host_system_atlas.ts
npm run test:exec -- node --import tsx scripts/products/product_builder.ts --target node-headless-tooling --debug --force
npm run test:exec -- node --import tsx scripts/rompacker/rompacker.ts --mode rompack --skiptypecheck -romname pietious --debug -O3 --force
npm run test:exec -- node --import tsx scripts/rompacker/rompacker.ts --mode rompack --skiptypecheck -romname starcatch --debug -O3 --force
npm run test:exec -- node --import tsx scripts/rompacker/rompacker.ts --mode rompack --skiptypecheck -romname nemesis_s --debug -O3 --force
npm run test:exec -- node --import tsx scripts/rompacker/rompacker.ts --mode rompack --skiptypecheck -romname cartlib_test --debug -O3 --force
```

All builds passed. Debug source metadata is retained independently of O3 guest
optimization. The forced ROM builds reported these immutable artifacts:

| Target | Build time | Artifact |
| --- | ---: | --- |
| BIOS | 4.1 s | `889bc425d38695731d677791cdac079974bde49cdb5f9ab3e06e3fed0175f2a2` |
| Pietious | 15.2 s | `5ea4b95d757b52d8d3142f645ff3853d91eed23924b98631b0284a466b5bb984` |
| Starcatch | 10.8 s | `31ad1064bbe75062ea82de216911a08aa9b1ae5f80123127ffc82e1619f69620` |
| Nemesis S | 12.0 s | `600dd385a89f44dce7e742547dba2bb9ceb228245d6776abc98fa709d08f1345` |
| cartlib_test | 5.0 s | `c6d872e466dd3757dec3f2e13b19b3cfd86aca7e382e0f0748042ebbf0dc1ef2` |

Build logs are retained under `/workspace/scratch/553f35ebbae5/` as
`a7-gc-bios-build.log`, `a7-gc-host-atlas-build.log`,
`a7-gc-headless-build.log`, and `a7-gc-<cart>-build.log`.

## Real cart scenarios

The rebuilt headless tooling booted those fresh ROMs through the existing
`headless:test`/Studio scenario owner. All **8/8** selected cases passed, with
zero failures or skips. This is separate production-cart coverage, not an
additional full machine-suite run and not a native-C++ or Mini timing claim.

| ROM | Test file under `tests/carts/` | Selected case | Observed contract |
| --- | --- | --- | --- |
| Pietious | `pietious/pietious_program_definition_assert.lua` | `shared_seal_admission_and_retained_hud` | Two real seals admit their final owner's distinct commands, share one definition/evaluator, and retain separate mutable bindings; real health/weapon events retain both HUD programs/options, including an interrupted health animation. |
| Pietious | `pietious/pietious_spyglass_input_assert.lua` | `spyglass_input` | A real physical key reaches the shared player input program and preserves the effect's custom-gate result. |
| Pietious | `pietious/pietious_scene_order_assert.lua` | `authored_order_preserves_roles` | Reordered authored members still bind the final HUD/player objects and the player's spawn anchor. |
| Starcatch | `starcatch/starcatch_assert.lua` | `real scenes, 3D arrival, movement and ActionEffect fire` | Actual scene teardown/construction, 3D arrival, audio, physical movement and held-fire cooldown. |
| Nemesis S | `nemesis_s/nemesis_s_intro_input_assert.lua` | `intro_confirm_is_not_a_story_confirm` | A held intro confirmation does not skip the following story; a new press advances to title. |
| Nemesis S | `nemesis_s/nemesis_s_pause_assert.lua` | `input_pause_retains_simulation_and_music` | Two-player input pauses and resumes the retained scene, clocks, player state and music. |
| cartlib_test | `cartlib_test/input_keyboard_sequence_assert.lua` | `keyboard_sequences` | Real keyboard edges preserve overlapping prefix matching, reset and submit-on-Enter behavior. |
| cartlib_test | `cartlib_test/world_mutation_boundary_assert.lua` | `publication_includes_lifecycle_completion` | A published structural boundary includes completed object/component lifecycle work. |

These commands used the same 8 GiB namespace prefix above:

```sh
npm run headless:test -- pietious tests/carts/pietious/pietious_program_definition_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/pietious-program
npm run headless:test -- pietious tests/carts/pietious/pietious_spyglass_input_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/pietious-spyglass
npm run headless:test -- pietious tests/carts/pietious/pietious_scene_order_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/pietious-scene-order
npm run headless:test -- starcatch tests/carts/starcatch/starcatch_assert.lua --case 'real scenes, 3D arrival, movement and ActionEffect fire' --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/starcatch
npm run headless:test -- nemesis_s tests/carts/nemesis_s/nemesis_s_intro_input_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/nemesis-intro
npm run headless:test -- nemesis_s tests/carts/nemesis_s/nemesis_s_pause_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/nemesis-pause
npm run headless:test -- cartlib_test tests/carts/cartlib_test/input_keyboard_sequence_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/cartlib-keyboard
npm run headless:test -- cartlib_test tests/carts/cartlib_test/world_mutation_boundary_assert.lua --ttl 240 --capture-dir /workspace/scratch/553f35ebbae5/a7-gc-captures/cartlib-world
```

The result logs are `/workspace/scratch/553f35ebbae5/a7-gc-<scenario>-scenario.log`,
where `<scenario>` is the corresponding capture-directory leaf. The Starcatch
case also captured its title, arrival and gameplay frames. No production source
correction was required by these builds or scenarios. The new Pietious scenario
is retained as a regression for the actual prefab and HUD composition.
