# Studio source tools: receipts, not filesystem authority

The workbench's `services/assistant/source_tools.ts` admits external source
requests through the existing working-copy/context/review owners. It imports no
Node process, HTTP transport, account, guest CPU, or chat pane. Codex is one
client of this capability, not a second document/history implementation.

## Ownership and protocol

- Create `WorkspaceSourceTools` **before** starting a prompt's asynchronous model
  work. It owns one `WorkspaceSourceContext`, not a context refreshed on each tool
  invocation. Any intervening model/dependency/catalog change retires that
  authority, even before the first read and even if ordinary Undo restores bytes.
- `studio_list_sources` enumerates authored text resources without reading files
  or opening views. Each descriptor names its admitted `contextId` and resource
  path, independently of physical system/cartridge domains. `textFileMode` belongs to the shared text-file admission
  owner; binary/cooked assets have no source-writing capability.
- `studio_read_source` resolves through the explicit `EditorTextModelService`.
  Existing unsaved models win; unopened Lua, YAML and AEM use the ordinary source
  admission path. Concurrent/repeated reads coalesce to one immutable receipt and
  cached source string. Reads create no Save/Undo boundary or hidden code input.
- `studio_read_diagnostics` requires one of those source receipts. It asks the
  existing `ResourceDiagnosticsService` to finish its pending batch and returns
  that resource's exact revision, coverage and markers. Problems and the tool
  consume the same result, including unsaved source. No new parser, hidden code
  tab, build or guest execution is involved. Rows/columns are zero-based UTF-16
  source positions. Unsupported/pending/failed is not a clean result; only a
  ready result with no markers means no reported problems. Listing sources never
  claims anything about unopened/unrequested diagnostic coverage.
- Resource handles and read receipts belong to a unique prompt context. A path
  is just a label. Neither filesystem paths, matching path/version numbers, nor
  receipts from an earlier connection can authorize reads/edits in this context.
- `studio_propose_edits` requires actual read receipts and exact original-source
  UTF-16 offsets. Every edit includes the exact deleted text. The external
  protocol boundary rejects wrong types, extra fields, missing receipts, duplicate
  files, out-of-range/overlapping/unsorted edits and mismatched expected text.
  It never searches for a near match, coerces offsets, repairs source or falls
  back to cooked data. These checks do **not** enter the text model/history path.
- The complete admitted edit set produces one `WorkspaceEditProposal`. The tool
  response says **review-required** with an opaque review identifier, never
  applied/saved/installed. This identifier grants no source authority. The caller
  hands the proposal to the ordinary `WorkspaceEditReviewInput`. Only visible
  explicit Apply owns the shared-history mutation. Save is a separate explicit
  operation requiring fresh source receipts after Apply, not a review bypass.
  Build/run/test keep their own owners and outcomes.
- The conversation snapshots outstanding review states on the next explicit
  user prompt. The provider sees actual owner observations, not a guessed result
  or another automatic inference turn. The tool itself completes immediately;
  review does not depend on a waiting model/tool call. Applied does not mean
  saved or still present after Undo. The next prompt must read fresh source
  receipts before proposing further changes. Account/connection retirement clears
  these observations; retained transcript previews are not replay authority.
- Proposal construction transfers the captured context exactly once. Ending the
  inference turn releases reading rights but leaves an already offered review
  pending. The connection's AbortSignal remains linked to that review until
  Apply/Discard/Close/staleness. Disconnect retires pending edit rights, without
  disposing the shared source documents. Callers also dispose untransferred
  reading contexts on interruption or prompt completion.
- `studio_save_source` uses the same `TextFileSaveService` as ordinary Ctrl+S.
  It accepts only the exact current receipt's model. Local persistence, project
  provider acknowledgement and explicitly requested installation remain distinct.
  Admitted writes finish even when a prompt is retired; no cancelled reply is
  sent to a newer conversation. Later typing stays dirty.
- `studio_read_source_status` reads dirty state, the shared installed-source
  comparison and the Save owner's latest operation. Pending, failed, locally
  saved and project-acknowledged are different evidence. `matchesCurrentSource`
  compares the historical saved snapshot with the current receipt; neither a
  saved model nor a connected provider implies current project-file equality.
  The latest acknowledgement belongs to the model's Save owner, not the prompt,
  and includes ordinary manual Saves. See [source lifecycle](studio_source_lifecycle.md).

`source_tool_protocol.ts` owns the external schema/argument conversion, using the
shared external argument-object admission in `tool_input.ts`. Consumers
use admitted editor edits directly. Text-file resolution now takes its concrete
model owner explicitly for ordinary restoration and source-view callers too.
`WorkspaceSourceContext` also checks replacement of the complete resource
catalog, so YAML/data resource replacement cannot escape Lua-only invalidation.
Diagnostic transport projections are retained against the resource-result
identity; repeated reads do not copy the marker array or recompute analysis.
Source admission is rechecked after diagnostic publication because ordinary
listeners can synchronously edit source. Dependency changes retire the whole
prompt context even when the requested file's own version is unchanged. A
diagnostic read cannot refresh an old receipt or rearm a transferred proposal.

Before this capability was exposed, a reproduced global-project ownership leak
was repaired at the [shared semantic registry](studio_resource_context.md#follow-through-semantic-projects-belong-to-their-document-owner).
Diagnostics now analyze their actual model owner, not matching global editor
paths. Ordinary code, visual views, highlighting and Rename share that correction.

The separate [test evidence capability](studio_test_evidence.md) consumes recorded
results, not current source receipts. A result handle never authorizes a proposal
or refreshes this source context after an edit.
