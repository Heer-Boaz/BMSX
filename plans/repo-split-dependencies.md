# Repository split: dependency graph (2026-12-18)

First pass over the actual dependencies before splitting BMSX, Studio,
cartlib, rompacker and the games. Measured with a regex scan of TS/JS imports
(type-only included), C++ `#include` and Lua `require`, resolved to files and
grouped by area; plus a search for path strings (`carts/`, `cartlib`) that
couple code to the repository layout. 95 area edges in total.

## Edges that point the expected way

- carts → cartlib (1283 requires).
- Studio (`ide/`) → everything below it: machine/ts 691, hosts/common 413,
  toolchain/lua 316, toolchain/rompack 122, hosts/browser 9.
- hosts → machine (hosts/common 87, hosts/browser 13, hosts/libretro → C++ 90).
- toolchain → machine/ts (lua 34, rompack 89): the compiler and linker read
  the machine spec (opcodes, memory map). Both belong to BMSX.
- scripts/rompacker → toolchain/rompack 53, machine/ts 14.

## Edges that cross a product boundary the wrong way

| Edge | Where | What it is |
|---|---|---|
| hosts/node → ide (19) | `hosts/node/studio/*` | Studio's Node composition lives under the host. Belongs in `ide/node`. |
| hosts/node → scripts/rompacker, scripts/dev (5) | `hosts/node/builds/jobs.ts`, `hosts/node/workspace/projects*.ts` | Studio's build jobs and workspace server, also under the host. `projects.ts` hardcodes `carts/` and the `emptycart` template. |
| scripts/bootrom → ide (16) | `node_tooling_entry.ts` | One tooling host composes both the BMSX tools (timeline, test, capture) and the Studio (`--studio-workspace`, control). |
| machine/ts → hosts/fonts (1) | `machine/ts/render/host_overlay/scalable_font.ts` | Host overlay rendering sits in the machine tree and pulls a host font. |
| tests → ide (7) | `tests/helpers/{cpu_execution,runtime_sources,lua_semantic_project}.ts` | Machine and toolchain tests use Studio code (`ide/runtime/guest_advance`, `ide/runtime/sources`, `ide/common/resource`). |
| toolchain → repo layout | `toolchain/ts/lua/module_path.ts` (`CART_SOURCE_PREFIX = 'carts/'`) | The compiler knows where carts live. |
| rompacker, Studio → `lua-libraries.json` | `scripts/rompacker/build.ts`, `ide/runtime/sources.ts` | One global file names `cartlib` as the library root; the rompacker defaults to `carts/<cart>/res`. |
| cartlib → machine/bios (2), carts → machine/bios (10) | `cartlib/gx/vram.lua`, `cartlib/text/font_catalog.lua`, the `*_manual` carts | Lua requires into BIOS source (`gpu/system_vram_region`, `gpu/system_glyphs`). After a split these need a published BIOS interface, not a source path. |
| carts → machine/ts, toolchain (2) | `carts/pietious/dev/tools/terrain.ts` | A game tool on internal toolchain APIs. |

## Rompacker: generic and engine-specific parts

The rompacker builds every asset kind itself. Who reads them:

| Asset kind | Read by |
|---|---|
| code (Lua compile/link), bin, data, texture, image | BIOS, machine, every cart: generic |
| atlas (`@atlas=`, `gx_atlas_id`) | `cartlib/gx/atlas.lua` |
| collision_shape (image hulls) | `cartlib/collision`, carts |
| model (glTF) | `cartlib/gx`, `cartlib/component`, carts |
| collision_map | `carts/pietious/room/room.lua` only |

So most of the asset pipeline produces cartlib formats, and one kind serves a
single game. A generic rompacker needs a seam where an engine or a game
supplies its asset processors.

## Studio and cartlib

27 Studio files name cartlib directly: Behavior Lens, Scene Editor, Actor Lab,
animation, Scenario Lab action strings, new-file templates. These are editors
for cartlib's engine, not for the machine. After a split Studio either
depends on cartlib, the way an engine editor depends on its engine, or these
contributions move to a cartlib Studio extension.

## Products as the code suggests them

| Product | Contents |
|---|---|
| BMSX | `machine/{ts,cpp,bios,common}`, `toolchain/ts` (compiler, linker, ROM format), `hosts/{common,browser,libretro,libretro_host}`, the Node player and tooling host without Studio, the generic rompacker, `tests/` (contracts 1–10, 17) and its test carts (`emptycart`, `host_smoke`, `renderhwtest`, `vblanktest`, `bare_metal_cart`) |
| Studio | `ide/` incl. `ide/tests`, `hosts/node/studio`, `hosts/node/{builds,workspace}`, the Studio part of the tooling host, `carts/studio_test` |
| cartlib | `cartlib/`, `carts/cartlib_test`, the atlas, collision-shape and model processors |
| Games | every other cart, `collision_map` and `pietious/dev/tools` with Pietious |
| Hardware | `hardware/` (CAD, RTL, reference): no code dependencies found in either direction except `hardware/tools` reading machine/C++ and rompack |

## History and existing mechanisms (2026-12-18, second pass)

### IDE without cartlib existed until September 2026

On 2026-09-01 (`05fad993a`) the IDE held code editor, debugger, find, modal,
problems and resources; one file named cartlib (`ide/runtime/aem.ts`, an
export-slot name). The cartlib editors came in with the Studio functional
design (`33fd74886`, 2026-09-02): Behavior Lens and Scenario Lab 09-02, Scene
Editor 09-04, Actor Lab 09-15, timeline keys 10-09. That design compared UX
options A–E built from the games' authoring tasks; it never placed a product
boundary, so the editors were added as ordinary IDE contributions.

Today the cartlib editors are about 25k of the 110k lines in `ide/`
(scene_editor 7.7k, behavior_lens 7.5k, actor_lab 4.9k, animation 2.7k,
lua_program 1.3k, the action strings in scenario_lab). Everything else added
since September is machine tooling without cartlib knowledge (GPU and GTE
debuggers, ROM inspector, call hierarchy, events, builds, play).

Eleven IDE files wire the editors in, all composition points:
`ide/cart_editor.ts` (controllers, panes, serializers), the editor-input union
in `ide/workbench/common/editor_inputs.ts`, `ide/workbench/workbench.ts`,
`ide/workbench/play_runtime.ts`, `services/play/session.ts`,
`ui/tab/group_model.ts`, the Scene quick access in `commands/controller.ts`,
and four assistant tool files. A Studio composition root that registers its
contributions at those points restores the September boundary with ordinary
modules, no plugin loader.

### The ROM build never had a generic phase

The asset pipeline is older than the console: `atlasbuilder` 2023-03,
`boundingbox_extractor` 2025-05, `gltfloader` 2025-07, written for the
TypeScript game engine that became cartlib (renamed 2026-06-03). The BLua32
linker came later (2026-07-24). So there is no earlier generic rompacker to
restore; the asset/linker split has to be made new.

### What the linker already has

`toolchain/ts/lua/compiler/program_object.ts` is a real object format:
`text`, `rodata`, `data` and `bss` sections; storage symbols with name,
offset, size and alignment; relocations for global slots, constant values and
storage addresses (`bss_addr`, `data_addr`, `data_lma_addr`, `rodata_addr`);
link-value expressions resolved by name at link time. It is produced once per
whole program by the compiler; nothing else produces one.

### How assets reach code today

Not as objects. The rombuilder lays asset payloads out in the ROM's asset area
(`asset_layout.ts`), then `asset_symbols.ts` writes a Lua source module,
`bmsx/assets`, with `<name>_addr` and `<name>_len` fields; addresses in the
relocatable tail are bound afterwards as link values. The same generated
module carries engine records: `emitGxRecords` (cartlib's image records:
texture page, blit command, extent, collision, UV halves), ROM documents,
geometry sizes. The machine and BIOS read no asset table, only these
addresses.

