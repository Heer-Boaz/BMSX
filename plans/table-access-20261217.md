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

## ARM instructions (QEMU, Cortex-A7, Thumb-2)

| Fixture | master | branch | LuaJIT | branch/LuaJIT |
|---|---:|---:|---:|---:|
| scalar_loop | 48,779 | 48,710 | 44,207 | 1.102 |
| field_loop | 286,497 | 256,710 | 226,575 | 1.133 |
| actor_update_inline | 4,294,444 | 3,924,798 | 3,484,395 | 1.126 |
| record_construction | 587,687 | 502,133 | 894,431 | 0.561 |
| open_capture | 108,459 | 104,464 | 76,960 | 1.357 |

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
   instead of regraying (pre-existing BMSX GC behaviour, not changed here).
6. **Rewind.** LuaJIT has no rewind. Here a checkpoint compares 4 KiB pages with the
   previous checkpoint (`memcmp`) and shares equal pages. Restore copies every
   page. Cost: one comparison of RAM per checkpoint (6 to 7.5 s), only while
   rewind records (off by default on the Mini).

## Still open

- `GC_RECORD_MASK` in `markRecord`/`objectRecordAddress` (C++ and TS). The mask maps
  ROM references into RAM, and `issuedObjectStart` then rejects them. The
  explicit form is a range test, as in the proto `kgc` walk. This is not on the
  interpreter path.
- The GC prefetches use `& GC_RECORD_MASK` as a guest-to-RAM conversion.
  `guestBase() + address` would also cover ROM.
- No Mini measurement of this branch yet.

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
