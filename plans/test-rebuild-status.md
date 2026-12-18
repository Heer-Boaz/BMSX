# Test rebuild: status and open work

Paused 2026-12-11. The suites are being rebuilt top-down from
[tests/CONTRACTS.md](../tests/CONTRACTS.md): per area, new behaviour tests go in
and the old test files of that area go out. This file is the only work list;
the older review and selection documents were removed because the rebuild
replaced their approach.

## Where it stands

On master since the merge `65e4896ea`; the work branch is deleted.

| | Test files (`*.test.ts`) |
|---|---:|
| Before (master `17551f4b9`) | 976 |
| Now (2026-12-17) | 301 |

- **Studio (contracts 12–16): done and committed** (`4f68a2ef5`, `5b5548a8d`).
  13 flow files replaced 540 old files; about 120,000 lines removed.
- **Machine (contracts 1–7): done** but for the items under "Still open in the
  machine area" (first part `2300331f7`, the rest on
  `feature/stale-tests-20261217`). `npm test -- machine` is green on both
  machines; `npm test -- lua` is 27.9 s wall.
- **Compiler (contract 8): done** on `feature/compiler-corpus-20261217`: one corpus
  of 137 system programs ([tests/toolchain/corpus.ts](../tests/toolchain/corpus.ts),
  run by `tests/toolchain/compiler.test.ts` at O0 and O3 on both machines)
  replaced 23 compiler files in `tests/machine/`.
- Contracts 9 and 10, language help, cartlib (11), hosts (17): done.

## The form of a machine test

A case is a small program and the values it returns.
[tests/helpers/machine_program.ts](../tests/helpers/machine_program.ts) runs it at
O0 and O3, interpreted and as generated code, through the production frame loop;
`sameOnNativeMachine()` at the end of each file reruns the same ROMs through
`build-cpp-tests/bmsx_program_runner`
([tests/cpp/program_runner.cpp](../tests/cpp/program_runner.cpp)) and compares.

- `outcome()`: a system program without the BIOS. `cartOutcome()`: a cart on
  the real BIOS library.
- `pictureOutcome()`: also the picture the PCRTC latched. `soundOutcome()`: also
  the output frames the host took from the APU. Picture and sound are compared
  per ROM (interpreter, generated code and C++), not between O0 and O3.
- Both runners service the GPU backend between ticks as the hosts do; the
  machine only records GP0.
- Expected values state Lua 5.5 or the manual. A deviation that is not a BLua
  extension is a `todo` test. Error wording and prices are not checked.
- Emit command words as hexadecimal literals: a decimal of 2^31 or more is a
  Float and loses its low bits.

## Product changes that came with the machine tests

- `machine/bios/library.lua` installs all library globals; `main.lua` requires it.
- `machine/bios/tty/console.lua` is the console device only; the on-screen part
  moved to `tty/console_display.lua`.
- Vibration intensity saturates at 1 in both machines
  (`devices/input/contracts.ts` and `.h`).
- `docs/book1/blua-programs.md`: the `blua32.numeric_lt/numeric_le` row removed.

## Open: machine area

Done: language, language extensions, BIOS library (base, table, string, utf8,
math, os, coroutine, load), CPU exceptions, memory, memory bus, DMA, input,
system with the monitor request line, GTE, GPU, PCRTC, APU, GEO, IMGDEC,
cartridge slot (ROM, RAM, mailbox, request lines, RESET), cart image
validation (contract 6) and determinism under host cycle grants (contract 7).
The old files they replace are gone, and so are the files without a contract
(save state, internal maps and codecs, allocator, RAM history, accounting).

