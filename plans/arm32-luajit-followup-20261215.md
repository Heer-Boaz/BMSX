# ARM follow-up: fixed calls, captures, fast functions and allocation

Compared `165ec6440` with [the first measurement](arm32-luajit-measurement-20261215.md)
(`fb7f41c07`). Both run the interpreter. No guest opcode, frame, cycle
tariff or save-state format changed. In particular **snapshots are not a
reason to charge CALL or RET**. The emulator serializes at a boundary;
the running VM has an active PC in r6 and one return link per call.
How efficiently we resolve the link is a separate implementation question.

## What changed

- [Fixed windows](../machine/cpp/machine/cpu/interpreter/arm32/calls.dasc),
  `47e33d7e8`: the private dispatch word selects the equivalent of BC_RET1.
  When the caller's immutable CALL has one receiver and fixed arguments
  within the window, the result replaces the plain link at BASE-8, like
  [LuaJIT BC_RET1](../third_party/luajit/src/vm_arm.dasc#L4370).
  No extra stack, return cache or new guest frame type. The ROM directory
  provides a biased base for each bank. Writable code still uses the live
  call site; a vararg upper link, a protected call and a continuation are
  **not** ordinary links. An early test failure showed that instrumented
  Refresh also needs to select the original opcode. Both ways into the
  portable dispatch now do so at the same point.
- [Bound captures](../machine/cpp/machine/cpu/interpreter/arm32/scalar.dasc),
  `e9cf21839`: prepare the index against the owning ROM prototype once.
  A captured value follows closure → cell → value with no count reload.
  A direct program/exception entry can have no closure. RAM bindings still
  use their own count. Open and closed cells still use the same reference.
- [Fast functions](../machine/cpp/machine/cpu/interpreter/arm32/fast_functions.dasc),
  `9ee99f1f2`: take the one-argument paths from
  [ff_string_byte](../third_party/luajit/src/vm_arm.dasc#L1745)
  and [ff_assert](../third_party/luajit/src/vm_arm.dasc#L994).
  An empty string produces **zero** results. Keep the existing ARM path
  for ranges, and preserve result adjustment and protected calls.
- [Table storage](../machine/cpp/machine/cpu/values/table.cpp) in
  [both runtimes](../machine/ts/machine/cpu/values/table.ts),
  `165ec6440`: extend [LuaJIT newtab](../third_party/luajit/src/lj_tab.c#L84)
  colocation. LuaJIT colocates only arrays. BMSX now also uses that same
  128-byte allowance for a small hash **when there is no array**. The
  address already tells whether storage follows the header. No flag,
  extra pool or lookup step. Growth retires inline nodes after reinsertion.
  Sweep frees the owned chunks and deducts the table's charge once. No new
  collector algorithm or change to logical heap charges.

## Matched workloads

Same comparison harness, pin, QEMU CPU, O3, warm-ups, marker checks and
Mini protocol as before. On all twelve workloads the Lua sources, checksums
and measured BMSX guest cycles match the previous run. The first ten ROMs
are byte-identical; the last two differ in the temporary source path and
associated lengths/offsets. LuaJIT compilation disabled and verified.
QEMU calibration 38 instructions, 7 reads, 5 writes. Median of five
independent counts except tail and byte (one each). Mini values are medians
of 36 batch means, µs per invocation, not frame timings.

| Workload | ARM instructions, BMSX | ARM instructions, LJ | Mini before | Mini after | Mini LJ |
|---|---:|---:|---:|---:|---:|
| Empty | 1,245 | 1,133 | 1.45 | 1.41 | 0.24 |
| Scalar loop | 49,951 | 44,207 | 58.6 | 58.7 | 53.0 |
| Field loop | 294,818 | 226,575 | 416.1 | 400.9 | 290.1 |
| Actor inline | 4,103,638 | 3,503,123 | 5,208 | 5,179 | 4,182 |
| Actor calls | 4,103,638 | 4,370,899 | 5,226 | 5,198 | 5,390 |
| Record construction, isolated count | 570,490 | 881,390 | 1,279 | 1,166 | 717 |
| Open capture | 130,862 | 76,960 | 186.2 | 155.3 | 100.8 |
| Inline increment | 181,567 | 148,670 | 200.3 | 200.3 | 174.9 |
| Fixed call | 783,679 | 476,350 | 1,077 | 882.5 | 630.2 |
| Vararg call | 1,004,863 | 603,326 | 1,094 | 1,057 | 763.7 |
| Tail recursion | 677,228 | 459,974 | 706.5 | 682.9 | 606.2 |
| string.byte | 492,875 | 406,741 | 765.3 | 593.4 | 496.8 |

The two BMSX actor loops are still inlined. The change to call cost cannot
be inferred from that pair. Subtract the inline increment from the matched
call fixture and divide by 4,096 instead:

| Per iteration incl. moves | Before | After | LJ |
|---|---:|---:|---:|
| Fixed, QEMU instruction visits | 180 | 147 | 80 |
| Fixed, physical ns | 214.0 | 166.6 | 111.1 |
| Vararg, QEMU instruction visits | 206 | 201 | 111 |
| Vararg, physical ns | 218.2 | 209.2 | 143.8 |

### Where the instructions went

- **Fixed:** the 33 eliminated visits are 8 at entry and 25 on return.
  The remaining 67 over LuaJIT are 5 for moves (32 vs 27), 34 for entry
  (63 vs 29) and 28 for return (52 vs 24). The 63 are 17 in fixed CALL,
  15 in call_entry, 6 in linking, 6 in ins_callt, 5 in enter and 14 in
  transfer. Of the 52, 5 select the plain frame, 22 recover caller and PC,
  3 select CALL1, 8 move the result and transfer control, 14 dispatch.
  **Not** a lower bound: the relative link still requires loading the
  caller's closure, locating its prototype and rebuilding its PC. The
  vararg return still rejoins general placement.
- Both fixed loops execute **three** MOVs, not extra compiler moves.
  The +5 are three grant debits and two branches. No display, cartlib,
  VRAM or snapshot code is running. Unlike LuaJIT's BC_CALL, which
  stores r6 into the link and loads r6 from the function, BMSX packs
  the relative PC and A. On return LuaJIT can read PC-4 right away.
  BMSX has to resolve the caller first. Even a direct PC does not by
  itself restore KBASE. The BMSX entry also retests CALL vs ITERN for
  charging, loads capacity twice and tests the vararg layout twice.
  These are implementation choices. QEMU counts predicate-failed ARM
  instructions too: do not convert the 67 extra visits into time per
  component. The physical difference is 55.4 ns for the entire path.
- **Tail calls:** transfer and entry 90 → 84 vs 49. The biased ROM
  directory and fixed parameter admission each remove three visits;
  the argument move itself is unchanged.
- **Captures:** GETUP 27 → 22 vs 13 and SETUP 36 → 31 vs 20. The field
  loop saves five visits on each of 4,098 GETUPs; that is not a faster
  hash probe. The binding tag and translation of RAM addresses remain.
- **string.byte:** call dispatch 29 → 13 vs 15, body 58 → 20 vs 13.
  Six visits shifted from the body to the shared single-result path:
  adjustment now 22 vs 16. Total per invocation of those parts 103 → 55
  vs 44. The body still resolves the string's physical bank.
- **Construction:** do not conclude from an isolated invocation that BMSX
  beats LuaJIT. In five windows of 24 consecutive calls after 16 warm-ups,
  BMSX went from 752,649 to 687,722 visits per call (−8.6%). LuaJIT median
  561,122, range 541,473–564,704. Still 388 table reservations per call,
  but 775 → 517 HeapAllocator::allocate entries. The five symbols
  bmsx_dlmalloc_allocate, bmsx_dlmalloc_free, insert_large_chunk,
  unlink_large_chunk and dispose_chunk together fell from 194,466 to
  133,981 visits. TableRecord::reserve itself **rose** from 12,041 to
  19,923. SweepObjects plus sweepRecord remained about 20.3k. This is
  less work in allocation and reclamation, not faster tracing. Symbol
  attribution uses instruction PCs and includes inlined code.

## Pietious, physical SNES Mini

Current Mini GCC 10.2.1 Release/LTO cores versus the original A32 binary,
**same newly built ROM on all three**, not the previous cart build.
The intervening cartlib VRAM change affects the ROM. GLES2, fb, audio
on, rewind off, paced demo with 52 events; 2,580 host frames per run,
120 excluded. Timed order new ARM / portable / portable / new ARM,
then one old ARM control after separate captures. Pooled nearest ranks
in 1 ms buckets. The control has half as many samples; do not infer
a reliable change in extreme frame times from the maximum.

| retro_run (ms) | old A32 | new A32 | current portable |
|---|---:|---:|---:|
| Frames | 2,460 | 4,920 | 4,920 |
| Run means | 3.744 | 3.784 / 3.748 | 4.132 / 4.174 |
| Mean | 3.744 | 3.766 | 4.153 |
| P95 | [4,5) | [4,5) | [5,6) |
| P99 | [4,5) | [5,6) | [5,6) |
| P99.9 | [5,6) | [5,6) | [7,8) |
| Maximum | 7.322 | 7.467 | 10.503 |
| Frames ≥5 ms | 20 | 99 | 957 |
| Over budget / missed deadlines / dropped presents | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| ALSA underruns during measurement | 0 | 0 | 0 |

No demonstrated game speedup over the old ARM core: the new mean is
0.022 ms higher (+0.6%), smaller than the spread of the two new runs.
Frames ≥5 ms increased from 0.81% to 2.01%; that crosses the P99 bucket
boundary, not necessarily a 1 ms change. The 9.3% lower mean vs portable compares **backends**, not the
four changes. Nine PNGs from untimed runs matched byte-for-byte between
current portable and A32. All timed runs reached room 2. A session-wide
audio counter also records one underrun per run outside the timed interval.
Performance governor, 1.2 GHz. The HDMI/I²C checks before and after each
measurement passed (6–7 ep952_task ticks per five seconds; limit 25).

| Verified device input | SHA-256 |
|---|---|
| old A32 | `a057228bb4ffb71c1b377fc7f107f9bd09a7546d6f3c4e1d8c406b27b2b67b66` |
| new A32 | `00b9cf302ec0505436cae0ac69916206b5d8db5808cd0d103a539e8f86463e46` |
| portable | `964900e36494d9a883e988aa04eb092191d8e44df7b3b87d44b9f25ca85b5015` |
| Pietious | `acda52a0e5463ca79f7033b549bfff48ce6efd5b03a9e2178c2448a29474733b` |
| BIOS | `c232332b692c5bc0597510b879cc68b6e68d42f3926afbf75387f95cd37935ee` |
| Timed input | `9d0b7ca010e66beb23bfa8fa08552ce496894939c633eefa1bbb223968a0d808` |

## FRAME_FUNC and FRAME_PC (5dc5df2f9)

The preceding measurements are the baseline, not a second run of a game.
The implementation reference is [lj_frame.h](../third_party/luajit/src/lj_frame.h)
and [vm_arm.dasc](../third_party/luajit/src/vm_arm.dasc) (ins_call,
BC_CALLT, BC_RET1, BC_IFUNCF and BC_IFUNCV).

* One eight-byte slot holds the function address and, for an ordinary ROM
  call, the absolute guest return PC. The high bit distinguishes links
  during a linear GC scan. PC-4 owns A and C; a tail call replaces only
  the function. The upper variadic link holds a byte distance.
* A ROM function already is its entry record. Capturing functions keep
  that record address immediately before their upvalue references. The
  ARM path reads it with one biased RAM base. The ROM return PC selects
  **both** the instruction bytes and the prototype bank in one LDRD.
  A32 still has to translate between guest addresses and host dispatch
  words. No host addresses in guest RAM, shadow stack or save-time fixups.
* A protected target is displaced from A, and host/implicit/exception
  entry need not have a CALL. These and writable callers use a distance
  link. Stack walks must not follow an A that a RAM store can change.
  This is not a guarantee of sensible results for self-modifying code.
  The new delta has 20 index bits. This removes the old 16,384-word
  function limit; it does not extend an individual jump's reach.
* The TS and C++ stack layout changed together. Old snapshots containing
  live frames do not describe the new stack. ROM instructions did not change.

### Matched CPU results

Identical sources, checksums and measured guest cycles across all 12
fixtures; identical ROM bytes except temporary source paths and associated
offsets in tail and byte. One QEMU capture each, calibration 38/7/5,
LuaJIT interpreter only. One physical Mini comparison, same harness as
above (36 batch means per fixture and engine, 1.2 GHz, core 3, HDMI
pre/post 7/7 ticks per 5 s). Timing executable SHA-256
`9f53ed61b4db98558c8d7b6e46c799cc2801b83369226631258046a7dbcac4b2`.
Times are medians, **not** per-game frame times.

| Workload | ARM visits, BMSX | ARM visits, LJ | Mini before µs | Mini now µs | Mini LJ µs |
|---|---:|---:|---:|---:|---:|
| Empty | 1,262 | 1,133 | 1.41 | 1.48 | 0.23 |
| Scalar loop | 49,968 | 44,207 | 58.7 | 58.6 | 52.9 |
| Field loop | 290,737 | 222,479 | 400.9 | 397.3 | 290.1 |
| Actor inline | 4,099,527 | 3,503,123 | 5,179 | 5,167 | 4,182 |
| Actor calls | 4,099,527 | 4,371,475 | 5,198 | 5,187 | 5,391 |
| Record construction, isolated count | 570,506 | 452,981 | 1,166 | 1,167 | 731 |
| Open capture | 130,879 | 76,960 | 155.3 | 158.3 | 100.4 |
| Inline increment | 181,583 | 148,670 | 200.3 | 200.3 | 174.9 |
| Fixed call | 767,311 | 476,350 | 882.5 | 868.0 | 630.2 |
| Vararg call | 939,343 | 603,326 | 1,057 | 1,020 | 763.6 |
| Tail recursion | 644,469 | 459,974 | 682.9 | 642.6 | 606.2 |
| string.byte | 492,892 | 406,741 | 593.4 | 597.6 | 496.7 |

Subtract inline and divide by 4,096: fixed 166.6 → **163.0 ns** (LJ
111.2), vararg 209.2 → **200.2 ns** (LJ 143.7). The fixed gap is
**not** closed. Of 143 visits vs 80, the three moves account for 32 vs
27, call and entry 55 vs 29, and return 56 vs 24. Entry saved eight;
return **added four**. The direct link alone is not a cheaper return.

Reading the executed A32 instructions: of the 56, four select the link,
14 read PC-4, derive BASE and find the caller prototype, five check for
cold code and translate the PC, eleven select result adjustment and
capacity, seven copy and transfer, two publish capacity and branch,
and thirteen dispatch. The dispatch sequence is also paid on entry.
Guest/host address translation, separate media, writable code and grant
accounting are real differences. Re-testing the specialized RET opcode,
decoding A twice and rechecking the variadic layout are implementation
costs, **not** hardware requirements. The measurement does not attribute
all remaining visits to unavoidable work.

Checks: typecheck; compiler slot/long return tests; 24 CPU and five
heap/table tests on portable and A32; 338 machine cases, frame evaluation,
table iteration, coroutine, GC stress and pressure against A32; runtime
replay including cross-core and rewind; Mini GCC 10 release build.
A separate long-function probe also returned 4097 in TS and A32.

## Prepared prototypes, IFUNCF/V and RET0/1 (adf73d219)

* Following [bcread_proto](../third_party/luajit/src/lj_bcread.c) and
  [GCproto](../third_party/luajit/src/lj_obj.h), the C++ prototype and
  dispatch words occupy one allocation. The private entry opcode immediately
  precedes the first instruction. Constants already have storage in the
  image or the latched pool. TS selects the same entry on first use, but
  JS cannot put a Uint32Array inline in an object. On ARM32 the ROM
  directory and headers, excluding instruction storage and allocator
  overhead, went from 40N to 4N + 56U bytes for N records and U prepared
  records. This saves host memory only below 64.3% usage, not guest RAM.
* [ins_call](../third_party/luajit/src/vm_arm.dasc#L172) dispatches to
  [IFUNCF or IFUNCV](../third_party/luajit/src/vm_arm.dasc#L4697)
  without testing the layout again after stack admission. BMSX uses
  word-sized frame capacities, and delays installing the link until the
  stack check succeeds so a fault still identifies the issuing CALL.
  Tail calls into fast functions reuse the receiver and argument count.
* As in [BC_RET0/1](../third_party/luajit/src/vm_arm.dasc#L4424), DynASM
  selects the result copy at generation time. The ordinary ROM path
  reads the issuing word once and reuses A. TS and portable C++ prepare
  the same return forms. Unlike LuaJIT, a discard preserves the function
  slot; open result windows can require extending the caller's capacity.
  Neither the ROM ISA nor the guest link format changed in this step.

### Matched CPU results

Same inputs, checksums and guest debits as the FRAME_PC comparison.
One QEMU capture per fixture and interpreter (38/7/5 calibration), LuaJIT
in interpreter mode. Physical Mini: static GCC 15 timing binary, core 3,
performance governor, 1.2 GHz, HDMI pre/post 7/6 ticks per 5 s. Median
of 36 batch means per cell, µs per invocation. Timing binary SHA-256
`bdbf517f26dd318268536d29a5b1cf81b09b9a82ea76d828b6b3532539d405a8`.
No game replay or installation. The GCC 10 release core was built, not timed.

| Workload | ARM visits, BMSX | ARM visits, LJ | Mini before µs | Mini now µs | Mini LJ µs |
|---|---:|---:|---:|---:|---:|
| Empty | 1,260 | 1,133 | 1.48 | 1.53 | 0.23 |
| Scalar loop | 49,966 | 44,207 | 58.6 | 58.7 | 53.0 |
| Field loop | 290,735 | 226,575 | 397.3 | 397.3 | 290.1 |
| Actor inline | 4,099,525 | 3,468,803 | 5,167 | 5,166 | 4,182 |
| Actor calls | 4,099,525 | 4,501,155 | 5,187 | 5,184 | 5,390 |
| Record construction, isolated count | 570,504 | 705,952 | 1,167 | 1,165 | 737 |
| Open capture | 128,831 | 76,960 | 158.3 | 166.8 | 100.9 |
| Inline increment | 181,581 | 148,670 | 200.3 | 200.3 | 174.9 |
| Fixed call | 750,925 | 476,350 | 868.0 | 929.8 | 630.2 |
| Vararg call | 931,149 | 603,326 | 1,020 | 1,116 | 763.5 |
| Tail recursion | 644,467 | 459,974 | 642.6 | 672.8 | 606.2 |
| string.byte | 492,890 | 406,741 | 597.6 | 598.8 | 496.8 |

**Regression on the Mini.** Subtract inline and divide by 4,096:

| Per iteration incl. moves | FRAME_PC | Prepared entries | LuaJIT |
|---|---:|---:|---:|
| Fixed, ARM visits | 143 | 139 | 80 |
| Fixed, physical ns | 163.0 | 178.1 | 111.2 |
| Vararg, ARM visits | 185 | 183 | 111 |
| Vararg, physical ns | 200.2 | 223.6 | 143.7 |

Across the four passes, fixed-call estimates from the per-pass medians
ranged from 178.05 to 178.14 ns vs 163.01 to 163.19 before.
Both actor fixtures still inline the calls. The isolated construction
count varies across LuaJIT runs and does not establish a BMSX advantage.

Fixed-call visits: three moves 32 vs 27, CALL and entry 53 vs 29,
RET1 and dispatch 54 vs 24. Entry and return each saved two visits.
The [ARM implementation](../machine/cpp/machine/cpu/interpreter/arm32/calls.dasc)
still does **not** have LuaJIT's direct LFUNC → PC load. On entry it
spends eight visits resolving the bank and prototype. On return 19 visits
read PC−4, derive BASE, resolve the caller and translate the resume PC.
Both crossings also execute the 13-instruction transfer sequence, including
budget and dispatch work.

Guest addresses cannot be dereferenced as host pointers, but that does
not require this particular directory lookup at both crossings. Its
dependent loads and the indirect entry branch are candidates for the
slowdown, not a diagnosis: instruction counts do not measure Cortex-A7
stalls. This representation difference remains open.

Checks: typecheck; 24 CPU and five heap/table tests on each of portable
and A32; 338 machine checks, frame evaluation at O0/O3, table iteration,
coroutines, GC stress and pressure against A32; protected and fast calls,
forced observation and long-function probes; runtime replay, cross-core,
host and libretro rewind; GCC 10.2.1 Mini Release/LTO build.
