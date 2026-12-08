# ActionEffect authored property editing

2026-09-12, live baseline `ceb675ace`. B06 follows the written-source consumer;
it does not invent cartlib metadata, evaluate expressions or close B04's broader
API/call-context work.

## Reference and owner contract before implementation

- [VS Code settingsTree](https://github.com/microsoft/vscode/blob/a8f49160195d9e967d2d51e8544dc895207518e7/src/vs/workbench/contrib/preferences/browser/settingsTree.ts)
  separates typed value controls from complex values' source-editor route.
  Element lifetimes dispose editors; setting updates are not user changes.
- [Godot EditorPropertyText](https://github.com/godotengine/godot/blob/c24bf5d933c53d9477d5e82c51403856a9e7da62/editor/inspector/editor_properties.cpp)
  likewise separates the line edit, programmatic property refresh and emitted
  property edits. BMSX must use its text-model Undo rather than Object mutation.
- The existing IntegerInput already owns draft history, InputEdit commit before
  Save, blur, Escape and the actual TextField. Generalize that control for the
  second real consumer, retaining the integer parser at its value boundary.
  Reuse SingleLineFieldViewport/render for long expressions and pointer offsets;
  no new text buffer, invisible draft-success stubs or per-frame parsing.

## Product boundary

An explicit **Edit Property** action edits an existing authored value expression
or requirement entry. Selection, Details and Source never write. Single-line
expressions use an in-place value cell bound to their actual written model;
multiline expressions open their real source editor. The follow-through
[composite input contract](editor_composite_sources.md) now supplies Save/dirty
and source history for imported property cells too, without making the
registration file their write target. No missing defaults/fields are
fabricated. Aliases remain references unless the user explicitly replaces them.

The language layer parses a submitted expression with an end-of-input contract
and checks its lexical field boundary. A trailing line comment must not swallow
the original separator or neighbouring fields. This validates human text, not
cartlib-produced values. It does not prove a callback's type or expression purity.
The field's existing expression range owns one lossless replacement; surrounding
trivia and referenced initializers stay unchanged.

The contribution retains the exact field and source generation for the draft.
Invalidation/detach cancels it; accepted edits use ordinary working-copy Undo.
Escape discards; invalid Enter keeps the draft; valid blur or Save commits once.
Focus-local Undo edits the draft until it is accepted. Code Undo then restores
the authored source and the property selection. Imported read-only source stays
read-only through its normal editor input.

## Required evidence

Independent fixtures for expressions, booleans, strings/tags, aliases, partial
tables, multiline/foreign source routes, syntax errors/trailing comments,
invalidation, read-only, exact trivia and one source Undo/Redo. Physical Studio
cell edit/cancel/draft Undo/Save/Source on all three renderers; existing Scene
integer controls must retain their focus and Save behavior. Measure retained
draw separately from user-triggered parsing. No machine/C++/cartlib changes.
