# Studio release (repo split, release step 6)

Studio runs on the packages a standalone cart project installs (`bmsx`,
`cartlib`): no BIOS sources, no BMSX test helpers, no repository layout.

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
3. Project model: the server serves one project (its directory is the root);
   recent projects live in the user's Studio state; Open Project and New
   Cartridge take any directory; switching re-roots the server and reloads
   the page. `carts/<target>` discovery, target names and the emptycart copy
   go. New Cartridge uses cartlib's template.
4. Studio release: `bmsx-studio` package with the server, the browser page
   and workers, and the tooling host (guest tests). The BIOS comes from the
   project's `node_modules/bmsx`, builds from its `node_modules/cartlib`.
5. Acceptance: a Pietious copy with the four tarballs installed opens in the
   installed Studio, which builds and runs it, and Pietious's scenario tests
   run on the installed tooling host.
