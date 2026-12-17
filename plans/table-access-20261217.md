# Table access, upvalues and RAM history: result (2026-12-17)

Branch `feature/table-access-20261217`, rebased onto master `f773a5982` (written on `00a94cdeb`).
Goal: every instruction left on the TGETS/TSETS/UGET hit paths has a
functional reason.

## Commits

| Commit | Change |
|---|---|
| 7540f967b | One `add` per guest reference (`run_guest`; this also fixes a 2 MiB mask on 4 MiB RAM); a nil store writes the value (`remove_field` is gone) |
| e9bacca1b | `hmask` in the table header and a shared nil node (`g->nilnode`) |
| 9a57bddd7 | Upvalue references and capture words hold guest addresses; cells reach the GC queues as guest addresses |
| 3ba944d28 | RAM history compares pages at a checkpoint; the machine tracks no writes (`private_write`, `unwatched`, `HistoryPageWrites` are gone) |
| 3bc617429 | Table stores follow `lj_meta_tset`: one barrier, no revive path, no value-type filter |
| 5198c5ca4 | `markRecord` is `gc_markobj`; no record lookups, no `GC_RECORD_MASK`, no dlmalloc object bit; GC prefetches use guest addresses |

## ARM instructions (QEMU, Cortex-A7, Thumb-2)

| Fixture | master | branch | LuaJIT | branch/LuaJIT |
|---|---:|---:|---:|---:|
| scalar_loop | 48,779 | 48,710 | 44,207 | 1.102 |
| field_loop | 286,497 | 256,710 | 226,575 | 1.133 |
| actor_update_inline | 4,294,444 | 3,924,798 | 3,484,395 | 1.126 |
| record_construction | 587,687 | 498,360 | 894,431 | 0.557 |
| open_capture | 108,459 | 104,438 | 76,960 | 1.357 |

field_loop per step: 276,249 (run_guest + nil store), 268,063 (hmask),
259,867 (upvalues, −8,196 as projected), 256,710 (no history),
256,710 (TSETS: same count for scalar values; −2 per GC-valued store).
Half of the original gap to LuaJIT on field_loop is closed.

## Hit paths compared with vm_arm.dasc

The remaining difference from LuaJIT on each hit path:

- **TGETS** (24 + dispatch, against ~21). `ldr RB, run_guest` plus one `add` turns the
  table reference into a host pointer, and one `add` does the same for the node
  pointer. Both follow from 32-bit guest references. The string hash comes from
  the reference (`lsr #string_shift`), which saves LuaJIT's `str->sid` load.
- **TSETS** store part (9, same as LuaJIT including its `nomm` clear). It is the old tag
  test, the colour test and `strd`.
- **UGET** (8). The guest base, one `add` for the closure and one for the cell
  are guest references; the rest is LuaJIT's sequence.
- **Every opcode.** `subs BUDGET` / `ldrbgt` charge the deterministic cycle budget.

The register map has no free register for a permanent guest base. The memory
map stays as it is: decided on 2026-12-17.

## Deviations from LuaJIT

1. **Empty hash part.** A hash part has at least 2 slots (`tableHashCapacity`), so an empty
   hash part is `hmask == 0`. LuaJIT tests `node == &g->nilnode`.
2. **Where the nil node lives.** It is in the heap management area in guest RAM
   (`HEAP_NIL_NODE_OFFSET`), not in `global_State`.
3. **When `nomm` is cleared.** Only a store into a key with a nil value (or a new key)
   clears it. LuaJIT clears it on every TSETS. The bit can only be set for an
   absent or nil key, so this is sufficient, and the hit path keeps two fewer
   instructions.
4. **`rawset`.** It has an asm fast path that shares the store tail. In LuaJIT it is a
   C fast function (`lj_tab_set`).
5. **MarkAgain barrier.** A black table without a metatable marks the new value
   instead of regraying (pre-existing BMSX GC behaviour, not changed here). See
   "MarkAgain and revived keys" below.
6. **Rewind.** LuaJIT has no rewind. Here a checkpoint compares 4 KiB pages with the
   previous checkpoint (`memcmp`) and shares equal pages. Restore copies every
   page. Cost: one comparison of RAM per checkpoint (6 to 7.5 s), only while
   rewind records (off by default on the Mini).

## Record references in the collector

A Table, Closure, Thread or Proto value names a RAM heap record. ROM tables and
ROM functions have their own tags (`RomTable`, `RomFunction`) and never reach the
mark functions. The only references that can point into ROM are a prototype's
kgc entries and a closure's `pc`, and both sites test the range explicitly.

