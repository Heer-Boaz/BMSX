# Table access, upvalues and RAM history: result (2026-12-17)

Branch `feature/table-access-20261217`, on top of master `00a94cdeb`.
Goal: every instruction left on the TGETS/TSETS/UGET hit paths has a
functional reason.

## Commits

| Commit | Change |
|---|---|
| 49674152d | One `add` per guest reference (`run_guest`; this also fixes a 2 MiB mask on 4 MiB RAM); a nil store writes the value (`remove_field` is gone) |
| 223e8d5f5 | `hmask` in the table header and a shared nil node (`g->nilnode`) |
| fdd41be05 | Upvalue references and capture words hold guest addresses; cells reach the GC queues as guest addresses |
| ed430dbee | RAM history compares pages at a checkpoint; the machine tracks no writes (`private_write`, `unwatched`, `HistoryPageWrites` are gone) |
| 702b28e01 | Table stores follow `lj_meta_tset`: one barrier, no revive path, no value-type filter |
| (next) | `markRecord` is `gc_markobj`; no record lookups, no `GC_RECORD_MASK`, no dlmalloc object bit; GC prefetches use guest addresses |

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

Still masked: `RAM_RECORD_WORD_MASK` in the record port (`Memory::readRamRecordWord`
and similar) and in table/thread/closure helpers. That port accepts RAM offsets
and guest addresses alike. Making it take one kind is a separate change to the
port's contract, and none of these sites is on the interpreter path.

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
