# Source-backed behavior graphs

The concrete BT and FSM Behavior Lens graphs consume the typed source projection.
Lua remains the document; graph cards, links and geometry are not
runtime or authored scene data. See
[the owner contract and pinned production references](../../../docs/behavior_graph_design.md).

## Independent contracts

Workspace registration admission and binding can be measured independently of
layout/rendering with the shared warmup/median harness:

```sh
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_registrations.ts cartlib carts/nemesis_s
```

The output includes every discovered registration for before/after comparison.
These are source-query measurements, not total frame or guest performance.

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/behavior_source_graph.test.ts tests/studio/behavior_tree_graph_view.test.ts tests/studio/behavior_tree_membership.test.ts \
  tests/studio/behavior_tree_edit.test.ts tests/studio/lua_table_moves.test.ts \
  tests/studio/workbench_tree_layout.test.ts tests/studio/workbench_graph.test.ts \
  tests/studio/editor_focus.test.ts
```

The shared `tests/helpers/behavior_source_fixture.ts` is authored Lua, not a
fake parser, second graph schema or generated game ROM. Tests cover:

- independent registrations in one file and distinct uses of shared subtrees;
- ordered children, parallel roles, choice weights, attachments and blackboard;
- a weighted link's **choice use**, distinct from its shared initializer/child;
- partial membership and dynamic roots without fabricated ordered endpoints;
- local list evidence independent from descendant warnings: opaque builders do
  not hide known children/choices, wrapper weights or attachment slot counts;
- source-backed node/edge selection, hidden edits, removal, Undo and pan anchors;
- variable-width/height tidy layout, asymmetry and a 10,000-level iterative tree;
- shared retained geometry, clipping, pointer capture and focus/input lifecycle.

## Separate cost boundaries

```sh
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile.ts
```

The profile measures source recognition on already-built semantic data, source-
to-card projection, tidy placement plus routes, hit testing and warm overlay
emission plus quad-stream conversion **separately**. It uses 24 and 1,024 shared
subtree uses, fully expanded (74 and 3,074 cards), each with complete source and
with an opaque child. Both shapes retain all those cards; a descendant warning
must not collapse the enclosing membership. Cold phases have 10 warmups
and 25 median samples; warm phases have 1,000 operations per sample. Font
measurement count and quad-backing identity are checked after draw warmup.
This excludes parsing, GPU upload/raster and total Studio frame time; it is not
a JavaScript zero-allocation proof or a speed guarantee for another host.

## FSM source contracts

### Initial-state authoring and actual live installation

The profiler measures cold indexing, a retained target-map lookup and explicit
edit+Undo separately. It consumes the results and checks exact source/history
restoration. It excludes parse, layout, focus routing, GPU, Hot Resume, complete
frames and heap/GC. See the [initial-state authoring design](../../../docs/state_machine_authoring_design.md)
for pinned production references, measured costs and the distinction between
definition installation and entering/resetting a living state machine.

### Existing source and graph contracts

`STUDIO-FSM-RETARGET-EVIDENCE-01` adds a separate source-operation analysis, not
an exposed command or endpoint-drag gesture:

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/state_machine_retarget.test.ts tests/studio/state_machine_source.test.ts \
  tests/studio/state_machine_selection.test.ts tests/studio/fsm_hot_resume.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_retarget.ts
```

`fsm_retarget_fixture.ts` supplies independent authored definitions and an
explicit path-plan matrix. Tests check preserved/widened anchors, exact keys,
unaddressable navigation operators, the `no_op` sentinel, shared return uses
across registrations, incomplete consumers, and byte-exact edit/Undo through
the ordinary Lua string edit owner. The real BLua/cartlib oracle compiles each
proposed descriptor and executes a retargeted callback with guards and exit/
entry handlers after ordinary definition rebind. This is not an end-to-end
retarget gesture or a new host Hot Resume proof.

The profiler separates retained-source projection, analysis+first candidate
and repeated current-candidate queries. Only current evidence is retained;
visited targets do not accumulate a plan cache. It excludes parser, layout,
pointer routing, GPU, guest execution, Hot Resume, complete frames and heap/GC.

### Retarget edit / exact proof history

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/state_machine_edit.test.ts tests/studio/state_graph_view.test.ts \
  tests/studio/state_machine_selection.test.ts tests/studio/behavior_source_bookmark.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_fsm_bookmarks.ts
```

Independent authored fixtures exercise direct and wrapped literals, identical
callback returns, shared constructors/registrations, long strings/quote style,
CRLF/UTF-16, hidden edits, immutable history values, entry bookmarks and deletion
without namesake recovery. The real Node ELK worker must discard old endpoints
and publish the exact selected proof after edit, hidden Undo and Redo.

The bookmark profiler selects the last consumer in 32/1,024 shared branches.
It separates explicit capture, pending-copy mapping and resolution through the
retained source index and exact proof matcher. Ordinary source projection,
model-event delivery, parsing, graph layout and complete edit/frame/heap/GC costs
are excluded; these are not idle-frame operations.

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/state_machine_source.test.ts tests/studio/fsm_hot_resume.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_fsm.ts
```

