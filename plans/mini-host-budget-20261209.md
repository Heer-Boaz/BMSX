# SNES Mini host budget: saturated workloads (2026-12-09)

Question: how much host time can one guest frame cost on the SNES Mini, per
kind of guest work? Measured on master `6f2a3e61a` (interpreter-only core,
GLES2 backend with the software GX rasteriser), 50 Hz, 20 ms frame.

Method. Three stress carts, `carts/hostbudget_{cpu,heap,gpu}`. Each phase
runs one workload back to back for 24 guest frames and then idles for 8, so
every frame of a phase spends the whole CPU grant (680,600 cycles) on it; the
GPU phases also keep the GP0 port full. Host time is `run_ms` of the libretro
host, median and maximum over frames 5..25 of a phase. An idle frame is 2.3 ms.
Raw rows, logs, the profiles and `phases.sh` / `sum.py` are in
`~/.cache/bmsx/hostbudget-20261209/`.

## CPU, small heap

| workload | median ms | max ms |
|---|---:|---:|
| field stores, existing keys | 4.1 | 4.9 |
| integer arithmetic loop | 9.0 | 9.4 |
| Lua call, three arguments | 9.5 | 10.2 |
| field reads | 10.0 | 10.6 |
| `string.format('%s.%d')` | 10.2 | 11.4 |
| empty Lua call | 10.5 | 11.0 |
| closure creation and call | 10.5 | 24.8 |
| method call | 11.2 | 11.7 |
| `string.byte` per glyph | 11.7 | 12.5 |
| concatenation with `tostring` | 11.7 | 12.7 |
| array reads, `u8` stores | 14.2 | 14.9 |
| float arithmetic with `math.floor` | 15.0 | 16.0 |
| coroutine resume/yield | 15.3 | 16.3 |
| `ipairs` / `pairs` loops | 17.6 | 18.8 |
| `pcall` of a Lua function | 17.8 | 18.6 |

## Heap

"Large heap" phases run with 16,000 live four-field tables that link to each
other.

| workload | median ms | max ms |
|---|---:|---:|
| table literal with seven fields | 6.5 | 11.3 |
| array append to 256 | 6.8 | 7.6 |
| empty table grown to seven fields | 12.1 | 17.4 |
| new strings by concatenation | 18.1 | 40.3 |
| large heap: link stores between random tables | 10.7 | 10.9 |
| large heap: reads from random tables | 20.8 | 21.6 |
| large heap: table literal | 7.3 | 40.9 (every second frame about 40) |
| large heap: grown table | 27.3 | 38.5 |
| large heap: new strings | 33.0 | 39.2 |

Profile of the large-heap phases: grown table = 35% collector, 35% table
growth; new strings = 25% collector, 18% string interning.

## GPU

The GPU is timed at two ticks per CPU cycle, about 1.36 M ticks per frame.

| workload | per frame | median ms | max ms |
|---|---|---:|---:|
| flat rectangle 320x240 | 18 | 5.1 | 5.5 |
| flat triangle, large | 37 | 5.8 | 6.3 |
| semi-transparent rectangle 320x240 | 12 | 8.3 | 9.1 |
| textured rectangle 128x128, raw | 28 | 8.9 | 9.3 |
| textured rectangle 128x128, tinted | 28 | 12.0 | 12.5 |
| Gouraud triangle, large | 37 | 20.1 | 20.8 |
| fill (clear) 320x240 | 116 | 21.5 | 23.2 |
| textured quad, large, raw | 15 | 22.8 | 23.6 |
| textured quad, large, tinted | 15 | 27.6 | 30.0 |
| textured 16x16 rectangle, tinted | 1,450 | 39.4 | 40.7 |
| small Gouraud triangle | 1,680 | 39.9 | 40.7 |
| textured 16x16 rectangle, raw | 1,790 | 42.5 | 44.0 |
| line, random endpoints | 2,510 | 66.6 | 67.8 |

Profiles: lines = 50% `drawGxGpuSoftwareLineSegment` (about 13 µs per line),
18% interpreter; 16x16 rectangles = 26% `executeDrawRectangle`, 28%
interpreter, about 30% GP0 port bookkeeping per written word
(`rescheduleDeviceService`, `updateDynamicStatusBits`, `processGp0Pipeline`,
`__udivmoddi4`).

## cartlib World (`runtime_bench`, frames 500..700 of its timelines)

