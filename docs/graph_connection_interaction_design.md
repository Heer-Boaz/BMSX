# Shared graph connection interaction

## Scope and production references

This is the shared control prerequisite for FSM endpoint authoring, not a new
retarget command. Lua, source admission, shared-consumer acceptance, text edits
and selection history remain contribution/document responsibilities. There is
no mutable graph topology, guest patch, second history or per-frame layout.

The interaction follows two inspected production implementations:

- [Godot AnimationStateMachineEditor](https://github.com/godotengine/godot/blob/4cefd60f5a3d733506cb557d6cd26263b3fbd17f/editor/animation/animation_state_machine_editor.cpp):
  latch the particular transition and moving endpoint at press; retain the
  opposite endpoint; draw a provisional connection; reconnect only on release.
- [XYFlow EdgeUpdateAnchors](https://github.com/xyflow/xyflow/blob/0a1f9575b25679f2880175de8d3eae21aedde921/packages/react/src/components/EdgeWrapper/EdgeUpdateAnchors.tsx)
  and [XYHandle](https://github.com/xyflow/xyflow/blob/0a1f9575b25679f2880175de8d3eae21aedde921/packages/system/src/xyhandle/XYHandle.ts):
  explicit source/target capabilities and endpoint hit anchors, one threshold/
  capture lifecycle, transform-aware pointer movement, auto-pan and admitted
  target feedback. Ordinary edge selection is not a reconnect gesture.

We do not copy their domain restrictions (BMSX permits self/parallel outcomes),
DOM pointer loops, fallback handles, immutable per-motion state copies or
Godot's iterative per-pixel rectangle clipping. The existing BMSX pointer
capture service remains the physical release/cancel owner. The inspected local
aigen canvas likewise distinguishes port drags from ordinary wire selection;
it is a UX reference, not a source-authoring contract.

## Owners and representations

| Owner | Contract |
| --- | --- |
| Graph model | Immutable layout-generation nodes, edges, routes and directedness. Directedness is not inferred from whether a degenerate route currently has an arrow. |
| Drag source | Advertises source/target/both handles for the selected edge, or none. This is a current, constant-time capability query, not a source-analysis scan. `begin` receives the latched item or exact edge/end only after the physical threshold. |
| Graph control | Selected-edge handle hit priority, press identity, threshold, capture, host-time auto-pan, wheel movement and cancellation. A disappearing capability cancels even a pending press. Handle clicks never become source-navigation double-clicks. |
| Contribution session | Current-source/read-only admission, candidate semantics and one accepted `drop`. An admitted connection target is a current graph node; no target means no drop. The control does not infer connectivity or resolve Lua. |
| Connection preview | One retained four-coordinate provisional line and arrow buffer per gesture. The opposite layout endpoint is fixed. A rejected pointer remains free; an admitted node snaps to its measured header boundary. No future ELK route is predicted. |
| Graph geometry | Shared arrow writer for published routes and retained previews. Header snapping uses a constant-time center ray, with a zero-length ray remaining a zero-length line. |
| Renderer | Original dragged route/labels are suppressed; provisional lines precede card headers; explicit endpoint handles follow headers. Existing clip, tiny font, overlay commands and retained quad storage, on all three browser backends. |

Handle geometry is in graph-canvas pixels, independent of viewport scrolling.
The painted square has radius three pixels, with a five-pixel hit radius.
Target is painted and hit above source when endpoints coincide. Pixel rounding
applies to handle-square centers. Routes/previews retain fractional layout and
pointer coordinates directly, like the existing polyline renderer; rounding
only the moving endpoint would create a direction for a center-coincident
fractional ray. None of this changes a machine register/fixed-point ABI.

A stationary drag repeats no hit/admission/geometry work. Moving buffers are
updated in place; no per-motion arrays, objects, font measurement or layout.
Arrow direction/visibility is separate from its six-coordinate buffer; a
zero-length route never shrinks and regrows the gesture's backing storage.
Selected-handle state is replaced only when edge/capability changes. Preview
targets are refreshed after scroll and on the actual physical release. Leaving
the graph removes admission, not the pointer's position; losing viewport/input,
opening a modal, blur, detach, changed selection/model/source or Escape cancels.
Capture and preview detach before the contribution is allowed to edit/navigate.

## Integration boundary

BT sibling insertion retains its existing node ghost, marker and source edit;
it does not gain reconnect semantics. A domain-free contribution exercises the
new connection protocol through the real editor pane, pointer capture and
384×288 renderer. That is not evidence of an FSM retarget UI or Hot Resume.

The concrete FSM slice now connects current-source/read-only capability,
proven literal/return selection, shared-consumer review and existing edit/history.
Its physical drag, Source, Undo/Redo and Save/Hot Resume workflow is separate
from this domain-free control proof; see the executable workflows in
[`../tests/conformance/behavior_graph/README.md`](../tests/conformance/behavior_graph/README.md#fsm-endpoint-authoring-and-impact-review).
