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
  `tests/studio/fsm_hot_resume.test.ts` covers them and keeps its name.
- JIT `NativeResumePoint` (side-exit replay; unrelated).
- `GcRootBank::TraceConstants`: JIT trace constants as GC roots, the counterpart of
  LuaJIT marking `IR_KGC` constants in `gc_traverse_trace`.
- The `hot_resume_test` cart: other tests use it as a plain test cart.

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

## Follow-ups

- `writeFrameExecution` and `writeEpcWord` (TS CPU) now have only test callers.
- `text_file_save`'s `application: { status: 'not-requested' }` is constant.
- `tests/CONTRACTS.md` still lists "Save state and Hot Resume, while they are frozen";
  another session owns that file on the test-rebuild branch.
- Root `README.md` and conformance READMEs/profile boundary strings still mention
  Hot Resume.

## Not edited

The manuals in `docs/` still describe Hot Resume and the removed formats; they are
not edited without an explicit request.