| mode | 16 rows | 128 rows | 512 rows |
|---|---:|---:|---:|
| Lua tables only, avg / max ms | 5.4 / 10.9 | 5.4 / 10.7 | 6.9 / 17.8 |
| World, no draw | 5.4 / 10.0 | 5.8 / 18.1 | 9.6 / 21.5 |
| World with draw | 6.1 / 11.0 | 8.2 / 18.6 | 10.7 / 21.2 |

## Reading

- A full CPU grant costs 4 to 18 ms on a small heap, depending on the work.
- A large live heap raises allocation-heavy frames to 27-41 ms: collector
  marking and string interning are not bounded by the cycle grant.
- GPU work is the largest excess: frames of 40-67 ms within the guest's rated
  throughput. Per-pixel fill is cheap (about 2 ns per pixel); the cost is per
  command and per GP0 word, and the line rasteriser.

## Follow-up: DMA command lists, blending, and two core variants

`carts/hostbudget_gpu2` sends prepared GP0 lists by DMA, so the interpreter
does not write the words. Production core:

| workload | per frame | median ms | max ms |
|---|---|---:|---:|
| flat 128x128, semi-transparent | 59 | 8.5 | 8.9 |
| 16x16 textured, list rebuilt in Lua each time | 1,290 | 20.5 | 21.6 |
| 16x16 textured, additive | 2,090 | 25.3 | 26.9 |
| 16x16 textured, tinted, half blend | 2,090 | 26.4 | 28.3 |
| 16x16 textured, half blend | 2,090 | 27.9 | 29.7 |
| 16x16 flat, semi-transparent | 3,410 | 29.0 | 29.8 |
| 16x16 textured, raw | 2,580 | 29.2 | 30.6 |
| 16x16 textured, tinted | 2,580 | 30.3 | 31.7 |
| small Gouraud triangle, semi-transparent | 2,600 | 32.9 | 46.1 |
| small Gouraud triangle | 2,820 | 41.4 | 42.4 |
| line | 9,940 | 152.0 | 210.2 |

Variant cores of the same source, built in `.snesmini/build/<toolchain>/core-jit`
(`BMSX_ENABLE_NATIVE_BLOCKS=ON`) and `core-glgx` (`BMSX_GLES2_SOFTWARE_GX=OFF`,
the GPU drawn by GLES2). Median ms of a saturated frame:

| workload | production | hardware GLES2 GX |
|---|---:|---:|
| flat rectangle 320x240 | 5.1 | 26.2 |
| textured 16x16 by port writes | 42.5 | 36.6 |
| textured 16x16 by DMA | 29.2 | 24.4 |
| semi-transparent rectangle 320x240 | 8.3 | 45.1 |
| lines by port writes | 66.6 | 60.5 |
| clear 320x240 | 21.5 | 152.3 |
| textured 16x16 tinted by DMA | 30.3 | 194.4 |
| Gouraud triangle, large | 20.1 | 905.3 |
| textured 16x16 half blend by DMA | 27.9 | 1,537.3 |

| workload | interpreter | native blocks |
|---|---:|---:|
| field reads | 10.0 | 2.5 |
| integer arithmetic | 9.0 | 3.0 |
| empty Lua call | 10.5 | 3.2 |
| `string.byte` per glyph | 11.7 | 3.6 |
| array reads, `u8` stores | 14.2 | 3.7 |
| method call | 11.2 | 4.4 |
| table literal | 6.5 | 5.4 |
| empty table grown to seven fields | 12.1 | 8.6 |
| `string.format` | 10.2 | 10.4 |
| closure creation and call | 10.5 | 14.2 |
| concatenation | 11.7 | 14.4 |
| float arithmetic with `math.floor` | 15.0 | 14.8 |
| coroutine resume/yield | 15.3 | 21.3 |
| `ipairs` / `pairs` | 17.6 | 21.5 |
| large heap: grown table | 27.3 | 24.3 |
| large heap: random reads | 20.8 | 25.6 |
| large heap: new strings | 33.0 | 38.3 |
| `pcall` | 17.8 | 64.3 |

## Follow-up: where a saturated DMA frame goes, and the render worker

Sampled profile of the production core (`p-dma*`, `hot.py` in the results
folder):