`tests/helpers/fsm_source_fixture.ts` contains authored Lua independent from the
carts. Its path matrix is checked both against the source binding and the real
compiled `cartlib/fsm/fsm.lua` on the existing BIOS/cart CPU harness. Expected
plans are explicit; neither implementation generates the other's expectations.
The matrix covers root/relative paths, cancelled descents, concurrent steps,
exact/_/# lookup and quoted/escaped names. Source tests also cover first-result
callback evidence, scoped aliases, guards, parent handlers, initial entries,
multiple registrations, duplicate keys, partial source and known mutation.

The implemented callback subset is inline functions and file-local `<const>`
bindings. Returns in nested functions, root entry and exit handlers are not
transition-return evidence. `no-path` describes only the returned-path channel,
not absence of imperative effects. Member/cross-file callbacks, arbitrary calls
and dynamic targets do not acquire guessed endpoints. An absent explicit initial
state does not acquire host `pairs` ordering. See the pinned reference and scope
contract in `docs/behavior_graph_design.md` before extending this subset.

The FSM profile separates whole source generation on cached semantic data from
source structure and scope/return binding. The two fixtures have 73/3,073 scopes
and 72/3,072 transition slots. It uses the same warmup/median measurement owner
as the BT profile; parsing, drawing and total Studio frame time are excluded.
It now also measures the cold reference index, input refresh with source
correspondence, and mapping just the selected proof through an insert/delete
roundtrip (1,000 iterations per sample, reported per iteration). The reference
index is built at source-generation boundaries; picker labels are built on
opening. Neither phase belongs to the lens draw/hover/pan loop.

## Concrete FSM graph and native transport

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/state_graph_view.test.ts tests/studio/state_machine_selection.test.ts \
  tests/studio/graph_layout_node.test.ts tests/studio/graph_layout_lifetime.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_state_graph.ts
```

The input tests use a real Node worker thread and the same upstream ELK endpoint
as Browser Studio. They exercise nested/concurrent scopes, shared occurrences,
parallel returns, cycles, self-loops, parent handlers, partial/unknown source,
path-to-nil selection, Undo, font changes, coalescing and explicit failure/close.
One fixture produces actual half-pixel ELK labels: the compound publication
boundary must snap to one integer canvas grid for text, bounds and reveal.
Transport tests cover native disposal, missing worker assets and registration
failure with a queued late reply. No no-op disposal or in-process host fallback.

The concrete profile has 4/37/145 scopes and 5/49/193 edges. It reports the first
layout including thread startup, then the median of five layouts on that thread.
That boundary includes source-to-card measurement, clone/transport, ELK routing
and publication, not parsing. Warm update and overlay/quad emission use 1,000
operations per sample. The viewport stays 384×288 and reveals one inner scope:
draw costs include normal culling, not emission of every offscreen card. Retained
model/buffer identities and no further font measurements are checked. These
numbers exclude GPU rasterization, total Studio frame time and physical-device
performance; the script is not a JavaScript allocation profiler.

## ActionEffect source prerequisite

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/actioneffect_source.test.ts tests/machine/actioneffect_trace.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_actioneffect.ts
```

`actioneffect_source_fixture.ts` supplies independent canonical Lua to both the
source recognizer and the actual compiled cartlib oracle. Source tests retain
all twelve supported fields, AST values without host evaluation/defaults,
requirement table/list provenance, shared constructors and distinct registrations,
computed keys, last static fields, known mutation, incomplete source and Undo.
Unrecoverable registrations are not reconstructed beyond the parser's output.

The existing component/compiler harness executes `actioneffect_phase_fixture.ts`
with the real public registration, registry and component owners. It verifies
grant-time initial cooldown, trigger admission, immediate/deferred commitment,
handler event/payload nil-versus-false semantics, periodic gate bypass,
refcounted activity and rebind preserving runtime state. This does not run in
the editor or add runtime metadata for visualization. Ordinary trace erasure
and measured hot-path/retained-heap tests remain part of that same suite.

The cold profile measures 24/1,024 registrations sharing a twelve-field
constructor (408/17,408 source nodes). It separates source generation on cached
semantic data, construction of a single typed body, and input refresh including
source correspondence (single-body timing uses batches of 1,000). These are
distinct experiments, not additive frame costs;
they exclude parsing, drawing, runtime execution and total Studio frame time.

## ActionEffect property inspector

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/workbench_property_tree.test.ts tests/studio/actioneffect_properties.test.ts \
  tests/studio/workbench_tree.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_actioneffect_properties.ts
