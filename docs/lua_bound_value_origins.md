# Bound value origins: syntax identity, not encoded source coordinates

2026-09-11, baseline `b3a98cbc9`. This is part of B04, not permission to broaden
the Behavior Lens recognizer or claim exclusive/correlated source results.

## Reference and live owner, before implementation

TypeScript's [`getNodeId` and `getNodeLinks`](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/compiler/checker.ts#L1450-L1456)
identify actual syntax nodes, while checker links belong to their checker.
Its [`DocumentRegistry`](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/services/documentRegistry.ts#L315-L340)
shares immutable source versions, not solved answers across different programs.
Those ownership boundaries are applicable here; TypeScript's mutable AST links
and entire checker are not being copied.

BMSX's binder currently manufactures `table:file|line|column`,
`expression:file|line|column`, `module-table:module` and nested receiver strings.
The query store re-hashes those keys; reconstructing a source occurrence from
one would lose the actual AST/snapshot owner. The binder can instead retain the
source object when it first creates the bound value. Unchanged file analyses
already survive workspace edits by identity.

## Representation and lifetime

- A bound owned root has an opaque numeric identity and its actual `LuaExpression`.
  Its role distinguishes the expression value from a function's implicit receiver.
  An implicit receiver is not a second written expression or runtime object.
- The binder interns expression values per actual AST node and publishes this
  immutable map with `FileSemanticData`. Repeated requests reuse the bound source;
  no process-global AST cache or source-coordinate decoder is needed.
- Root IDs are language-analysis identities, not guest words, compiler prototype
  IDs, persistent editor bookmarks or cross-snapshot solved terms. Rebinding a
  file creates new owned identities; retained unchanged file data reuses its own.
- Module export unions still belong to `WorkspaceValueIdentityIndex`. A returned
  table keeps its real constructor syntax rather than a synthetic module-table
  key. A module alias and a constructor are not the same source occurrence.
- Function-local ownership consumes those bound sources directly. Method receiver
  identity stays separate from closure identity and explicit source parameters.
- Value unioning remains value unioning. Equal literal values can still merge;
  this change does not yet preserve every written literal/assignment contribution,
  separate hypothetical call effects or establish mutation applicability.

No TS/C++ runtime edit is involved. Hot construction consumers are the file
binder, `WorkspaceValueIdentityIndex`, `SemanticTermStore.compileRoot` and
`FunctionSummaryStore` local-owner indexing. Measure both binding and querying;
an extra syntax map must not be described as a free performance optimization.

`SemanticTermStore` retains the compiled term for each raw root, using the
snapshot-local dense root index. Parameter/local ownership and identity unions
are immutable at this boundary, so their maps and classification need not be
revisited on every reference. This is not a source-object cache or a memo copied
to another workspace generation. Distinct raw roots which union to one value
still contribute their own flags when first compiled. A numeric literal compiled
after its const declaration must mark that canonical value numeric, just as a
string literal already did; the old order-dependent numeric omission is fixed.

## Required evidence

Independent repeated-expression, same-coordinate/different-snapshot, module
export, closure/implicit receiver and unchanged-file-sharing tests. Existing
generic semantic and compiled BLua oracles remain required. Paired real-workspace
and synthetic construction/query measurements must retain the same targets and
report regressions rather than hiding them with a feature cache.

## Follow-through: literal payloads, before implementation

The next producer boundary is the literal root. It currently discards the typed
`SemanticLiteralValue` and consumers identify its kind by inspecting the encoded
key prefix. TypeScript's
[`createLiteralType`, `getStringLiteralType`, `getNumberLiteralType`](https://github.com/microsoft/TypeScript/blob/c63de15a992d37f0d6cec03ac7631872838602cb/src/compiler/checker.ts#L20211-L20251)
instead retain kind/value and intern the primitive value in the checker.

BMSX will retain that existing discriminated payload directly. The identity
index can key literals by their string/number/boolean values without converting
them to strings; the term owner consumes `literal.kind`. The existing central
source-key encoding remains only where a binder path key is requested,
not as the stored literal representation and never with a Lens-local decoder.
Source equality compares typed scalar payloads with the same value identity as
the map (including equal NaNs and sign-insensitive zero), without allocating keys.
This still describes a value, not the written occurrence of every equal literal.
