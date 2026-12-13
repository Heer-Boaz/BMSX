# Symbol Quick Access query policy (A06)

Lua symbol discovery, declaration identity, source-generation disposal and
navigation remain with their existing owners.

## Reference and boundary

VS Code at `7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca` uses a different
[`fuzzyScore` recurrence](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/base/common/filters.ts#L683-L931)
for symbols than for files: prefix/case/boundary bonuses, gap penalties and
forward/backward alignment. Its `scoreFuzzy2` entry point permits a weak first
match and boosts a full match. A successful score can be zero or negative;
`undefined` is the no-match result, not a value to normalize or repair.

Both its [document](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/editor/contrib/quickAccess/browser/gotoSymbolQuickAccess.ts#L250-L358)
and [workspace](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/workbench/contrib/search/browser/symbolsQuickAccess.ts#L94-L183)
providers first try the complete whitespace-normalized query on a symbol. A
workspace query can then match its first word on the symbol and require the
remaining words in the container/file label. This is not a search over kind,
line number and all incidental display strings.

BMSX already displays the qualified `LuaSymbolEntry.path` as its symbol label.
That remains the symbol search text; no path splitting invents a new semantic
container. Document choices use that label. Workspace choices additionally have
the actual source path as their description and qualifier text. Equal scores
preserve the source catalog's ordering and distinct original declarations.

The scorer belongs to `ide/common`, not the compiler or a visual graph feature.
It retains matrix/position storage, uses the recurrence's minimum/maximum match
bounds and has no inherited 128-character truncation. Providers publish actual
display-field spans using the existing search-text and Quick Input owners. No
per-query semantic workspace search, debounce hiding query cost, generic cache
framework or second navigation/catalog layer is introduced.