- 16x16 textured rectangles by DMA (29.2 ms): 58% in the rectangle rasteriser
  (about 6.5 µs per sprite), about 25% device bookkeeping per command, 4% GL
  driver. Inside the rasteriser 41% of the samples sit behind two loads: the
  destination row (25.5%) and the texel row (15.6%).
- Lines by DMA (152 ms): 76% in `drawGxGpuSoftwareLineSegment`, about 11.6 µs
  per line, 6% `__udivmoddi4`.

The existing `GlesFrameWorker` (then enabled by `BMSX_GLES2_THREADED=1`) on the
production core, median ms of a saturated frame:

| workload | direct | threaded |
|---|---:|---:|
| integer arithmetic | 9.0 | 9.5 |
| clear 320x240 by port writes | 21.5 | 15.8 |
| Gouraud triangle, large | 20.1 | 21.7 |
| 16x16 textured, list rebuilt in Lua | 20.5 | 13.4 |
| 16x16 textured by DMA | 29.2 | 22.0 |
| 16x16 textured, half blend, by DMA | 27.9 | 22.2 |
| small Gouraud triangle by DMA | 41.4 | 22.9 |
| 16x16 textured by port writes | 42.5 | 31.8 |
| lines by port writes | 66.6 | 38.5 |
| lines by DMA | 152.0 | 140.0 |
| large heap: grown table | 27.3 | 24.7 |

Games, direct against threaded, three alternating rounds on the same core:
Pietious gameplay 6.38 → 6.02 ms average (max 8.7 → 7.8); Nemesis S gameplay
unchanged at about 5.6 ms. The startup bursts are interpreter work and do not
gain: Pietious 554 → 559–565 ms summed, Nemesis S 314 → 317–334 ms. Swap
stayed at 0.

The worker is now the `bmsx_gles2_threaded` core option, on by default on the
SNES Mini and off elsewhere.

## Follow-up: opaque texels skip the destination load

A textured vector whose eight texels are all opaque, drawn without blending and
without the mask test, replaces every destination word. `writeTexturedVectors`
now stores it without loading the destination. Only samplers with a vector
fetch (the rectangle path) take it: on the affine samplers of the triangle path
the same change made a large raw textured quad slower (21–23 → 34–36 ms), so
they keep the load. The cause of that slowdown was not established.

Median ms of a saturated frame, direct submission:

| workload | before | after |
|---|---:|---:|
| 16x16 textured by DMA | 29.2 | 21.8 |
| 16x16 textured, tinted, by DMA | 30.3 | 26.1 |
| 16x16 textured, list rebuilt in Lua | 20.5 | 18.6 |
| 16x16 textured by port writes | 42.5 | 37.2 |
| 128x128 textured rectangle | 8.9 | 6.4 |
| 128x128 textured rectangle, tinted | 12.0 | 7.7 |
| large raw textured quad | 21.3–23.0 | 21.4 |
| large tinted textured quad | 26.0 | 25.3 |

With the worker as well, the 16x16 DMA frame takes about 11 ms (2,580 sprites).
Blended sprites and Gouraud triangles are unchanged.

## Follow-up: lines against the reference emulators

Sources read: PCSX-ReARMed 7392607 and DuckStation c8f34ad.

- Price. BMSX charges a line `max(width, height)` ticks, with no setup and no
  cost per row. DuckStation's measured cost for the v2 GPU is a setup of 60
  ticks (124 shaded) plus the major axis plus 4 ticks per row drawn (6.5 with
  blending or the mask test). A diagonal line is therefore about four times
  cheaper on BMSX than on the hardware DuckStation measured, which is why
  9,940 lines fit in one guest frame. PCSX-ReARMed uses `8 + k` and calls it
  "very conservative and wrong".
- Rasteriser. BMSX and DuckStation use the same algorithm: a 64-bit
  fixed-point DDA with a general pixel write per step. On the 32-bit A7 the
  64-bit stepping and the 64-bit division (`__udivmoddi4`, 6%) are expensive.
  PCSX-ReARMed's ARM renderer uses a 32-bit Bresenham specialised per major
  axis with a running VRAM pointer.
- Function. BMSX draws nothing the PSX line does not; the difference is price
  and host work per pixel.

## Follow-up: busy-until command timing with a 128-tick run-ahead window

