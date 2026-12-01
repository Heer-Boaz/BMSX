# BLua32 host-runtime recovery

Status: recovery implemented; retained scope and validation plan, 1 December 2026.
Implementation progress is recorded in [the status file](blua32-recovery-status.md).
The [source audit](blua32-host-baseline-audit.md) defines the selected repairs.

## 1. Target and scope

Build one complete product from baseline
`c6ce4c19cade0466a6879e2d218d0e53e15b7e83` (C), with its cooperating compiler,
Lua-aware CPU, JIT, runtime, IDE, hosts, carts and tests. Heap state lives in guest
RAM; Table, allocator and GC algorithms execute in TypeScript/C++.

Apply the independent correctness, optimization and product/tooling selections
below and in the audit. Every selection must have an applicable baseline owner.
A later filename, folder or commit is not sufficient reason to port it. Start
with the baseline's matching IDE, host scheduling and tests; adapt a boundary
only for an actual selected change.

The scope is the baseline feature set plus those selected improvements. Do not
add new language/runtime features, typed collection APIs, a second compiler/runtime,
compatibility layers or temporary wrappers. Restore matching consumers of the
chosen feature set. Keep one current format and rebuild generated artifacts;
there is no ABI versioning or backwards-compatibility path.

Preserve the current master's cleaned user manuals, publishing configuration,
existing PDFs and editorial deletions. The code baseline is not a documentation
baseline: do not restore discarded chapters, passages or generated PDFs, and do
not expand or rebuild the manuals as part of recovery. Keep engineering progress
and validation in `plans/`. The internal `docs/architecture.md` describes the
recovered execution owners; it is separate from the published manuals.

The recovered product is implemented. Refer to the status file for validation,
hardware observations and delivery history. Architecture selection alone does
not establish recovery correctness, faster execution or target frame times.

## 2. Core work

Use the audit's exact source references and boundaries. Begin with function-entry
constant propagation, entry-reachable dominators and correct retired native-frame
publication. Carry their relevant regression cases with the fixes.

Then apply the matching compiler, typed-JIT, interpreter, memory and GC improvements:
dependency-ordered static inlining; late boolean materialization; proved-redundant
tag-scan removal; operand/register reuse; correct native arithmetic; reusable memory
proofs with their first-load correction; dispatch/page reuse; tag-first GC traversal;
and the selected Table, compiler-memory and compact-metadata improvements.

Extract semantic changes from mixed commits. Preserve the baseline call/frame,
barrier, numeric, fault, watch, interrupt, grant and continuation contracts. Keep
the native-code capacity limit applicable to all source kinds and preparation
bounded before proportional allocation. An optimization is not accepted merely
because a similarly named newer implementation exists.

## 3. Product and tooling selections

| Selection | Source and integration boundary |
| --- | --- |
| Browser software presentation | `307663575aa7fdbeb8843b2a2050933fff186e17`: browser factory plus CanvasSoftwareBackend. Include the actual Canvas2D-pixel regression hunk from `fbaaa204ed60e8c1cbe52df81198d61c6a27884b`. |
| VS Code launch/tasks | `7156d2de0e753b5839041ba41272391cb40dd119`: launch, tasks and extension configuration together, reconciled with recovered build targets. Account for the referenced local `.vscode/carts.txt` input. |
| Compact debug symbols | `3eaac380d1758158a680270b8ce1dfd5afcca0d9`: compact exact runs/varints with baseline metadata, TS/C++ readers, source/inline maps, codec regressions and real debug-ROM capacity/source-lookup coverage. |
| Static cycle-cost analysis | `44c9ca59df13e99a37609c08476d15dc481fe935`: central opcode decoding, WIDE and text-word reporting for the recovered ISA and meaningful Table/call categories. |
| Existing hardware documentation and tool paths | Preserve current master's `hardware/docs/` and its assets unchanged. Retain the matching CAD/build/release paths from `1d411e75bbbc4cee6ccd2327ee42552d306a1036`; this is not a manual-content port. |
| Inspector identities | `1e4283127f92dc16a1ca6f427f4e6f423adfc1b3`: retire identities when the owning heap is replaced; preserve identity across an ordinary pause. |
| Static-function identity | Extract the compiler hunk in `864ebd6a41f1cc562425cbd80cf2b51f8925d74b`: replace parser-local semantic handles with existing source correspondence/export linkage. Do not import unrelated recipe/vector fields. |

