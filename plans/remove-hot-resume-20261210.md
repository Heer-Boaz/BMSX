# Remove Hot Resume (2026-12-10)

Decision (user, 2026-12-10): Hot Resume is disabled and its compiler/CPU support is
removed, in TS and C++. AEM Apply goes with it: an AEM edit takes effect after a ROM
rebuild. All ROMs are rebuilt; no compatibility with older ROMs or symbols.

Trigger: two Hot Resume rejections (a comment edit in a cartlib cart changed a closure
identity; a running loop that gained a call into another module had no resume point).
Both came from the same model: a live compile pinned captures and resume points so that
a running frame could be remapped into new code. That model costs the compiler
(retained captures block inlining and dead-store elimination), the symbols format
(resume points), the linker (baselines, tombstones, previous string and global-name
layout), the image format (RAM-string table) and the CPU (relocation write APIs, GC
root banks for image strings).

## Stays

- `<init>`, the init-participants pass, the header's init function address and the
  symbols' init participants.
- cartlib rebind walks (cart code, not compiler/CPU support);
  `tests/studio/behavior_definition_rebind.test.ts` (was `fsm_hot_resume.test.ts`)
  covers them.
- JIT `NativeResumePoint` (side-exit replay; unrelated).
- `GcRootBank::TraceConstants`: JIT trace constants as GC roots, the counterpart of
  LuaJIT marking `IR_KGC` constants in `gc_traverse_trace`.
- The test cart, renamed `edit_restart_test` (user decision); other tests use it as a
  plain test cart.

## Removed

- IDE: Hot Resume command, keybinding, menu, catalog entry, service, assistant tool,
  headless-harness entry, debugger Hot Resume plan and recompile path, AEM Apply
  (command, menu, runtime apply path, application records), `LuaSourceCorrespondence`.
- Pipeline: `live` compile mode, capture layout, linker baseline (previous image and
  symbols), live link bases, the `*LiveLinked` source flags. Compile and link are one
  pass.
- Compiler: capture layout, retained captures, retained open slots, resume points.
- Linker: tombstones, previous global-name and string layout, function-table capacity
  carry-over and the system function-table headroom, static layout token.
- Formats: resume points and the register table in symbols; static layout token in
  symbols and ROM header (boot header 52 bytes, cart header 64 bytes: diagnostic
  directory @52, metadata @56, metadata length @60); RAM-string table in the BLua32
  image (TS and C++). Guest readers of header words follow: BIOS `main.lua`,
  `shell/source_location.lua`, `debug/scopes.lua`, cartlib `rom_dir.lua`.
- CPU: `replaceExecutionImages`, relocation write APIs, image-string GC root banks,
  cartridge fault `RAM_STRING_REFERENCE` (later fault codes renumbered).
- Tests of the removed contract; the `hot-resume` test suite and packaged-host stage.

Second commit (remaining Hot Resume-only code and text):

- Debugger: completion batches (`pushCompletionBatch`, prune/fault/discard), the
  CPU-bound plan manager constructor, `discardRuntimeDebuggerFramesFrom`,
  `SourceDebugger.discardFrames`, IDE `frame_scopes.ts`; `plans.mutationActive`
  became `plans.controlActive` at every caller.
- Runtime: video-boundary waiters (`waitForVideoBoundary`, `videoBoundaryPending`,
  `publishCpuBoundary`). Pause still completes the video tick in progress through
  `admitVideoBoundaryMutation()`.
- Toolchain: `TokenSequence.seekSignificant`, `sourcePositionKey`.
- CPU: `readThreadError` (Hot Resume's execution-record walk was its only user;
  `Thread.error` is the reader).
- Text: README, `cartlib/PROGRAMMING.md` header layout, conformance READMEs and
  profile boundary strings, `tests/CONTRACTS.md`, the parity manifest.
- Docs (user permission): manuals `program-images.md`, `bios-monitor.md`,
  `getting-started.md` follow the new header; design docs lose Hot Resume and AEM
  Apply; `lua_capture_identity_design.md` and `studio_execution_operations.md`
  deleted (wholly about the removed model). `docs/pdf` was not regenerated.

## Third commit: test-only CPU APIs (user decision)

The four CPU functions that only tests called are gone in TS and C++:
`writeFrameExecution`, `captureClosureBinding`, `abortCompletionCall`, `writeEpcWord`,
with what only they used (`unwindToDepth`, `Thread.setFrameClosure`,
`CallFrame::setClosure`, `frameSlotWithResume`, `frameSlotWithClosure`). Also removed:
the dead `readThreadBase`/`readThreadFrameBase` and the constant `application` field of
save results.

Tests now reach their state through real paths only:

- Fresh frame at its entry after `reset()`; registers are written there.
- Whole loop iterations (`ceil(n / loop) * loop`), then a loop-head assert.
- A guest JMP back to the entry after a HALT (`clearHaltUntilIrq` + run of the JMP).
- RAM code: a startup that returns (`linkRamFunctionHostImage` /
  `ramFunctionHostImage`), then `enterFunction`/`enterRamFunction` (host call).
- A closure the test needs comes from guest code: a CLOSURE prefix, or a stub returning
  it to a host call (`RunResult::Returned`, completion values).
- An interior position is reached by a grant that ends there; generated code charges a
  whole region on entry, so only region boundaries (entries, branch targets) are common
  stop points of both backends.

Changed shape: the `cpu_compiled_memory` continuation test enters at the entry and the
JMPIF target only; `cpu_compiled_link` split into a sequential test and a real-branch
test; the `editReturn=false` variant of `cpu_compiled_calls` is gone; the
`cpu_exact_grant` rewrite test settles at the loop head through one-cycle grants after
its short grant.

Manual: `docs/book1/program-images.md` program header (100 bytes, templates at
`5CH`/`60H`, reserved flags word), function records (40 bytes, 8-byte boundary, slot
limits, constant range, VARARG/STATIC only), capture immutable bit, 8-byte constant
Values, names, function-record placement, CLOSURE/CLOSUREREG operands. `docs/pdf` was
not regenerated.

## Follow-ups

- `CPU.beginCompletionCallInExecutionDomain` (TS and C++) has only test callers (17
  test files, including the new `enterFunction` helpers). The IDE calls
  `beginCompletionCall(closure)`. Removing it needs the tests to get a closure from guest
  code first; user decision.
- The image header's init function address (offset 88) has only test and tooling
  readers; `<init>` stays by user decision.
- `scripts/core_parity_manifest.json` lists ~100 files that no longer exist (all
  pre-existing except `blua32_revision.ts`, removed here).
- `docs/book1/program-images.md` cartridge selection still describes the BIOS checking
  the program header; acceptance is now the machine's image validation at reset
  (IO cartridge fault codes), the BIOS checks the ROM header and nonzero program and
  startup words. Table templates have no manual section.
- `plans/` keeps its Hot Resume history.

## Manuals

The first commit left the manuals alone; the user then allowed removing Hot Resume
from the docs (second commit).
