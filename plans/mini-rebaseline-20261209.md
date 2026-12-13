# SNES Mini re-baseline on master (2026-12-09)

New: the production interpreter-only core from master `6f2a3e61a`, with its
BIOS and ROMs. It includes TDUP, the string host builtins, the allocation park
removal, the image-bank fix, and exact arena carving with per-byte Sweep
pacing.

Old: the interpreter-only core of
[native-call-guard-and-jit-policy-20261208.md](native-call-guard-and-jit-policy-20261208.md)
(`libretro_bmsx_interp.so`), with its own BIOS and ROMs. TDUP changed the
image format.

Both used:
- the same host binary and timelines;
- three alternating rounds;
- saves cleared before every run;
- no swap in use (zram total 0 kB).

Master's Mini core had not compiled since `79eae87fe`: gcc-10's libstdc++ has
no `std::bit_cast`. `6f2a3e61a` fixes it.

## A/B

"Burst" is the 32 slowest frames after warmup 48 (Pietious 96 frames, Nemesis S
80). "Play" is the windows of the plan above.

| | old | new | change |
|---|---|---|---|
| Pietious burst | 536 / 532 / 533 ms | 554 / 554 / 554 ms | +20 ms (+3.9%) |
| Pietious slowest frame | 32.0–32.1 ms | 37.5–38.2 ms | +5.5 ms (frame 51) |
| Pietious frames over 20 ms | 7 / 7 / 7 | 8 / 7 / 7 | |
| Nemesis S burst | 301 / 305 / 303 ms | 318 / 316 / 319 ms | +15 ms (+5%) |
| Nemesis S slowest frame | 30.6–31.5 ms | 35.1–35.2 ms | +4.1 ms (frame 51) |
| Pietious play average | 6.37–6.38 ms | 6.37–6.40 ms | none |
| Nemesis S play average | 5.44–5.71 ms | 5.50–5.76 ms | none |

Nemesis S frames 64–79, after its burst, are 0.5–1 ms slower each. Its later
play window is unchanged. After frame 57 the Pietious slow frames move, because
guest prices changed, so only its sum compares.

## Where the time went

Method: a 100 µs CLOCK_MONOTONIC timer sampler on the main thread, 10.0 samples
per ms. Figures are ms per run in the burst window, averaged over two runs per
core.

| category | Pietious old | Pietious new | Nemesis S old | Nemesis S new |
|---|---:|---:|---:|---:|
| interpreter loop (`runLoop`) | 182.5 | 186.8 | 80.0 | 76.6 |
| table | 101.2 | 103.5 | 43.5 | 46.4 |
| **GC** | **75.6** | **100.2** | **14.2** | **32.4** |
| interpreter, other | 73.8 | 59.8 | 36.8 | 36.6 |
| libc (GPU pass 18.6) | 45.1 | 50.5 | 45.8 | 45.2 |
| allocator | 37.8 | 37.0 | 14.7 | 13.3 |
| GLES driver | 37.7 | 36.9 | 49.0 | 44.3 |
| strings | 25.3 | 30.2 | 15.9 | 17.8 |
| image/ROM | 18.9 | 17.9 | 16.9 | 15.2 |
| total | 632.7 | 658.2 | 350.7 | 361.5 |

**GC is the regression: +24.6 and +18.1 ms, all marking.**
- Pietious: `traceTableEdges` +6.9, `markRecord` +6.8, `GcHeap::step` +5.4.
- Nemesis S: `step` +6.3, `traceTableEdges` +3.8, `markRecord` +3.6, `traceQuantum` +1.8.

The only change in this range that alters pacing is `1d0b3509f`, which makes the
target the live estimate. TDUP's templates add marking only if they are traced
every cycle. Neither has been confirmed per commit.

**The rest nets to about zero:**
- `setOwn`'s 11.8 ms moved into `set`, `assignProbedHash` and `setStringKey`
  (7.5 ms together).
- The allocator total is unchanged; `mspace_malloc` is now
  `bmsx_dlmalloc_allocate`.
- TDUP's template copy (4.3 ms, plus 3.9 ms of `memcpy`) offsets the construction
  savings: `newKey` −4.7, `resolveAssignmentChain` −3.5, `allocateTable` −4.9.
- The runner's −68% per constructor does not reach the game's table time.

**Frame 51, cart start (Pietious, +6.8 ms profiled), is image activation:**
- string interning: `findImageRecord`, `lookupRom` and `lookupRamChain` together
  +2.8;
- `installTableTemplates` +1.0;
- `memcpy` +1.4.

## Next

1. Find out why marking grew: count collections in the Pietious startup with
   and without the live-estimate target, and check whether templates are traced
   as roots.
2. Then table and allocator work against this profile. In the Pietious burst:
   table 16%, GC 15%, allocator 6%, and the loop 28%.

Tools (sampler, compare and A/B scripts): `~/.cache/bmsx/mini-tools-20261209/`.

## Follow-up: merged master (GPU timing, BIOS string library, PSX-parity prices)

Old: `base/` as above (master `6f2a3e61a`). New: master `1dc25af15`, its own
BIOS; the cart ROMs are byte-identical. Three alternating rounds, same host
binary and timelines.