The TS/C++ render, GX, audio and matching spec directory trees were checked and
are identical between C and `c196feb0c1c72dd2510992a48fd7cd38585eea60`.
The baseline already includes the renderer corrections, software fill and BADP
improvements identified by the audit. Canvas2D browser presentation is the newer
capability to add. Do not invent a separate rasterizer-port project.

`65d58b64482878155b6ade28c90d02e70c19d83a` only fixes quoting in newer generated
test runners. C passes case-name bytes directly through `stringPool.intern` and
does not need that patch or those runners. The mutation-ticket change and its
revert have no net feature to recover. Changes exclusively supporting absent
owners are excluded unless a separate applicable defect is demonstrated.

## 4. Product coherence and validation

Keep the baseline's matching live rebuild, evaluation, source stepping,
inspection, actor tools, input/video/audio, save/replay and host-GC coordination.
Do not combine current software-window adapters with old CallFrames or restore
an interface without its required runtime service.

Tests follow observable contracts and actual owners:

- Restore baseline tests with the baseline owners.
- Carry applicable later regressions with selected corrections.
- Retain the actual Canvas pixel, symbol/source lookup, GC/root/barrier/weak,
  numeric/error, debugger, both-socket, save/replay and device timing coverage.
- Do not retain duplicate reference/production owners solely for a test of an
  implementation that is not part of this product.
- Reconcile npm/CMake/test registrations with the selected tests.

Use only the existing bounded npm test routes and Windows equivalent from
`AGENTS.md`; never bypass or raise their memory limit. Group owning tests by
changed contract and use broad suites for the completed integration. Record
existing failures honestly and do not call historical results fresh validation.

Use one existing Pietious replay covering construction, ordinary play and repeated
room transitions as the integrated gameplay check. Record ROM/source/input identity,
completion boundaries, completed work, guest-cycle deltas and existing host
CPU/wall/deadline observations together. `tick=` is a scheduler progress marker,
not a cycle measurement. Compare only matching workloads and cost models. Do not
start a preliminary multi-revision historical build campaign or assign a universal
cycles-per-room threshold. Physical SNES Mini claims require an actual target run.

## 5. Worktree, checkpoints and delivery

Fetch current master and the required baseline/change history. Preserve all user
changes. Create an isolated C-based recovery worktree and record its branch, basis,
owners and integration lead in the status file. Copy the current `AGENTS.md` and
these recovery documents into that worktree so its instructions remain current.
Also carry the current master's cleaned manuals and publishing files, preserving
their deletions. Keep these preserved documents in the final product tree.

Perform the complete repair; do not stop after another analysis. Use independent
parallel work where it helps, with explicit file/contract ownership. Commit coherent
checkpoints regularly, including before long validations or handoffs. Push them when
authorized write access is available. Missing push rights must not block implementation,
validation or local delivery. State what remains incomplete and which checks actually
ran. A checkpoint is not a completed product release.

When complete, prepare the reviewed target tree as a forward commit on an integration
branch based on the then-current master, preserving history and unrelated intervening
work. A normal merge from C can retain unwanted later contents, so verify the complete
target tree. Never force-reset master.

Publishing to `origin/master` is not required to complete this assignment. Use only
available, authorized write access. For any publication, use expected-head/non-force
updates and verify the actual remote commit and complete tree after a fresh fetch.

Report selected changes, relevant validation, unresolved concrete limitations,
commit/push status and the exact next action. Keep raw logs, generated ROMs,
dependency trees and large build caches out of Git.
