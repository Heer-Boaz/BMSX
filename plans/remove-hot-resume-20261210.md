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

Manual: `docs/book1/program-images.md` program header (100 bytes then; 96 after the
fourth change, reserved flags word), function records (40 bytes, 8-byte boundary, slot
limits, constant range, VARARG/STATIC only), capture immutable bit, 8-byte constant
Values, names, function-record placement, CLOSURE/CLOSUREREG operands. `docs/pdf` was
not regenerated.

## Fourth change: `<init>` and the last test-only CPU API (user decision)

User: "let's also remove `<init>`. I agree that it is not required and only causes
confusion." Every cart and cartlib use already called its init function directly; the
attribute only added the preparation function nobody started.

- Language: the `<init>` local-function attribute (AST, parser). `local function f<init>()`
  is now a syntax error like any other attribute there.
- Compiler: the init-participants pass, `@init:<id>` slots, the preparation function
  (`compileInitVector`/`compileInitProto`), `initProtoIndex`, symbols
  `initParticipants` (TS and C++ codec).
- Format: program header 96 bytes; table templates at `58H`/`5CH`. The linker no
  longer pins the init function.
- Carts, cartlib and fixtures use `local NAME<const> = function() … end`, the form the
  `local_function_const_pattern` lint rule prescribes (its `<init>` exemption is gone).
- CPU: `beginCompletionCallInExecutionDomain` (TS and C++). Tests get the closure from
  guest code: the startup returns it (`CLOSURE r0; RET 0 2`, helpers `writeHostEntry`,
  `linkRamFunctionHostImage`/`ramFunctionHostImage`, `enterFunction` reads the
  completion value and calls `beginCompletionCall`), `CLOSUREREG` for run-time
  addresses, a halted startup's registers or a guest global (SETGL, then
  `getGlobalByKey`) when several closures must stay alive. Activation does not clear
  scratch slots, so a callee's r0 can hold the startup's closure; tests write it.
- Manual: `program-images.md` reset, cartridge selection (reset validation with
  FAULT/FAULT_ADDRESS, BIOS ROM-header checks, 50 frames, `cop0.exec`), starting a
  program (`cop0.exec`, heap floor, STATIC record), globals, header table, a table
  templates section, the STATIC flag; `blua-programs.md` loses `<init>`. Design docs lose
  `<init>`. `docs/pdf` was not regenerated.

## Follow-ups

- `scripts/core_parity_manifest.json` lists ~100 files that no longer exist (all
  pre-existing except `blua32_revision.ts`, removed here); handed to a separate session.
- Manual drift found while fixing program-images.md, not from this branch, now
  fixed (user allowed the manual edits): CP0 tables in `cpu.md` §CP0 and
  `blua-programs.md` cop0 without the register window, with LuaFaultReason (9) and
  EXEC (15); exceptions as frames on the interrupted thread, RFE pops them, nesting;
  `cpu.md` §RAM_END kept (same anchor) as the RAM bus end, not a CP0 register;
  the reset text, the blua-programs start sentence and `blua-system.md` step 3 use
  `cop0.exec`; Book III `cartridge.md` has STATUS, FAULT, FAULT_ADDRESS,
  ROM_BYTE_COUNT and RAM_BYTE_COUNT, one socket. Verified in TS and C++. `docs/pdf`
  not regenerated.
- Manual drift still open (outside that request): `memory.md`
  §"CPU data, instruction fetch and DMA" and its Main RAM table row, and
  `blua-system.md` §BLua storage, say CPU loads and stores reach `08400000H` past
  `RAM_END`; both backends fault them (`isRamRange`, UNMAPPED → DataBusError).
  `cpu.md` still describes the register basis and backing: the programming model
  (line 37), MOV kinds 9–11 and the STWORDS window exception, while MOV is now a
  plain copy with separate MOVFI/MOVIF.
- `plans/` keeps its Hot Resume history.

## Manuals

The first commit left the manuals alone; the user then allowed removing Hot Resume
from the docs (second commit).
