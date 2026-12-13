# FSM edits use their actual Lua source owners

2026-09-13; D1 follow-through after `aef65b982` and compiler prerequisite
`674652ff7`. Lua remains the authored representation.

## Reference implementations

Inspected production code, not just editor screenshots:

- [Godot's transition reconnection][godot] changes the actual state-machine
  resource and records the transition and selection in shared Undo/Redo.
  Rendered endpoints are interaction geometry, not a substitute resource.
- [Qt Creator's model-to-text merger][qt] resolves property operations through
  the owning source model and text modifier, with tracked source positions.
  BMSX keeps its existing token-preserving Lua edits; it does not copy QML's
  parser, runtime instance layer or recovery policy.
- [VS Code's multi-resource editor][vscode] aggregates resource persistence and
  dirty state. BMSX's existing [composite input](editor_composite_sources.md)
  supplies that capability; this slice does not create an FSM-specific Save
  route or private history.

These are adaptations to BMSX's declarative Lua representation. They are not a
claim that those engines invert arbitrary Lua callbacks into editable graphs.

## Ownership

| Operation | Actual write owner |
| --- | --- |
| Set Initial | The parent's Lua table constructor, including insertion of a missing field |
| Retarget a direct or wrapped `go` path | The string literal at that written field |
| Retarget a known callback return | The first returned string literal at that exact return statement |
| Source / Back | The selected source proof and its file-qualified coordinates |
| Save / dirty / Undo / Redo | Existing workspace models, history and composite input membership |

The registration anchor is still the input identity and discovery source. It is
not an implicit write target. A read-only registration cannot disable editing
of a writable provider; a writable registration cannot authorize edits in a
read-only provider. Commands, pointer admission, retained drag lifetime and
review Apply all consume the actual write model's access policy.

The cold FSM source index now retains the actual retargetable literal per
outcome instead of a same-file boolean capability. Hover uses this index and the
retained model map; it does not query the workspace or scan consumers. A drag
resolves its model once. Dependency changes invalidate its source generation;
loss of the write model's access invalidates the gesture/review.

A selected definition's editable return literals can live outside its displayed
declaration nodes. Their models therefore join the composite input's Save/Undo
scope too. Merely importing a callback or querying another definition does not
add that file. Participating documents retain input lifetime: incomplete syntax
or deleting the return must not discard the file needed to Undo or Save it.
No stale AST, layout or proposal is retained as a fallback.

The existing path-binding and source-history rules remain intact: preserve
absolute/relative anchors, bind proposed paths for every recognized consumer,
reject unresolved/dangling consumers, preserve surrounding tokens/trivia and
track the exact selected return rather than its line number or edge ordinal.
Aliases and arbitrary expressions remain source edits, not permission to
rewrite a guessed initializer.

**Coverage limit:** recognized consumers are those in the current registration
source document, including its imported declarations and callbacks. This is not
a whole-workspace caller inventory. The review names both the actual proof file
and the registration source it covers; other registration files, escaped tables
and dynamic calls are not enumerated. One literal remains a shared source edit,
not a private mutation of the selected occurrence or running instance.

## Compiler prerequisite

The live imported-callback test exposed syntax-based static promotion of an
ordinary module returning a function. `674652ff7` fixes the module-contract
producer: only `module<const>` selects the static ABI. Normal returned closures
keep captures, table access, call results and runtime identity. The Studio does
not wrap them in a table, rewrite them into a different syntax or invoke them
to inspect their returned path.

All nine existing bare-function BIOS/cartlib static modules now declare their
ABI explicitly. Eight independent scalar/math modules were compiled before and
after at O0/O3: all sixteen code/constant/data comparisons match. The remaining
VRAM-region function is exercised by the rebuilt BIOS. This is specific
instruction-stream evidence, not a general performance or runtime guarantee.
