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

## Follow-ups

- Test-only CPU APIs left from Hot Resume: `writeFrameExecution` (~45 test files,
  TS and C++), `captureClosureBinding` (13 TS test files), `abortCompletionCall`
  (7 tests, TS and C++), `writeEpcWord` (1 TS test, C++). Removing them needs the
  tests to enter through a real path (startup function / `beginCompletionCall`);
  overlaps the test rebuild. Needs a user decision.
- The image header's init function address (offset 88) has only test readers now;
  `<init>` stays by user decision.
- `text_file_save`'s `application: { status: 'not-requested' }` is constant (already
  on master).
- `CPU.readThreadBase`/`readThreadFrameBase` were dead on master already.
- `scripts/core_parity_manifest.json` lists ~100 files that no longer exist (all
  pre-existing except `blua32_revision.ts`, removed here).
- Manual program-header table (`docs/book1/program-images.md`) says 92 bytes and
  32-byte records; the image header is 100 bytes with 40-byte records (pre-existing).
- `plans/` keeps its Hot Resume history.

## Manuals

The first commit left the manuals alone; the user then allowed removing Hot Resume
from the docs (second commit).