The device used to schedule one completion event per command and keep a
prepared-command queue with a producer cursor and an executed frontier. It now
follows the reference emulators: a command executes when the device accepts it
and extends one busy-until cycle. Ordinary commands are accepted while at most
128 GPU ticks (64 CPU cycles) of accepted work remain; the GP0 interrupt and
VRAM-to-CPU wait for all of it. A device event exists only while a queued word
waits for its admission time.

SNES Mini, ms per saturated frame, same carts and core options as above:

| Workload | before | after |
|---|---:|---:|
| DMA 16x16 raw sprites | 20.5 | 17.9 |
| DMA 16x16 raw sprites, render worker | 13.4 | 12.3 |
| port 16x16 raw sprites | 37.7 | 35.2 |
| build and submit | 18.8 | 17.0 |
| DMA lines | 139.9 | 133.4 |
| port lines, render worker | 38.5 | 45.0 |
| port lines, no worker | 61.6 | 59.6 |

Port lines with the worker are slower, and the result repeats: three
alternating runs gave 39.2, 38.2, 38.0 before and 44.8, 45.1, 45.0 after.
Without the worker the two cores are equal (61.6, 61.6 against 61.6, 57.5),
so the rasteriser and the device do the same work; the main thread and the
worker overlap less. The cause is not yet found. Work per phase is unchanged, so
the gain is the removed events and queue handling. Admitting a whole DMA
block at once was tried and gave no further gain per unit of work.

Guest-visible differences: a queued command is accepted up to 64 cycles
before the previous work ends, so the FIFO and the DMA request line free up
earlier; VRAM-to-CPU becomes active when it is accepted; GP1 reset and clear
keep the busy time of work already accepted; a CPU store that raises a
backend fence ends the slice at that store.

## Follow-up: DuckStation's measured price table and an integer line walk

Prices. The table BMSX carried was DuckStation's older estimate. All drawing
commands now use the costs DuckStation measured on the v2 GPU (source c8f34ad):
polygon setup by shape, flat pixels at two per tick, a cost per row for
polygons, rectangles and lines, line setup of 60 ticks (124 shaded), fill
`10 + 5 rows + pixels / 12`, VRAM copy `50 + 21 per page per row + 1.25 per
pixel`. Not adopted: the palette reload cost (16 or 256 ticks), because BMSX
keeps no palette cache state to decide it. No drawing command is free any
more; a line outside the drawing area costs its setup.

Lines. The rasteriser walked a 64-bit fixed-point DDA with a general pixel
write per step. It now walks integers: the major axis advances one pixel per
step, the minor axis on an error term, with exact ties advancing Y and
holding X. That reproduces the DDA's pixels; a brute-force comparison over
all 2,095,104 slopes of a legal segment found no difference. A segment that
cannot wrap is cut to the drawing area before the walk, and a flat opaque
line writes one constant word per pixel.

SNES Mini, ms per saturated frame (two alternating runs, medians):

| Workload | lines per frame | before | after |
|---|---|---:|---:|
| port lines, no worker | 941 → 932 batches | 57.3 | 43.3 |
| port lines, render worker | 941 → 932 batches | 45.5 | 31.0 |
| DMA lines, no worker | 471 → 123 batches | 137.1 | 16.2 |
| DMA lines, render worker | 471 → 123 batches | 144.7 | 17.7 |

Port-written lines are limited by the CPU, so their count barely moves and
the gain is the rasteriser: 14 ms per frame. DMA lines were limited only by
the line price; at the measured price a frame holds a quarter of the lines,
and each batch costs 0.13 ms instead of 0.30 ms.

A guest that reads GPUREAD in the instruction after a VRAM-to-CPU command
now reads a stale word while earlier drawing is still in progress, as on the
PSX. The manual carts already poll GPUSTAT bit 27 first.

## Follow-up: saturated GPU frames at the measured prices

Core 5b5ca1850, render worker on, SNES Mini, ms per saturated frame. A
saturated frame holds as much as the guest GPU accepts in one 16.7 ms frame.

