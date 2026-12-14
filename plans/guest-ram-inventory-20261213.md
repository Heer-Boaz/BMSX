# Guest RAM inventory — 2026-12-13

Measurement, not a change to the machine. Source baseline: 31f08fc36.
[Per-source census, bytes](guest-ram-inventory-20261213.csv). Native C++, O3 bundled
BIOS and carts, 4 MiB main RAM. Excludes ROM, VRAM and host memory.

## What occupies the 4 MiB?

Two snapshots: Pietious at its gameplay peak (step 9,287), Nemesis S at
its **Moon** peak (25,975). Not simultaneous maxima of individual categories.
A separate replay stopped at the end of each selected frame and ran a full GC.
The following rows partition the frame-end measurement, in bytes.

| Physical storage | Pietious | Nemesis S |
|---|---:|---:|
| RAM prefix excluded by I/O mapping | 262,144 | 262,144 |
| BIOS compiler arena | 262,144 | 262,144 |
| Other BIOS BSS | 23,776 | 23,776 |
| Cart collision geometry pools | 98,304 | 114,688 |
| GEO overlap workspace | 32,768 | 32,768 |
| Render commands | 16,384 | 16,384 |
| Other cart BSS | 12,744 | 160 |
| Page alignment | 344 | 640 |
| Runtime management | 16,384 | 16,384 |
| **Fixed subtotal** | **724,992** | **729,088** |
| Table hash capacity | 1,367,280 | 1,077,792 |
| Table array capacity | 85,384 | 79,536 |
| Table records, prefixes and allocator overhead | 455,640 | 425,768 |
| Closures | 51,128 | 46,736 |
| Upvalues | 72,152 | 71,088 |
| String records | 35,848 | 10,640 |
| String directory | 8,200 | 2,056 |
| Global banks | 23,056 | 23,056 |
| Thread and stack | 2,152 | 1,128 |
| **Heap after full GC** | **2,100,840** | **1,737,800** |
| **Fixed + heap after full GC** | **2,825,832** | **2,466,888** |
| Released by full GC | 79,032 | 964,664 |
| **Frame end, natural GC only** | **2,904,864** | **3,431,552** |
| **Maximum within that frame** | **2,905,048** | **3,431,760** |

The highest Nemesis S frame on this route was a restart, step 8,752:
3,450,864 B at peak, 3,450,864 B at frame end, 2,289,856 B after full GC.
A peak is not a live-set measurement. The samples do not establish worst-case
requirements for other rooms, later stages or a completed boss fight.

## What is reserved, not necessarily used?

* Both memory maps put IO_BASE at RAM_BASE. The linker starts data at
  DYNAMIC_RAM_BASE, 256 KiB later. Both Memory implementations already store
  I/O separately. The actual register range is 16,659 words (66,636 B),
  including a 16,384-word payload window. The other 195,508 B are outside
  the register range but **also** below linked data. They are not another
  allocation. Moving MMIO outside installed RAM is a bus and linker decision,
  not a change to the accounting formula. Check register addresses, DMA,
  mapped access, boot images, debugger and save/replay in both backends.
* The 256 KiB arena at 0x08040000 is BIOS BSS, not parser scratch. After GC,
  matching allocated block headers to live weak owners found **65 blocks /
  13,704 B** in Pietious and **22 / 6,528 B** in Nemesis S, including headers
  and alignment. The latter had 20 / 5,008 B at step 600. Neither snapshot is
  a safe fixed limit. The linker already knows the size before publication.
  Generated code needs stable, aligned storage for the lifetime of the chunk.
  CPU function admission and memory access in C++ and TS currently require
  bus-mapped RAM below the heap floor. A raw heap address is neither a GC
  root nor permission to access allocator memory. Do not just drop the BSS,
  raise the bus limit or replace one fixed partition with a smaller one.
* Of 96 / 112 KiB geometry pools, the slot cursors at these samples had issued
  11 × 448 = 4,928 B and 8 × 64 + 29 × 64 + 5 × 1,760 = 11,168 B respectively.
  These are high-water slot extents of the observed pools, not live counts
  or a bound on unused encounters. The 32 KiB overlap workspaces are separate.
  No full-game sizing recommendation follows from these samples.

## Retained tables by creation site

| Disjoint source groups, bytes | Pietious | Nemesis S |
|---|---:|---:|
| cartlib/bin + rom_dir + gx/image | 339,264 | 272,712 |
| cartlib/fsm/ | 270,720 | 189,776 |
| cartlib/timeline/ | 153,264 | 114,248 |
| cartlib/world/prefab | 131,376 | 115,648 |
| cartlib/world/scene_plan | 120,552 | 16,984 |
| cartlib/event_emitter | 116,264 | 38,512 |
| pietious/castle/map | 134,400 | — |
| nemesis_s/tile_art | — | 265,328 |

These are allocation sites, not transitive ownership. For example bin decodes
more than image metadata. The CSV covers every site, not just this shortlist.
At the two snapshots 7,908 / 4,060 tables created by step 600 still occupied
1,856,888 / 1,034,376 B including their current backing. GC cannot discard
these reachable objects.

1. **Eliminate materialization first.** At Moon, three tile-bank arrays
   (20,648 B) referenced 2,313 one-field views (242,216 B). None were in
   visible row source lists. The UV word follows directly from the selector.
   Keep atlas relocation at the bank, not per cell. The 262,864 B are a subset
   of tile_art, not additional to it or a promised net saving.
2. **Separate immutable facts from live bindings.** Inspect ROM entry
   expansion, metadata decoding and image sources together. Prefab admission
   flattens inherited methods into 47 / 41 tables (77,128 / 68,344 B).
   FSM state_definition.new accounts for 142 / 136 shared tables
   (110,560 / 109,440 B). These are not per-actor state trees. Audit which
   definitions are immutable before moving anything into ROM.
