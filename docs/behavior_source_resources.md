# Behavior source locations own their resource

2026-09-12; live baseline `bbcb4eb91`. Follow-up to B04. This is the
resource/range part, not permission to feed unresolved foreign syntax into the
existing local recognizer or to close B03/B06.

## Reference and live boundary

- [VS Code FileReferences/FilePreview](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/editor/contrib/gotoSymbol/browser/referencesModel.ts): a location is a resource plus range; previews read that resource's model. Model references belong to the result lifetime.
- [VS Code DecorationsManager](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/editor/contrib/gotoSymbol/browser/peek/referencesWidget.ts): decorations are installed and mapped only in their owning model, not whichever editor is active.
- [Roslyn ValueTrackedItem](https://github.com/dotnet/roslyn/blob/0c14b7cb5e382318c4322e29e045f48b11c641ca/src/Features/Core/Portable/ValueTracking/ValueTrackedItem.cs): source text, document identity and span travel together; symbol/value identity does not replace source identity.
- [Roslyn DocumentState](https://github.com/dotnet/roslyn/blob/0c14b7cb5e382318c4322e29e045f48b11c641ca/src/Workspaces/Core/Portable/Workspace/Solution/DocumentState.cs): content/tree versions identify retained inputs independently of the complete semantic model. BMSX uses owner-produced, process-local revision identities, not serialized compiler objects or source-text comparisons.

The live Lens already navigates with `LuaSourceRange.path`, but its source index,
bookmarks, FSM proof markers and inspection excerpts all accept one unrelated
`TextBuffer`. Equal offsets in two files can therefore collide. Navigation
bookmarks and popup lifetimes observe only the registration's working copy.
Those contracts must change before broader origin recognition is connected.

## Contract

- `EditorTextModelService` remains the resource-keyed working-copy owner. No
  shadow text store and no model or editor tab constructed by a language query.
- The retained source index resolves each referenced path once through the
  contribution's workspace context, groups mapped ranges by the actual model,
  and releases tracking/subscriptions on its final lease. It does not dispose
  shared or dirty working copies.
- Tracked locations retain `ResourceIdentity` beside their half-open UTF-16
  offsets. Equality, correspondence, edit mapping, Undo selection and live
  navigation compare that identity, not just offsets or a file basename.
- Lua line/column conversion and text previews select the owner model from the
  source range. A callback's binding and body may use different models. The
  existing text-change mapper still owns coordinate movement.
- Source documents retain lightweight binder-file revisions used to build their topology, not full binder lookup tables. The semantic producer assigns the revision; the Lens never invents a parallel version counter. The cache records a workspace revision rather than pinning an entire old workspace snapshot for every hidden input.
  With [written-source recognition](behavior_written_sources.md), a new workspace
  snapshot invalidates the document: checking only previously found providers
  misses negative lookups and writers elsewhere. The retained file list names
  displayed source owners, not a complete query-dependency certificate.
- This read-many contract does not silently broaden a source edit into a
  workspace edit. The follow-through [composite source contract](editor_composite_sources.md)
  supplies B03/B06 write-targets for imported ActionEffect fields and BT edits
  within one provider. [FSM initial/path edits](state_machine_source_ownership.md)
  now use their actual provider models too, including editable callback returns.
  Moves between files remain separately gated.

## Proof required

Independent two-resource fixtures: deliberately different UTF-16 prefixes,
equal offsets in different files, binding/body split, provider-only edits and
Undo, hidden inputs, navigation copies and released generations. Reads must not
dirty either working copy. Ordinary Source/Back and all three browser renderers
remain regression gates, not proof that the multi-file recognizer is complete.

Review neighbouring popup invalidation and edit admission as part of the slice;
do not preserve their one-buffer assumption merely because existing tests pass.

## Review corrections

- Restoring FSM evidence from Back previously shared its mutable markers with
  the navigation entry. A subsequent edit could move them twice, or continue
  changing a disposed history entry. Restore now copies coordinate values at
  the history-to-selection boundary; ordinary live reconciliation retains its
  own markers. The browser proof includes Back, another edit, Source and Undo.
- Reusing unchanged binder syntax after delete-all/Undo could also reuse an
  index whose mapped markers had collapsed. Model edits invalidate that lease;
  another acquisition builds fresh ranges. Releasing an older hidden lease
  cannot delete the replacement's cache entry.
- Context menus, detail popups and navigation observe all contributing models.
  Prepared BT/FSM gestures retain the source-index generation. Their existing
  single-document edits are not silently permitted to write foreign ranges.
- Source mementos fingerprint the primary and dependency models. Equal primary
  bytes do not authenticate provider positions. The serialized format changes;
  no old-session compatibility reader or automatic storage deletion is added.
- The first implementation retained entire `FileSemanticData` objects and a
  complete workspace snapshot per cached document. Paired profiling exposed
  unnecessary retention. Only small producer-generated revision identities
  remain. Resource correspondence also stopped encoding a new domain/path
  string for each node: the workspace path index selects candidates and the
  full resource/range comparison proves correspondence.
