# Frame spikes in Pietious, Nemesis S and 2025 (2026-12-07, WSL x86)

Basis: master working tree after interpreter dispatch step 8 (uncommitted).
Release libretro core (JIT + compiler worker, as production), headless C++
host (`SDL_VIDEODRIVER=dummy`, software backend, no audio), demo timelines
`tests/carts/<cart>/<cart>_demo.json`, `--timing-warmup 1`, `--rewind off`
(rewind is off by default on the Mini). Breakdown from a separate core with
`BMSX_DIAGNOSTIC_CPU_SLICES=ON` and `--profile-execution`. x86 host times; the
Mini is roughly 35x slower for this kind of work (stock-Lua baseline).

## Rewind artifact

With rewind on (WSL default), frames 298, 597, 896, 1195, ... are the slowest
in all three carts (2.3-3.5 ms): the rewind checkpoint cadence, not the
game. Gone with `--rewind off`.

## Kind 1: Lua construction burst (Pietious, Nemesis S boot)

Frames 51-74 (Pietious) and 51-57 (Nemesis S): every frame spends the full
guest grant (681k cycles; frame 51 545k), 1.0-3.0 ms host each.
Per frame: 600-1,900 NEWT, 2,000-7,000 CALL, 3,000-7,000 SETFIELD.
Pietious total over the burst: about 16 M guest cycles, ~20k tables.

- JIT share of guest cycles 2-50% (setup code runs once: interpreted).
- Host ns per guest cycle 1.4-2.8 (steady gameplay JIT frames are cheaper per
  cycle); frame 51 5.5 ns/cycle (first execution: word preparation).
- GC is small: 0-0.8 ms of a 1-2 ms frame (largest 67/68: 0.73/0.79 ms).

Two separate problems:
1. Host cost per guest cycle of interpreted, allocation-heavy code. On the
   Mini this is the 40-70 ms per frame.
2. The guest work itself: ~24 frames of a saturated CPU is also visible as a
   load pause in guest time, independent of the host.

## Not a spike: screenshot captures

The demo timelines contain `capture` entries. The host counts
`capture_hardware_frame()` (glReadPixels + PNG) in the final blit, so every
captured frame looked slow: on the Mini 42-89 ms of "blit" at Pietious host
frames 174/214/903/1403/2153 (captures 121/161/850/1350/2100, +53 boot
frames) and 2025 frames 110-202 (93 consecutive captures). On WSL the same
frames showed 2-3.6 ms with almost no guest work. With the capture entries
removed all of them disappear. Use capture-free timelines for timing.

## SNES Mini (GLES2, fb, rewind off, capture-free demo timelines)

| cart | frames over 15 ms | per frame | blit |
|---|---|---|---|
| Pietious | 51-74 (all 24) | 16.6-46.8 ms | 0.1-0.3 ms |
| Nemesis S | 51-57, 104, 134, 564-565 | 20-46 ms | <=0.4 ms |
| 2025 | 51-59, 131 | 16-41 ms | <=0.3 ms |

Every remaining spike is a construction burst (boot/cartlib setup, stage
setup). Average frame 6.3-6.6 ms.

## Fixture

