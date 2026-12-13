# Pointer gesture ownership during source navigation

## Failure and live owners

A held Behavior Lens double-click initially opens the correct source range,
then later frames move the cursor elsewhere. The existing headless lens test
checks immediately after activation; extending the hold by four frames fails
on the unchanged product: expected `144:5`, observed `111:12`.

The host `PointerInput` already publishes event-latched `justpressed` and
`justreleased` flags once per host poll. The IDE instead reconstructs primary
edges from a second `pointerPrimaryWasPressed` value. Individual views update
that value, and code activation/source selection clears it. The remaining
physical hold therefore becomes a new press in the destination. That press
can start a selection, explaining both wrong cursor positions and spurious
selected text. Secondary/auxiliary handling has the same duplicate ownership.

## Contract before implementation

- `hosts/common/input/pointer.ts` remains the sole producer of physical button
  levels and edges. Its current-frame consumption belongs to input routing,
  not a new press/release history.
- `ide/input/pointer/buttons.ts` projects those edges into the existing
  workbench dispatch mask. It does not infer edges from view-local booleans.
  Held buttons, consumed frames, editor activation and source navigation cannot
  synthesize a press. A release/press within one poll remains visible.
- The IDE retains actual gestures: code selection, click count, tab drag,
  scrollbar drag and property-field selection. Cancelling a gesture never
  modifies physical input. All former button-history writes are removed, not
  relocated behind another state object or repaired at individual links.
- Code selection is ended by release, source selection and editor/input
  changes. Destination ranges still come directly from semantic or lens source
  owners. No corrected offsets, delayed cursor writes, repeated navigation,
  behavior-specific checks or timeout-based click suppression are introduced.
- This is host/workbench input work. Machine input registers, guest values,
  cartridge code, compiler semantics and C++ do not change.

## Production references

VS Code's [mouse handler](https://github.com/microsoft/vscode/blob/4603a7f7b9102fb602967c9518ac60acddd735a6/src/vs/editor/browser/controller/mouseHandler.ts#L303-L347)
starts a selection gesture from an actual down event; its
[MouseDownOperation](https://github.com/microsoft/vscode/blob/4603a7f7b9102fb602967c9518ac60acddd735a6/src/vs/editor/browser/controller/mouseHandler.ts#L442-L525)
owns continuation and cancellation separately. Its
[ClickLinkGesture](https://github.com/microsoft/vscode/blob/4603a7f7b9102fb602967c9518ac60acddd735a6/src/vs/editor/contrib/gotoSymbol/browser/link/clickLinkGesture.ts#L165-L208)
tracks the originating gesture and resets link state on model/selection changes
rather than manufacturing input. BMSX consumes its existing polled event
representation instead of copying DOM listeners or changing every command to
mouse-up to conceal the duplicated edge state.

## Required evidence

Prove canonical definition/source ranges separately from physical navigation.
Hold the activating pointer across several host frames, test the next real
click/drag, and compare keyboard, Ctrl-click, context menu and lens links.
Include the actual Nemesis `fire_salvo_effect_id`/`sneeuwpop` and Pietious
`move_out_backward` sources. Existing menus, pickers, pane switching, drag
cancellation and Studio execution/source workflows must still pass.

## Deferred test ownership follow-up

The real-cart regressions below reproduce the reported failures, but fixed
Nemesis/Pietious paths, line numbers and behavior definitions are not a durable
Studio test contract. Revisit the generic Studio fixture ownership separately:
stable, deliberately maintained source fixtures should prove navigation and
gesture semantics, while real-cart runs remain integration smoke tests. Do not
couple routine game authoring to frozen editor-test source positions. This is
an explicit follow-up, not additional scope for the input-owner fix.
