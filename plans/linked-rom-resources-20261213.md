# Link the resource, not its name

Design and feasibility measurements, 2026-12-13. **Partial implementation, 2026-12-14:** see [measured status](#measured-status).
Inputs: O3 bundled images from the [post-MMIO replays](guest-ram-inventory-20261213.md).
This is independent of the lifetime of BIOS-generated code.

## Decision

A known resource reference in guest code is the machine address of the
**first record the consumer needs**. A sound stream has a BADP header. A
collision shape already has its own binary layout. An image is a rectangle
in a texture, not an independent stream of pixels. Give it a fixed ROM
record, not a pointer to a TOC entry that points to a metadata blob.

Use the existing generated `bmsx/assets` compile-time namespace, not a
runtime root table. No object handles, registry, managed pointers, new
opcodes, or language syntax. No automatic rewriting of matching string
literals. A string in dialogue is still a string.

Bradius used objcopy, linker symbols and direct references to graphics and
audio (Data/Raw2O.bat, Objects/Boss.cpp, AAS_Data.h). The useful distinction
in [Butano's sprite_item](https://github.com/GValiente/butano/blob/master/butano/include/bn_sprite_item.h)
and [sprite_tiles_item](https://github.com/GValiente/butano/blob/master/butano/include/bn_sprite_tiles_item.h)
is also between a static description referencing data and a live sprite.
BMSX additionally relocates textures in VRAM. A ROM address is **not** a
VRAM address.

## One representation for frame selection

* Single static image: refer to its linked symbol directly. A constant pool
  load is possible; no sequence and no lookup by ID.
* General sequence: one typed read-only vector of 32-bit image addresses in
  authored order. Repeats cost four bytes, not another image. No Lua table,
  RomTable, tagged slots, header, or GC traversal. A vector of eight costs
  32 bytes of ROM before section alignment. Do not copy it into RAM.
* Do **not** require adjacent descriptors or support a second sequence mode.
  In the Pietious ROM, the eight daemon death images occur in the order
  8, 3, 2, 1, 7, 6, 5, 4. Sorting by name does not encode animation order,
  reverse playback, repeated frames or sharing between animations. A regular
  tile sheet is a different case: use its bank and cell coordinates directly.

Illustrative authored BLua, with proposed exports (no new grammar):

```lua
local assets<const> = require('bmsx/assets')
rodata flash: word[2] = {
    assets.image_schoorsteen_flash_1_addr,
    assets.image_schoorsteen_flash_2_addr,
}
```

Share the same sequence between the two Moon flashes. Keep the existing
one-based animation index; typed storage indexes from zero. Derive count
from the declared extent at the definition, not an independently maintained
number. For named clips keep name selection outside update. In
`cartlib/component/sprite_animation_component.lua` the factory currently
builds a second frame_sources table **per sequence**, not per actor.
Remove that table and the parallel id/source pair. At a frame transition
read one address, and publish it to the sprite and collision consumers.
No frame-vector access on unchanged ticks or per rendered quad. Preserve
elapsed-time carry, skipped frames, loop, final frame, deactivate and flips.

In Pietious the death overlay currently resolves names at module init,
not in the draw loop. Select the one or two frame addresses before
draw_parity, then hoist invariant packet words outside repeated_image's
inner loop. Do not replace one indexed Lua access by repeated ROM loads.

## The packer and linker boundary

Inspected with toolchain/ts/rompack/loader.ts on actual built images:

| Domain | Images | Own payload start | With collision | Texture assets | Occupied image pages | Audio |
|---|---:|---:|---:|---:|---:|---:|
| BIOS | 108 | 0 | 108 | 0 (fixed) | 1 | 0 |
| Pietious | 371 | 0 | 371 | 5 | 9 | 68 |
| Nemesis S | 294 | 0 | 294 | 8 | 26 | 28 |

1. scripts/rompacker/rombuilder.ts already has image dimensions, placement,
   splits and collision payload. toolchain/ts/rompack/asset_layout.ts assigns
   payload ranges. Lay out the actual records and spans once at that
   boundary. Use the existing symbol generation in asset_symbols.ts. It
   currently filters on payload start, so none of these images has an
   image payload symbol today. Bind references by domain, kind and resource
   identity, never by reverse-parsing the sanitized symbol. Diagnose symbol
   collisions, missing references and wrong kinds during building.
2. Cart prefix data preceding code can supply final addresses during
   compilation. System assets follow the fixed-position BIOS executable;
   their final addresses depend on executable size. Do not bake provisional
   values into instructions or arrays. Use the same layout in normal builds,
   test cartridges and IDE relinks. A rebuilt image owns its references;
   never carry old absolute addresses into a different layout.
3. **Proven gap.** An O3 system fixture returned 8888 after relinking a
   scalar export from 6156. The same export in a word[2] initializer was
   rejected by FunctionBuilder.writeStorageScalar. A non-relocating export
   succeeded. For variable indexing the observed selection was MULVK,
   ADDVV, LDW after loading base and index. No table access, but not free.
   A known index used LDW with byte displacement.
4. Where a symbol moves, extend the **existing** link-expression path for
   32-bit raw storage destinations. The current rodataConstRelocs write
   string constant-pool indices, and applyBlua32LinkValues writes tagged
   values. Neither is a raw address fixup. Use the same expression evaluator
   but write only the target word in the final section. Test a moved symbol
   next to unchanged canaries and a repeated reference. No extra linker,
   runtime patch pass, or support for arbitrary runtime initializers.

## What changes on a texture move?

In cartlib/gx/atlas.lua both allocation and replacement align Y to 256
rows. X is aligned to 256 words for direct16 or 64 words for palette4
(256 texels in both modes). Thus the low eight U and V bits of every
corner are invariant. The draw mode depends on the placed page, the CLUT
on the placed palette. Use a page of a particular **atlas**, not a global
physical page number: unrelated textures can use the same VRAM at different
times.

Proposed ordinary image record (32 bytes, not a new CPU type):

| Offset | Fields |
|---|---|
| 0 | Texture descriptor address (fixed system texture has known placement) |
| 4 | Byte offset of page binding within the owning placement block |
| 8 | Source X, Y (two u16, full coordinates for regions) |
| 12 | Width, height (two u16 in size-word order) |
| 16 | Collision data address |
| 20 | Address of counted split list, zero for single-page sources |
| 24 | Four page-local GP0 UV halves (u16 each, quad order) |

Use the owner's existing layout/GP0 definitions. Compare the packed bytes
against BLua field loads. No field-by-field Lua construction. The price of
preparing four UVs is eight ROM bytes per image; verify actual loads and
packet costs before freezing this layout. A split surface owns a counted
ROM span of pieces with offsets and page references; no per-piece table.
Select its writer at surface assignment as today. Region, affine, flip and
custom blend paths still consume their specific inputs.

For each used page the placement block needs two words: current draw mode
and the already positioned CLUT contribution (zero for direct16). Use a
typed contiguous block, **not** one Lua table per page. Address it by a
known base plus the descriptor displacement, not a hash lookup. Keep the
base stable through eviction and replacement. Size by the packed page set,
not the number of images, VRAM positions or possible IDs. The fixed BIOS
page needs no mutable slot. The existing atlas owner retains allocation,
upload and eviction state. On admission, publish the page words before the
first consuming packet. Discard per-image refresh lists. Retain the
correctness of draw-mode spans when a texture moves; refresh affected
spans after publication, not every frame. In particular,
cartlib/component/tile_layer_row.lua refreshes row packets on a placement
revision, and carts/pietious/room/terrain.lua invalidates a prepared tape.
Preserve these invalidations on movement of a bound page. Do not retain a
reverse list of images just to decide whether to advance the revision.
Animation state can hold a ROM address across eviction; a copied packet
cannot outlive the placement it was prepared for.

| Budget, not measured savings | Pietious | Nemesis S |
|---|---:|---:|
| Existing encoded image metadata payloads only, ROM B | 9,846 | 7,648 |
| Proposed 32-byte image records, ROM B | 11,872 | 9,408 |
| Two placement words per used page, RAM B | 72 | 208 |

The last row excludes texture management, sprite state, bindings for
spans, and page rounding. Prefer an exact linked typed block for these
small fixed sets; measure the increment in page-rounded BSS too. Do not
reserve a worst-case pool. The ROM rows omit texture records, TOC, source,
alignment, frame vectors and code. Do not claim a net ROM reduction or
count the previous bin/rom_dir/image census as savings.

### Feasibility probe (temporary, TS interpreter, O3)

Read each packed image and texture with loadRomAssetList. Group by atlas
and source X and Y divided into 256-texel pages. For each atlas enumerate
every aligned X/Y fitting the 1024² word store, including the palette row
and minimum palette width. Ignore contention with other allocations, so
this is a superset of possible individual placements. Use the fixed system
coordinates once. Compare the actual refresh_direct16_source and
refresh_palette4_source in atlas.lua with page-based assembly using
cartlib/gx/gp0.lua. Compare draw mode plus all four UV words:
UV0 includes CLUT, UV1 includes texture page, UV2 and UV3 are unchanged.
All **108 + 15,268 + 5,320 = 20,696** comparisons matched.

This establishes the word split, not instruction cost, rendering parity or
allocator behavior. None of these ROMs has a split image. Require a real
split-surface fixture, relocation, eviction/reuse, a mixed-page span, fixed
glyphs and region/flip draws before removing the old writers.

## Remaining consumers and deletion boundary

* Collision: use the same linked image address for identity, read its
  collision address directly. Preserve the four authored flip variants.
  Admission and mutable collider state are not resource metadata.
* Audio: link AEM audio references, including transitions and stingers,
  when packing. Keep stream address and length, priority and the existing
  BADP header; don't duplicate the header into a Lua table. Enumerate
  packed event maps via a counted ROM span, preserving precedence and
  event selection. Playback slots, cooldowns and modulation remain live.
* Models and data: retain existing binary layouts where already suitable.
  Bind model/texture spans directly. Replace packed lists of resource names
  such as Pietious terrain art with linked references at their producer.
  Never infer arbitrary string semantics from their spelling.
* Audit remaining lookup callers, including tests, generated code, system
  vs cart shadowing and source reload. Resolve finite choices at build
  time. If genuine open-ended name lookup is required, identify that
  specific consumer before designing any index. No compatibility lookup
  on the draw path. Remove rom_dir and redundant metadata decoding with
  their final consumers. Host inspection and reload read the TOC
  independently; deciding whether to keep it in release ROM is a separate
  file-format decision, not a guest heap optimization.

## Acceptance and stop conditions

Replace producer and consumers together per resource contract; no dual
representation or permanently retained prototype. First prove an
end-to-end image/animation/collision path with the actual atlas mover.
Verify static and relocated references, generated code, packet words,
allocation sites and matched guest work before generalizing to other kinds.
If guest cycles regress, inspect the real packet writer, not a standalone
array benchmark. Do not add a VM feature or another cache to cover it up.

Use Lua assertions for cart behavior. Test linker correctness in the
toolchain. Run the same ROMs in TS and C++; compare completion, pixels,
audio, GC activity, guest cycles, boot work, ROM bytes and total gameplay
RAM (fixed, after GC, per-step mean/p99/p99.9/max). Replay the inventory
routes including both Moon encounters. Check physical Mini frame times
including p99, max, overruns and missed deadlines before claiming speed.
Stop when static lookup has gone, placement follows pages, selected
frames allocate nothing and target costs are satisfactory.


## Measured status

2026-12-14, through 8183c8d87. The design above describes the target,
not a list of completed changes.

* 892012129 and 8183c8d87: the builder supplies the ROM layout and drives
  linking. Raw words in .data and .rodata can refer both to late asset link
  expressions and to addresses of typed storage. The former are re-evaluated
  for the final payload layout. The latter use the same section symbols as
  constant operands. Neither writes a tagged constant into the raw span.
  No VM extension or guest patch step. This supersedes the feasibility
  probe's rejection of the word array.
* 972898b2f: generated event map addresses and four-word BADP stream
  descriptors live in ROM. AEM selects a descriptor at event compilation,
  not on each playback. It still decodes the event program. Only the map
  enumeration uses TOC order (event merge precedence); stream ordinals
  use canonical asset ID order at cook and relink. Scan order broke the
  room music assertion on a source rebuild.
* 37fa10152: the Nemesis S stage keeps the tape's integer art selector,
  including overrides and water. A visible row stores sheet, UV and size
  directly. Moving the texture refreshes page and CLUT without losing the
  selected cell. No tile object or ever-growing table of visited cells.
  The three bank sheets are still resolved by name at stage setup.

Native C++ software presentation, O3 bundled, same input snapshots, funding
and [intervals](guest-ram-inventory-20261213.md) as the post-MMIO baseline.
Fixed guest bytes plus intra-step peak physical allocator occupancy; MiB,
nearest-rank quantiles, natural collections. Not a post-GC live set.

| Route | Fixed KiB | Mean | p99 | p99.9 | Max | Peak step | Collections / steps, whole run |
|---|---:|---:|---:|---:|---:|---:|---:|
| Pietious before | 452 | 2.4889 | 2.5223 | 2.5223 | 2.5224 | 9287 | 3 / 140 |
| Pietious after | 452 | 2.4058 | 2.4391 | 2.4391 | 2.4393 | 9296 | 3 / 133 |
| Nemesis S before | 456 | 2.5295 | 3.1450 | 3.1741 | 3.1870 | 18844 | 8 / 331 |
| Nemesis S after | 456 | 2.3581 | 2.9760 | 3.0032 | 3.0155 | 20710 | 7 / 255 |

Audio-only revision 972898b2f: mean/max 2.3898/2.4234 and 2.4284/3.2005.
The combined revision did not improve every metric over that revision:
Pietious occupancy was about 16 KiB higher. The audio-only Nemesis S
peak exceeded baseline despite a lower mean and one fewer collection.

| Guest CPU slice debits / size | Pietious before → after | Nemesis S before → after |
|---|---:|---:|
| Before route (600 / 850 host steps) | 15,613,310 → 15,431,277 | 16,731,933 → 16,613,503 |
| Route (9,000 / 25,150 steps) | 250,276,433 → 250,272,658 | 1,122,912,606 → 1,121,055,896 |
| Cart ROM bytes | 22,912,818 → 22,909,622 | 20,664,743 → 20,659,803 |

The 301,546-byte BIOS was identical. All 9,599 / 25,999 presented pixel
hashes matched at the same steps, including the two Moon encounters.
The APU produced the same total stereo frame counts (8,507,842 /
23,042,073), **not byte-identical PCM**. A separate ingress trace compared
all 72 / 1,030 ordered commands and register words. Only timestamps and
relocated source addresses differed. All 68 / 1,004 PLAY payloads compared
byte-for-byte equal at those addresses. Commands arrived 5.024–5.026 ms
and 2.768–3.723 ms earlier respectively at 33,868,800 Hz. No alignment
or timing correction was applied. Temporary probes only.

143 focused compiler, linker, packer and Studio tests passed with the native
CPU runner enabled. Headless Lua checks covered Pietious room music, Nemesis S
pause, visuals, water, harbor, window and long traversal, and Starcatch.
No physical Mini timing or full TS replay comparison here.

**Open boundary:** image/texture records, frame vectors, page publication,
sprite collision, models, authored data and Studio identity still need the
graphics migration. The guest directory still indexes image, texture and
model entries. Do not treat this as a measurement of its removal. The
split/eviction/relocation tests above remain required before switching the
packet writers.
