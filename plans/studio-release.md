# Studio release (repo split, release step 6)

Studio is installed separately from a cart. The project owns its build
command and dependencies. A cart need not use cartlib.

## Decisions (2026-12-19)

- Project model as in Unreal Engine: a project browser (recent projects,
  open a project from any location, New Cartridge, switch project) and an
  editor that works on one active cart project whose directory is the
  workspace root. Projects need not share a parent folder; Studio remembers
  the ones it opened. New Cartridge copies a template that cartlib ships, not
  a cart from the BMSX repository. The existing project selection UI is
  reused; no launcher product, no multi-root workspace.
- Studio is the development extension of the BMSX hosts: the browser side
  builds on the browser host, the Node side (guest tests, Studio under
  control, profiler) on the headless host. It uses their machine
  compositions; no SDK, emulator abstraction or remote-control layer to make
  it independent. Hosts never know Studio, cartlib or the toolchain.
- Studio stays in the BMSX repository (no repository of its own), as a
  separate package whose boundaries the audit enforces.
- Source packages, in this repository and built from one commit:
  `bmsx-common` (machine/ts/common: generic byte, number, hash and
  serialization code several packages use), `bmsx-spec` (machine/ts/spec:
  architecture definitions and BMSX binary formats, no helper bucket),
  `bmsx` (toolchain and BIOS ROM), `bmsx-machine` (machine/ts),
  `bmsx-hosts` (hosts/, internal). The toolchain depends on the spec and
  common only. Products are releases: `bmsx`, `bmsx-headless`,
  `bmsx-browser`, `bmsx-libretro`, `bmsx-studio`; Studio ships complete.
  Internal packages have no release of their own: each product bundles what
  it uses of them.

## Steps

1. One machine composition. **Done (2026-12-19).** `hosts/common/host_machine.ts`
   has the two layers every machine is built from: `createPresentedMachine`
   (runtime, presenter, presentation; takes the machine's input interface)
   and `createHostServices` (audio and system output, task queue, execution,
   rewind, frame session). The browser host (`hosts/browser/machine.ts`:
   `createBrowserMachine`, `runBrowserFrames`) and the headless host build on
   them; Studio's browser page on the browser host, its MCP headless worker
   on the headless host, its offscreen machine (guest tests, Play) on the
   presented machine and Play on the host services. One backend-service step
   (`serviceNextGxBackendRequest`) replaces five copies. The browser player's
   PICTURE menu item moved into the browser startup, so Studio has it too.
2. The source packages. **Done (2026-12-19).** Every import that crosses a
   package names the package (`bmsx-spec/blua32/value`); each package
   exports exactly what others import and declares the internal packages it
   names (`file:` dependencies, no versions). The audit
   (`scripts/audit_architecture_boundaries.ts`) enforces it: no relative
   string leaves its package, every named package is declared, and what a
   package's exports and bin reach names only its dependencies, never its
   dev dependencies (the root's machine and hosts dev dependencies serve its
   tests and scripts). Layer rules resolve package names, so they still see
   cross-package edges. `relativeDebt` is gone. The toolchain no longer
   reaches the machine: the numeral scanner moved into the spec (TS and
   C++), the ROM package readers into `spec/rompack` (TS and C++), and
   `RgbaImage` into common (TS and C++). Single-owner helpers went to their
   owner (bitset → compiler, text_lines → Studio, the CPU profiler →
   Studio's tooling, the Codex process scope → Studio). The host overlay
   font moved from hosts into the machine's host overlay, its only consumer.
   The toolchain release takes its tools from the root manifest's `bin`.
3. Project model: the installed server serves one project (cwd or
   `--workspace`). Project browsing, switching and creation are separate
   future work. A cartlib template would be one choice, not a prerequisite.
4. **Shipped (2026-12-20, 24dbeafa4).** `bmsx-studio` contains the browser
   IDE, workspace server, MCP and headless Studio. It runs the project's
   `npm run build -- --debug` and reads the exported debug ROMs and their
   companion files from `dist/`. The standalone guest test CLI ships in
   `bmsx-headless`.
5. **Verified with cartlib.** The installed release builds and starts
   `cartlib_test` over MCP in the release suite. A separate 2025 checkout
   exercised browser debugging and saving. Neither proves independence
   from cartlib.

## Deferred: a cartlib-independent IDE inside Studio

The editor, language services, compiler, debugger and ordinary project
workflow must not know cartlib. Studio can compose these with features that
understand a specific engine, such as Actor Lab and the cartlib FSM editor.
Keep one distribution. This is a dependency boundary, not a proposal for a
plugin protocol, extra packages or a second build pipeline.

1. Reproduce first. Extend the outside-repository release test with
   `cpu_manual`, using the installed rompacker as its project build script.
   Install Studio separately. No cartlib in the project, no generated
   `resources.bin`, no workspace links or BMSX checkout on the search path.
   Record the first failure in opening, editing, debugging or rebuilding.
2. Trace the generic media and source path. Start with `studio/runtime/`
   (`sources.ts`, `source_registry.ts`, `source_media.ts`, `lua_pipeline.ts`)
   and the browser and headless media loaders. Separate ROM, debug index,
   source mapping and program replacement from cartlib's generated data
   module and resource formats. Put shared operations at the owner of the
   format, not in an IDE copy or a cartlib adapter.
3. Keep engine-specific interpretation in the Studio features that use it.
   The IDE must not invent empty asset tables or check for a particular
   package name. Verify the dependency direction as well as running a cart:
   a bundled copy of cartlib could otherwise conceal an import.
4. Acceptance: in a fresh external checkout use both browser and MCP
   headless Studio to open the non-cartlib cart, navigate to Lua source,
   stop at a breakpoint, inspect a value, edit and save, rebuild through
   the project's command, and observe the changed result. Repeat with a
   cartlib cart and check its resource inspectors. Keep the existing
   release, Studio and authoring suites green.