- `markRecord` is `lj_gc.c gc_markobj`: if white, enqueue. It has no mask, no kind
  test and no `issuedObjectStart`. The `markThread`/`markTable`/`markClosure`
  wrappers are gone. A zero resumer is skipped where it is read.
- `tableRecordAddress`, `cellRecordAddress`, `closureRecordAddress`,
  `threadRecordAddress` and `asThread` are gone. Production used only the thread
  lookup, and always on a value already tested as a Thread (LuaJIT `threadV`).
  `coroutine.close` lost an unreachable zero check.
- With no lookup left, `issuedObjectStart`, `bmsx_dlmalloc_is_object`, the dlmalloc
  `OBJECT` header bit and the `owned` argument of `allocate` are gone. Tests now
  observe liveness through the collector's object inventory.
- The prefetches use `guestBase() + address`. The array prefetch starts a load
  only for a GC reference, not for numbers.

## Record port: one representation

`RAM_RECORD_WORD_MASK` is gone. The record port (`readRamRecordWord` and the
rest, C++ and TS) used to mask with `MAIN_RAM_SIZE - 4`. So it took RAM offsets
and guest addresses alike, and folded IO addresses onto RAM. Now there are four
kinds of value:

| Kind | Used for |
|---|---|
| Guest address | Every object reference and machine address. The record port takes only this. |
| RAM offset | Indexing the physical RAM buffer: the dlmalloc ABI (`HeapAllocator` converts at its edge), the bus decode in `Memory`, save states, RAM history. |
| Record offset | A field's position inside a record (`ThreadField`, `HASH_NODE_*`, ...). |
| Host pointer | `guestBase() + address` in C++; `guestBytes`/`guestWords`/`guestFloats[address]` in TS. |

- The port reads and writes `guestBase() + address` (TS: the guest views). There
  is no normalization and no second accepted form.
- Fields renamed from offsets to addresses:
  - `managementAddress()`
  - GC `control`
  - string-pool metadata
  - `boundProtected`
  - `ValueSlots.slotAddress()`
- Removed:
  - TS `ThreadLayout.offset`/`protectedOffset`.
  - TS `Memory.ramView`/`ramWords`/`ramFloats`. `guestFloats` replaces the
    last; C++ had none of them.
  - C++ `ThreadStorageLayout::offset()` and `Thread::stackOffset()`.
  - `ScalarWindow::ram` (asm `barrierback` loads `run_guest`).
- TS `stringNode`/`newKey` returned RAM offsets that later went back through the
  port. They now return addresses.
- How it was checked: a temporary trap in both ports (an address outside
  `[RAM_BASE, RAM_BASE + RAM size)` aborted). The trap ran against x86 CTest,
  `lua`, all native conformance suites, `runtime-replay`, and ARM CTest, suites
  and machine contract under QEMU. It was removed before the commit.
- The trap found one real defect, in both languages. `shrinkStack` took the
  closure PC of every frame below the running one. For a builtin's frame it read
  a "closure PC" at builtin-id + 8, which the mask turned into a RAM word. The
  framesize it got could only prevent a shrink, never cause a wrong one. It now
  follows `gc_traverse_frames`: only a Lua frame adds its framesize
  (`FrameCursor::code()` is 0 for a builtin).
- The other traps were all tests that handed RAM offsets to the port.

## MarkAgain and revived keys

LuaJIT has two barriers: `lj_gc_barrierback` (a black table goes gray onto
`grayagain`, which is retraced in `atomic`) and `lj_gc_barrierf` (mark the new
value; never used for tables). BMSX's phases map onto LuaJIT as Mark =
`GCSpropagate`, the CHANGED list = `grayagain`, and Atomic = `atomic`. BMSX adds
MarkAgain, an incremental pass over the CHANGED list, which LuaJIT only does
inside the atomic pause.

The invariant: a black table has marked the key and the value of every node
with a non-nil value. Tracing marks no key of a nil value (`gc_traverse_tab`).
The barriers keep the invariant as follows:

- **New key or revived key.** Both C++ `tryAssign` and TS `trySet` call
  `reviveNode`, which always uses `writeBarrier`, the backward barrier: a black
  table goes gray onto CHANGED in every phase. The asm path (`tset_revive`,
  `raw_revive`, then `black_table`) leaves for `->vmeta_store` in MarkAgain for a
  table without a metatable. There C++ `tryAssign` sees the nil value and runs
  `reviveNode`. So a revived key is never handled by the value-only path. Atomic
  retraces the table and marks the key.