The BIOS monitor (2026-12-18): `tests/machine/monitor.test.ts` boots the debug
BIOS with debug cart builds (`monitor_test`, `memory_fault_manual`,
`memory_recovery_manual`, `monitor_fault_probe`) and types at it through
`tests/helpers/monitor_session.ts`; the diagnostic output is the transcript,
and `bmsx_monitor_runner` must give the same bytes. Covered: entry on a memory
fault and on a Lua fault, MEM, FAULT, FAULT CLEAR, CONT faulting again, a
repair with `LUA --FRAME … setreg` and CONT, entry and exit on the request
line with the cart resuming, HELP, unknown commands, LUA in a session and on
the cart's globals (results, errors, refused chunks), FRAMES, the pager and
REBOOT. Four sessions, 0.25 to 0.5 s each bundled. The terminal conformance
and the three monitor idetests are gone. Decided with the user: the monitor
knows no variable names and no inline depth (`LUA --FRAME INDEX` with
registers and captured variables only); the manual's repair example now
does that. The named frame evaluation in `shell/repl` and `debug/frame` is
Studio's (`ide/runtime/lua_evaluation.ts`); whether Studio needs it is a
question for contract 14. The manual figure `memory-fault-repair.png`
still shows the old command.

The runners take, besides a ROM and input: the card's RAM size and mailbox
(`cardOutcome`), a cart image the case may change (`imageOutcome`), the monitor
request line per VBlank (`monitorOutcome`) and a host cycle grant
(`levelOutcomes`). A tick a system RESET abandons does not end a run.

Behaviour adopted where it differed from the manual; the manual now states it
(`docs/book1/geo.md`, `docs/book3/cartridge.md`):

- SAT2 faults with DESCRIPTOR_KIND only when neither polygon has an edge of
  non-zero length; one degenerate polygon is tested on the other's axes.
- OVERLAP2D faults on a bad shape before the pair counts in `box_tests`.
- A DMA copy to or from the cart mailbox walks the register window like any
  address range; the request lines only pace it.

Still open in the machine area:

- GPU: interlace line skipping, GP0 through DMA.
- PCRTC: interlaced pictures, settings taking effect only at VBlank.
- APU: stereo BADP and BADP seeking, live changes through the selected-slot
  registers, upload by DMA.
- The host-side files in `tests/machine/` (see Hosts below) and
  `font_glyph_cache`, `host_system_atlas`, `rect_bounds`,
  `render_pass_library_lifecycle`: render and host internals, to decide with
  contract 17.

## Open: other areas

