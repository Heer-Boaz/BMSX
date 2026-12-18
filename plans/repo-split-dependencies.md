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

## Decisions for the user

1. Studio and cartlib: does Studio depend on cartlib, or do the cartlib editors
   become an extension?
2. BIOS interface for carts: the BIOS modules cartlib and the manual carts
   require by source path; publish them how (an SDK folder with the BIOS
   sources, or link-time symbols only)?
3. Asset processors: a plugin seam in the rompacker, or cartlib ships its own
   pre-build step that produces generic `bin`/`data` assets?
4. `hardware/`: its own repository too?

## Not measured yet

- Build scripts and `package.json` scripts that name paths (Makefile, CMake,
  `scripts/products`).
- The `docs/` books: which belong to BMSX, which to Studio or cartlib.
