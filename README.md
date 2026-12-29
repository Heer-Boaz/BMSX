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

The TypeScript source is split into packages, built from one commit. A
package reaches another only by name, through its exports, and only if it
declares it; `npm run audit` enforces this.

| Package | Directory | Depends on |
| --- | --- | --- |
| `bmsx-common` | `machine/ts/common` | — |
| `bmsx-spec` | `machine/ts/spec` | common |
| `bmsx` (toolchain, BIOS ROM) | repository root | spec, common |
| `bmsx-machine` | `machine/ts` | spec, common |
| `bmsx-hosts` | `hosts` | machine, spec, common |
| `cartlib` | `cartlib` | bmsx, spec, common |
| `studio` | `studio` | all of the above |

- `machine/ts/machine`: TypeScript CPU, memory, MMIO bus, device controllers, program loader, and runtime lifecycle
- `machine/ts/spec`: architecture definitions and BMSX binary formats shared by the toolchain and the machine
- `machine/ts/common`: generic byte, number, hash, and serialization helpers
- `machine/ts/audio`: host-side audio playback/output code, not the machine audio device
- `toolchain/ts`: BLua32 compiler, linker, and ROM image builders
- `studio`: editor, terminal, workbench, and Studio tooling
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
- `dist`: generated ROMs and runtime artifacts

## Build Model

- BIOS code lives in `machine/bios`
- BIOS assets live in `machine/bios/res`
- resident base, table, string, math, and OS modules live directly in `machine/bios`
- shared cart Lua lives in `cartlib`
- current carts live in `carts/<cart-folder>`
- current cart resources live in `carts/<cart-folder>/res`
- `build:cart` takes the cart project folder (`carts/<cart>`), not the ROM manifest name
- all hosts use the same BIOS and cart ROMs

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
- `dist/host_headless.js` and `dist/host_cli.js`: IDE-free Node player modes with their statically linked runtime composition; the headless player also replays input timelines with captures and serves host control.
- `dist/host_headless_tooling.js`: Studio's Node tooling: scenario tests, Studio under host control, and profiling.

## Timing integration

Machine scheduling is independent of host pacing, UI pause and output transport.
The device owners supply emulated deadlines; hosts admit execution and present
completed output through their existing frame owners. Installed clocks, reset
settings and programmable video timing belong in the [console](docs/book1/console.md)
and [PCRTC](docs/book1/pcrtc.md) references, not a second table in this README.

## Common Commands

Build the BIOS:

```bash
npm run build:bios
```

Build a cart:

```bash
npm run build:cart -- carts/bricklane
```

Pack the releases a cart project builds with, outside a BMSX checkout:

- `npm run build:product -- --target toolchain` packs `dist/release/bmsx-sdk-0.0.0.tgz`: the ROM
  builder and inspector, the modules cartlib's tools are built from, and the BIOS carts link
  against.
- `npm run release -w cartlib` packs `cartlib/dist/cartlib-0.0.0.tgz`: the Lua library with its
  asset converter and ROM inspector, built with what they use of BMSX. The installed
  toolchain's `bmsx-build` runs that converter for a cart that depends on cartlib.
- `npm run build:product -- --target player` packs `bmsx-player`. The browser player,
  Node headless host, guest CPU profiler and test runner share the same JavaScript machine. Only the test
  runner loads the compiler. `npx bmsx-web dist/mycart.rom` publishes just the browser modules
  and media to `dist/site/`. Serve over HTTP on loopback or HTTPS on a network.
- For native replays on Linux/WSL x64 (glibc, SDL2), build the host and core with
  `make libretro-host-wsl` and `npm run build:product -- --target libretro-wsl`, then
  `npm run build:product -- --target libretro-linux-x64` packs both.
- For Windows x64, build with Visual Studio C++ and CMake on PATH:
  `npm run build:product -- --target libretro-win`, then
  `npm run build:product -- --target libretro-win32-x64`. The package contains
  `libretro_bmsx.dll` (software renderer) and its RetroArch info file, not the Linux host.
  Set RetroArch's system directory to the cart's `dist/system`.
- [SNES Mini](scripts/snesmini/README.md) is a separate, optional target.

Install the SDK and the desired players once in your development environment.
Put its executables on PATH for the shell, editor and Studio. For example, on Linux:

```bash
tools="$HOME/bmsx-tools"
mkdir -p "$tools"
npm install --prefix "$tools" /path/to/kit/{bmsx-sdk,bmsx-player,bmsx-studio}-0.0.0.tgz
export PATH="$tools/node_modules/.bin:$PATH"
```

Install cartlib **in the cart project** if it uses that library: the cart's `package.json` must list it
as a dependency.

```bash
npm install /path/to/kit/cartlib-0.0.0.tgz
npm pkg set scripts.build=bmsx-build
```

`bmsx-build`, from the SDK on PATH, builds every cart. It resolves each package in the cart's `dependencies` to
one folder, once. It runs the build a package brings (one package per cart can), then links the cart with the output and that package's
Lua. A package names its own build in its `package.json`:

```json
{ "name": "cartlib", "bmsx": { "build": "./bin/convert.js" } }
```

`bmsx-build` runs it as `<program> <project> <output> [--verbose]`. It writes Lua sources and object files to link
into `<output>/link`, and files to publish beside the ROM into `<output>/attach`; both folders must exist when it
succeeds. `<output>` is `.bmsx/build/<package>` in the project, which the program may use as its cache: `--force`
deletes it first. cartlib's build converts the project's `res` folder.

**Trying a dependency from another folder.** `--override <dependency>=<folder>` takes a dependency from that
folder for one build: a checkout, a worktree or an unpacked release. Both its Lua and its own build come from
there. From the cart project:

```bash
npm run build -- --override cartlib=/path/to/BMSX/cartlib
```

The build prints an `Override` line with the folder. The option writes nothing to `node_modules`, `package.json` or
`package-lock.json`, and the next `npm run build` uses the installed package again. The ROM does replace the one in
`dist/`, so build without the option before publishing. A cartlib checkout needs its npm dependencies and
`tsx` on PATH. The SDK (compiler, linker and BIOS) stays the one on PATH. Studio's own build is a plain
`npm run build`: build with an override in a terminal, then open the result in Studio.

Run the installed tools from the game directory.
Replace `mycart` with the manifest shortname. The test runner reads scenario sources from the
workspace and uses the same cart build as both replay commands.

```bash
npm run build
bmsx-test mycart --test tests/boot_assert.lua --case opening
bmsx-headless mycart --input-timeline tests/demo.json --ttl 180
bmsx-profile mycart --ttl 5
bmsx-profile mycart --input-timeline tests/demo.json --ttl 180
bmsx-libretro dist/mycart.rom --input-timeline tests/demo.json
```

By default both players write captures to `screenshots/` beside the timeline. Use
`--capture-dir` on Node to keep both sets. Only Node runs Lua test cases. The native
player uses the packaged Linux libretro core without a display or audio device.

`bmsx-profile` reports executed guest instructions and estimated opcode base cycles by
Lua function and source file, not host time or GPU waits. Keep the companion indexes
beside the ROMs. Without a timeline, `--ttl` selects the duration in virtual seconds
(default 1); with a timeline it sets a completion deadline (default 60).

A cart without dependencies needs only the toolchain, and no `package.json`: run `bmsx-build` in its folder.
Its ROM manifest is always `res/manifest/manifest.rommanifest`.

BLua32's `await interrupt` statement emits one HALT instruction. Neither word is
reserved on its own. Any enabled IRQ can wake the CPU. If a cart uses DMA or audio
interrupts too, wait for the condition set by the relevant handler before advancing
the game. Cartlib does not count frames or schedule catch-up updates.

The manifest names the pad buttons the cart uses in `buttons` (`[]` when it uses none), which the BIOS shows on
its boot screen with the `title`, so the title is at most 40 printable ASCII characters.

The manifest's `shortname` names the cart, and the build writes `dist/<cart>.rom` with its companion folder `dist/<cart>.d/`:
the build's `index.bin` for development tools (includes sources, not for distribution)
and the files attached to it: those its dependencies' builds attach (cartlib's `resources.bin`) and the
project's `artwork/`. The build replaces that folder whole. The BIOS the cart links
against goes to `dist/system/`. A build links again only when what it links changed (sources,
libraries, objects, manifest, BIOS, options or the toolchain) or an output is missing; changed
attachments are published without linking, and `--force` rebuilds everything the command builds.
What a ROM was linked from is recorded beside its index, in `<cart>.d/inputs`. A build that
fails leaves the previous one in `dist/`. The ROM inspectors read the index beside a ROM and inspect
a ROM alone without it. `bmsx-web dist/<cart>.rom ...` (in this checkout: `npm run build:site -- dist/<cart>.rom ...`)
replaces the local site with the specified cartridges, using their attached `<cart>.d/artwork/cover.png`.
The games of a site share one player and one BIOS, the one beside the first cartridge.
Publishing is a separate step owned by the website, not the SDK.