- **Compiler and language help (8–10).** Contract 8 is done (see above). Open:
  - **Contract 9 is done** (2026-12-17). A refused program throws
    `LuaCompileError` with `LuaDiagnostic` records (`toolchain/ts/lua/errors.ts`):
    a stable `code`, the message and the range of the responsible node, whose
    path names the source (the module path; presenters map it to the authored
    file). The semantic frontend produces the same records, so the Studio and
    the CLI read one representation; anything else thrown is an internal fault.
    Compilation recovers per statement and per module and reports every refusal
    it reaches; a function in a refused program is not finalized. An internal
    fault after a refusal travels as `LuaCompileError.internalFault` with its
    stack: the CLI prints it after the refusals, the Studio logs it, a scenario
    failure keeps its stack (a plain refusal has none), and the test helper
    `refusals` rethrows it, so a test fails on it even when the refusal is right.
    The linker refuses with the same records: link-value expression nodes and
    word relocations in the program object carry the range of the authored
    operation or initializer (code `link-value`); the linked image carries no
    source ranges. Scenario run preparation (`ide/testing/run.ts`, the headless
    test runner) places failures through `scenarioFailureFromError`.
    `REFUSED` in `tests/toolchain/corpus.ts` compiles and links each case and
    checks code, source and range at O0 and O3.
    Recovery can give a follow-on refusal: a refused storage declaration leaves
    its name unbound, so a later `*name` is refused too. Accepted for now.
    The register limit is a refusal too (code `register-limit`): code
    generation refuses where the frame would pass `MAX_FRAME_SLOTS` (the ISA's
    250 less the encoder's two operand scratch registers), as LuaJIT's
    `bcreg_bump` does: a local at its declaration, a temporary at the
    expression being compiled; the inliner keeps to the same limit. Locals in
    ended scopes give their registers back. The other ISA limits are refusals
    as well: a function past 2^20 instruction words (`function-length`, at the
    function, checked in `finalizeCode` once the words are final), a 65,537th
    constant of a kind (`constant-limit`), a jump past ±32,768 words
    (`jump-distance`) and a 65,537th global name (`global-limit`), the last
    three at the instruction's syntax in the encoder. The corpus has cases for
    the register, constant and jump limits; the function length and global
    limits are not reachable within the test memory limit or with plain
    global assignments. Those two cases cost about 2 s summed.
  - **Language help against the corpus is done** (2026-12-17, `ad0626366`,
    `aa0420c74`, `9f7ca1d22`, and the change that removed the old files).
    [tests/toolchain/language_help.test.ts](../tests/toolchain/language_help.test.ts)
    runs the Studio's definition query and completion over every non-cart
    corpus program. Definitions: every name resolves to a declaration that
    spells it; a member after `.` only when it has one. Completion: at the
    first reference of each declaration in each file, typing its first
    letter offers the name; in a `require` string the module path is offered.
    About 1.8 s. The earlier rename oracle (rename every declaration and run
    the program) is gone: it took 12 s and checked the same answers.
    [tests/studio/problems.test.ts](../tests/studio/problems.test.ts): the
    Studio's problems for every REFUSED program and every non-cart corpus
    program, as a cart on the debug BIOS, equal the compiler's refusals.
    The Studio compiles and links the context's program in a worker (browser
    Worker, node worker_threads); the frontend diagnostic pass for the Studio
    is gone. Struct fields are declarations: navigation to a field and
    completion after `.`/`->` on a typed view follow the compiler's typing.
    The old `tests/studio/` language-help files are removed (all
    `semantic_*`, `boot_global_scope`, `editor_semantic_project`,
    `type_value_diagnostics`, `syntax_highlight`, `completion_modules`,
    `call_hierarchy_*`, `problems_panel_diagnostics`, and the language-help
    half of `intellisense`): contract 9 checks the answer, not the analysis.
    What was left of `intellisense` is live inspection and the inline
    debugger (contract 14), now `runtime_inspection.test.ts`.
    Open:
    - Module paths (done 2026-12-18): `ProgramModule.path`, chunk paths,
      debug-symbol paths and diagnostic paths are module paths; only a file
      path is converted, once, with `toLuaModulePath` where a file becomes a
      module (workspace, ROM packer, registry). The compiler, the module slot
      name, the module graph and ten IDE readers of symbol paths no longer
      convert again. `require` has one rule, `resolveLuaRequirePath`: the
      exact module path, else the argument read as a file path (also for
      BIOS modules). Corpus modules are keyed by module path;
      `corpusFile` gives the Studio file of one.
    - The asset symbol module of a check is built from the installed layout
      when no asset changed; its link values can differ slightly from a
      real build.
    - Left in `tests/studio/` for other contracts, to judge there: the
      source-reader tests for visual editors (`source_strings`,
      `source_member_proof`, `source_evaluation`, `source_contribution_locations`,
      `captured_lua_source`, `structured_string_source`, `lua_source_reference`),
      the compiler-layout tests `static_source_reads` and
      `static_layout_constants`, `source_navigation_reference`,
      `lua_literal`, the fuzzy scorers.
    - Unused test files no suite imports (for the inventory):
      `tests/helpers/{behavior_order_fixture,gx_gpu_browser_fixture,gx_gpu_draw_layouts,gx_gpu_ordered_batches,scripted_assistant}.ts`,
      `tests/fixtures/studio/{cartlib_objects,navigation,rom_inspector,scene_animation,scene_text,source_choices}.ts`.
    - The Studio area runs one process per file. The node test runner keeps
      every finished test and its closure, so a flow file keeps its Studio
      (about 300 MB) until its process ends; in shared shards three flow
      files passed the 768 MB limit. Per-file processes also made the area
      faster (12 s wall, was 17 s).
  - **Contract 10 is done** (2026-12-17). The corpus states build options
    (`Build` in `tests/helpers/machine_program.ts`: `preload`, `trace: 'emit'`,
    the options of a scenario test build) or `'cart'` for a cart on the BIOS
    library; topic `builds` holds preload order, emitted traces and ROM data
    in both source orders. Asset references of the wrong kind are in
    `tests/toolchain/rom_assets.test.ts`. `preload_module`, `trace_statement`
    and `rom_data` are gone; their byte-equality checks were implementation
    detail. A name with a capital letter is refused by the lexer (a syntax
    diagnostic at the name); the `REFUSED` corpus covers it.
    Finding: no product build sets a trace channel list or preloads except the
    scenario test-cart builder (`'emit'`, its own preloads). The channel-list
    form of `TraceStatementSelection` and `rombuilder`'s `traceStatements` /
    `preloadModules` options exist for `tests/helpers/source_cartridge.ts` and
    the `runtime-replay` profile `studio_preload`, which tests cartlib
    behaviour trees in the Studio (contract 11 material). Removing them belongs
    with that profile.
