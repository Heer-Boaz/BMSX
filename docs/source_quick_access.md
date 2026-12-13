# Source choices on shared Quick Input (A06)

Status: implemented and validated (2026-09-11). This slice replaces the old
symbol/reference/definition popup. Fuzzy symbol matching remains separate A06
work; match presentation follows the [workbench Quick Input owner](../ide/ARCHITECTURE.md#workbench-quick-input). Neither changes
semantic resolution or graph edits.

## Production references

VS Code, pinned at `7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca`:

- [Document symbol Quick Access](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/editor/contrib/quickAccess/browser/gotoSymbolQuickAccess.ts#L141-L228)
  retains one symbol request per invocation, filters that result while typing,
  and keeps source ranges and initial selection in the provider. Navigation
  consumes the chosen location, not the row number as a semantic identifier.
- [References controller](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/editor/contrib/gotoSymbol/browser/peek/referencesController.ts#L80-L178)
  ties results to editor/model lifetime and selects by source URI and position.
  Its Peek editor is a distinct preview surface. BMSX's current reference chooser
  is not a Peek editor and does not acquire a second editor or preview runtime.

## Live owner corrections

The old chooser uses one global `symbolSearchState`, its own field, keyboard,
pointer, hover, inline layout and renderer. Its reference and definition rows
invent `LuaSymbolEntry` values for locations which are not symbol declarations.
Its initial reference index belongs to sorted **current-file highlights**, but
is applied to a **workspace-wide, declarations-first** catalog. Those indices
are not interchangeable. Moving these representations would preserve a bug.

## Contract

- The existing `QuickInputController` owns popup, focus, capture, keyboard,
  scrollbar, release activation and rendering. No old parallel widget remains.
- Symbol choices retain the actual `LuaSymbolEntry`; definition choices retain
  `LuaDefinitionTarget`. Reference choices retain actual source ranges and line
  text from the same immutable semantic snapshot, not a live buffer from a
  different generation. No synthetic symbol, name-only dedup or range fallback.
  Descriptions retain the source path, not just its basename: equal filenames
  in different directories must remain distinguishable after the old status-bar
  source display is removed. For document symbols the file is shown once in
  the title; rows show symbol kind and position instead of repeating that path.
- Each invocation captures its actual resource domain. The existing navigation
  owner resolves the selected source in that domain, never a subsequently
  active tab's domain. Accept hides/disposes the picker before navigation.
- Source catalogs are admitted once. Query changes do not repeat workspace
  analysis. Lua model additions, changes or removals in that domain or SYSTEM
  retire the admitted results; the next invocation queries the new generation.
  Unrelated-domain edits and non-Lua resources do not retire these choices.
- Reference initial selection comes from path plus cursor containment in the
  workspace choices. A file-local highlight index is never a catalog identity.
- Literal text matching is explicit for this migration. An empty query retains
  source order and the provider's initial item. A nonempty query selects its
  best match. This is not a claim of VS Code fuzzy matching parity.
- Command admission remains the active Lua code context. No hidden last-code
  tab or guessed cartridge domain enables workspace symbols from other panes.

## Required evidence

Independent fixtures: multi-file declarations/references, uppercase and repeated
names, initial selection differing from the local highlight index, snapshot
source text, no results, source-generation retirement and listener disposal.
Physical keyboard/pointer Studio probes must cover shared focus/scrolling,
source navigation without dirtying text, Back and Undo. Retain the full Studio
and navigation gates on software, WebGL2 and WebGPU. Measure catalog/query and
idle work separately; a typecheck is neither UI nor performance evidence.