| Workload | per frame | median ms |
|---|---|---:|
| rect_flat 320x240 | 9 | 6.5 |
| rect_tex 128x128, raw | 12 | 7.6 |
| triangle, large flat | 18 | 8.2 |
| rect_blend 320x240 | 6 | 11.1 |
| rect_tex 128x128, tinted | 12 | 11.1 |
| DMA: sprites built in Lua and submitted | 3,010 | 13.4 |
| DMA flat 128x128, blended | 107 | 14.5 |
| clear 320x240 | 45 | 17.2 |
| DMA 16x16 sprites, raw | 3,690 | 17.4 |
| DMA lines | 2,620 | 17.6 |
| Gouraud triangle, large | 9 | 19.8 |
| DMA 16x16 flat, blended | 3,690 | 21.6 |
| DMA 16x16 sprites, tinted | 3,690 | 22.3 |
| DMA 16x16 sprites, blended | 2,580 | 22.8–25.7 |
| port 16x16 sprites, tinted | 1,450 | 23.9 |
| port small Gouraud triangles | 1,690 | 27.6 |
| port 16x16 sprites, raw | 1,780 | 27.9 |
| DMA small Gouraud triangles | 4,620 | 29.8 |
| port lines | 2,490 | 30.2 |
| DMA small Gouraud triangles, blended | 4,450 | 37.8 |
| textured quad, large, raw | 30 | 37.8 |
| textured quad, large, tinted | 30 | 47.2 |

Only the first four rows fit the 16.7 ms host frame. A small Gouraud
triangle costs about 6.5 µs, a large textured quad about 28 ns per pixel.
Small textured Gouraud triangles are not in the cart.

## Follow-up: where a large-heap frame goes

`hostbudget_heap` with 16,000 live four-field tables, worker off, timer
sampler. Guest work per frame is the same as on the small heap (375 against
376 units); the frame takes 31-41 ms instead of 7-12 ms.

| Phase | collector | tables | allocator | strings | interpreter |
|---|---:|---:|---:|---:|---:|
| grown tables | 45% | 34% | 3% | 2% | 6% |
| table literals | 56% | 21% | 6% | 2% | 4% |
| new strings | 30% | 12% | 6% | 16% | 24% |

Inside the collector: `markRecord` 22%, `traceTableEdges` 17%,
`traceQuantum` 10%, `step` up to 14%. The mark path itself is short; each
object costs a few cache misses (record header, hash nodes, the referenced
record). Every cycle marks all 16,000 live tables again.

Correction: the frame times above were taken with the sampler running, and
the cycle frequency was an estimate. Both are measured below.

## Follow-up: collector cycles on the large heap, and mark prefetching

Counted with a temporary print at the end of each cycle (not committed).
Heap capacity 3,629,056 bytes, live 2.27-2.43 MiB, about 17,000 objects,
300,000-440,000 work units per cycle. The collection target is 7/8 of the
capacity, so a cycle has about 0.85 MiB of room.

| Phase (32 frames) | cycles |
|---|---:|
| large heap: random reads | 0 |
| large heap: random links | 0 |
| large heap: grown tables | 9 |
| large heap: table literals | 13 |
| large heap: new strings | 7 |

So one cycle per 2.5-4.5 frames, not one per frame. A sampler histogram per
instruction address (frames 280-344, worker off) puts more than half of the
collector's time on four loads:

| Load | share of frame |
|---|---:|
| first read of a record header (`markRecord`) | 13.6% |
| header read in the sweep (`step`) | 7.5% |
| hash node read (`traceTableEdges`) | 5.6% |
| header read at the gray-list pop (`traceQuantum`) | 5.3% |

The cost is serial memory latency: the gray list and the object list thread
through the records, and the live set is over four times the 512 KiB L2.

Change: while one gray record is traced, the C++ collector prefetches the
edge targets of the next record and the nodes and successor of the one after
it; a wide array prefetches the header eight slots ahead. No state, no change
of mark order, no TypeScript counterpart (no prefetch there). Mean frame ms,
unsampled, two alternating runs each, worker off:

| Phase | before | after |
|---|---:|---:|
| small heap: grown tables | 9.9 | 10.0 |
| small heap: table literals | 7.2 | 6.9 |
| small heap: new strings | 18.0 | 17.3 |
| large heap: grown tables | 18.6 | 17.0 |
| large heap: table literals | 17.8 | 14.5 |
| large heap: new strings | 23.9 | 22.3 |

Against the small-heap frame the collector's extra cost drops from 10.7 to
7.4 ms for table literals. Still serial after this: the sweep's walk of the
object list (one header per live object, every cycle) and one gray-list hop
per marked record.

Rejected by the user, both tried before: a generational collector
(bookkeeping reached the save states) and length-proportional prices for the
string builtins (bookkeeping, complicates the JIT).