`npm test -- release` builds and plays `cpu_manual` and `cartlib_test` outside the repository.

**Trying another BIOS.** `bmsx-build` builds a BIOS too: a project without a ROM manifest, laid out as
`machine/bios` with its Lua and an `obj` folder of pre-baked objects. A cart links against exactly one BIOS build
and boots on that one alone, so build the cart against it:

```bash
bmsx-build ~/my-bios --output-dir ~/my-bios/dist
npm run build -- --system-rom ~/my-bios/dist/system/bmsx-bios.rom
```

The cart's build copies that BIOS to its `dist/system/`, where the players find it. The next `npm run build` links
against the toolchain's BIOS again. The BIOS modules a cart may require are fixed by the toolchain.

**Trying master.** Each successful master build updates the
[dev release](https://github.com/Heer-Boaz/BMSX/releases/tag/dev) without changing
package versions. From your tools directory with `allow-remote=root` in `.npmrc`:

```bash
kit=https://github.com/Heer-Boaz/BMSX/releases/download/dev
npm install --no-save --prefer-online "$kit/bmsx-sdk.tgz" "$kit/bmsx-player.tgz" "$kit/bmsx-studio.tgz"
```

For native Linux/WSL x64 replays, add `"$kit/bmsx-libretro-linux-x64.tgz"` to the
same install. The SNES Mini kit is published separately after device checks.
Serve the player's `dist/` alongside the cart's `dist/` with cross-origin
isolation enabled and open `index.html?rom=<cart>.rom`. For [Studio and MCP](studio/README.md),
run `bmsx-studio` from the cart checkout and open http://127.0.0.1:8080/.

To try local builds, pass the local tarball paths instead. No checkout or
`tsx` is needed. When the language changes, update both `bmsx-sdk` (cart compiler)
and `bmsx-player` (test compiler). To try a new cartlib release, run
`npm install --no-save --prefer-online "$kit/cartlib.tgz"` separately in the cart; to try cartlib sources,
build with `--override`.
Use **commit-suffixed** files for pinned dependencies: the rolling URLs change
contents and would invalidate a committed lockfile.

**Working on the SDK itself (Linux/WSL).** To use sources directly, build the BIOS
and desired products above first. With `tsx` on PATH, run this in the cart project:

```bash
sdk=/path/to/BMSX
npm link --no-save "$sdk" "$sdk/cartlib" "$sdk/dist/release/bmsx-player" \
  "$sdk/dist/release/bmsx-libretro-linux-x64" "$sdk/dist/release/bmsx-snesmini"
```

Compiler and cartlib edits are live. Rebuild the relevant product after changing a
host or test runner; the existing link follows the rebuilt directory. `npm ci` restores
the project's pinned dependencies. With the same npm prefix, relink by name:

```bash
npm link --offline bmsx-sdk cartlib bmsx-player bmsx-libretro-linux-x64 bmsx-snesmini
```

Studio's build jobs publish their builds in `.bmsx/builds` and keep the current build of
each configuration; the workspace server collects older ones on startup and after its build
queue drains.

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

Use the affected test file for the local edit/test loop:

```bash
npm test -- tests/machine/cartridge.test.ts
npm test -- --test-name-pattern='the mailbox' tests/machine/cartridge.test.ts
```

Live Studio fixtures use the installed BIOS and `studio_test` cartridge.
Prepare these before a focused run on a fresh worktree, or when their build
inputs change:

```bash
npm run build:bios
npm run build:cart -- carts/studio_test
```

`npm test` without arguments lists the named suites; a suite builds the inputs
it needs. Use `npm test -- machine`, `toolchain` or `studio` for a whole area;
`lua` covers all three, and `rompacker` is separate. Area runs compile the
TypeScript test files with shared Node ESM chunks and print one report per
worker lane. Focused `npm test` runs load the selected source files directly.
Tests protect the contracts in `tests/CONTRACTS.md`; machine cases run on the
TypeScript and the C++ machine through the native runners in `tests/cpp`.

Rewind and replay run on the TypeScript host, the C++ host and the libretro
core: `npm test -- runtime-replay`, or with runners from a completed native
Release build: `npm test -- runtime-replay --native-build-dir build-cpp-tests`.
Replay uses a dedicated audio/video/input cartridge and compares small
observations after real restore, seek, playback and branching.

Run the Node areas, the ROM packer, rewind and the BIOS builtins together in
one memory budget with:

```bash
npm test -- headless build-cpp-tests
```

The Release tree (`BMSX_BUILD_TESTS=ON`) needs `bmsx_program_runner`,
`bmsx_execute_rom`, `bmsx_monitor_runner` and the three rewind runners
(`bmsx_runtime_replay_conformance_runner`, `bmsx_host_rewind_conformance_runner`,
`bmsx_libretro_rewind_conformance_runner`).

For routine integration on Linux/WSL, run the automated suite with:

```bash
npm test -- suite build-cpp-tests build-cpp-tests-debug
```

It runs the headless groups, the browser player smoke test
(`npm test -- browser-platform`; install Chromium with
`npx playwright install chromium`) and native renderer parity. Build the
Release libretro core with GLES2 and the Debug tree with
`BMSX_BUILD_LIBRETRO_HOST=ON` first.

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
BMSX_TEST_CGROUP_PARENT=/sys/fs/cgroup/bmsx-tests npm test -- machine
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
npm test -- cart cartlib_test carts/cartlib_test/tests/timeline_assert.lua
```

Important:

- `npm run headless` takes the cart folder name
- `npm test -- render-parity` incrementally builds the render test carts and compares exact pixels from TS headless software, C++ libretro software and offscreen GLES2
- headless runs `dist/host_headless.debug.js` with `dist/system/bmsx-bios.rom`; it does not dynamically load `dist/libbmsx.debug.js`
- `npm run headless -- --tooling` runs Studio's separate `dist/host_headless_tooling.debug.js` product for scenario tests and profiling
- scenario tests are always explicit; the player does not auto-load assert modules
- the ordinary player never scans `tests/` or auto-loads `<cart>_demo.json`
- headless timelines run unpaced, so the full scenario completes as fast as the emulator can simulate it
- use `--capture-dir <dir>` with a headless timeline or guest test to keep its images separate from the source directory; otherwise captures go in the source's sibling `screenshots/` directory
- `npm test -- cart <rom> <test-file>` is the explicit scenario-test path
- Lua scenario tests run through the shared
  `studio/workbench/contrib/scenario_lab/execution_service.ts` owner; the headless
  host only adapts that owner to its frame and capture lifecycle. The packaged
  Lua API exposes `host.press(code, ticks)`, `host.down(code)`,
  `host.up(code)`, `host.at(tick, command)`, `host.capture(label)`, and
  `host.log(message)` for logical-tick input schedules

## Libretro / Custom Host

Build the BIOS and cart ROM:

```bash
npm run build:bios
npm run build:cart -- carts/bricklane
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
- the libretro core loads `dist/system/bmsx-bios.rom`
- the ROM argument must be the cart ROM, for example `./dist/pietious.rom`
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

Two CLIs inspect a built `.rom` together with the `index.bin` its build exported:

- `scripts/rominspector/rominspector.ts` (BMSX) knows the header, the BLua32
  image and the linker map: every data symbol is an entry with its ROM range.
- `cartlib/tools/rominspector/rominspector.ts` is the same inspector with
  cartlib's resources (`resources.bin`): resource ids, types, source paths and
  previews of images, textures, audio, models and documents.

```bash
npx tsx cartlib/tools/rominspector/rominspector.ts dist/nemesis_s.rom --list
npx tsx scripts/rominspector/rominspector.ts dist/nemesis_s.rom --blua32-asm
```

Options:

- `--list` print the entries to stdout (id, type, path, size and start/end
  offsets in hex); this is the default when no other output flag is given
- `--manifest` print the cart manifest (and project root path) as JSON
- `--blua32-asm` print the physical BLua32 disassembly and exit; source-line
  comments use the companion index
- `--blua32-symbols` print the BLua32 symbol tables (function and module
  function counts, system and cart global names) and exit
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