- **Cartlib (11).** The old cartlib tests outside cartlib were removed on
  2026-12-12 (branch `feature/rom-tables-20261211`). Cartlib is cart software,
  not part of the machine or BIOS, so its tests do not belong in the emulator
  suites. They ran against a mini-BIOS assembled from hand-written module lists
  (`tests/helpers/cartlib_cpu.ts`, `world_cpu.ts`). What was removed:
  - the 43 cartlib files in `tests/machine/`;
  - the cartlib case in `preload_module`;
  - `tests/studio/model_asset_runtime` and `rom_directory_reload`;
  - the cartlib run in the packed-texture case of `gx_texture_contract`;
  - the `cartlib/testing` lifecycle vector in `tests/helpers/coroutine.ts`, replaced by a plain coroutine vector that keeps the failed-thread check of `coroutine_runner.cpp`;
  - the `firmware-fsm-parity` conformance suite, with its C++ runner;
  - the `construction_ownership` benchmark.

  Settled on 2026-12-18: cartlib is a growing engine library, not firmware.
  The rebuild adds no cartlib tests outside cartlib. Its own tests in
  `carts/cartlib_test/tests/` run on the headless TS runner
  (`npm test -- cart cartlib_test <file>`, 11 files, all green); no run per
  backend, since the machine parity tests already cover the backends. Unused
  cartlib modules stay: more carts are coming. The GTE PLUS case left the test
  cart; it tested hardware (covered by `tests/machine/gte.test.ts`). The FSM
  cycles on four backends are not a cartlib contract. The timeline's
  `*_syntax.lua` files are no language of their own: they build Lua syntax
  trees with the BIOS compiler's `lua_compiler.syntax_factory` and compile them
  with `compile_syntax`, as `input` and `aem` do.

  The remaining helpers find BIOS and cartlib modules by following require
  ([tests/helpers/required_modules.ts](../tests/helpers/required_modules.ts)),
  not from lists.
- **Hosts (17): done** (2026-12-18). The three smoke tests:
  - a key pressed in the browser reaches the cart, and the browser player shows
    its picture: [tests/platform/browser_player.test.ts](../tests/platform/browser_player.test.ts)
    on `carts/host_smoke` (suite `browser-platform`);
  - the libretro core runs a cart: native renderer parity (`render-parity`, and
    the packaged-host stage of `suite`).

  Removed as implementation detail: `tests/hosts/` (the area is gone), the host
  files in `tests/machine/` and `tests/studio/` (`host_*`, `frame_scheduler`,
  `offscreen_*`, input channels), every other `tests/platform/browser_*` file and
  the platform host files (`host_bitmap`, `host_mesh_gpu`, `gx_gpu_dirty_regions`,
  `crt_noise`, `display_geometry`, `pointer_cancel`, `system_output_log`), their
  helpers, the libretro host Python tests (including Clover state) with their C
  fixtures, and the Mini QEMU core smoke (`libretro_smoke.c`). The browser
  backends (WebGL2, WebGPU) are no longer compared with the software picture.
  Still in `tests/platform` for the inventory: the Studio, assistant, workspace
  and tooling files. The Mini builds run nothing under QEMU any more.
