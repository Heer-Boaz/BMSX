# Building a cart from scratch (2026-12-19)

How would we build this today if no build infrastructure existed? Rule:
complexity comes from the console, the language or the development
process, never from how our own software happens to be organised.

## What a cart needs

```text
pietious/                         npm install
├── res/  *.lua  package.json     npm run build      → dist/pietious.rom + dist/pietious.d/
└── res/manifest/manifest.rommanifest  (shortname, title, hardware)
```

Playing: `bmsx-headless dist/pietious.rom`. Developing: Studio on the
folder, running the same `npm run build`.

## Measured (release toolchain, fresh clones, 2026-12-19)

| | Pietious | 2026 |
|---|---|---|
| cold: convert + compile + link | 3.60 s | 1.89 s |
| warm, nothing changed (ROM cache hit) | 0.51 s | 0.56 s |
| relink with `--force`, assets cached | 1.43 s | 1.65 s |
| same, debug | 1.65 s | 1.91 s |

The ROM cache saves about one second, and only for a build in which
nothing changed: an edit misses it anyway. The asset conversion cache saves
about two seconds per Pietious build.

## The design

- **One program links a cart:** `bmsx-rompacker` takes the project
  (sources, libraries, manifest, link roots, attachments) and writes
  `dist/<shortname>.rom` and `dist/<shortname>.d/`. It compiles into a
  folder inside `dist/` and moves the companion folder and the ROM into
  place only after the build has succeeded: a failed build leaves the
  previous one intact, and a successful build leaves consistent output.
  The two renames are not one atomic publication, and concurrent builds
  into the same `dist/` are not supported. It links again only when its
  inputs changed or an output is missing (see "Incremental builds").
- **One cache:** cartlib's converted assets in `.bmsx/assets`, keyed by
  their inputs and the converter identity. It is disposable; deleting it
  only costs time.
- **The BIOS** is a file the toolchain ships (checkout: `dist/system`); a
  cart links against it or against `--system-rom`, and the export places it
  beside the cart for the hosts.
- **Distribution:** the three release tarballs. **Development:** Linux or
  WSL, Node, npm, the checkouts linked with `npm link`, tsx on the PATH.
  Windows is supported through the releases. No other combinations are
  products.
- **Studio** runs the project's build command and reads `dist/` (later,
  in its own step).

## What goes

| What | Why it existed | Without it |
|---|---|---|
| Artifact store: `artifacts.ts`, `artifact_lock.ts`, `publish.ts`, `stage.ts`, `build_manifest.ts`'s artifact records, `--store-dir`, `current` slots, prune, export step | cache plus Studio's publication arbitration | direct write to `dist/` by rename |
| Toolchain identity: `build_state.ts`, `toolchainIdentity` seam, `BMSX_TOOLCHAIN_IDENTITY` | keyed the ROM cache across toolchain edits | nothing to key: every build compiles |
| `build:rom` (`scripts/rombuild/rombuild.ts` and its test) | links explicit files to `-o` | the rompacker; no production user |
| Studio's own build path (`build_worker.ts`, job publication into the store) | built inside Studio | `npm run build` (Studio step) |
| Store-based tests (`artifact_store`, `build_state`, `rom_build_cli`) | tested the above | — |

About 600 lines of rompacker and test code, plus Studio's build jobs. The
artifact store is used by six Studio files (jobs, api, sessions, tools,
the build worker, a test), so its removal follows the Studio build step.

## What stays, and why

- **Asset conversion cache and converter identity:** two measured seconds
  per Pietious build.
- **Companion folders:** where the index and attachments of a ROM live.
- **Release bundles:** a release holds no BMSX source and no dependencies.
  The bundling, the `released_*` swaps and the hashbang line are small; the
  checkout/release split itself is the cost, and it buys an install
  without tsx or sources.
- **Node's own TypeScript** (type stripping) could run the checkout's
  programs without tsx, but needs `.ts` in every import specifier and only
  erasable syntax (no parameter properties, enums or namespaces): a large
  mechanical change; not now.

## Order

1. Rompacker writes `dist/` directly and always links; the toolchain
   identity and `--store-dir` go, and so does the BIOS build's use of the
   store. The store remains only behind Studio's build jobs until step 3.
2. `build:rom` goes.

   Steps 1 and 2 are done. One compilation path remains: `packCart` and
   `packBios` compile into a folder. The rompacker and `build:bios` point
   them at a folder inside the output folder and move the result into
   place; Studio's build worker points them at a store staging folder,
   which its jobs publish as before. Gone: the ROM cache lookup and
   reattachment, the toolchain and input identities (and the hashing of
   every input file), `--force` and `--store-dir` on both CLIs, the
   export step, the unused linked-image observer and `build:rom`. Its
   test now drives the rompacker: an object file linked with Lua, the
   result run, the missing-extern diagnostic, and the previous build
   intact after the failed one. Net production code −234 lines
   (+135/−369), tests −87 (+58/−145). All seven game repositories,
   freshly installed from new releases, build release and debug ROMs,
   `resources.bin` and artwork identical to master's; an unchanged
   Pietious build now relinks in 1.4 s.
2b. Incremental builds (done). Removing the store had also removed
   incremental building; they are separate things. A build records two
   digests in the project's disposable `.bmsx/link/<rom>.inputs`: what
   its link read (the toolchain's bundle identity, the recipe, the output
   folder, the libraries, every captured file by name, the BIOS; a debug
   build also its Lua times, which its index records) and its
   attachments, with the files it left in the output folder (name, size,
   time, inode). It links again when the link digest changed or those
   files are not as it left them (missing, or replaced by another
   project's build of the same name), and republishes changed
   attachments without linking. Every Lua
   file of the declared libraries counts as input (173 cartlib files read
   and hashed in ~3 ms), so no list of reached modules is kept: an edit
   to an unused cartlib module relinks. Capture no longer parses; the
   link selects the reached modules. `--force` is back: the rompacker
   and build:bios link again, cartlib-build also converts again. Net
   production code +89 lines with the output check, tests +36. Unchanged builds
   of the seven games from fresh clones and new releases: 0.18–0.26 s
   through `npm run build` (Pietious 0.22 s; 0.15 s calling cartlib-build
   directly), against 1.4 s without it and 0.5 s with the old store;
   ROMs identical to master's.
2c. Next: parse once. The link parses every Lua file to select the
   library modules, and the compiler parses them all again
   (`selectLuaLibraries` builds the chunks, `parseBlua32SourceModules`
   discards them). That costs ~350 ms of a Pietious link.
3. Studio builds through the project command; the store's last users go.
4. The remaining Studio–cartlib imports (Actor Lab, decoding, inspection).