| | old | new |
|---|---|---|
| Pietious play average | 6.37 / 6.37 / 6.94 ms | 5.66 / 5.66 / 5.67 ms |
| Pietious play slowest frame | 8.6–9.6 ms | 7.3–7.5 ms |
| Nemesis S play average | 5.68 / 5.72 / 5.72 ms | 5.52 / 5.51 / 5.53 ms |
| Nemesis S play slowest frame | 14.2–14.3 ms | 18.7–20.8 ms (one frame over 20 ms in two rounds) |
| Pietious startup, frames over 10 ms | 51 to past 88 (more than 32) | 51–75 (25) |
| Pietious startup, slowest frame | 37.3–38.1 ms | 43.4–47.2 ms |
| Pietious startup, frames over 20 ms | 6–8 | 15–17 |
| Nemesis S startup, frames over 10 ms | 51–62 (12) | 51–58 (8) |
| Nemesis S startup, slowest frame | 35.1–37.1 ms | 40.9–41.4 ms |
| Nemesis S startup, frames over 20 ms | 2 | 8 |

Startup needs fewer guest frames because the same work costs fewer cycles;
each of those frames holds more host work. With every frame taking at least
20 ms of wall time, Nemesis S startup goes from about 258 to 206 ms and
Pietious from more than 663 to about 618 ms. Which of the three merged
changes made play cheaper was not separated.

### Collections (answers "Next" item 1)

Counted with a temporary print in `LuaHeap::finishCollection` (not committed),
with the live-estimate target and with the target taken from used bytes
instead:

| | live-estimate target | used-bytes target |
|---|---:|---:|
| Pietious, frames 0–96 | 6 | 6 |
| Pietious, frames 0–1300 | 9 | 9 |
| Nemesis S, frames 0–80 | 3 | 3 |
| Nemesis S, frames 0–1150 | 7 | 7 |

The live estimate and the used bytes differ by 1–2% at the end of a cycle,
so the live-estimate target of `1d0b3509f` does not explain the extra marking
measured above; its cause is not found. Pietious ends startup with 2.37 MB
live in a 3.63 MB heap; its startup cycles finish at 0.95, 1.80, 1.83, 2.07
and 2.37 MB live. After startup there is one collection per roughly 400
frames in Pietious and per roughly 270 in Nemesis S.

## Follow-up: cartlib de-scaffolding (2026-12-10)

Same core and BIOS on both sides (unchanged between `f09254d2a` and
`57d98d3a1`); old = cart ROMs of `f09254d2a`, new = cart ROMs of `57d98d3a1`
(World and systems as modules, flat placement). Three alternating rounds.

| | old | new |
|---|---|---|
| Pietious play average | 5.66 / 5.64 / 5.66 ms | 5.63 / 5.62 / 5.61 ms |
| Nemesis S play average | 5.50 / 5.48 / 5.50 ms | 5.46 / 5.47 / 5.47 ms |
| Nemesis S play slowest frame | 19.0–21.7 ms | 18.0–19.8 ms |
| Pietious startup, 32 slowest frames | 636 / 635 / 635 ms | 621 / 640 / 623 ms |
| Pietious startup, slowest frame | 43.2–43.5 ms | 42.8–46.5 ms |
| Nemesis S startup, 32 slowest frames | 324 / 334 / 330 ms | 325 / 324 / 325 ms |
| Nemesis S startup, slowest frame | 40.8–44.9 ms | 40.4–41.5 ms |

Play is 0.5–0.7% lighter; startup is unchanged within the spread between
rounds, and takes the same number of frames. The ROMs are about 20 KB
smaller each. Heap size and collection counts were not measured.

### Heap and the peak frame (2026-12-10)

Live heap at the end of each collection, temporary print in
`LuaHeap::finishCollection` (not committed), same core on both sides:

| | old ROMs | new ROMs |
|---|---:|---:|
| Pietious, end of startup | 2,365,497 | 2,338,974 |
| Pietious, last collection in 1300 frames | 2,470,711 | 2,370,960 |
| Pietious, collections in 1300 frames | 9 | 8 |
| Nemesis S, last collection in 1150 frames | 1,624,174 | 1,581,124 |
| Nemesis S, collections in 1150 frames | 7 | 7 |

Timer sampler on Pietious startup with the new ROMs, frame worker off
(`--core-option bmsx_gles2_threaded off`; with the worker on the main thread
only waits, so the sampler sees nothing). Frame 51 takes 50.2 ms unthreaded:

| Frame 51 | share |
|---|---:|
| `StringPool::lookupRom` | 17.1% |
| `runLoop` | 16.5% |
| `StringPool::findImageRecord` | 11.4% |
| `Blua32RomFunctionDirectory::read` | 9.2% |
| `decodeConstantPool` | 3.8% |
| `StringPool::lookupRamChain` | 3.0% |
| `installTableTemplates` and its vector growth | about 4% |

About half of the peak frame is image activation in the emulator (string
constants resolved against the ROM directories, the function directory, the
constant pool, the table templates); the guest's own work in it is about a
third. Frames 52-75 are guest work: interpreter 43%, table 20%, collector 11%,
allocator 5.5%.