So the BMSX toolchain itself holds cartlib formats: `gx_link.ts`,
`collision_shape_codec.ts`, `model*.ts`, `gltf.ts`, `audio_score.ts`,
`rom_data.ts`, besides the rompacker's converters.

### What the GBA model needs from here

An asset converter must be able to hand the linker an object. The existing
format fits without a new file format: an asset object is a `rodata` section
(payload bytes) with named storage symbols and alignment, and Lua refers to
those symbols the way it already refers to link values. The linker then
places converter output beside compiled code and resolves names; it does not
need to know what an atlas is. What has to change:

- the linker accepts more than one object (today: one program object);
- asset payloads become `rodata` of an object instead of a separately laid
  out asset area, or the asset area becomes a section the linker places;
- the generated `bmsx/assets` module and its engine records move to the
  converters that own those formats (cartlib's atlas and image converter
  emits its own records);
- `gx_link`, collision shapes, models, scores and documents leave
  `toolchain/ts/rompack` for cartlib (or the game that uses them).

Open question for this design: should a converter's metadata (record tables,
not raw payload) be `rodata` with symbols, or Lua source as now? Both reach
code; only the first keeps the linker ignorant of Lua source generation.

## Decisions (2026-12-18)

1. **The project owns the build.** CLI, headless tooling, IDE and Studio are
   equal clients of one build chain. The project names its sources, assets
   and converters; cartlib supplies its converters; the orchestrator runs
   what the project names. The cart's existing `res/manifest/*.rommanifest`
   (with `lua-libraries.json`) is the place to look first; no new manifest
   format unless that one cannot carry it. A cartlib game builds without
   Studio and without the IDE, and the environment never changes the ROM.
2. **IDE and Studio are one product (revised 2026-12-18).** The attempted
   split (branch `feature/ide-studio-split-20261218`, not merged) found
   ~30 IDE files with cartlib concepts beyond 110 imports, including the
   guest test protocol (`'fsm'`, `'actioneffects'`); separating them needed
   registries in eight places. The boundary that matters is instead
   Studio (IDE included) against the machine core and the hosts. Measured
   wrong-way edges: `hosts/node/studio` (19 imports into `ide/`),
   `scripts/bootrom/platforms` (16), `tests/helpers` (6), the Studio page
   scripts; `ide/` into `hosts/common` (27 audit hits) and
   `hosts/common` presentation (3); `ide/runtime/suspended_guest.ts`
   (machine layer) into `ide/` (3). Studio keeps using the TS machine as an
   in-process library; a protocol between Studio and any host is a separate,
   later question.
3. **Carts may use every BIOS module.** No public/private split, no export
   lists, no checks. Consistent with no versioning: a cart is built against
   one BIOS. Phase 2 is therefore only removing the hard-coded source paths
   (`carts/` and `machine/bios/` in `toolchain/ts/lua/module_path.ts`,
   `["cartlib"]` in `lua-libraries.json`): the build passes source roots,
   the compiler knows module names only. A cart already links against the
   system ROM (`scripts/rompacker/build.ts`), so no BIOS sources are copied.
4. **Converters produce objects, not Lua source.** Today's records are
   already `rodata` declarations written as Lua text and parsed back
   (`gx_link.ts`, `rom_data.ts`); they become `rodata` in program objects
   directly. One form per interface: converters do not also emit Lua.
   `assets.groups` (the only real Lua table) is decided separately.