- **C++ and conformance inventory: done** (2026-12-18). Rule: machine
  contracts run as programs on both machines, so no C++ unit tests; Studio and
  games are not part of the machine.
  - `tests/cpp` keeps the runners the suites drive (`program_runner`,
    `execute_rom`, `monitor_runner`, the three rewind runners) and the
    benchmarks; ~70 unit tests and CTest are gone, with the GC-stress seam in
    `lua_heap.cpp` and the `BMSX_BUILD_EGL_TESTS` option.
  - Conformance keeps `runtime-replay` (rewind on the TS host, the C++ host and
    libretro). The parity suites (pow, bios-float, table-iteration, coroutines,
    frame-evaluation, gc-stress/pressure, heap-allocator, symbols, geometry,
    keyboard, host-shortcuts) and the never-run directories are gone.
  - Gone: `tests/ide/*.idetest.js`, the rest of `tests/platform` (Studio
    browser flows, Codex protocol, test infrastructure), the `presentation` and
    `platform` suites, the manual and game guest tests in `tests/carts` (kept:
    `studio_test`, `emptycart`'s BIOS builtins, two render-parity timelines),
    21 unused Lua fixtures and every helper no suite reaches.
  - `tests/conformance/runtime_replay` keeps its runner, cartridge build,
    the two TS runners, `host_rewind.lua` and the observation; its unrun Studio
    and profiling files are gone (`8e3fac1d1`).
  - Dedicated test carts keep their guest tests in `carts/<cart>/tests/`
    (`renderhwtest`, `vblanktest`, `studio_test`).
- **Studio tests in Studio's folder: done** (2026-12-18). `tests/studio`, the
  Studio services from `tests/rompacker`, the language-help test and
  `user_io_authoring.mjs` live in `ide/tests/`, their helpers and fixtures in
  `ide/tests/helpers` and `ide/tests/fixtures`, together with the headless
  harness from `ide/testing`. The `ide` suite and the tooling host's
  `--ide-test` mode are gone; the `ide-authoring` flow is a stage of the full
  suite. The compiler corpus stays in `tests/toolchain`.

## Budget

CONTRACTS.md sets 20 s summed for the whole fast suite. The machine suite alone
sums to 91 s (16.7 s wall); most of that is the old compiler and cartlib files
still in `tests/machine/`. Each new file takes 0.4 to 4 s on its own. A case
costs four machine constructions (about 7 ms each) and two native runs; running
O3 only under the compiler contract would halve that.

## Findings to decide on

Written as `todo` tests unless noted.

- Lua deviations: string-to-number coercion in arithmetic, arithmetic and
  bitwise metamethods, `<close>`, the position prefix of `error`, `\u{…}`,
  `tonumber()` and `ipairs()` without an argument, a non-string `__tostring`,
  `rawlen`, `table.move`, `string.len/upper` with a Number, missing-argument
  checks, the pattern `'a)'`, most of `utf8`, `math.type()`, `modf` with a
  float whole part.
- `asin`, `acos` and `atan` are accurate to two digits only.
- No test: `math.frexp/ldexp` are absent.
- No test: a bus fault on `memf32le` reports access U32 (`0x401`); the manual
  says F32 (`0x1001`).
- No test: breakpoints in code inlined at O3 (open since the Studio rebuild).

## Closed (2026-12-18)

The test rebuild is done. The suites follow `tests/CONTRACTS.md`; Studio tests
live in `ide/tests/`, dedicated test carts keep their guest tests. The
`ide-authoring` run that reported no passing test was a cancelled hang, and
the suite did fail on it: the test sent an Enter for a picker that does not
exist, which emptied `program.lua` whenever the save had already settled
(fixed in `297c0ec77`, 100 of 100 runs pass).

What follows is not test work. Order agreed on 2026-12-18:

1. Dependency graph for splitting the repository (BMSX, Studio, cartlib,
   rompacker, games).
2. Split along it.
3. Compiler front end: analyse and simplify.
4. Studio memory (about 300 MB and 2.4M objects per Studio): profile by kind
   (machine, syntax/semantics, workspace and assets, rendering, compiler
   temporaries, retained garbage) before reducing.

No machine contract does not mean no product contract. The inventory checks
that what the removed runtime and host tests guarded as product behaviour is
covered elsewhere: save-state round trip, rewind, allocator correctness. Old
tests do not come back for coverage's sake; a missing product contract gets a
new test at its owner.
