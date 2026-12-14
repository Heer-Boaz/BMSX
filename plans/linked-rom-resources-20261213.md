# Link the resource, not its name

Design and feasibility measurements, 2026-12-13. **Linked graphics and audio, 2026-12-14:** see [graphics results](#graphics-results).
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
  their final consumers. Host inspection and reload still read the TOC;
  see [the package decision](#package-and-monitor-decision) below.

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


## Measured status before graphics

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

## Graphics results

2026-12-14, ce3e9202d versus 1c9162d28. These supersede the proposed
layout and the earlier feasibility estimates above.

### Shipped boundary

* The ROM builder lays out payloads and supplies the existing compiler and
  linker with the generated asset module. No second linker. ebc81bc01 lays
  out static declarations before copying each initializer into its final
  section once. No copying the entire section prefix per declaration.
* GX images are 32-byte records. Compared with the proposal, +4 is the
  **direct address** of two page words, +8 the preselected GP0 rectangle
  command. Regions use page-local UVs. The rest of the offsets above hold.
  Split lists contain a count then 36 bytes per piece (image and local XY).
  Texture descriptors include an address and origin per used page. These
  origins also let Studio recover atlas coordinates without reading a later
  VRAM placement. Fixed BIOS pages live in ROM; movable pages in .data.
* A sprite's imgid is the image address. Sprite animations index linked word
  vectors. Timelines still own authored timing and events. Collision uses
  the image's collision pointer and shares the geometry binding, without
  another per-collider image dictionary. Models use stream addresses.
  The castle terrain palette and stage banks are linked at their producers.
  The guest directory and guest TOC metadata decoder are gone; the file
  TOC still serves tooling. No TS/C++ runtime or ISA changes.
* Two failures found by replay: emit packed UVs as hexadecimal words (the
  low half 0xe8dd rounded to 0xe900 via a Float); convert elapsed animation
  beats to an Integer at the clock boundary. A Float quotient promoted the
  pointer addition to Float and selected a different ROM word even when the
  displayed frame index was correct. Raw Lua arithmetic was not changed.

### Replay

Native C++ software presentation, O3 bundled. Same inputs and funding as
above. Fixed + intra-step high-water occupancy in MiB, not post-collection
live bytes. GC columns cover the whole run. Fixed remained 452 / 456 KiB.

| Cart / inputs | Mean | p99 | p99.9 | Max | Peak step | GC cycles / steps |
|---|---:|---:|---:|---:|---:|---:|
| Pietious before | 2.4058 | 2.4391 | 2.4391 | 2.4393 | 9296 | 3 / 133 |
| Pietious after | 2.1329 | 2.7436 | 2.7775 | 2.7900 | 783 | 3 / 112 |
| Nemesis S before | 2.3581 | 2.9760 | 3.0032 | 3.0155 | 20710 | 7 / 255 |
| Nemesis S after, identical input steps | 2.0848 | 2.7879 | 2.8130 | 2.8257 | 23577 | 7 / 233 |
| Nemesis S after, matched gameplay | 2.0705 | 2.6246 | 2.6819 | 2.8664 | 18997 | 7 / 233 |

**Pietious regresses in the gameplay tail.** The third collection starts at
step 773 rather than 66. It now overlaps the gameplay window (601–9600).
At step 783 the heap alone still occupies 2,461,888 bytes; by step 819
the GC step count has settled at 112 and fixed + occupied is 2.0879 MiB.
From 826 onward the peak is 2.1492 MiB. Including startup the previous
maximum was 2.9994 MiB at step 68, now 2.7900. No forced collections.

A separate command-only run counted positive Lua heap bookings (record
charges and positive backing growth, not physical block sizes or host
allocations). The fixed, logical and physical occupancy, peak, GC counters,
tick and domain matched the software run at every step. Before/after on
matched gameplay, with the pre-route separated out:

| Guest logical charges | Before bytes / bookings | After bytes / bookings |
|---|---:|---:|
| Pietious pre-route | 2,540,297 / 28,995 | 2,292,048 / 26,961 |
| Pietious gameplay | 113,484 / 1,084 | 107,012 / 1,043 |
| Nemesis S pre-route | 1,525,065 / 17,517 | 1,379,874 / 16,313 |
| Nemesis S gameplay | 5,795,954 / 53,977 | 5,714,525 / 53,245 |

Most of the change in allocation volume is before the route. These are
not measurements of retained roots or elapsed GC time. The frame selector
loads an address from a word span; it builds no resolved image array.

| Cost | Pietious | Nemesis S |
|---|---:|---:|
| Pre-route guest cycles, identical steps | 15,431,277 → 14,178,841 | 16,613,503 → 16,434,334 |
| Gameplay cycles, identical steps | 250,272,658 → 245,952,408 | 1,121,055,896 → 1,132,995,340 |
| Gameplay cycles, matched images | −1.73% | 1,121,055,896 → 1,107,025,994 (−1.25%) |
| Cart ROM bytes | 22,909,622 → 22,886,446 | 20,659,803 → 20,638,343 |

BIOS ROM 301,546 → 308,666 bytes. Pietious differed on 57 startup
presentations through step 123, not on any of the 9,000 gameplay steps.
Nemesis S started earlier: unchanged absolute input timing produced a
different route (24,947 differing presentations, 1,051 vs 1,030 audio
commands). **Do not use it as an equal-work speed comparison.** A separate
run removed two idle input snapshots after step 600, repeating the last
snapshot twice at the end. No processor grant changes. All 25,150 images
at 849–25,998 matched the old 851–26,000, including both Moon encounters.
On matched routes, all 72 / 1,030 APU commands matched except timestamps;
68 / 1,004 PLAY payloads matched byte for byte. Stereo frame counts were
unchanged, not a claim of identical audio timing or samples.

### Physical SNES Mini

Release ARMhf, software GX with GLES2 presentation, audio on, rewind off,
paced input, 20.096 ms period. Same short timelines as the previous Mini
checks. Single runs of the final ROMs. The standard host reports p99 in
one-ms buckets. These are retro_run costs, not intervals between flips.

| Cart | Warmup / timed ticks | Mean ms | p99 ms | Max ms | Over period / missed deadlines / dropped |
|---|---:|---:|---:|---:|---:|
| Pietious | 1700 / 500 | 4.510 | [6,7) | 6.389 | 0 / 0 / 0 |
| Nemesis S | 600 / 600 | 4.145 | [5,6) | 9.080 | 0 / 0 / 0 |

No ALSA underruns in either measured interval. Both logs also report
one underrun in the separate shutdown audio statistics. No full-session,
boot or boss timing claim. Temporary host/core and ROMs removed.

### Verification

237 focused compiler, linker, packer, bank and Studio tests, including
the native CPU runner; toolchain and Studio typechecks; browser Studio
build. 23 headless Lua scenarios spanning Pietious, Nemesis S, 2024,
2025, Studio Test and Starcatch. A temporary 2025 Lua check forced the
four-piece title texture out of VRAM and back at a different origin.
Checked the 21-word packet count, page changes, opcodes, UVs, positions
and extents before/after, and mixed-page span selection.
Source projection on the built Studio project resolved custom images,
BIOS glyphs, both named and sequential animations and textured models.

The TS offscreen player ran the same release images and matched the
native tick sequence at every step and the 256×192 image hash every
100th step: Pietious 9,600 steps / 96 samples, aligned Nemesis S 26,000 /
260. No supervisor faults. A separate TS run with unshifted Nemesis S
input was terminated (SIGTERM) after sample 188; no completion claim for
that run. The native before/after image comparisons above are per step.

## Release package audit

Removing the Lua directory did **not** remove the directory from the
file. These are actual release sections, not estimates of RAM savings.
The metadata column counts only the shared property dictionary and its
records. It excludes the manifest, game data, AEM and model payloads.

| Image | Entries | TOC bytes | Metadata bytes | Sum |
|---|---:|---:|---:|---:|
| System | 111 | 16,362 | 2,521 | 18,883 |
| Pietious | 455 | 67,862 | 11,019 | 78,881 |
| Nemesis S | 375 | 49,127 | 8,306 | 57,433 |
| Bare metal cart | 3 | 413 | 0 | 413 |

* [layoutRomPrefix](../toolchain/ts/rompack/rom_prefix_layout.ts) only
  gates source metadata on includeSources. Images, textures and audio
  still get binary object records, not JSON text. [finalizeRompack](../scripts/rompacker/rombuilder.ts)
  always appends BTOC: 84 bytes per entry plus header and strings,
  including names, source paths and project root. For example, Pietious
  ships 371 image metadata records as well as linked GX records.
* [Browser boot](../hosts/browser/boot.ts) decodes **every** entry to
  look for the optional romlabel, even when absent. Neither game has one.
  [Libretro error reporting](../hosts/libretro/runtime_error.cpp) loads
  [tooling images](../machine/cpp/rompack/tooling/blua32_media.cpp)
  and searches the TOC for symbols even with no debug symbols. Studio,
  source relinking, inspectors and test media also use the directory.
  Normal guest execution does not. The cart linker reads BIOS imports
  from the linked BLua32 image, not the TOC.
* Preserve hardware composition and title (54 / 47 bytes of manifest)
  separately from inspection data. Give the optional boot label a direct
  range, and resolve debug symbols only on media carrying debug info.
  Keep the index and source metadata out of both release and debug ROMs.
  Omit before assigning linked addresses, not by truncating the
  output. AEM precedence must still match the builder's token ordering.

### Binary object graphs outside TOC and metadata

* [Audio events](../cartlib/aem.lua) still decode and merge rule trees in
  Lua (3,996 / 2,297 bytes on ROM, 53 / 38 top-level events). Stream
  references are linked, but the rules are not executed in place.
* [Pietious](../carts/pietious/castle/map.lua) decodes 22,226 bytes for all
  24 rooms, then builds room templates. The terrain tape does not replace
  all that information. [Nemesis S](../carts/nemesis_s/stage.lua) reads
  512 bytes of configuration plus the native stage tape. The release
  also carries the 43,920-byte full authored stage, used by regression
  scenarios, not by gameplay. 2024 quiz and 2025 transition configuration
  also use bin.decode. Avoid treating every serialized value as disposable
  editor data or assuming that a linked address implies zero decoding.

### 3D is a separate format, not a TOC feature

The December 15, 2025 builder
(a7bd0e9b9, scripts/rompacker/rompacker-core.ts:1384–1416)
serialized meshes, animations, nodes, skins and texture references with
separate image bytes. src/bmsx/component/mesh_component.ts sampled clips
and submitted joint matrices and morph weights. This is historical code
inspection, not a replay of the old engine.

Today [packModelAsset](../toolchain/ts/rompack/model_asset.ts) emits native
directories and streams **and** a serialized rich section irrespective
of debug mode. Positions and indices are shared, not copied into rich.
The [Lua path](../cartlib/gx/static_model.lua) supports static authored
poses with opaque flat colors or supported base-color textures; it rejects
morphing and skinning. The rich section is decoded by host tooling.
Sprite animation address vectors are unrelated to glTF animation clips.

* In the release bare_metal_cart, animatedmorphsphere is 219,344 bytes:
  28,496 native and 190,848 rich, despite zero package metadata. Compared
  the two sampler streams of Globe (217 times, 434 weights) and all six
  POSITION/NORMAL/TANGENT streams of its two morph targets from the loaded
  ROM against the original .bin: byte-identical. baremetalmesh also
  retains a skin and one morph target. The cart's hand-drawn morph demo
  is not evidence that the game runtime plays either asset.
* In release studio_test, studio_test_textured has 652 native bytes
  (including a 24-byte IMGDEC stream), 1,138 rich bytes and 162 separate
  source PNG bytes. Verified both data URIs in rich reproduce those PNGs
  exactly. Only the second image has a compiled texture stream.
* Separate source reconstruction from runtime model features before
  discarding rich data. Clips, targets, skins and their bindings need
  explicit runtime layouts if supported, not a general object decoder
  or a silent conversion to static geometry. Preserve authored data in
  tooling. Stripping the file TOC alone fixes none of this.

## Package and monitor decision

Implemented 2026-12-14. The BIOS monitor runs Lua against **physical
machine state**. Studio interprets that state in terms of **source code**.

* Keep the BIOS REPL. Select a stopped physical frame by number, inspect
  its PC and access its registers and upvalues by index. Return actual Lua
  values: a table in a register can be inspected with ordinary Lua. A name
  introduced in the REPL belongs to the REPL. A slot has no permanent
  variable identity. Monitor calls must not renumber the stopped frames.
* No BIOS lookup of local names, lexical scopes or synthetic inline frames.
  Studio resolves names with the installed build's symbols and passes
  locations to the guest compiler. Evaluation uses the actual stopped
  values, not a table copy.
* Neither ROM contains a project archive, asset TOC, source text or Studio
  symbols. Use workspace inputs and external build outputs tied to the
  installed image. Standalone debug information is at most a source map.
  Preserve Lua error-level semantics across inlining: base.lua also uses
  inline call sites for error locations. A PC-to-line map that forgets
  those sites is not equivalent. This does not require local names.
* Check the monitor without a workspace in both interpreters, including
  register reuse and calls from the REPL. Separately check source debugging
  against the installed build after editing the workspace, plus Studio
  relinking, test compilation, browser boot and native fault reporting.

### Implementation and evidence

* The 56-byte header retains the boot vector offsets and the optional
  source map pointer at byte 52. Rebuild BIOS, cartridge and host together.
  The PC ranges record path, line, column and shared inline call sites.
  Neither runtime parses a build index. The native reporter reads the map
  directly and reports physical addresses on a release build.
* Only ROMs are exported. The existing immutable build store keeps the
  project root, asset index, ROM SHA-256 and (for debug builds) sources
  and symbols. The export reference belongs to the ROM path. Studio and
  the inspector check the digest before using the index. A loose ROM
  runs without any workspace; it does not supply source-level tooling.
  The workspace server serves the retained index. A static Studio site
  needs both workspace indexes mounted read-only at `build/index.bin`
  and `build/system/index.bin`.
  In-memory rebuilds publish the new image and its compiler data together.
  Changing symbol inclusion with the same map produces byte-identical ROMs.
* Each target has its own immutable receipt. A cart receipt references
  the BIOS artifact by ID, never by copied outputs. Collection follows
  this one dependency. A cart build resolves the BIOS for linking but
  exports only the cart. Export the BIOS explicitly with `build:bios`
  using matching debug and optimization settings. Packaging selects
  both artifacts; the runtime maps the two ROMs separately.
  The disposable cache at `.bmsx/builds` holds the latest result per
  target and build configuration plus their linked BIOSes. Exports,
  packages and sessions never pin old results. Requests and logs live
  in memory on the running server only. Rebuild, do not migrate.
* `FRAMES` shows physical frame number, function address, PC, register
  count and upvalue count. `LUA --frame 0x2 return pc, reg(0)` reads
  register zero if the frame owns one. `setreg`, `upvalue`, `setupvalue`
  operate on the selected activation for this evaluation only.
* Terminal parity (HID), frame evaluation at O0/O3, browser and headless
  Studio, re-linking, the ROM packer and native media tests passed.
  A native reporter probe after 220 ticks of Pietious and Nemesis S
  resolved `cartlib/gx/vblank.lua:20:3` in debug and used PCs in release
  without Studio files. This exercised the reporter on a live stack,
  not a spontaneous game fault or a physical Mini run.

## Guest-side resource audit, 2026-12-14

This supersedes the shared collision binding and font/atlas admission described
above.

* An animation frame selects one linked image address in the authored ROM
  span. No frame list is constructed at runtime. The actor keeps the active
  sequence, selection and playback state. GEO output bounds are computed
  when packing the variants. No collider scans a sequence or caches a binding
  for each image. The fixed pool capacities have **not** been reduced.
* The four game fonts use ROM spans for ASCII. Sparse glyph definitions
  (including the BIOS default) still have a codepoint map. A laid-out line
  selects a writer from its actual page identities and sizes. It reads the
  live placement words on draw; there is no font observer list in the atlas.
* The atlas indexes only resident VRAM allocations by ROM address. LRU
  links belong to the allocations; replacement removes the old key. Static
  models traverse ROM records when rebuilding the visible batch. There is
  no persistent second graph of scene, mesh, part or primitive tables.
  Model IMGDEC streams now use a delta from the texture descriptor itself
  so a sorted face only needs that address. Rebuild old textured model ROMs
  together with their readers. This is not a change to glTF support.
  Starcatch's hand-authored GTE meshes and palette commands also use ROM.
* O3 release, software presentation: C++ vs TS matched tick sequences at
  every step and image hashes every 100th step (Pietious 1,200; Nemesis S
  1,400; model_pass_test 200; Starcatch 300). 60 focused toolchain tests
  and 22 headless Lua scenarios passed, plus a forced VRAM relocation
  check with split rectangles and a mixed-page glyph span. No physical
  Mini or full-game performance conclusion.

Short boot-inclusive probes against the previous linked builds, identical
input snapshots. Physical guest heap **occupied at the end of each step**,
not live objects after GC, total RAM or cumulative allocations:

| Cart | Steps | Mean KiB before → after | Max KiB before → after |
|---|---:|---:|---:|
| Pietious | 1,200 | 2,015.3 → 1,612.8 | 2,404.2 → 2,297.1 |
| Nemesis S | 1,400 | 1,080.7 → 1,084.4 | 1,329.9 → 1,307.4 |

Nemesis S matched all 1,399 presented images, not a boss route. Pietious
differed on 460 of 1,199. As a separate phase check, repeating the idle
snapshot at step 590 and dropping the last input produced identical images
for **all 600** old steps 600–1,199 vs new 601–1,200. No CPU grant changes.
The third Pietious collection occurred at step 124 instead of 773 on the
original inputs: do not interpret the lower mean as retained savings.

## Separation of resource linking and guest policy, 2026-12-14

The original path mixed several owners: the packer cooked AEM and
Pietious, linted library code as BIOS, and shipped the scenario runner
from cartlib. The symbol generator assigned stream indices and slots;
the guest decoded object graphs and rebuilt references. Browser boot
decoded the directory just to look for an optional label.

* BLua32 and the machine need no new instruction, service, object kind or
  directory lookup. Executable YAML/JSON inputs become static values in
  the existing asset module. An escaping table uses immutable ROM storage.
  A cartridge without an executable still has ordinary binary payloads.
  As in [Butano](https://github.com/GValiente/butano/blob/master/butano/include/bn_sprite_item.h)
  and [FlatBuffers](https://github.com/google/flatbuffers/blob/master/include/flatbuffers/table.h),
  the live object need not reconstruct an owned copy of its description.
* Strings stay strings. A singleton `{ $asset: audio:shot }` binds by kind
  and original ID. A preset can be shared as
  `modulation_params: { $asset: "data:presets#filter.soft" }`.
  Image/texture references select the GX record, other binary resources
  use a linked span. The linker resolves addresses inside typed storage.
  `name.group.yaml` contributes to `assets.groups.group` in token order.
* Only the Lua library interprets the `aem` group. It compiles conditional
  selection at admission through the BIOS function builder. Routing,
  modulation, filters and mutable playback state stay in the guest.
  Studio recognizes the editor by suffix. The packer checks references,
  not the former AEM-specific authoring rules.
* The workspace lists optional Lua roots in `lua-libraries.json`. Literal
  imports select build inputs. Debug test dependencies stay source-only
  unless reached by the program. Lint is independent:
  `npm run lint:lua -- general cartlib` or `npm run lint:lua -- cart carts/pietious`.
* Pietious owns its generated art palette, variants and row tape. After
  editing castle_map.yaml run `npx tsx carts/pietious/dev/tools/terrain.ts`;
  verify both outputs with
  `npm run test:exec -- tsx carts/pietious/dev/tools/terrain.ts --check`.
  Room templates still implement gameplay; the stage tape remains separate
  from stage configuration.
* BTOC is tooling, not a machine specification. Neither AEM nor cartridge
  labels are asset kinds. No PNG prefix, browser label scan or replacement
  metadata. The package and monitor change above supersedes the
  intermediate use of a packaged index by Studio and native diagnostics.