3. **Measure structural churn independently.** Of 10,915,144 B of allocation
   during the Nemesis S route, 3,618,032 B occurred at spatial_hierarchy,
   visual_2d_component, collider_2d_component and base_component PCs.
   In particular, assigning another scalar field may grow the entire hash.
   Do not interpret that traffic as the size of the field or a retained leak.
   The same four files accounted for 660,608 of 1,709,800 B during Moon.

## Would native arrays solve this?

BLua32 already has dense 8-byte Value slots, table.create and typed static
arrays. Only 72 / 101 tables had nonempty integer-only array contents and no
hash storage (holes allowed). Their **entire** physical footprint was
14,160 / 23,272 B, including headers. Their 1,259 / 2,191 slots would save only
5,036 / 8,764 B by halving slot width alone. A snapshot is not a type proof;
holes, object identity, indexing and mutation matter.

More interesting candidates are records currently expressed as hashes, tile
rows and variable-size numeric workspaces currently expressed as fixed BSS.
Distinguish a packed numeric buffer from a GC-traced sequence of references.
A reference cannot become an untraced integer. Compare the existing typed
storage model and [Luau's GC-owned buffer](https://github.com/luau-lang/luau/blob/master/VM/src/lbuffer.cpp)
before considering new syntax. Derived data needs neither representation.

## Measurement and replay

Native runtime execution benchmark with temporary allocator, GC record and
frame probes, run through npm run test:exec. No production instrumentation.
Software-rendered traces supplied the frame series. Commands-only replays
matched every preceding frame's memory counters up to the forced collection.
Peak sampling included allocator changes within a frame. Heap records use
physical allocation sizes. The release text matched debug text byte-for-byte;
source ranges were rebased onto release text. Every retained table mapped to
its creation PC. CSV allocation traffic uses the current instruction PC for
new physical blocks and positive backing resize deltas, not cumulative bytes
copied on relocation. Runtime includes unmapped PCs. Do not sum allocation
traffic with retained bytes. Moon is a subset of the route.

| 1-based inclusive steps | Pietious | Nemesis S |
|---|---:|---:|
| Reset through 600, allocated B | 3,890,152 | 2,350,664 |
| Between step 600 and route, allocated B | 0 | 59,448 |
| Route | 601–9,600 | 851–26,000 |
| Route allocated B | 227,376 | 10,915,144 |
| Route table births | 392 | 20,841 |
| Moon active | — | 21,520–23,688 and 25,112–26,000 |

Inputs are held USB keyboard keys; neutral otherwise. No cheats or patched
carts. Pietious includes quiet stretches. Moon presence was sampled every
frame around both encounters. First attempt ended in death, second still
running at capture end.

* Pietious: X 61–63, 121–123, 181–183, 361–363. Z 1102–1111,
  1472–1481, 1542–1551, 1694–1695, 1700–1701, 1706–1707, 1712–1713.
  Up 602–607, 681–741, 922–937, 1042–1201, 1662–1673, 1820–1975.
  Right 662–711, 762–861, 1522–1601, 2110–2131. Left 712–729, 902–981,
  1742–1815. Down 1242–1421, 1990–2109. Starting at 3601 repeat the
  snapshots from 602–2131 cyclically.
* Nemesis S: left Control 51–55, Space 52–54, 81–83, 121–123;
  F1 661–663 and 811–813. Up 851–878, 15601–15631, 18701–18731,
  19501–19531. Hold Space five frames every ten starting at 901 through
  the last press at 25991–25995.

## Follow-up: independent RAM window (9f9ffb0b8)

The census above is the **before** measurement. MMIO stays at 0x08000000;
4 MiB of RAM now starts at 0x0c000000. Rebuild both system and cart images.
The BIOS compiler arena still occupies 256 KiB of BSS. This change does
not reduce the size of Lua objects or change the GC policy.

Same native software-rendered O3 routes and gameplay intervals as above,
natural GC only. Each sample is fixed bytes plus the maximum physical
allocator occupancy within the step, not the live set. MiB, nearest-rank
percentiles. All presented-image hashes matched at corresponding host
steps (9,599 and 25,999 comparisons, including both Moon encounters).

| Route | Fixed KiB | Mean | p99 | p99.9 | Max | Peak step |
|---|---:|---:|---:|---:|---:|---:|
| Pietious before | 708 | 2.737 | 2.770 | 2.770 | 2.770 | 9,287 |
| Pietious after | 452 | 2.489 | 2.522 | 2.522 | 2.522 | 9,287 |
| Nemesis S before | 712 | 2.717 | 3.247 | 3.280 | 3.291 | 8,752 |
| Nemesis S after | 456 | 2.530 | 3.145 | 3.174 | 3.187 | 18,844 |

The fixed reduction is exactly 262,144 B. Peak reductions were 260,072 B
and 109,040 B. Collection counts at the end of the runs were 3 → 3 and
9 → 8 respectively. Occupancy between collections need not be constant
when heap capacity changes. These are not measurements of SNES Mini RAM.

### ROM directory ownership

The TOC is not copied wholesale. At startup cartlib/rom_dir.lua indexes
entry addresses by token in Lua. Lookups then cache resource records and
decode metadata via cartlib/bin. GX image, atlas and model loading, sprite
collision and audio still use the directory. AEM also enumerates entries.
The host media tools read the TOC independently. Removing the ROM bytes
alone would not free guest RAM. The baseline charged 107,720 / 87,232 B
of retained tables to rom_dir, **including** records, not just its index.
Any replacement must preserve dynamic lookup and enumeration while keeping
immutable fields in ROM and mutable device bindings separate.
