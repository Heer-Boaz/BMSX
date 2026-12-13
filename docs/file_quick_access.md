# File Quick Access query policy (A06)

The shared picker and its match presentation stay unchanged. This slice concerns
file resources, not symbol resolution.

## Production reference and contract

VS Code at `7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca`:

- [`scoreFuzzy`](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/base/common/fuzzyScorer.ts#L25-L268)
  scores ordered character matches, adjacency, case, word/path boundaries and
  restores their positions. This implementation has no 128-character cutoff.
- [File item scoring](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/base/common/fuzzyScorer.ts#L420-L566)
  distinguishes a full path, basename prefix/name and broader path match. Every
  query term must match. A path query does not acquire a basename-only shortcut.
- [`isPatternInWord`](https://github.com/microsoft/vscode/blob/7f59d5e01a7fafeba8e83cdfd9d8493f2beeeaca/src/vs/base/common/filters.ts#L631-L644)
  rejects impossible ordered matches before entering the scoring matrix. This
  is a matching proof, not a timeout, result cap or heuristic omission.

BMSX retains the recurrence's matrix and result positions, normalizes text once
at admission/query, and computes each candidate once rather than scoring again
inside sort comparisons. Match positions are converted by the search-text owner
to original path offsets, then published through the existing Quick Input span
contract. No renderer-side matcher, extra full workspace scan or score hash cache.

The file provider retains original `RuntimeResource` values, including domain.
Its catalog is already owned and ordered by the runtime source service. Equal
paths from different domains remain distinct selectable items. The displayed
path occurs once; kind/domain metadata is context, not another filename.
File queries match names/paths, not incidental kind/domain display strings.
Commands and reference/location choices retain their separate explicit policies.

Symbols are a later A06 provider slice. Neither a fuzzy string match nor a
matching filename proves semantic origin, call-target completeness or safe
graph restructuring.
