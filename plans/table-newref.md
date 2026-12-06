# Returning table insertion: what actually runs

The [removed reservation operand](table-store-reservation.md) is not replaced
by another prediction. A missing-key store can call the table owner and use
the returned **address of a value** immediately, even when insertion rehashed
the table. No extra guest operand, callback or two-result calling convention.

## Reference and implementation

* [LuaJIT `lj_record_idx` / `rec_idx_key`](../third_party/luajit/src/lj_record.c)
  distinguish a missing node from an existing nil value, establish the
  metamethod path, then emit NEWREF and HSTORE. [`asm_newref`](../third_party/luajit/src/lj_asm.c)
  passes the table and key to [`lj_tab_newkey`](../third_party/luajit/src/lj_tab.c).
  It tries the home/free nodes, relocates a colliding chain if needed, calls
  `rehashtab` on exhaustion, applies [`lj_gc_anybarriert`](../third_party/luajit/src/lj_gc.h)
  and returns a TValue pointer. The caller, not the allocator, stores the value.
* In BMSX, [`TableRecord::newKey`](../machine/cpp/machine/cpu/table.cpp) and
  [`TableRecords.newKey`](../machine/ts/machine/cpu/table.ts) return that
  slot to scalar and compiled consumers. No GC step or publication of guest
  registers occurs between a successful insertion and HSTORE. A genuine
  refusal goes back to the resolved store owner, where its operands can be
  rooted for recovery. A changed key/receiver/method guard is a different
  exit. Assignment of nil to an absent key follows
  [PUC Lua 5.5 `luaH_newkey`](https://www.lua.org/source/5.5/ltable.c.html#luaH_newkey):
  no allocation. False is not nil.
* [`aa_table`, `aa_ahref`, `lj_opt_fwd_tptr`, `lj_opt_fwd_hrefk`,
  `lj_opt_fwd_href_nokey`, `lj_opt_dse_ahstore`](../third_party/luajit/src/lj_opt_mem.c)
  distinguish the slot address, the stored value, and stores which might
  be observed by a guard. [`fwd_href_tnew`](../third_party/luajit/src/lj_opt_fold.c)
  can prove absence without probing a freshly constructed table. BMSX
  [reference SSA](../machine/cpp/machine/cpu/jit/ir/reference_values.cpp)
  gives each NEWREF a result. An available guest value can satisfy a read
  without HLOAD; overwriting its source register does not invalidate the
  address. A possibly aliasing NEWREF does invalidate that address. An
  overwritten HSTORE is removable only if neither an observation nor an
  intervening exit can expose it. The issuing NEWREF and its guards remain.
  An ordinary private continuation can retain the result in a register or
  spill; no machine pointer is imported from an independently entered trace.
* The [generated JS](../machine/ts/machine/cpu/compiled_block_table.ts) uses
  the actual private RAM byte offset, with the same insertion, alias,
  observable-store and GC rules. Unlike the C++ trace compiler, it builds
  static blocks with public entries; it does not inherit a factory's TNEW
  across calls. Its initial polymorphic lookup selects the existing or new
  slot at runtime. Neither runtime stores a predicted slot in a table.
* The table owner finds sequence borders on read, following `lj_tab_len`
  and `tab_len_slow`. The first BLua32 array slot is key 1, not 0. No store
  maintains a length estimate. This is different from LuaJIT's optional
  trace-local `lj_tab_len_hint`. LEN on a metatable without an actual
  `__len` stays native; changing that field to a non-nil value invalidates
  the raw length path.

## Memory and work

The table's backing in private RAM is **8 × array capacity + 24 × hash
capacity** bytes, plus a **32-byte table header**, before allocator/GC
metadata. Previously the physical sizes were 5, 16 and 36 bytes, while the
table budget charged 5, 10 and 32. The budget now charges the actual table
layout: large tables can hit the machine's limit earlier. VM register windows
are still separate tag and payload planes. One aligned TValue store dirties at
most one history page. No per-table optimizer metadata or per-store length
write was added. Ordinary insertion only visits the relevant hash chain and
free nodes; a rehash counts the live population and moves entries. Neither
the rehash loop nor a copy of the table is emitted at each native site.

## Cortex-A7 comparison, no device timing

[Same source](../tests/benchmarks/luajit_compare/fixtures/newref_alias.lua),
normal hotness, no worker, 200 warmups. BMSX Thumb-2 and pinned LuaJIT A32
both returned **117**. The store sequence inside `populate(empty, 7, 10)`:

| Operation | BMSX | LuaJIT |
|---|---|---|
| `first = 7; first = 10` | One NEWREF call, only 10 stored through its result | Same |
| `second = 7` | One NEWREF call and HSTORE; no caller hash search | Same |
| `first = first + 1` | Revalidate hash extent and key after possible rehash; load, add 1, store | Revalidate extent and key; store the folded constant 11 |

The BMSX IR identifies `absence=proved-by-new-table` on both definitions,
`elided=overwritten` at guest PC `0x4ad0`, and the renewed checked field at
`0x4ae8`. The emitted table calls really target the Thumb function pointer
for `TableRecord::newKey(GcHeap*, u32, const Value*)`: two stores build
the key on the stack, the caller loads the heap, calls and checks the result
for refusal; two word stores write the returned TValue. Inside that symbol
the code computes the home and calls the insertion body, including
`insertHashWithoutGrowth` or `growForNewKey`/`resize` as applicable. A
black owner can be enqueued. These calls and memory accesses are not free.
LuaJIT also constructs its key on the stack and calls `lj_tab_newkey` twice.
The BMSX region including exits is **818 bytes**, versus **1,022 bytes**
before folding the fresh-table probes and scalar barrier in this change.
This is not a size comparison of two entire VMs or a host-cycle measurement.

[Real cartlib case](../tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua):
the breakablewall event-list function returned **256** on ARM32 BMSX and
LuaJIT. The same fixture ROMs returned 117 and 256 in both TS interpreter
and generated JS. Full host libretro ran the original Pietious ROM
(`d500a564331eb00407a48d95e7679674b2849dfdc95f18e7b741c1a36a9fe045`)
and original BIOS (`66b19eff214e1b02414b6788cc041093ad642bd039ddf10e897f88c3cb05a8aa`)
for 1,200 frames on the checked-in demo input, reaching rooms 1 and 2.
These are control-flow and correctness checks, not a new whole-game
interpreter share, p99, max frame time, or Mini result.

To inspect the small case, use the [ARM32 comparison harness](../tests/benchmarks/luajit_compare/README.md)
with `fixtures/newref_alias.lua`, BMSX IR tracing enabled
(`BMSX_NATIVE_IR_TRACE=ON`, then `BMSX_NATIVE_IR=all` when running the
fixture). On LuaJIT, `-jdump=im` on a loop calling the returned function
200 times includes the caller and the inlined factory. The [native-only
regressions](../tests/cpp/native_recorded_hash_test.cpp) include the
counterexamples: a formerly distinct runtime key aliases, a real rehash
moves the first slot, and a guard between two writes observes the first one.
The C++ recorder still does not select NEWREF for a dynamic Float key.