5. **External symbols: research before design.** The question is narrow:
   modules are already link-time namespaces (`module<const>`, `<const>
   require`, ROM tables), so can the compiler take a module's declarations
   from an object's symbol table instead of from Lua source? Research set:
   GNU ld + `objcopy -I binary` (the user's own GBA game, below), wasm-ld
   (linker for a virtual machine), RGBDS/ca65 (ROM-bound, `INCBIN` +
   sections), LuaJIT `-b`. Terra, Nelua and Pallene only if a quick look
   shows static data symbols (Nelua and Pallene compile to C and inherit C
   `extern`). Candidates in BMSX: linked names and
   `ProgramLinkValueExpression`. No asset-only mechanism, no run-time
   registry, no lookup through tables for names known at compile time.

   **Reference: Bradius (the user's GBA game, `S:\Projects\Old GBA\Bradius`).**
   The game owned its build (`Make.bat`: `g++ Bradius.cpp includedData.o
   sinTable.o`, then `objcopy -O binary`); the platform (crt0, the
   devkitadv linker script, libgcc, libAAS) came as a vendor SDK. Two asset
   routes reached the same linker:
   - Raw data: `objcopy -I binary` per file gives `.data` with
     `_binary_<path>_start/_end/_size`; ~410 assets pre-merged into
     `IncludedData.o`. Code declares each one again in `includedData.h`
     (`extern const u16 _binary_..._start;`) and uses `&..._start`.
     Weak points: every symbol is declared twice (object and header), the
     element type lives only in the header, and the names carry the build
     machine's path (`D__Projects_Old GBA_...`), which broke when the
     folder name gained a space.
   - Audio: Conv2AAS writes assembly (`AAS_Data.s`) and a header. MODs are
     a byte index; SFX are start/end words relocated against
     `AAS_SampleData`. A converter emitting source text was normal there,
     because assembling is cheap; the Lua front end is not.
   Lessons: symbol names come from project-relative asset ids, never file
   paths; the compiler should read declarations from the objects so there
   is no second declaration list; record types travel with the object
   (BMSX `rodata` structs already have them).
   **Smallest form found so far (2026-12-18).** No change to the object
   format, no types in objects, no second identity layer:
   - Types stay with the consumer, as now: cartlib reads a record with
     `local audio<const>: *rom_audio = address` (`cartlib/aem.lua`). The
     `struct rom_audio` declaration moves from `rom_data.ts` into cartlib
     Lua source, next to its only reader.
   - The compiler already takes `LuaModuleLinkExports` (module path → names
     bound at link time, `toolchain/ts/lua/compiler.ts`); today a module
     carries them beside generated source. Phase 3 checks whether a module
     may consist of link exports alone, fed from the objects' existing
     storage symbols by the orchestrator. If so, the compiler never reads
     objects or runs converters.
   - Symbol names: the existing `romAssetSymbolName(type, id)`; no new
     naming scheme.
   Reject: module identity or typed symbols in objects, a type registry,
   declaration lists, normalisation layers between file path, asset id,
   module path and symbol.

6. **First converter: audio.** Payload, records with references and
   alignment, referenced from Lua; small enough to shape the object
   contract from real use.
7. **`hardware/` stays in BMSX.**

### Order

1. Cut the edges between Studio and the machine core and hosts: hosts and
   core never import Studio; Studio composes hosts, not the reverse.
   **Done (branch `feature/studio-core-edges-20261218`).** By moving, not
   abstracting:
   - `hosts/node/{studio,assistant,codex,builds,workspace,control}` →
     `ide/node/`;
   - the Node tooling host (`node_tooling_entry`, its options, input
     timeline, headless capture, guest test runner) → `ide/node/tooling/`:
     it always composes the workbench, so it is the headless Studio;
   - Studio contracts in `hosts/common` (`studio_{tools,builds,projects}`,
     `assistant_protocol`, `conversation_observer`, `json_lines`,
     `game_capture`, `offscreen_machine`, `frame_bitmap`,
     `control/protocol`, `input/remote`) → `ide/common/`;
   - `tests/helpers/runtime_sources` and the resource half of
     `lua_semantic_project` → `ide/tests/helpers`; the path-module fixtures
     went to `tests/helpers/semantic_test_harness`, `callGuestClosure` into
     its one Studio test; the rompacker model test reads the package
     directly instead of through the Studio source catalog.
   The audit rules now say the reverse of before: every machine, host and
   `tests/` layer denies `ts-ide`; `ide/` may use hosts. The special layers
   `ts-suspended-guest`, `ts-studio-composition` and `ts-node-tooling` are
   gone (all Studio). Left on purpose: `scripts/serve-dist.mjs` (dev server
   for player and Studio) and the Studio page builders import Studio; they
   are product composition, above both. `cpu_profile_frame` and the player
   entry stay in `scripts/bootrom/platforms`.
2. Remove hard-coded source paths. **Done.** `toLuaModulePath` only
   normalises slashes and drops `.lua`; it reads a path relative to its
   source root. The rompacker already gave project sources root-relative
   `source_path` (`virtualRoot`) and libraries workspace-relative paths
   (`cartlib/...` keeps its name), so only fixtures relied on the
   stripping: the corpus `res/res/foo` case and `corpusFile` went, and
   `profile_lua_semantics.ts` takes `<project-root> [<library-root>...]`.
   No Lua file lived under `res/`. `lua-libraries.json` stays the library
   configuration (read by the rompacker and Studio, never the compiler);
   `join('carts', target, 'res')` stays the build CLI default and
   `ide/node/workspace/projects.ts` keeps Studio's project folder.
   The three remaining audit hits are pure helpers shared by compiler and
   CPU (`scanNumeral`, `valueIsInteger`, `nextPowerOfTwo`) that sit under
   `machine/ts/machine/`; a placement question, not a wrong direction.
3. Research, then design external symbol references; extend the linker
   to several objects. **Research done (2026-12-18).** Question: can a
   `require` be resolved from `LuaModuleLinkExports` alone?
   - Resolver: a module outside the program's sources already exists for
     the BIOS (`ProgramSystemView.module(path)`, read from the system
     ROM's module table); a module with no `ProgramModule` at all is
     refused ("was not provided to the program compiler").
   - Symbolic fields: yes. `linkValues` turn fields of a const module's
     table into `link_value`s; arithmetic on them stays a link expression
     (`static_layout_constants.test.ts`, `blua32_linker.test.ts`); static
     reads never fold them, so sizes and array lengths cannot depend on
     them (as with a C `extern`).
   - Filled from elsewhere: yes, per module, after compilation
     (`applyBlua32LinkValues(linked, modulePath, values)`); the values map
     comes from the orchestrator, not from the linker reading another
     object.
   - No run-time table: yes; the values sit in `kn` with relocations.
   - Experiment: a module whose source is only `module<const> return {}`
     with every field in `linkValues` compiles, links and runs (O0 and O3:
     `font_addr + 4`, `font_len >> 2`, a linked value cast to `*rec`). So
     the remaining coupling is a two-line stub: the compiler wants a
     parsed module to hang `linkValues` on. This is the C `extern`
     model (Bradius wrote `includedData.h` by hand; here the names come
     from the orchestrator). Removing the stub means
     `module_contract.ts` and `buildCompilerSemanticFrontend` accept a
     `ProgramModule` with `linkValues` and no chunk.
   - Today carts use no link values: the cart prefix is laid out before
     compilation, so `bmsx/assets` holds literal addresses. Only the
     system ROM (assets after the image) compiles with placeholders and
     patches afterwards.
   - What link values cannot carry: tables (`assets.groups`) and the
     records themselves. Records are `rodata` today; they need either the
     multi-object linker or placement as payload bytes with their address
     as a link value. Records point at each other (`ref_x.score =
     score_x`), so a payload placed after the image (system ROM) needs
     relocation; that is the design question for phase 4, not phase 3.
4. Audio converter emits objects. **Done (2026-12-18).** Option 2: the
   existing object format and linker, the C `extern` model. Sounds are
   static link-time constants with absolute addresses filled in by the
   linker, with no run-time lookup.
   - `toolchain/ts/rompack/audio_object.ts` writes one rodata object per
     cart: per sound a `rom_audio` record (symbol `audio_<id>`), its
     `rom_sample` or `rom_score` and its payload (`audio_<id>.payload`,
     16-aligned for BADP). Lengths, counts and rates are literal words in
     the records; pointers between them are `rodata_addr` relocations; a
     score's banks are `word` relocations on the existing
     `bin_<id>_addr` link values.
   - The linker places data objects after the program's rodata (one
     rodata range in the image header) and resolves their relocations
     against its link values plus their own symbols. It reports where it
     placed every data symbol (`dataSymbols`), and
     `applyBlua32LinkValues` keeps those addresses when it patches.
   - `assetIsLinked` (audio today) is the one rule the rompacker reads.
     A linked asset keeps its index entry but gets no prefix payload. The
     asset module names it as a link value (YAML is unchanged:
     `$asset: audio:x` becomes `assets.audio_x`), and its index entry is
     placed from the link result (`placeLinkedRomAssets`, in
     `finalizeRompack` and `buildBlua32Tail`). There is no second symbol
     table: Studio and the test cartridge rebuild the object from the
     layer's index entries and payloads (`linkedRomAssets`).
   - Compiler: a const module's link values are fields of its export
     table from the table's creation, so a document can store
     `assets.audio_x` in the same module. The compiler knows nothing
     about audio.
   - The cart tail takes its prefix layout (`prefix`) instead of an image
     offset: the image follows the prefix, and converter objects link
     against the prefix's payload addresses.
   - The structs moved to cartlib (`cartlib/audio/voices.lua`, next to
     `audio_instrument`); struct types are program-wide, so no require
     was added. The toolchain still writes cartlib's record layout; that
     is phase 6.
   - The BIOS has no audio; the system ROM build and other asset kinds
     are unchanged. A module with only link values (no source stub) is
     still postponed until it is needed.
   - Tests: AEM playback builds its sounds with the converter and links
     them (`CartData` in `tests/helpers/machine_program.ts`). The corpus
     document case now refers to a `bin` span instead of a sound.
   - Verified: `npm test -- lua` (1750 pass); `apu_manual`, `pietious`,
     `nemesis_s` and 2026 build and boot headless without faults. The
     2026 cart tests fault in `image.acquire` on the title screen
     (`cause 34h`, address 0) on master too, so they could not check
     sound here.
   - Follow-up: AEM is cartlib, so its playback test moved from
     `tests/machine` to `carts/cartlib_test/tests/aem_assert.lua`. It
     tests the cartlib contract from guest Lua (playbacks, completions,
     channels, transport) and reads only APU registers; the APU's own
     sound output is the machine suite's concern.
5. Other converters. Inventory (2026-12-18): besides audio, `bmsx/assets`
   still carries `<name>_addr`/`_len` for prefix payloads (bin, texture,
   collision shapes, image collision, models, collision maps), the
   `image_geometry_bytes`/`shape_geometry_bytes` maxima, the GX records
   (`gx_link.ts`: image records, tile lists, fixed and texture pages,
   texture descriptors) and the documents (`rom_data.ts`). Lua read
   `image_*_addr` ~220 times, `collision_shape_*_addr` 16, `bin_*_addr` 4.
   Steps, each one converter on the phase 4 pattern, each merged alone:
   - 5a. Images and textures: one GX object per cart with texture
     payloads, image collision payloads, image records, tile lists and
     texture descriptors in `rodata`, and texture pages in `data` (a page
     records its live VRAM slot, so it is writable). The linker's data
     objects gain a `data` section, placed after the program's data like
     its own. An image's link value is its record: `assets.image_x`,
     not `assets.image_x_addr` (today the second is an alias of the
     first; the alias goes, carts are renamed). The geometry maxima become
     constant link values.
     **Done (2026-12-18).** `buildGxDataObjects` (`gx_link.ts`, beside
     `readGxImage`) writes the object for the cart and the system ROM
     alike, so `emitGxRecords` is gone; `buildRomDataObjects`
     (`data_objects.ts`) is the one list of converters. The linker places
     object data after the program's data (same distance in ROM and RAM)
     and derives bss from the total; object relocations go through the
     program's resolver (`rodata_addr`, `data_addr`). Linked image index
     entries take their collision range from the link
     (`romImageCollisionSymbolName`); the prefix no longer holds image
     collision data. The unused tail asset edits went first. Verified:
     `lua` and `rompacker` suites, all cartlib_test files, and frames 300,
     600, 900 and 1500 of pietious, nemesis_s, starcatch and 2025
     byte-identical to master. Note: the `rompacker` suite is not part of
     `lua`; phase 4 missed it (a `resource_scan` assertion, fixed here).
   - 5b. Collision shapes and raw bins: `collision_shape_x` and `bin_x`
     name the payload; a bin's byte length stays a constant link value
     (`bin_x_len`), as in `objcopy -I binary`.
     **Done (2026-12-18).** `buildPayloadDataObjects` (`payload_object.ts`)
     writes one rodata object: a symbol `<type>_<id>` per bin, collision
     shape and raw (non-document) data payload, which `assetIsRawPayload`
     names. The asset module states `_len` from the payload bytes; the IDE's
     source view gives index entries their bytes for it. A document's
     `$asset: bin:x` is now the payload's address; the `rom_span` record
     (address and length), used only by tests, is gone. A linked entry
     carries its payload through the prefix and tail layouts until the link
     places it (`linkedRomAssets` is gone). A data-only cartridge has no
     link, so `layoutRomPrefix` takes `linked` and lays out every payload
     there; before this, its linked assets would have had no bytes.
     Remaining `_addr` symbols belong to models only. Verified as 5a, plus
     lint equal to master.
   - 5c. Models, collision maps and what remains of the prefix.
     **Done (2026-12-18).** Collision maps were already collision shapes
     (one per layer, at build time), so 5b covered them. A model's buffer
     is self-relative (its IMGDEC streams included) and goes into the
     payload object as `model_x`; its glTF source images, read only by
     tooling, follow as `model_x.images`, and the index entry takes its
     `model_texture_*` range from the link. `_len` is now emitted for bins
     only: nothing read it for collision shapes or raw data. The tests of
     prefix `_addr` symbols and tail payload ranges went: in a linked build
     nothing reaches either any more. Verified as 5b, plus frames of
     model_pass_test (a drawn model) and studio_test.
   - 5d. Done. There is one link for every ROM: header | manifest | image
     | diagnostics, in one pass, for the BIOS, an executable cart and a
     cart of data alone. The payload area, payload relocation, `_addr`,
     `assetIsLinked`, `layoutRomPrefix`'s `linked` flag, the BIOS two-pass,
     the linker's `linkValues` input and its post-link patching went
     (`asset_layout.ts` became `asset_entries.ts`; rominspector
     `--asset-symbols` went). Linked asset names are ordinary link values
     resolved from data-object symbols. A data-only cart is what GCC makes
     of a GBA cart without code: the linker places its data objects in an
     image with no functions and zero vectors, and the BIOS reports it as
     not bootable. The linker models "no program" as empty sections, not
     as an invented object. A cart with nothing to link has no image.
     Data needs a ROM device: without one the cart is rejected, because
     a data object needs a ROM address. Verified with the `lua`,
     `rompacker` and cartlib_test suites, lint against master, and 24
     frames byte-identical to master.
   Documents stay Lua: a YAML or JSON document is a Lua value graph, and
   the compiler is its converter (ROM tables for `module<const>`); writing
   ROM tables from TypeScript would duplicate the compiler. After 5d the
   generated module holds only documents and `assets.groups`, and a
   document's `$asset` reference is a link value. Found on the way: the
   BIOS ships cartlib `gx_image` records for its system glyphs
   (`gpu/system_glyphs`, read by `cartlib/text/font_catalog.lua`); that
   is phase 6. The user: the BIOS can work with much rawer constructs,
   fonts included (its terminal already draws from the raw
   `bin_bios_terminal_glyphs`); the tinyfont records serve only cartlib
   and `studio_test`.
6. The ROM builder knows no assets. BMSX defines formats (BADP, IMGDEC,
   GX, collision shapes) and implements the machine; it does not say how
   data for that machine is made. Converters, the asset pipeline and asset
   naming are cartlib's (or a game's); the dependency points one way: a
   converter knows BMSX, BMSX does not know the converter. The model is a
   GBA cart: grit/bin2o write an object and a header that declares its
   symbols; the game's build runs them; `ld` knows none of it.
   - 6a. Extern names in source. A local declared `<extern>` without an
     initializer is the address of the linker symbol of the same name, as
     `extern const u8 font[];` is in C. It is an ordinary link value
     (constant folding and relocations already handle those); an
     undefined symbol is a link error. The rompacker's `linkValues` side
     channel (`ProgramModule.linkValues`, the module contract and
     ConstModule `link`) goes; the generated asset module declares its
     names as `<extern>` locals. Lengths stay constants in the generated
     source, as grit writes `#define fontTilesLen`.
     Done. `<extern>` is allowed only at the top level of a `module<const>`
     (elsewhere a link-value refusal); the IDE's `linkExports` went with
     the side channel: source reads see the extern itself. Found on the
     way: a module's static scope (the compile-time evaluation of its
     declarations) enforced the 248-register frame limit although that
     frame never runs; Pietious's ~250 asset externs hit it. Like PUC
     Lua's compile-time constants, those locals now take no register.
   - 6b. Object file. A data object on disk: rodata and data sections with
     symbols (name, offset, size, alignment) and storage relocations, i.e.
     `ProgramDataObject` serialized. Program objects stay in process: the
     BMSX build compiles Lua and links in one call, as `gcc *.c *.o`.
     A BMSX build CLI takes the manifest, Lua sources and object files and
     writes the ROM.
     Done. An object file is a `ProgramDataObject` as the binary serializer
     writes it; nothing was added to the object. The generic half of the
     build moved to `toolchain/ts/rompack/rom_build.ts`: `linkRomImage`
     (compile and link with data objects), `encodeRom` (header, manifest,
     image, diagnostics as one buffer; the streamed span writer went) and
     `builtinLuaModules` (the GX and firmware modules BMSX gives every
     program). `npm run build:rom` (`scripts/rombuild/rombuild.ts`) takes
     `-o`, `--system` or `--manifest` with `--system-rom`, `--root`, `.lua`
     sources and object files; a source's module path is its path from the
     root. The rompacker calls the same functions; its asset half
     (converters, asset module, index entries) stays until 6d. Verified: the
     rompacker's data objects and Lua dumped to disk and rebuilt by the CLI
     give byte-identical ROMs for the BIOS and six carts, and the
     rompacker's ROMs are byte-identical to master. The manual describes
     `<extern>` (book1, BLua programs).
   - 6c. BIOS on pre-baked data. The BIOS's assets are committed objects
     (and the Lua that declares them); the BIOS build is Lua plus objects.
     The asset builders may make them; the BIOS build does not run them.
     The tinyfont `gx_image` records serve cartlib and go there.
     Done. `npm run bake:bios` (`scripts/bios/bake_assets.ts`) turns
     `machine/bios/res` into `machine/bios/obj/system_assets.o` (system
     texture upload, terminal glyph table) and `machine/bios/system_assets.lua`
     (`<extern>` locals for both); `npm run build:bios` links BIOS Lua with
     the objects in `machine/bios/obj` and scans no resources. The BIOS
     ships no font for carts: tinyfont is the carts' own copy (studio_test,
     starcatch, runtime_bench), cartlib has no default font and
     `gpu/system_glyphs` and `whitepixel` are gone. Studio does not build
     the BIOS: it loads `bios.rom` as firmware, program checks take the BIOS
     imports from it, and the editor opens on the cart's sources alone.
     Verified: frames identical to master for nine carts.
     Follow-up, done. Cart builds never build the BIOS: they link against an
     exported BIOS build named by `--system-rom` (default
     `<output-dir>/system/bmsx-bios[.debug].rom`), found through the
     artifact store's export record, and stop with "Build the BIOS first"
     without one. Studio has no BIOS project administration: no system
     source context, no selected-BIOS row, no BIOS sources in its runtime
     state. The catalog holds cart contexts only; the system image carries
     symbols and the BIOS imports, so BIOS frames stay debuggable as
     instruction frames with symbols, and BIOS memory stays part of the
     machine. Verified: boot screen and BIOS monitor frames captured through
     host control are visible and identical to master.
     Left for 6d: actor lab's fixed-page texture lookup reads a BIOS index
     image that no longer exists.
   - 6d+6e (merged, 2026-12-18: a pass-through of cartlib's records
     into the index until 6e would be temporary code). BMSX knows no asset:
     no PNG/WAV/glTF, no atlas, no manifest of assets, no resid or asset
     type, no AEM or cartlib record. Contract:
     - BMSX cart build: Lua source roots, object files, the ROM manifest
       and an exported BIOS give the ROM and `index.bin` = digest, project
       root, the linker map (every data symbol's name, address and size,
       in release too), symbols, and in debug the Lua source records and
       the encoded objects it linked. Files named as attachments are
       published unread beside the ROM and are part of the input identity.
     - cartlib tooling (`cartlib/tools`, TypeScript) scans `res`, reads the
       filename annotations, runs the converters (atlas, image collision,
       ADPCM/Opus, scores, glTF, collision maps, documents, bins) and
       writes `<cart>/.bmsx/assets/`: the data objects (`*.o`), the module
       `data.lua` (module path `data`, was `bmsx/assets`) and
       `resources.bin` (each resource's resid, type, data symbols, source
       path and metadata, release included), attached to the link.
       `npm run build:cart` is cartlib's build: assets first, then BMSX's
       link.
     - Studio reads `resources.bin` through its server and lacks it
       without one; it relinks from the debug index's Lua sources and
       objects (the ones the project build linked) and finds a resource's
       bytes through the linker map. The BIOS layer has no resources.
     - The BIOS baker is a dev script on cartlib's converters; the BIOS
       build links committed objects only.
     - Actor Lab's fixed-page texture (GX image with texture word 0) and
       the system-atlas branch of the GX link are dead since 6c: deleted,
       not replaced.
     Done 2026-12-19: all 16 ROMs (BIOS and seven carts, debug and
     release) byte-identical to master; the baker reproduces the BIOS
     objects byte-identically. toolchain, machine, hosts and
     scripts/rompacker import nothing from cartlib. Authored text of a
     resource now travels in release builds too (resources.bin is not
     debug-gated).