The burst is deterministic from boot: `--guest-ticks N` with an empty
input timeline times exactly that guest interval on the real cart (README "Timing a
fixed guest-tick interval"). That is the fixture for kind 1; no synthetic
Lua is needed. Empty timeline (`pietious_empty_timeline.json`),
`--guest-ticks 30 --timing-warmup 1`: window ticks 55-84 (Pietious), 53-82
(Nemesis S), 54-83 (2025).

Baseline on the Mini (run_ns of the guest-progress line, 3 runs):

| cart | host time, 30 ticks | process CPU incl. compiler worker |
|---|---|---|
| Pietious | 605 / 605 / 657 ms | ~830 ms |
| Nemesis S | 259 / 261 / 282 ms | ~380 ms |
| 2025 | 266 / 283 / 284 ms | ~355 ms |

WSL x86, same window: Pietious 29-30.5 ms (3 runs).

## Where the burst goes (x86 callgrind, Pietious, 23 burst frames)

Core without compiler worker (`BMSX_NATIVE_COMPILER_WORKER=OFF`, `-g`),
`--toggle-collect=retro_run --dump-after=retro_run`, burst dumps minus a
steady-frame baseline. Compilation (24% of a burst frame here) runs on the
worker in production and is excluded. Main-thread excess:

| category | share |
|---|---:|
| interpreter (runLoop) | 25% |
| table operations (newKey, setOwn, resize, stores) | 21% |
| other (builtins, equality, return values, ...) | 13% |
| JIT code + exits/snapshot restore | 11% |
| allocator (LuaHeap, dlmalloc) | 9% |
| CALL/RET/frames | 8% |
| code preparation (refreshWord, image activation) | 5% |
| string interning | 4% |
| GC | 3.5% |

No single owner: the interpreter and table/allocation path together are
about 55%. x86 Ir ranks only approximate the A7, where memory-bound table
code weighs more.

## Table sizing ported to LuaJIT (lj_tab.c), measured

`TableRecord::planRehash` / `hashCapacity` (C++ and TS) now follow LuaJIT:
`bestasize` quarter density (2*sum > 2^b), bands from `countint`, and the
`hsize2hbits` minimum of two hash nodes. Resizes over the Pietious 30-tick
window: 23,015 -> 18,435 (array 1->2 step gone). Remaining top: hash 4->8
(4,116), mostly AST node shapes `{column,kind,line,name}` + one field.

x86 callgrind main thread 454.9 M -> 448.8 M Ir (-1.3%). SNES Mini, same
fixture, 3 runs: Pietious 598/652/658 ms, Nemesis S 253/259/279 ms, 2025
262/262/280 ms: within run spread of the baseline. Correct, not the lever.

Tests that asserted the old capacities (exact array/hash sizes, free cursor)
were rewritten to assert mappings and storage reuse; the weak-table quota
test moved its keys to band 2 so it still separates 3 live keys (array)
from 2 survivors (no array).

## Guest work in the burst (TS cpu-profile, Pietious, first 12 s)

`--cpu-profile` decoded the pre-cutover format (NaN cycles); it now decodes
`Bc` and prices with `BC_CYCLES`. 2.62 M instructions, 19.8 M guest cycles.

| owner | guest cycle share |
|---|---:|
| BIOS Lua compiler run by cartlib at boot (compiler, semantic, syntax_factory, bytecode, linker) | 32.5% |
| asset decode (cartlib/bin, rom_dir) | 11.3% |
| fsm / world / tick_schedule | 14.4% |
| castle/map | 3.1% |
| string.format + patterns | 4.3% |

By opcode: GETFIELD 27%, CALL 21%, SETFIELD 8%, RET 7%, GETT 6%, NEWT 3%.
cartlib compiles Lua source in the guest during boot (input action
programs, timelines, event matchers); about a third of the burst is that
compiler. Moving it to build time is the largest single lever and a design
decision, not a table change.

## Host cost per operation vs pinned LuaJIT (ARM32 QEMU counts, interpreter only)

Working tree after dispatch step 8 + LuaJIT table sizing, `build-arm-interp`
(native blocks off), same ROMs as the interpreter A/B. Handler split from the
`runLoop<false>::targets` label addresses.

`field_loop` (22 bytecodes/iteration): BMSX 1,332 ARM instructions per
iteration, LuaJIT 458.

| op | executions | ARM instr each | reads | writes | LuaJIT handler |
|---|---:|---:|---:|---:|---|
| GETFIELD | 3,072 | 76 | 25 | 12 | `BC_TGETS` hit ~24 incl. dispatch, 1 store |
| GETUP | 4,096 | 41 | 16 | 2 | `BC_UGET` ~10 |
| SETFIELD | 1,024 | 25 + 58 out of line (`tryOverwriteString`) | | | `BC_TSETS` ~25 |

GETFIELD's 76: 13 stack spills/reloads; tariff load/sub/store plus a
budget reload and test; operand and result split over a tag-byte array and a
payload-word array (two loads, two stores, two base pointers); constant via
constantBase + constPool pointer + load (LuaJIT: one load off KBASE);
`m_heap->memory->ram` reloaded for each record access, each field masked with
`RAM_RECORD_WORD_MASK`; hash count read then `count - 1` (LuaJIT keeps hmask).

`actor_update_calls`: 23.1 M ARM instructions, LuaJIT 4.37 M for the whole
fixture. runLoop is only 56%; ~10.1 M are out-of-line call/return helpers,
about 410 ARM instructions per call + return outside the dispatch loop
(LuaJIT `BC_CALL` + `ins_call` + `BC_IFUNCF` + `BC_RET1` is ~45 in total):

| helper | ARM instr per call |
|---|---:|
| pushFrame | 79 |
| executeReturn | 43 |
| CallFrame::initializeControl (frame record in guest RAM) | 35 |
| resolveClosureActivation + romCode + versionIndex | 53 |
| writeReturnValuesFromRegisters | 18 |
| Thread::publishDepth + Thread::write + leaveFrame | 48 |
| publishScalarFrontier | 15 |
| executionImageForDomain + latch + bus signals + resumeFrameBank | 34 |
| closure validation (objectRecordAddress, dlmalloc_is_object, issuedObjectStart) | 24 |
| reserveFrame + acquireFrame + hasControlFlag | 22 |

LuaJIT (`vm_arm.dasc`): the frame is the PC link in the callee's stack slot;
RET recovers caller base and wanted results by decoding the caller's CALL
(`ldr INS,[PC,#-4]`), and one `ands PC,#FRAME_TYPE` covers pcall/C/vararg
frames. No frame records, depth counter, image lookup or callee validation.

## Asset decode

`cartlib/bin.lua` is a schemaless decoder in guest Lua that materializes the
whole asset tree: every byte a guest pointer load (bus decode + fault sequence
check in `executeMemoryLoad`), every varint a Lua call, every object field a
`names[id+1]` lookup plus insertion into a table created without size.
`rom_dir.read_toc_string` builds names byte by byte into a table and uses
`string.char(table.unpack(...))` + `table.concat`, although `string.from_bytes`
exists. LuaJIT's counterpart (`lj_serialize.c` `serialize_get`) is native,
writes narray/nhash so decode calls `lj_tab_new(L, narray, hsize2hbits(nhash))`
once per table, and dictionary keys are interned once (`SER_TAG_DICT_STR`).
