# BMSX

BMSX is an emulated machine with real emulator discipline.

BMSX is documented and implemented as if it were an obscure physical console:
carts run against CPU, RAM/ROM, MMIO registers, and device controllers. Host
code exists to present audio, video, input, files, and platform entrypoints; it
should not become the cart-facing hardware contract.

The TypeScript implementation builds a JavaScript machine runtime plus browser
and Node hosts. The C++ implementation mirrors the machine structure and supplies C++ machine and host artifacts.

The [ARM32 interpreter](machine/cpp/machine/cpu/interpreter/arm32/vm_arm.dasc)
adapts the register layout, dispatch and [handlers](machine/cpp/machine/cpu/interpreter/arm32/) from
[LuaJIT's ARM VM](third_party/luajit/src/vm_arm.dasc), copyright © 2005–2026
Mike Pall ([MIT license](third_party/luajit/COPYRIGHT)). BMSX uses its own
instruction tariffs, guest addresses and frame links. Ordinary Lua calls,
returns, numeric operations, table probes and the backward table barrier
share one assembly loop. C++ owns allocation, forward marking, watched
metadata writes, MMIO and debugging. All interpreters can finish a block
of up to 16 simple register instructions across a device deadline, charging
every word. A debugger step still issues one instruction.
The build uses LuaJIT’s minilua, DynASM and an adapted [buildvm](machine/cpp/machine/cpu/interpreter/arm32/buildvm.c)
to assemble the interpreter ahead of time in ARM state (A32). No runtime
code generation is involved. The SNES Mini Release core uses it
by default. Other builds use the portable C++ interpreter unless configured
with `-DBMSX_ARM32_DISPATCH=ON` on ARM32 GCC.

The technical manuals specify the console. See `docs/architecture.md` only for
internal software ownership, dependencies and host/tooling boundaries.

## Setup

- Node.js 22 or later
- `npm ci --include=dev`
- Linux/WSL native requirements: see the [first-build prerequisites](docs/programming/getting-started.md#prerequisites).

## First cartridge and hardware reference

Start with [Build and inspect example cartridges](docs/programming/getting-started.md)
for a visible GPU picture, source layout and project-tool commands. That companion
describes this repository, not a manufacturer-mandated SDK. The working manual
series separates three scopes:

- **Book I — System and Hardware Reference:** begin with the
  [System overview](docs/book1/console.md), then follow its links to the owning
  hardware chapters and [Memory and bus access](docs/book1/memory.md).
- **Book II — BLua32 and BIOS Reference:** begin with
  [CPU and BLua32 instructions](docs/book1/cpu.md),
  [BLua source programs and extensions](docs/book1/blua-programs.md), and
  [Program images and startup](docs/book1/program-images.md). BIOS services
  include [monitor diagnostics](docs/book1/bios-monitor.md). Cartridge source
  is not assumed to be ordinary Lua.
- **Book III — Cartridge and Expansion Reference:**
  [Cartridge sockets and mapped card devices](docs/book3/cartridge.md).

These are working drafts, not a complete or released console-reference series.

### Publishing the manuals

The Markdown books use [Quarto](https://quarto.org/docs/get-started/) 1.10.19 or
later with LuaLaTeX. Install Quarto, then its supported TeX distribution with
`quarto install tinytex`. On Ubuntu/WSL, SVG conversion and the publication fonts
are supplied by `sudo apt-get install librsvg2-bin fonts-liberation fonts-dejavu-core`.

From the repository root, build and publish locally with one command:

```sh
npm run manual -- build
```

The PDFs are committed under `docs/pdf/` for direct viewing on GitHub:

- [Book I — System and Hardware Reference](docs/pdf/bmsx-book-i.pdf)
- [Book II — BLua32 and BIOS Reference](docs/pdf/bmsx-book-ii.pdf)
- [Book III — Cartridge and Expansion Reference](docs/pdf/bmsx-book-iii.pdf)

The complete generated publication is `dist/manual/`: `index.html` opens the
HTML reference, and `pdf/` contains the same three volumes linked from its
download menu. This directory stays outside Git and can be served or copied as
a whole. Native MathML and system fonts avoid font/formula CDNs. No GitHub build
or deployment is involved.

For local browsing, `npm run manual -- preview` serves the HTML with live reload.
The [authoring guide](docs/manual/README.md) describes source conventions.

## Project Layout

- `machine/ts/machine`: TypeScript CPU, memory, MMIO bus, device controllers, program loader, and runtime lifecycle
- `machine/ts/common`: low-level shared helpers
- `machine/ts/audio`: host-side audio playback/output code, not the machine audio device
- `ide`: editor, terminal, workbench, and IDE runtime tooling
- `machine/bios`: the guest system-ROM source, organized by BIOS responsibility
- `cartlib`: independent cartridge software, not installed BIOS or firmware; linked into carts that choose to use it
- `hosts/browser`: browser player/product owners
- `hosts/node`: headless and CLI product owners
- `machine/cpp`: C++ machine/runtime implementation
- `hosts/libretro`: libretro core host entrypoint for BMSX
- `hosts/libretro_host`: local libretro frontend executable, an alternative to RetroArch
- `carts`: Lua cart software for the machine and cart-local resources
- `scripts/rompacker`: BIOS/cart compiler, linker, asset, and ROM builders
- `scripts/products`: deployable player, Studio, Node, and libretro product builders
- `scripts/bootrom`: Node player and tooling entrypoints
- `dist`: generated ROMs and runtime artifacts

## Build Model

- BIOS code lives in `machine/bios`
- BIOS assets live in `machine/bios/res`
- resident base, table, string, math, and OS modules live directly in `machine/bios`
- shared cart Lua lives in `cartlib`
- current carts live in `carts/<cart-folder>`
- current cart resources live in `carts/<cart-folder>/res`
- `build:cart` takes the cart folder name, not the ROM manifest name
- headless/CLI use debug artifacts
- libretro/custom-host runs require non-debug BIOS and non-debug cart ROMs

## Architecture Doctrine

BMSX can be playful at the product level, but the machine layer is not a service grab bag. New cart-visible hardware should be represented as memory-mapped devices under `machine/devices`, with register addresses in `spec/bmsx/io`.

The technical manuals are the hardware and BIOS product specification; internal
architecture documentation is not another hardware reference. Machine ABI values such as register
addresses, status bits, IRQ flags, packet fields, opcodes, fixed-point words,
and device constants are numbers in that manual and in the owning TS/C++
machine constants. They are not fantasy-console convenience globals injected by
the emulator runtime.

Preferred direction for cart-visible features:

```text
cart Lua -> BIOS service or cart library -> MMIO/RAM -> machine device -> host output
```

Avoid this for new hardware-facing behavior:

```text
cart Lua -> C++ host/runtime shortcut
```

The host may accelerate implementation details, but it must not own the semantics of machine hardware. Use the architecture roles precisely: the machine owns cart-observable semantics, a host owns the embedding/process and physical services, and a mode is a behavior variant inside one host.

Current artifact names encode that split:

- `dist/libbmsx.js`: importable JavaScript machine/runtime library.
- `dist/engine.js`: IDE-free browser player/bootstrap with its statically linked runtime composition.
- `dist/studio.js`: browser Studio composition with IDE and compiler tooling.
- `libbmsx.a` in its CMake build tree: C++ machine/runtime.
- `dist/libretro_bmsx.so`: libretro core built around the C++ machine runtime.
- `dist/host_headless.js` and `dist/host_cli.js`: IDE-free Node player modes with their statically linked runtime composition.
- `dist/host_headless_tooling.js`: Node timelines, captures, scenario tests, IDE tests, and profiling.

## Timing integration

Machine scheduling is independent of host pacing, UI pause and output transport.
The device owners supply emulated deadlines; hosts admit execution and present
completed output through their existing frame owners. Installed clocks, reset
settings and programmable video timing belong in the [console](docs/book1/console.md)
and [PCRTC](docs/book1/pcrtc.md) references, not a second table in this README.

## Common Commands

Build BIOS debug artifacts:

```bash
npm run build:bios -- --debug --force
```

Build a cart debug ROM:

```bash
npm run build:cart -- pietious --debug --force
```

ROM builds share immutable, content-addressed output bytes in `.bmsx/builds`.
Exports in `dist` remain independent writable copies. Retention keeps only explicitly
owned output: the current selected result per build configuration, open build-backed
Studio sessions, current exports and published browser packages. Selecting a cached
result updates its current slot regardless of the file's publication date. Receipt
and log history does not retain ROM files; collected output is no longer offered
for opening Studio. The workspace server collects on startup
and after its build queue drains; CLI builds collect when no server owns the store.

Existing stores can first admit their existing exports/publication receipts and
inspect deduplication or collection without changing artifact contents:

```bash
npx tsx scripts/rompacker/store.ts -- deduplicate --publication-root .bmsx/hosting --export-root dist
npx tsx scripts/rompacker/store.ts -- collect --publication-root .bmsx/hosting --export-root dist
```

Add `--apply` to perform the selected operation. Offline collection requires the
workspace server to be stopped: its exclusive ownership protects active sessions,
including sessions in older server versions. Maintenance never removes the
publication/export directories, authored files or source recovery records.

Build the browser player:

```bash
npm run build:product -- --target browser-player --debug --force
```

Build browser Studio:

```bash
npm run build:product -- --target browser-studio --debug --force
```

Build the headless player or the separate validation tooling:

```bash
npm run build:product -- --target node-headless-player --debug --force
npm run build:product -- --target node-headless-tooling --debug --force
```

Run an already-built cart in headless mode:

```bash
npm run headless -- pietious
```

Run render parity through the TypeScript and C++ headless runtimes:

```bash
npm test -- render-parity
```

Use the affected test file for the local edit/test loop. Add the Node
test-loader used by the area suites for tests that import Studio or rendering
modules:

```bash
npm test -- --import ./tests/helpers/test_setup.ts tests/studio/actor_runtime_tools.test.ts
npm test -- --test-name-pattern='Visual placement composes physical' tests/machine/affine_visuals.test.ts
```

Live Studio fixtures use the installed debug BIOS and `studio_test` cartridge.
Prepare these before a focused run on a fresh worktree, or when their build
inputs change:

```bash
npm run build:bios -- --debug
npm run build:cart -- studio_test --debug
```

`npm test` without arguments lists the named suites; a suite builds the inputs
it needs. Use `npm test -- machine`, `toolchain`, `hosts`, or `studio` for a
whole area. `lua` covers all four; `rompacker`, native CTest, and the
conformance runners are separate. Area runs compile the TypeScript test files
with shared Node ESM chunks, and print one report per worker lane. The Studio
shards share a process within each lane; the other areas keep file isolation.
Focused `npm test` runs load the selected source files directly.

For a native edit, configure once, rebuild the affected target, then select its
test:

```bash
cmake -S machine/cpp -B build-cpp-tests-debug -G Ninja -DBMSX_BUILD_TESTS=ON -DCMAKE_BUILD_TYPE=Debug
cmake --build build-cpp-tests-debug --target bmsx_geometry_steps_tests
npm run test:exec -- ctest --test-dir build-cpp-tests-debug -R '^bmsx_geometry_steps_tests$' --output-on-failure
```

The runtime replay test can also consume runners from a completed native
Release build: `npm test -- runtime-replay --native-build-dir build-cpp-tests`.
Build the replay targets first (the command without that flag does this) and
rebuild them after native source changes. Replay uses a dedicated
audio/video/input cartridge. It compares small observations after real restore,
seek, playback, and branching, not encoded state blobs. The desktop and
SNES Mini rewind retention policies are tested separately by CTest.
The cartridge, terminal, BIOS-float, frame-evaluation, GC stress, coroutine,
table-iteration and symbol conformance commands also accept
`BMSX_TEST_NATIVE_BUILD_DIR` to use an existing build without running CMake.
The firmware scope, table, coroutine and GC conformance runs batch ordinary
guest cases into shared ROMs; the host steps in only at real suspension,
interrupt, completion or collection boundaries.

Run the Node areas, ROM packer, Debug CTest, headless conformance and the two
headless host presentation scenarios together in one memory budget with:

```bash
npm test -- headless build-cpp-tests build-cpp-tests-debug
```

Use Release and Debug builds with `BMSX_BUILD_TESTS=ON`, in that order.
Build all test targets in the Debug tree. The Release tree
needs `bmsx_runtime_replay_conformance_runner`, `bmsx_host_rewind_conformance_runner`,
and `bmsx_libretro_rewind_conformance_runner`, plus `bmsx_terminal_conformance_runner`,
`bmsx_frame_evaluation_runner`, and `bmsx_gc_stress_runner`,
as well as `bmsx_numeric32_tests`, `bmsx_value32_tests`,
and `bmsx_value_storage_tests` for the machine cases. It also
needs `bmsx_coroutine_runner` and `bmsx_cpu32_tests`.
Rebuild these binaries after native changes.
The headless command does not build C++; it refreshes the required ROMs and
Node tooling through the normal artifact cache. Chromium, desktop/OS and
hardware checks still have separate entrypoints.

For routine integration on Linux/WSL, run the automated suite with:

```bash
npm test -- suite build-cpp-tests build-cpp-tests-debug
```

Enable `BMSX_BUILD_LIBRETRO_HOST=ON` and `BMSX_BUILD_EGL_TESTS=ON` in the Debug
tree and build it first, so CTest also exercises SDL host and offscreen EGL.
Build the Release libretro core with GLES2 enabled. The packaged host checks
reuse that core and the Debug SDL host without running a second C++ build.
Install Chromium with `npx playwright install chromium` and have the `codex`
CLI on PATH for the local Studio transport checks. The suite runs the headless
groups, the platform tests (including Studio, Chromium and SNES Mini tooling),
the headless authoring workflow, and native renderer parity.
The standalone renderer parity entrypoint still prepares its own products.
This is not a physical SNES Mini, a Windows Job Object, an
external desktop clipboard (`tests/platform/studio_external_clipboard.test.ts`), or a run of the manually
selected cart and IDE scenarios. The long bare-metal demo is an explicit
diagnostic (`npm test -- presentation bare-metal-frame-scan`). The default renderer parity check keeps
only the BIOS monitor smoke and consecutive GX/depth-mesh frames.

`npm test -- platform` runs just the platform tests and refreshes their shared
packaged inputs once; followed by test files, it refreshes those inputs and
runs only these files. Use `npm test -- <test files>` while editing and the suite
for integration.

Use `npm test -- browser-platform` for the browser-host fixtures, including
real Chromium input, media and rendering. Install the matching browser with
`npx playwright install chromium` if needed. This does not run Studio's
end-to-end workflows or the desktop clipboard tests.

All test scripts use `scripts/test.sh`: a shared cgroup v2 `memory.max` cap of
**at most 8 GiB** for the test process and its ordinary subprocesses. Existing
stricter caps stay untouched. Nested runners share that budget; Node suites
default to one test file at a time.
Build steps preceding the harness in npm scripts run separately; ordinary children
inherit the harness budget.
For a custom harness use `npm run test:exec -- <command> [arguments...]`.

Linux/WSL needs cgroup v2 memory control. By default, without an opt-in mode, the
runner accepts a verified current or ancestor `memory.max` of at most 8 GiB,
including a read-only container namespace root. Its existing swap and OOM settings
are inherited, not admission requirements. Only when no accepted cap exists does
the runner install a new 8 GiB cap through a delegated writable cgroup or systemd
(254 or newer) with a running user manager. Newly installed test cgroups also
disable swap and enable group-wide OOM termination.

A container therefore needs either an accepted host-installed cap or delegated
memory-controller access, not systemd as its init process. A read-only mount with
an unlimited or greater-than-8-GiB cap does not suffice. If the runner cannot
verify an accepted cap or install one, it refuses the run; `prlimit`, `ulimit` and
V8 heap limits are not substitutes for a shared process-tree memory budget.

For direct delegation, the host must provide an empty, writable parent cgroup
with the memory controller available to its subtree and `cgroup.kill` support.
This path also requires Python 3 (standard library only); inherited-budget and
systemd paths do not.
Select the delegated parent explicitly:

```bash
BMSX_TEST_CGROUP_PARENT=/sys/fs/cgroup/bmsx-tests npm test -- tests/platform/test_runner.test.mjs
```

The same variable works with `npm run test:exec -- <command> [arguments...]`.
The runner enables the memory controller, creates a private bounded child and
cleans it up; it does not move other host tasks. An already verified inherited
budget takes precedence, so nested invocations still share the original budget.
Failure to use an explicitly selected parent fails the run, not into another
launch mode. A host-prebounded container needs no writable cgroup mount.

This limits the test cgroup, not the entire agent or user session. Direct commands
and processes requesting their own systemd units (including browsers and native
process-scope tests) can run outside it; this is a guardrail, not a sandbox.

Run an explicit scenario test:

```bash
npm test -- cart pietious tests/carts/pietious/pietious_room_reload_assert.lua
```

Important:

- `npm run headless` takes the cart folder name
- `npm test -- render-parity` incrementally builds the render test carts and compares exact pixels from TS headless software, C++ libretro software and offscreen GLES2
- headless runs `dist/host_headless.debug.js` with `dist/system/bmsx-bios.debug.rom`; it does not dynamically load `dist/libbmsx.debug.js`
- `npm run headless -- --tooling` runs the separate `dist/host_headless_tooling.debug.js` validation product
- scenario tests are always explicit; the player does not auto-load assert modules
- the ordinary player never scans `tests/` or auto-loads `<cart>_demo.json`
- headless tooling timelines run unpaced, so the full scenario completes as fast as the emulator can simulate it
- use `--capture-dir <dir>` with a headless timeline, guest test or IDE test to keep its images separate from the source directory; otherwise captures go in the source's sibling `screenshots/` directory
- `npm test -- cart <rom> <test-file>` is the explicit scenario-test path
- Lua scenario tests run through the shared
  `ide/workbench/contrib/scenario_lab/execution_service.ts` owner; the headless
  host only adapts that owner to its frame and capture lifecycle. The packaged
  Lua API exposes `host.press(code, ticks)`, `host.down(code)`,
  `host.up(code)`, `host.at(tick, command)`, `host.capture(label)`, and
  `host.log(message)` for logical-tick input schedules

## Libretro / Custom Host

Libretro requires non-debug BIOS and non-debug cart ROMs. Do not run it against `*.debug.rom`.

Build the non-debug BIOS and cart ROM:

```bash
npm run build:bios -- --force
npm run build:cart -- pietious --force
```

Build the libretro core:

```bash
npm run build:product -- --target libretro-wsl
```

Build the custom WSL libretro host:

```bash
make libretro-host-wsl-debug
```

Run the custom libretro host:

```bash
SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy ./build-libretro-host-wsl/bmsx_libretro_host \
	--core ./dist/libretro_bmsx.so --system-dir ./dist/system --video sdl --backend software \
	--no-audio --auto-timeline ./dist/pietious.rom
```

Important:

- `SDL_VIDEODRIVER=dummy` and `SDL_AUDIODRIVER=dummy` keep this run silent
- `--no-audio` keeps bare-metal smoke runs independent of an SDL or ALSA audio sink
- the silent SDL path uses the software backend on purpose
- the libretro core loads `dist/system/bmsx-bios.rom`, not `dist/system/bmsx-bios.debug.rom`
- the ROM argument must be the non-debug cart ROM, for example `./dist/pietious.rom`
- the custom libretro host falls back to `tests/carts/<cart>/<cart>_demo.json` when no explicit timeline is provided
- libretro timelines also run unpaced while the input timeline is active

## Input Timelines And Screenshots

- headless and the custom libretro host both support input timeline playback
- you do not need a separate `smoke` timeline
- timeline JSON files may include `capture: true` markers
- both runners execute the full chosen timeline; “fast” means they do not pace it to realtime
- screenshots are written to a `screenshots/` subfolder next to the timeline file
- timeline frame `N` is the boundary after accepted frontend presentation `N`; its input affects the next accepted presentation and a capture records that same next presentation under marker `N`
- the presentation clock starts at content load and counts BIOS output too; it does not inspect cart startup state
- when a cart folder name differs from the generated ROM filename, use `--rom-folder <cart-folder>` or an explicit `--input-timeline <file>` when running the custom libretro host manually

## ROM Inspection

`scripts/rominspector/rominspector.ts` is a CLI for inspecting a built `.rom`
file. It reads the raw ROM, parses the cart header and TOC, and reports asset
layout, manifest, and physical BLua32 details. This is the tool for confirming
the `bmsx/assets` address/length symbols and the rest of the ROM layout without
disassembling by hand.

Run it directly with `tsx`:

```bash
npx tsx scripts/rominspector/rominspector.ts dist/nemesis_s.debug.rom --list-assets
```

Options:

- `--list-assets` print the asset table to stdout (id, type, path, size, and
  buffer/metabuffer start/end offsets in hex); this is the default when no other
  output flag is given
- `--manifest` print the cart manifest (and project root path) as JSON
- `--blua32-asm` print the physical BLua32 disassembly and exit; source-line
  comments are included when the ROM is not stripped
- `--blua32-symbols` print the BLua32 symbol tables (function and module
  function counts, system and cart global names) and exit
- `--asset-symbols` print the generated `bmsx/assets` ROM address symbols
- `--cycle-cost` print a BLua32 cycle-cost analysis
- `--ui` / `--ui-native` open the interactive native inspector UI

The header line printed on every run shows header/manifest/toc/data/metadata
offsets and lengths plus the BLua32 image range and physical startup/IRQ/exception
function addresses, so the section layout is visible at a glance.

## Notes

- `build:cart` means “build a BLua cartridge ROM”
- cart folder resolution is `carts/<name>`
- old TypeScript full-game projects were removed instead of being kept as compatibility fallbacks
- the last complete branch that still contains the old TypeScript full-game runtime lives at `archive/ts-full-engine`
