# BT source reparenting

2026-09-12; builds on `aaa45e955` and the existing source transfer/relocation
owners. This implements the same-document part of B03, not cross-file Undo,
factory-instance editing or completion of B04's API-identity work.

## Owners and interaction

- [LimboAI TaskTree](https://github.com/limbonaut/limboai/blob/3f14ea4c26911e8b8e30c6bcdb575fc589a59deb/editor/task_tree.cpp)
  normalizes between/on-item drop sectors to a parent and insertion position.
  [Its editor](https://github.com/limbonaut/limboai/blob/3f14ea4c26911e8b8e30c6bcdb575fc589a59deb/editor/limbo_ai_editor_plugin.cpp)
  checks ancestry and records the operation in ordinary Undo. BMSX uses the
  same distinction, adapted to its top-down graph: side sectors insert beside
  a node; the middle sector appends to its compatible authored list. An empty
  parent is a destination and an only child is a drag source.
- The graph control owns pointer capture, cancellation, edge scrolling and
  coordinate transforms. The contribution owns list roles, source topology and
  lexical relocation. A box means inside a parent; an insertion line means
  before/after a member. Feedback never changes source or layout.
- `BehaviorTreeTransferAnalysis` is retained for one gesture. A compatible
  target must be in the same write resource, outside the travelling syntax,
  acyclic, and preserve free bindings. Shared constructors use their actual
  recognized list consumers, not just visible ancestry. No generated weight,
  default node, child-to-choice conversion or inferred missing list.
- Dropping across lists opens the existing source-edit review. It names the
  travelling expression, source/destination list uses, and eager source reads
  and operations. This is a **written-source move**, not a promise that changing
  initialization order preserves other runtime behavior. Alias initializers
  stay where they were; inline initializers travel. Review cancellation changes
  no bytes. Dependency invalidation closes the review. Removing the only random
  choice explicitly warns that the current cartlib evaluator cannot execute the
  resulting empty selector; a source editor does not fabricate a replacement.
  Empty sequence/selector behavior follows `cartlib/behaviour_tree/node_program.lua`.
- The language owner enumerates potential evaluation in the expression, stopping
  at function bodies as [Closure Compiler's AstAnalyzer](https://github.com/google/closure-compiler/blob/master/src/com/google/javascript/jscomp/AstAnalyzer.java)
  does. It does not invent a purity verdict, execute code, or classify a known
  callback body as eager execution. Lexical relocation still examines captured
  free bindings in those bodies.
- The existing lossless field-transfer owner moves text and trivia, returning
  the exact inserted field range. One text-model operation owns removal,
  insertion, Undo and Redo. Edit-associated source bookmarks use the selected
  destination occurrence and travelling suffix, not a child rank or shared
  initializer identity. Like [VS Code text drag](https://github.com/microsoft/vscode/blob/a8f49160195d9e967d2d51e8544dc895207518e7/src/vs/editor/contrib/dnd/browser/dnd.ts),
  cancellation and history stay with existing editor owners.

## Proof required

The later [composite source-input slice](editor_composite_sources.md) also
admits these operations inside an imported provider. Drag/review/history use
that provider, not the registering file. Moves **between** different source
files remain rejected pending cross-resource binding admission.

Independent fixtures: deeper/shallower moves; only child into empty parent;
weighted choice retained whole; shared-list occurrences; cycle, shadow and
foreign-resource refusal; evaluation phase; source invalidation during review;
one Undo/Redo with selection; no mutation during hover. Real pointer/review/
source/Undo flow on all three Studio renderers. Hover reuses its analysis and
feedback; measure gesture setup separately from retained motion.
