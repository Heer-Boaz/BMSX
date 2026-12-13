# Model-owned source ranges

Starting at `8d7bd6f95`. This is a B04 ownership/lifetime slice; it does not claim
that the behavior recognizer already follows imports or proves callee identity.

## References and contract before implementation

[VS Code TextModel](https://github.com/microsoft/vscode/blob/0ac867d1f00150db3a91c10edc1295eccd75c16d/src/vs/editor/common/model/textModel.ts#L1503-L1528)
updates tracked decorations before notifying content observers. Its
[decoration collections](https://github.com/microsoft/vscode/blob/0ac867d1f00150db3a91c10edc1295eccd75c16d/src/vs/editor/browser/widget/codeEditor/codeEditorWidget.ts#L2428-L2508)
own explicit removal, and its
[reference collection](https://github.com/microsoft/vscode/blob/0ac867d1f00150db3a91c10edc1295eccd75c16d/src/vs/base/common/lifecycle.ts#L682-L713)
destroys shared resources when the last reference is released. No disposal
fallbacks, single-call guards or additional string-encoded identities are copied.

Live gap: each behavior view forwards a content event to a shared source index,
which uses a version guard to avoid mapping it again for the next view. Source
positions therefore depend on feature notification order. The index also takes
an arbitrary buffer rather than retaining its actual model owner.

- `EditorTextModel` owns the live tracking of registered source-range sets.
  It maps them once, before ordinary content observers, through the existing
  UTF-16, application-order `mapTrackedTextRange` implementation. No second
  position mapper, AST/token index or source decoder is introduced.
- A behavior source index is acquired for a document generation and its actual
  text model. Views share the index, not an idempotence/version workaround.
  The index's last release removes both the model tracking registration and
  the cache entry. No old generation is retained merely because the model stays
  open. A replacement generation is acquired before releasing the previous one.
- The retained behavior input owns the lease, including when its pane is hidden.
  Closing the input releases it; reattaching a pane does not discard it. View
  callbacks still map their own selection/bookmark values and process edit-state
  restoration, but they no longer map the shared source index.
- Undo records remain immutable values. They are not live range registrations.
  Removing source still collapses its old marker; Undo does not turn an obsolete
  marker into proof that newly inserted source is the old occurrence.
- This adopts the model/collection lifetime pattern, not VS Code's complete
  decoration renderer or interval tree. The existing source-range mapping is
  linear in retained ranges per content edit, with no per-frame work. Measure
  ordinary typing with no ranges and many shared/retired diagram generations;
  do not claim asymptotic improvement or add an unneeded renderer abstraction.

Tests must exercise notification order, multiple views, multiple models,
edit/Undo/Redo/revert, complete source replacement, hidden generations, closing
one of several views and last-release cleanup. Actual Studio Source/Back and
graph edits on all renderers remain regression gates. Resource-owned multi-file
source origins and B03/B06 authoring are still separate open work.
