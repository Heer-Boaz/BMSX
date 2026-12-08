# Authored Lua API paths

2026-09-13; baseline `a9abbf521`. D1 follow-through for the existing
[declarative authoring norm](behavior_definition_inspection_design.md#4-declaratieve-authoringnorm).
This is source discovery, not a loaded-definition catalogue or runtime callee
proof. Lua remains the authored document.

## Reference and ownership correction

Inspected TypeScript's production [v5.9.3 checker](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/compiler/checker.ts):

- [`isConstantReference`](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/compiler/checker.ts#L28870-L28894)
  distinguishes binding stability from a `const` spelling. An ordinary local
  without assignments can be stable; properties require their own evidence.
- [`isSymbolAssigned` / `markNodeAssignments`](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/compiler/checker.ts#L30166-L30242)
  retain assignment information, including nested functions, rather than
  treating AST visitation order as execution order.
- [`resolveAlias`](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/compiler/checker.ts#L4270-L4293)
  caches alias results at the symbol owner, not in each editor contribution.

BMSX already has a complete per-binding written-input index. It does not need
TypeScript's AST assignment scan, control-flow implementation or symbol flags
copied wholesale. The language-specific adaptation is a lazy, file-generation
query over those existing facts, in `semantic/module_bindings.ts`.

The previous `moduleTargetBinding` tested only the immediate declaration kind.
It hid never-reassigned ordinary locals, but accepted const copies of aliases
whose values could change. Its transient name/alias maps also changed while
traversing closures and branches, which is not their runtime order. Those maps,
the redundant public alias list (no product consumer), and the qualifier flag
are removed rather than preserved behind a new recognizer.

## Producer contract

`getLuaModuleAliasTarget(file, source)` returns a **written module/member path**,
with these rules:

| Written form | Source admission |
| --- | --- |
| Direct builtin `require('module').member` | The binder's module root plus its static member path. |
| Local initialized from that root, with no other writes | Same path, whether or not the local has `<const>`. |
| Local copies and dot/literal-key member aliases | Follow the already bound declaration identity, including shadowing and function-local imports. |
| Assignment elsewhere, including a nested callback or branch | No stable import path for that binding or aliases depending on it. |
| Global/parameter inputs, builders, unknown keys or implicit result lanes | No guessed module path. Ordinary language queries and execution are unaffected. |

All written assignments are available before admission. Single-initializer
local aliases depend only on earlier visible lexical declarations; therefore
the binder's declaration order is dependency order. Each declaration is visited
once on first demand, and a no-suffix alias shares its resolved path. Raw call
and export facts contain their value sources, not derived alias answers. A
`WeakMap` keyed by immutable `FileSemanticData` retains the alias index and
source-answer memo; the same retained source may have different answers in two
file generations when a nested write is added or removed. No recursive chain walk,
workspace solver, per-call write scan, query budget or per-frame cache is added.
The 10,000-alias probe checks both stack independence and shared result identity.

This deliberately does not infer reaching definitions across assignments. Even
a const snapshot taken before a later reassignment is source-only in this
classifier. Source editing, compilation and Hot Resume are not rejected. A
flow-sensitive improvement belongs at the language owner, not in the Lens.

Module **contents** are different from a local binding: `api.run = replacement`
does not change the local's written import path. The declarative authoring norm
excludes replacing the public registration API. The path is not frozen-export
or runtime-publication evidence; a contribution must never use it for either.
`module<const>` remains a separate explicit compiler ABI declaration.

## Consumers and lifetime

Behavior Lens owns the BT/FSM/ActionEffect module paths, member names and
argument roles. Scene Editor owns its scene-library registration role. They
pass the call's raw callee source and owning file to the language query; neither
contribution reconstructs an alias chain. A colon call still has a different argument ABI and is not admitted
as a dot registration.

The existing workspace snapshot, catalog, source-document and working-copy
owners retain and invalidate their results. Adding/removing a captured write
changes discovery; Undo restores it. No live heap read, new file/resource type,
cartlib hook, machine word or C++ runtime field is introduced. These are tooling
facts, not mirrored hardware data; guest hot paths are unchanged.

## Measured query cost

Three alternating baseline/current process pairs, Node 22.23.1, no concurrent
build or browser run. Each phase uses 10 warmups and the median of 25 samples;
the table is the median of the three process medians. The same 191 Nemesis and
cartlib files contain 1,217,338 UTF-16 source units. Every run discovers the
**same 32 registrations**, including identical resource, label and line.

| Host operation | Baseline | Current |
| --- | ---: | ---: |
| Bind all files from retained parses | 78.836 ms | 79.893 ms |
| New workspace snapshot and catalog | 4.039 ms | 4.086 ms |
| Rebuild catalog on a retained snapshot | 0.173 ms | 0.154 ms |

This is not a speedup claim. It measures the admission correction without
dropping source results, not total Studio latency, peak memory or guest timing.
Actual editor updates retain unchanged binder files rather than rebinding this
whole workspace. The profiler supplies retained parse objects explicitly: the
existing 24-file parse cache cannot retain all 191 inputs, so relying on it
would also measure repeated parsing. The preliminary runs did that and are not
the binder-only measurements above.

## Explicit API reexports (follow-through from `2737af288`)

The binder publishes the raw `ModuleValueEntry.source`; the immediate reexport
is derived by `getLuaModuleAliasTarget` from the same completed local-write
index as callsites. `LuaModuleImportQuery`, owned by the immutable workspace
resolver, consumes that generation-owned answer. Contributions provide
their retained public module/member descriptors; no cartlib names or argument
roles enter the language layer.

The production reference is TypeScript's
[`getImmediateAliasedSymbol`](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/compiler/checker.ts#L33403-L33414)
and the cycle-aware, symbol-owned `resolveAlias` cache linked above. BMSX does
not copy CommonJS export merging or equate Lua import spelling with execution.
It matches against a requested **public anchor**: a bridge can lead to
`cartlib/fsm/library.register`, but moving that library's private implementation
must not normalize the public name away and break recognition.

Supported forms include `return require('api')`, `return api.member`, local
copies, literal-key members, and chains of these across files. A reexported
function can be called directly; it need not acquire a fictional `.register`
at the callsite. A colon call still has a different argument ABI.

Each snapshot indexes normalized module names once. Missing, ambiguous,
syntax-incomplete, bypassed or non-alias exports do not produce a forwarding
edge. Ordinary source editing and compilation remain available. Direct public
imports remain the written contract even without the library's implementation
source. These are source facts, **not frozen module values or runtime callees**.

`matchesImport` caches success/failure for each retained target descriptor and
`(module, remaining member-prefix length)`. Reexport members prepend to the
caller's path; the query matches those suffixes backwards instead of allocating
an expanded member path at every link. The traversal is iterative. Resolving
states terminate zero-member cycles; member-growing cycles consume the finite
requested path. There is no recursion limit, workspace solver, factory
execution, arbitrary cap, or expanded-path storage quadratic in chain depth.
Terminal modules already have their answer in the export index and do not get
an additional negative cache under each API. The binder finalizes its existing
export fact in place before publishing readonly file data, rather than copying
that fact into a second object.

### Scene projection and field lifetime

Behavior registration discovery and the Scene source chooser use this same
snapshot query. The chooser acquires one snapshot per execution domain per
invocation, not a fresh source context for each candidate.

Scene Editor now separates workspace revision from projection version. It
rechecks admission on a new workspace revision, but reuses the actual immutable
scene document when the consumer AST and accepted definitions are unchanged.
An unrelated edit or an equivalent reexport edit therefore does not reset
selection, layout or a focused value draft. Revocation changes the projection
even when the consumer text is untouched. Removed fields cancel their drafts
before releasing focus, so ordinary blur cannot publish an edit to a revoked
target. Command admission refreshes source targets as well.
The typed input's optional pre-commit lifecycle lets the source owner synchronize
that binding before parsing/publishing a pending draft, independently of the next
render update. Revocation cancels before releasing focus, so its reentrant blur
also cannot publish. Unchanged fields keep ordinary Enter/blur/Save behavior.

The matching view-lifetime reference is Qt's
[`QAbstractItemView::dataChanged`](https://github.com/qt/qtbase/blob/v6.9.0/src/widgets/itemviews/qabstractitemview.cpp#L3417-L3438),
[`updateEditorData`](https://github.com/qt/qtbase/blob/v6.9.0/src/widgets/itemviews/qabstractitemview.cpp#L4515-L4542)
and removal of affected editors in
[`rowsAboutToBeRemoved`](https://github.com/qt/qtbase/blob/v6.9.0/src/widgets/itemviews/qabstractitemview.cpp#L3556-L3579).
The borrowed principle is model-owned invalidation and editor lifetime, not
Qt's index representation or defensive widget checks.

API bridge files are query dependencies, not automatically composite editable
definition members. Save/Undo remain with the actual written source models.
No guest/cartlib, machine, C++ or runtime ABI changes are involved.

### Scope and evidence

This does **not** resolve table-aggregate exports such as
`return { register = api.register }`, wrapper functions, arbitrary factories,
runtime API replacement, or cross-file BT relocation. It does not implement
loaded-definition or live-instance inspection. Existing imported *definition
data* support remains separate from recognition of the registering API.

Independent probes cover all four contribution APIs, member order, direct
function reexports, private refactors behind the public anchor, ambiguous
normalized modules, bypasses, source-only cases, snapshot replacement and
provider-only Undo. A 10,000-module chain and member-growing cycles exercise
stack independence without query caps. The existing physical Studio workflows
are extended for scene draft revocation and an actually compiled FSM API bridge,
including normal Save/Reboot and Hot Resume; no new browser driver or fake ROM
is introduced.