7. Verify standalone builds. **Done (2026-12-19)**, by a product import graph
   (TS imports between BMSX, cartlib, Studio and games) and these moves:
   - `cart_assets` is now `data` (`require('data')`, `data.lua`); only
     cartlib and Studio know the name, BMSX links symbols.
   - ROM inspection is generic in BMSX: `RomEntry {id, type, path, ranges}`
     (`toolchain/ts/rompack/rom_inspection.ts`): header entries (manifest,
     code, diagnostics) and the linker map's data symbols.
     `decodeRomBuildIndex` reads `index.bin` against its ROM's digest.
   - rominspector is split: `scripts/rominspector` (BMSX: header, linker
     map, disassembly, symbols, cycle cost, hex) runs
     `runRomInspector(argv, layer)`; `cartlib/tools/rominspector` passes
     cartlib's layer (entries from `resources.bin`, previews of images,
     textures, audio, models and documents). Studio's ROM inspector runs on
     the same `inspectRom`.
   - Tests: cartlib tooling tests live in `cartlib/tests`
     (`npm test -- cartlib-tools`); BMSX tests build Lua ROMs with
     `tests/helpers/lua_rom.ts` and raw data objects, never cartlib.
     Pruned as implementation detail: model_asset_layout,
     packed_asset_producer, source_modules.
   Remaining edges, all agreed: the BIOS baker and the host atlas/fonts
   (`scripts/bios`, `scripts/render`) are dev scripts on cartlib's
   converters with committed output; `scripts/products`, `scripts/dev` and
   `serve-dist.mjs` compose products. `cartlib/tests` uses BMSX's test
   helpers (`tests/helpers`); the conformance replay cart selects cartlib
   Lua as a library. Both are questions for phase 8 (packaging).