- **Overwriting a non-nil value.** The key was marked when the table was traced,
  or else the table was regrayed when the key went in. In Mark the table is
  regrayed. In MarkAgain a table without a metatable marks only the new value.
  That is `lj_gc_barrierf` applied to a table. It is safe because a table without
  a metatable cannot be weak, so the value is marked exactly as tracing would
  mark it. A table with a metatable is still regrayed, so weak and ephemeron
  tables are resolved in Atomic.
- **setmetatable during MarkAgain.** The table is regrayed. A value marked
  earlier survives this cycle. LuaJIT behaves the same for a value marked before
  the mode changed.

Why the deviation exists: CHANGED entries added during MarkAgain are retraced in
the atomic pause. Regraying a large, frequently written table there would
retrace the whole table inside the pause. The forward mark costs one mark per
store instead. The price: asm cannot mark forward inline, so while MarkAgain
runs, every store into a black table without a metatable takes the C++ path. The
trade between the length of the atomic pause and mutator cost during MarkAgain
is a question of measurement, not of correctness. The invariant was not changed.

## SNES Mini: paced runs with input

Production core and host (GCC 10.2, Release, LTO), BIOS and ROMs from `5198c5ca4` before its rebase onto the two CRT commits of master,
built with `scripts/snesmini/build_set.sh` and run with `scripts/snesmini/paced_runs.sh`
(one run per game). The timelines, frame counts and PMU counter are the same as in
`plans/luajit-parity-measurement-20261217.md`. `core_without_present`, ms; the
"before" columns are the parity branch (now master) from that report.

| Game | avg | p99 | p99.9 | max | >15 ms | instr/frame | L1I refills/frame |
|---|---:|---:|---:|---:|---:|---:|---:|
| Pietious (2150) | 3.38 (4.25) | 5 (7) | 11 (25) | 13.0 (41.2) | 0 (12) | 1.17 M (1.15 M) | 9,720 (9,538) |
| Nemesis S (1000) | 3.13 (3.18) | 6 (6) | 12 (28) | 12.1 (28.6) | 0 (5) | 0.76 M (0.76 M) | 10,328 (10,255) |
| 2025 (2000) | 3.69 (3.57) | 5 (5) | 9 (22) | 10.5 (23.8) | 0 (4) | 1.07 M (1.08 M) | 9,842 (9,556) |
| 2026 field (2200) | 9.43 (18.06) | 14 (32) | 15 (43) | 16.6 (49.7) | 26 (1692) | 3.44 M (3.43 M) | 10,974 (9,968) |

No faults; all four carts booted; one ALSA underrun per run, outside the timed window.
The measure.sh checks passed before and after.

- Instructions per frame are unchanged within 2% in all four games. The table and
  upvalue paths are not a large enough share of a game frame to show here.
- The tails and 2026's average are much better than in the earlier series, but
  the guest executes the same instructions. The difference is in the device: the
  Mini had just been rebooted, and no start-up frame exceeded 15 ms. Earlier, the
  slow frames were the main thread waiting for other threads. This round cannot
  rank the builds on tails. It does say that 2026 field play holds real time on a
  freshly booted Mini: max 16.6 ms against a 16.97 ms period, 0 deadlines missed.
- L1I refills are 2-10% higher (2026 the most). One run per game cannot separate
  this from run-to-run variation, and frame times show no cost from it.

## Tests run

After each commit:
- tsc.
- The ARM build.
- The ARM machine contract under QEMU: 355 pass / 0 fail.
- The conformance suites: coroutines, frame-evaluation-parity, table-iteration,
  bios-float-parity, gc-stress, gc-pressure and terminal-parity.
- `npm test -- lua`.

After the history and TSETS commits, also:
- x86 CTest (73/73).
- `runtime-replay` and `heap-allocator-parity`.
- Under QEMU: ram_history, table_storage_pool, table_string_key,
  memory_bus_fault, heap_floor and string_pool.

Record port, with the trap in place and again after removing it:
- x86 CTest: 80/80.
- `npm test -- lua`.
- On x86 and on ARM under QEMU: coroutines, frame-evaluation-parity,
  table-iteration, bios-float-parity, gc-stress, gc-pressure and terminal-parity.
  The trap rounds ran all seven on both. After the trap was removed, x86 reran
  coroutines, gc-stress and frame-evaluation-parity, and ARM reran coroutines,
  gc-stress and table-iteration.
- On x86 only: `runtime-replay` and `heap-allocator-parity`.
- ARM CTest under QEMU: 62/64. The two failures are environmental: libretro
  host audio needs ALSA, and the rompack format test assumes a 64-bit `size_t`.
- The ARM machine contract under QEMU (every test using `machine_program`, plus
  `compiler32`): 554/554.