```

The generic control tests use actual tiny-font metrics, retained tree nodes and
real overlay/quad emission. They cover bounded label/value columns, whole hittable
rows, footer clipping, navigation/collapse results, resize, scroll, gesture
identity and unchanged-frame storage/measurement invariants. The domain tests
use independent Lua, not current cart line numbers: one chosen shared registration,
all authored fields and requirement occurrences, partial/empty/removed source,
exact source excerpts (including spaces and long-string case), separate category
and source folds, hidden UTF-16 edits, Undo and no graph-engine startup.

The profile varies the chosen effect's requirements from 1 to 256 to 4,096,
keeping all twelve effect fields. It separates cold source-to-property projection
from cold column/text layout. Warm concrete-input updates, pointer hit testing and
real overlay/quad emission use batches of 1,000 (10 warmups/25 median samples).
Source analysis and Lua execution are outside that boundary. The font counter,
retained roots/rows/quad storage and never-created graph engine are assertions,
not a JavaScript heap profiler or a claim about GPU rasterization, total Studio
frame time or physical GPU performance. Run measurements without other tests.

## BT drag-to-reorder

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/pointer_capture.test.ts tests/studio/workbench_graph.test.ts \
  tests/studio/behavior_tree_edit.test.ts tests/studio/behavior_tree_drag.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_drag.ts
```

Capture points are `STUDIO: BT drag preview ready for visual inspection` and
`STUDIO: BT offscreen sibling insertion ready for visual inspection`.
Inspect payload text, insertion marker, clipping and the tiny font at the
actual 384x288 viewport. The software host exposes its real presented framebuffer;
GPU backends are captured from their actual canvas, not reconstructed geometry.

`profile_drag.ts` uses 24/1,024 siblings and measures stationary hover, stationary
capture, changing-pointer hit/admission and actual preview/overlay/quad emission
separately. One thousand operations per sample means the reported batch
milliseconds are numerically microseconds per operation. Ten warmups, median of
25; run without other tests. Retained geometry, feedback, quad backing and one
session/no stationary hit are assertions. This is not allocation profiling,
GPU raster/upload timing, full-frame timing or target-hardware certification.

## BT source removal

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/behavior_tree_removal.test.ts tests/studio/lua_table_removal.test.ts \
  tests/studio/editor_focus.test.ts tests/studio/fsm_hot_resume.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_edit.ts
```

`profile_edit.ts` separates retained membership admission, syntax-edit construction,
PieceTree apply/Undo and the concrete source-removal entrypoint plus Undo at
24/1,024 siblings. Each timing uses batches of 1,000, ten warmups and the median
of 25. The last timing includes source snapshot/cache access after each Undo,
but no semantic refresh or graph rebuild. It is not a full edit-to-visible-frame,
heap-allocation, GPU or Hot Resume benchmark. Run measurements without other tests.

## BT source duplication

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/behavior_tree_duplicate.test.ts tests/studio/lua_table_insertion.test.ts \
  tests/studio/behavior_tree_removal.test.ts tests/studio/editor_focus.test.ts \
  tests/studio/fsm_hot_resume.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_edit.ts
```

The independent fixture covers first/middle/last/sole copies, metadata, alias
versus inline/builder syntax, complete weighted wrappers, CRLF/grouping/interior
trivia, shared constructors and selection/folds through repeated and hidden
Undo/Redo. The compiled BLua/cartlib oracle proves execution order and shared
alias versus distinct constructor identity; it is not a live BT rebind test.
Common removal-admission tests also cover roots, parallel roles, attachments,
unknown/keyed/mutated lists and recovery; duplicate consumes the same evidence.

The additional `profile_edit.ts` results measure duplicate construction and the
entrypoint+Undo in batches of 100, and preconstructed PieceTree apply+Undo in
batches of 1,000, converted to microseconds per operation. All use ten warmups
and the median of 25 samples. The existing insertion owner's lexing is included;
semantic reprojection, graph layout/render, autosave and Hot Resume are not.

## BT cross-parent transfer admission

```sh
npx tsx --tsconfig tsconfig.base.json --test --import ./tests/helpers/test_setup.ts \
  tests/studio/behavior_tree_transfer.test.ts tests/studio/fsm_hot_resume.test.ts
npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
  tests/conformance/behavior_graph/profile_transfer_admission.ts
```

The independent source cases distinguish compatible shared lists from conflicting
child/choice/service/decorator roles, same-list reorder, overlapping syntax,
alias-descendant cycles, unresolved topology and actual lexical binding changes.
The compiled BLua/cartlib oracle performs admitted inward/outward transfers and
observes task order, list sizes and metadata, followed by exact source Undo.
This is not a transferred-callback Hot Resume test.

`profile_transfer_admission.ts` varies shared destination registrations from 32 to
1,024. It separates analysis plus first query, retained cache hits and source
projection without rebinding. Batches contain 100, 10,000 and 10 operations
respectively; ten warmups, median of 25 samples. Run without concurrent tests.
It does not measure pointer interaction, graph layout, complete-frame time or
heap/GC costs. The design, production references, baseline producer comparison
and remaining command/fold/live-install gates are in
`docs/behavior_tree_transfer_admission_design.md`.

## FSM endpoint authoring and impact review

`profile_fsm_drag.ts` uses real source/index owners and native-worker geometry.
It separates capability, first candidate, movement within the same header and
construction of the exact edit proposal and recognized-use evidence. Run in
isolation after tests/builds. It does not measure the retained review pane,
pointer dispatch, GPU raster, guest/Hot Resume, heap/GC or complete-frame cost.