8. Packaging and physical split. Step 1 done (2026-12-19): the runtime
   replay conformance cart is bare metal (BIOS-generated modules, its own
   `irq()`), the dead preload fixture and `source_cartridge` helper are gone;
   cartlib/tests import nothing from `tests/` (carts link against the
   exported BIOS, `t.after` directly, the document test became a
   cartlib_test cart case); `test_cartridge` and `scenario_media` are
   Studio's (`ide/testing`, `ide/tests/helpers`); the system overload of
   cartlib's relink was dead and went with its tests. Step 2 inventory:
   `plans/studio-machine-coupling-20261219.md`.
   Games split, prepared (2026-12-19). Order (user): games first, then
   cartlib's remaining dependencies, cartlib standalone, the Studio–cartlib
   distribution boundary (Studio imports `cartlib/tools/build`, `inputs`
   and more, which cartlib's release does not export), cartlib split,
   Studio last. Dry run: 2024, 2025, 2026, pietious, nemesis_s, bricklane
   and starcatch, each copied out of the repository with the toolchain,
   headless and cartlib releases installed and nothing else, build with
   `cartlib-build` and play headless; all but 2026 give ROMs identical to
   the repository's build. 2026 builds from its local, unversioned
   `dev/generated` (excluded in `.git/info/exclude`; it derives from the
   arcade ROMs), outside as inside. Game tools find their project from
   their own location and import no BMSX or cartlib module. What moves or
   changes with the games:
   - `tools/arcade`, `tools/taito_football` (Python, used by 2026 alone)
     go with 2026;
   - each game's package.json gains `bmsx` and `bmsx-headless` as
     devDependencies and a `build` script (`cartlib-build`); the root
     workspaces and lockfile lose them;
   - `scripts/snesmini/deploy_profile.json` names the user's games
     (`dist/2025.rom`, `dist/nemesis_s.rom`, `dist/pietious.rom`): the
     default profile becomes the deployer's own file;
   - README examples that build Pietious, `carts/README.md`'s game rows and
     the libretro and snesmini READMEs that name the games;
   - Studio's `cart_maps` is a Pietious room-map editor inside Studio: it
     stays until the Studio decision and does not block the move (it
     parses the open project's sources).
   Decided (user): one repository per game under its current name; full
   history path-filtered with `git filter-repo` (the game folder becomes
   the root, BMSX history stays unrewritten, the games leave BMSX later in
   an ordinary commit); rolling releases of bmsx, bmsx-headless and cartlib
   under stable asset names, local tarballs for daily work, numbered
   releases only at milestones; Lua libraries stay package.json
   dependencies resolved by `require`, `npm link cartlib` for active
   cartlib work (the cartlib checkout offers `cartlib-build` and
   `cartlib-rominspector` like its release). Open: whether cartlib-build
   starts `bmsx-rompacker` through PATH instead of resolving
   `bmsx/package.json`.
   Local trial (2026-12-19), not pushed: all seven filtered repositories
   have a root tree equal to `master:carts/<game>` (2026 adds
   `dev/research/` from `tools/`). Mapping beyond the game folder:
   `src/carts/<game>` and `tests/carts/<game>` (→ `tests/`); 2024 keeps its
   predecessor `src/sint2024`; 2025 and nemesis_s take `deploy/icons/<game>`
   (→ `browser/`, later `artwork/`); nemesis_s takes `scripts/nemesis_s`
   and two `scripts/research/msx` tools (→ `dev/tools/`) and its scene
   migration doc (→ `dev/docs/`); pietious takes `scripts/pietious`, its
   asset sync script and terrain test (→ `dev/tools/`); 2026 takes
   `carts/intcup94` (→ root), the concurrent `carts/powergoal`
   (→ `dev/powergoal/`) and `tools/` (→ `dev/research/`). The
   `deploy/azure/<game>.png` symlinks stay behind (BMSX-relative targets;
   `artwork/cover.png` replaced them). A fresh clone with only `npm ci`
   and `npm run build` gives a ROM and resources.bin identical to the
   repository's build for every game (2026 with its local `dev/generated`
   and `res/img` copied in) and plays headless. Findings: the cart name
   came from the project folder (settled below: the manifest names it); 2026's tracked and historical Power Goal
   reconstruction (original assembly, work-RAM captures, PC maps) is
   already public through BMSX; two historical 2026 symlinks point at
   `../../powergoal/game/`, outside the repository; the game test scripts
   (`tests/*_assert.lua`) run through Studio; whether cart behaviour tests
   need Studio at all, rather than a headless test host, is a separate
   architecture question (parked).
   Programs and names (2026-12-19): each program owns its executability.
   The checkouts' TypeScript entry points carry `#!/usr/bin/env tsx`, so a
   checkout needs tsx on the PATH (a game's own devDependency or a global
   install); the releases bundle them for Node and drop that line.
   cartlib-build starts `bmsx-rompacker` from the PATH (cross-spawn 8, for
   npm's command shims on Windows) and knows no BMSX package. The toolchain
   reads its own code from its own checkout (`TOOLCHAIN_ROOT`), never from
   the user's working directory. The ROM manifest's `shortname` names the
   cartridge and its files; the rompacker owns it and `-romname` is gone (it
   is no ROM content: the machine never sees it). Verified with Pietious
   ROMs identical to master's: the monorepo, all releases, the BMSX release
   with a linked cartlib checkout, a game's own Git repository with both
   checkouts linked, and all releases on Windows (Node 26, a path with a
   space). On Windows, tsx-shebang programs through `npm link` and their
   cross-spawn call were verified with two minimal programs of the same
   shape, not with a Windows install of the BMSX checkout; a checkout with
   its symlinks unchanged (e.g. `artwork/cover.png`) was not tried: Git on
   Windows checks symlinks out as links only with symlink support enabled.
   Build infrastructure direction (user, 2026-12-19): BMSX needs a console
   compiler, not an artifact management system.
   - Studio runs the project's own build command (`npm run build` with its
     debug and optimisation options) and consumes `dist/`; it does not know
     cartlib-build. It cancels the whole process tree, keeps its file
     access bounded and never opens an incomplete build. This removes
     Studio's build dependency on cartlib only; its other `cartlib/tools/*`
     imports (Actor Lab, asset decoding, ROM inspection, debugging) are a
     separate question.
   - The artifact store goes unless a concrete need remains: `dist/` holds
     the build, `.bmsx/` only disposable caches that measurably speed it
     up. A temporary location that keeps a failed or cancelled build from
     damaging the previous result is fine.
   - `build:rom` has no production user (only its own test): find what it
     alone offers; fold that into the rompacker if wanted, else delete it.
   - Measure compiling and linking on representative carts (Pietious,
     2026) before deciding which caches and identities remain.
   Order: finish the program entries, split the games, `build:rom`, Studio
   builds through the project command (not the whole Studio migration),
   artifact store, remaining caches, the other Studio–cartlib imports.
   Original note: Physical repository split? Or root-folder layout only? (Edited by BP) So, in the end, the following would need to be possible: having a repo that only contains cart-code and assets, which can be built independently of the emulator repo, just like a real cart would. So, a cart author would pull the cart repo, install the rombuilder and also install the cartlib toolchain extensions and test the cart on a distribution of the BMSX emulator-host. That is how the workflow should ideally function for cart authors because that is the closest approximation to how real carts are developed and tested. This would also imply that the cart repo should not have hard dependencies on the emulator repo, and any shared tooling or libraries should be accessible as separate packages or modules. The same goes for cartlib, which should be independently buildable and not rely on the emulator repo for its core functionality.

## Not measured yet

- Build scripts and `package.json` scripts that name paths (Makefile, CMake,
  `scripts/products`).
- The `docs/` books: which belong to BMSX, which to Studio or cartlib.
9. Products as workspace packages (decided 2026-12-19). One folder per
   product, each with its own `package.json`; the root is only a workspace
   container. A product imports another only by package name and only through
   the other's `exports`, an explicit list of public modules: no wildcard, so
   the resolver refuses everything else and every new public module is a
   visible decision. The surface is made explicit first, then shrunk. The
   physical split comes later and is then a move (`git filter-repo` per
   package). One repository per game.
   Measured surface (2026-12-19): Studio uses 203 BMSX modules (523
   symbols: machine/ts 68, toolchain/ts 72, hosts/common 36, rest small);
   cartlib uses 46 BMSX modules; Studio, BMSX scripts and Pietious use 25
   cartlib tool modules; games import no TypeScript from BMSX.
   Steps: (1) cartlib as package `cartlib` (folder unchanged); (2) Studio
   into `studio/`, with its own test runner; (3) each game a package whose
   cart build takes its Lua libraries from its dependencies instead of
   `lua-libraries.json`; (4) BMSX, the rest of the root, into `bmsx/` with
   its exports, consumers by name, the `bmsx/*` path alias gone; (5) shrink
   the surfaces. BMSX moves last so that no step leaves BMSX knowing a
   consumer (its test runner still runs Studio's tests today).
   Enforcement: `scripts/architecture_boundary_rules.json` lists the
   packages; `audit_architecture_boundaries.ts --packages` fails on any
   relative string (import, dynamic import, URL, file path) that enters a
   package from outside, and on a tsconfig alias into one. Every `npm test`
   runs it first. Deploy scripts may later move out (the user's website
   repository).
   Step 1 done (2026-12-19): `cartlib` is a workspace package exporting 23
   tool modules (incl. `build_worker`, which Studio forks by package name);
   Studio, BMSX scripts and Pietious import it by name.
   Step 2a done (2026-12-19): each product runs its own tests. `npm test`
   stays the root dispatcher inside the memory budget: it builds the inputs
   (BIOS, carts) and calls `ide/tests/run.mjs` (suite `studio`, any `ide/`
   file) or `cartlib/tests/run.mjs` (suite `cartlib-tools`, any `cartlib/`
   file); BMSX's `test_node_areas.sh` knows only `tests/`, and `lua` is the
   machine and toolchain areas. Consumers bundling BMSX source must know two
   BMSX build details (the `.glsl/.wgsl/.rgba` loaders and the `bmsx-bundle`
   condition of `#bmsx/scalable-font-pixels`); the BMSX package has to carry
   them itself in step 4.
   Step 2b done (2026-12-19): `ide/` is `studio/`, a workspace package.
   Its server moved in with it (`scripts/dev` and the serve scripts are
   `studio/server`, the page renderer `studio/browser/studio_page.ts`).
   `studio` exports only the entry points the product builder bundles (the
   browser Studio and its program-check worker, the Node tooling entry and
   workers, the page renderer, the third-party notices); the builder resolves
   them by package name. Left for step 4, when the root stops being BMSX:
   the test dispatcher and `tests/rompacker/product_bundle_boundary.test.ts`
   name Studio files by repository path; both belong to the composition
   layer, not to BMSX.
   Step 3 done (2026-12-19): a cart's Lua libraries are the packages its
   `package.json` lists under `dependencies`, resolved by Node from the cart
   folder; modules are named from the package name, so the same cart links
   from a workspace or from an installed package. `lua-libraries.json` is
   gone; the build index records the libraries and Studio reads its library
   roots from it. Every cart that requires cartlib is a workspace (`carts/*`);
   game dev tools list theirs under `devDependencies`. A cart takes scenarios
   only from its own folder (the BIOS scenario moved into emptycart).
   Delivery decided (2026-12-19), replacing submodules: BMSX and cartlib
   publish releases. A cart repository plus installed releases is all it
   takes to build and test a cart: the BLua32 compiler and linker with the
   BIOS ROM (BMSX), cartlib (Lua library, asset packer, linter), and one
   emulator host (Node headless, libretro core). No BMSX checkout, no
   building BMSX. Acceptance test for every later step: a game copied to an
   empty folder outside the repository, the release tarballs installed,
   cart built and its tests run. Gaps measured against that test:
   (a) cartlib's build calls BMSX's rompacker in process and imports 46
   BMSX modules, so cartlib's release needs a published BMSX toolchain
   API (the explicit exports become that API) or a CLI boundary;
   (b) cwd assumptions: `carts/<target>` as default project root
   (`rompacker.ts`, `browser_site.ts`), `dist/system/bmsx-bios*.rom`, the
   `.bmsx` artifact store; (c) cart tests run through BMSX's `npm test --
   cart` dispatcher, not through the host directly; (d) the Lua linter is
   `scripts/lint/lua.ts` in BMSX; (e) BMSX's own test carts and four
   manuals require cartlib, so BMSX's tests depend on cartlib: they need
   rewriting on BIOS modules only or move to cartlib.
   Release order (agreed 2026-12-19): toolchain release; repository path
   assumptions out; cartlib release; headless host release; a game built
   and tested outside the repository; Studio on the same distributions;
   then the physical split, which is administration by then. Local
   tarballs suffice, no registry or pipeline. Ownership: cartlib's Lua
   linter, demo carts and manuals that demonstrate cartlib go to cartlib;
   BMSX machine tests run without cartlib; cart tests run on the
   installed host. cartlib's 46 BMSX imports are not exported as they
   are: the public surface follows what cartlib needs, existing functions
   where they fit, no wrappers made for the boundary.
   Release step 1 done (2026-12-19): `npm run build:product -- --target
   toolchain` packs the toolchain (ESM bundles of `rompacker` and
   `rominspector`, both BIOS builds as store artifacts). The bundle swaps
   one module, `system_build.ts` (toolchain identity from the source tree,
   the BIOS read from BMSX's export), for `released_system.ts` (identity
   fixed at release time, the shipped BIOS build), so a cart links the
   same way in the repository and in a cart project. `--project` defaults to the
   current folder; cart sources are a filesystem walk pruning the
   excluded folders (it was `git ls-files`, which broke outside a Git
   repository). `npm test -- release` (also a stage of `suite`) builds
   `cpu_manual` in a temporary folder from the installed tarball and
   compares the ROM byte for byte with the repository's build. Not yet in
   the release: the compiler corpus (Studio, step 6).
   Release step 3 done (2026-12-19), with step 2's path assumptions that
   stood in its way: carts link against the toolchain's BIOS (the BIOS
   build is BMSX's own `npm run build:bios`; `rompacker` has no `--mode`).
   The root package is `bmsx` and exports exactly the 45 modules cartlib
   imports; cartlib depends on it (`file:..`) and imports it by name; no
   tsconfig `paths` remain and the boundary audit derives packages from
   npm and refuses aliases. The toolchain tarball is
   `dist/release/bmsx-0.0.0.tgz` and serves those exports as bundled ESM
   with shared chunks. `npm run release -w cartlib` packs
   `cartlib/dist/cartlib-0.0.0.tgz`: the Lua library plus `cartlib-build`
   and `cartlib-rominspector`, bundled with `bmsx/*` external and
   cartlib's identity fixed (`released_identity.ts`). `cartlib-build`
   takes a project folder (default `.`, so `build:cart -- carts/<cart>`
   in the repository). cartlib no longer uses canvas: PNGs decode
   straight to the machine's `RgbaImage` (pngjs), atlases are row
   copies, so the release has no native dependency and no install script
   (Pietious's converted assets are byte-identical to master's). A cart
   takes cartlib as a dependency (it links into the ROM) and the
   toolchain as a devDependency (cart Lua libraries are the
   `dependencies`). Libraries name their files before the project does,
   as installed ones lie inside it. `npm test -- release` now also copies
   Pietious to a temporary folder, installs both tarballs offline, builds
   with `npx cartlib-build` and compares the ROM byte for byte with the
   repository's build.
   Release step 4 done (2026-12-19): machine control moved from Studio to
   BMSX's Node host (`hosts/node/headless/`: options, machine
   composition, input timeline, captures, control server and session;
   the protocol and `RemoteInput` under `hosts/common/`). The headless
   player plays a ROM, replays an input timeline with captures and serves
   host control (`--control`, `--stepped-control`); it knows no cartlib,
   toolchain or Studio. Studio's tooling bundle keeps only what is
   Studio's: `--test` (the guest test runner), `--studio-workspace` with
   `--control`, and `--cpu-profile`, composed on the same host modules.
   `npm run build:product -- --target headless` packs
   `dist/release/bmsx-headless-0.0.0.tgz`: the release player (Node
   built-ins only) with bin `bmsx-headless`. Pietious owns its demo
   timeline again (`carts/pietious/tests/pietious_demo.json`, removed
   with BMSX's game tests). `npm test -- release` now installs all three
   tarballs into a Pietious copy, builds, replays the demo with
   `npx bmsx-headless` and compares ROM and every capture byte for byte
   with the repository's build on the repository's host. Scenario tests
   (assertions) arrive with the Studio release (step 6). Next: step 5, a
   game built and tested outside the repository, then Studio on the same
   distributions.
   Studio source packages (2026-12-19): see plans/studio-release.md step 2;
   the remaining Studio steps (project model, Studio release) are a
   separate track.
   Gap (e), BMSX's tests without cartlib (2026-12-19): the monitor carts
   (`monitor_test`, `monitor_fault_probe`) are bare carts with their own
   `irq()` and no package; the BIOS monitor parity timeline runs on
   `bare_metal_cart` (`tests/carts/bare_metal_cart/monitor.json`), so
   pixel parity no longer builds `renderhwtest`; `pixel_parity.mjs` takes
   the cart and timeline explicitly. The `cartlib/gx/vram` cases moved from
   `tests/machine` to `carts/cartlib_test/tests/gx_vram_assert.lua`
   (contract 11). BMSX's machine, toolchain, parity and monitor tests now
   build no cart that requires cartlib. Carts left in `carts/` that require
   cartlib belong to others: the games (own repositories); cartlib's
   (`cartlib_test`, `emptycart` as template, the manuals `apu_manual`,
   `gte_manual`, `gte_clip_manual`, `gte_cue_manual` that cartlib's
   PROGRAMMING.md demonstrates, `renderhwtest`, `vblanktest`,
   `model_pass_test`); Studio's (`studio_test`, `edit_restart_test`).
   Release tests by the contract they check (2026-12-19, ChatGPT's split,
   user-forwarded): `tests/release/outside.test.mjs` copies a cart out of
   the repository, installs the releases, builds and plays it with a
   capture-only timeline (the carts take no input) and compares ROM,
   captures and printed lines with the repository's build and host.
   `cpu_manual` checks the toolchain and headless releases (it faulted on
   the int32 model and was rewritten to its manual's example);
   `cartlib_test` checks the BMSX and cartlib releases together and moves
   to cartlib with cartlib's repository (it reads `carts/cartlib_test` and
   the repository host, outside the cartlib package). Pietious's test left
   BMSX: its own repository builds and plays `tests/pietious_demo.json`
   with the installed releases; until that repository exists nothing
   replays the demo.
   cartlib develops standalone (2026-12-19): one BMSX development kit
   (user): the `bmsx` distribution exposes the spec and common modules
   cartlib uses as entry points `bmsx/spec/*` and `bmsx/common/*` (no
   separate spec/common releases), and ships generated declarations under
   `types/` (tsc emit; specifiers that resolve to BMSX sources become paths
   in that tree; `@types/node` an optional peer). cartlib depends on `bmsx`
   and its npm packages only, declares its development tools, has its own
   tsconfig, and runs its tests from its own folder; the toolchain's BIOS
   is found through the `bmsx` package, not the caller's folder; the
   textured-model fixture is cartlib's own. `tests/release/outside.test.mjs`
   runs `npm install`, `npm run typecheck`, `npm test` and `npm run release`
   in a Git checkout of cartlib outside the repository against the
   installed release.
   Deploy without game names (2026-12-19): the browser library
   (`build:site`, `deploy_azure.sh`) and the SNES Mini profile and
   `--game` take cart project folders; a game's target is the folder name,
   as `build:cart` derives it. Artwork by convention, no configuration
   (user): cartlib-build publishes every file in `<project>/artwork/` with
   the build (the rompacker's attachments); the browser package takes its
   icons and the library and the Mini their `cover.png` from that build,
   the host's images otherwise (the old `deploy/icons/<game>`,
   `deploy/azure/<game>.png` and the Mini profile's icon paths). No
   default game list remains in BMSX. Attachments are no compile input:
   `prepareCartLink` reads them itself, a cache hit with other attachments
   becomes a build of the same compilation (its ROM and index copied, no
   compile), and each keeps its path (`artwork/cover.png`), so artwork
   never stands in for a host file. Azure media paths follow the published
   ROM pair, not the artifact id. Verified: a cover-only change keeps the
   compilation; `prepareMiniPackage` (scope game) packs the build covers
   and the host icon for a cart without artwork. Azure entries kept from the previous
   release show their 512 icon until republished, as their cover lived at
   the site root.
   Build boundary (2026-12-19, user: CLI boundary like a console
   toolchain): cartlib converts assets into objects; the toolchain alone
   compiles, links and owns its store, staging and cache; the game project
   owns its recipe; deployment consumes build products. `bmsx-rompacker`
   takes `--attach <path>` (generic: a file under its name, a folder's
   files under the folder's name, symlinks followed), published at
   `<cart>/...`; the linker knows no artwork. A cart build publishes the
   BIOS ROM it links against under `system/`, and the export is the
   distribution: everything but `index.bin`. `cartlib-build` converts,
   then runs the installed `bmsx-rompacker` (`--link-dir .bmsx/assets`,
   attaching `resources.bin` and `artwork/`, every other option passed
   through); cartlib no longer imports the store, publish or the link.
   Browser site, `deploy_azure.sh`, `deploy_builder --rom` and the Mini
   profile/`--game` take exported ROMs (`scripts/products/cart_distribution.ts`)
   and import neither cartlib nor the store; deploy `--build` builds only
   the Mini core and host. Studio's build worker moved unchanged into
   Studio (Studio itself postponed). The release publishes an explicit
   entry list (`PUBLIC_ENTRY_POINTS` in `toolchain_release.ts`), separate
   from the workspace's exports; its declarations type-check without
   `skipLibCheck` (strict), after emitting sources reached through
   workspace links (TypeScript treats those as external libraries).
   Acceptance: two carts built into folder A, A copied to B, store deleted;
   site, one package and a Mini package published from B.
   Still on cartlib's side of the kit: the store for tooling reads
   (`readExportFile` for `index.bin`, which the export leaves out), the
   conversion cache identity (`build_state`, `system_build`),
   `RomInputFile`, and `rombuilder` in a test helper.
   Companion folders (2026-12-19, user: BIOS and cores are the platform
   owner's, no BIOS selection or compatibility layer): a build's artifact
   names `rom`, `index` and `attachments` (no file-name heuristics); store
   and export share one layout, the ROM's companion folder = its path
   without `.rom` (`pietious/`, `pietious.debug/`, `system/bmsx-bios/`)
   holding `index.bin` and the attachments; an export replaces that folder
   whole. Cart artifacts no longer copy the BIOS; the export copies it from
   where the link read it (`PreparedRomArtifact.system`). `readExportFile`
   is gone: inspectors, cartlib tooling (`cartlib/tools/exported_build.ts`)
   and Studio read companion files; the ROM inspector inspects a ROM alone
   (header, manifest, disassembly) and adds names and assets when the
   index is there.
   BIOS as a plain link input (2026-12-19, user): the cart key takes the
   BIOS ROM's digest (one read serves key and link); `systemId`,
   `LinkedBios.id`, prune retention, `recordExport`/`readExport`/
   `readExportRom` and the store's `exports/` records are gone.
   `--system-rom` and `toolchainBios(debug)` name a BIOS ROM file (the
   checkout's dist/system, the release's `system/`); exporting a ROM onto
   itself does nothing. Studio runs a published cart with the workspace's
   BIOS of the build's recipe.
   The converter's identity (2026-12-19, user): a conversion's cache key is
   its inputs, whether the cart has a program, and the converter program.
   cartlib's release bundles what it uses of BMSX (formats, encoders,
   inspector) instead of importing the installed toolchain; at run time it
   needs BMSX only for `bmsx-rompacker`. The release fixes the converter's
   identity as the digest of the bundle esbuild makes of
   `cartlib/tools/build.ts`; the checkout computes the same (~20 ms). A
   change the bundle does not reach, such as the optimizer or an unused
   export, converts nothing again. Captured resource files are bytes
   (`RomInputFile` was the toolchain's); the release no longer exports
   `build_inputs` and `build_state`.
   Before the split (2026-12-19, user): cartlib's tests build carts with
   cartlib-build (`cartlib/tests/helpers/cart_build.ts`) instead of linking
   in process; the asset_rom and toolchain_bios helpers and the CLI test's
   store inspection are gone, and the toolchain release exports seven
   modules fewer (artifacts, rombuilder, system_build, rom_package,
   blua32_bios_imports, header_encode, rom_build). A companion folder is
   the ROM path with `.d` for `.rom` (`pietious.d/`), so a cart named
   `system` no longer replaces the BIOS's `system/` folder. The release
   suite's cartlib release is the one cartlib's own checkout packs; it
   builds the outside cart.
   Gap (d), the Lua linter, is postponed (user, 2026-12-19; its results are
   not in use). Decided shape: split. BMSX keeps the walk and the 43
   general rules (the `general` profile's set), cartlib takes the 41 cart
   rules (plus `fsm_forbidden_legacy_fields`) and composes both in its own
   bin. Prerequisite: the eight `rules/common` files the Lua lint uses hold
   TS and C++ variants in the same file (reaching `typescript` through
   `ts_node`); their Lua variants need modules of their own first, or
   BMSX's export would bundle the TS and C++ lint. `table_fields.ts`
   imports the driver back for its recursion; the walk's hooks remove that.
