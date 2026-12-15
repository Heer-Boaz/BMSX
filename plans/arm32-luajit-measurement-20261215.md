# ARM interpreter comparison, 15 December 2026

Measured BMSX `fb7f41c07`, not later cartlib changes. Two different questions:
does switching the BMSX interpreter help a game, and how closely does the
result match the pinned LuaJIT **interpreter**? The first answer is yes for
this Pietious route. The second answer is **not yet**, particularly for
non-inlined calls. [ARM source map](arm32-luajit-port.md) describes entry
coverage, not equivalence of the instruction sequences.

## Physical SNES Mini: Pietious

Both cores built from the same source, Mini GCC 10.2.1 Release with LTO,
only `BMSX_ARM32_DISPATCH` changed. This isolates the backend, **not** the
effect of all changes since the old ISA. BIOS, cart and input SHA-256
matched on device. GLES2, framebuffer, audio enabled, rewind off, paced
[demo](../tests/carts/pietious/pietious_demo.json) with captures omitted,
52 events. Order ARM / portable / portable / ARM. 2,580 host frames each;
120 excluded, 4,920 measured per backend. Performance governor, 1.2 GHz.
Pre/post HDMI checks passed; ep952_task 6–7 ticks per 5 seconds (limit 25).

| retro_run (ms) | portable C++ | DynASM A32 |
|---|---:|---:|
| Two run averages | 4.176 / 4.149 | 3.712 / 3.720 |
| Pooled mean | 4.163 | 3.716 |
| P95 | [5,6) | [4,5) |
| P99 | [5,6) | [5,6) |
| P99.9 | [7,8) | [5,6) |
| Maximum | 10.459 | 7.379 |
| Frames ≥5 ms | 773 | 60 |
| Over budget / missed deadlines / dropped presents | 0 / 0 / 0 | 0 / 0 / 0 |
| ALSA underruns during measurement | 0 | 0 |

Mean reduction 10.7%. Quantiles are nearest ranks of pooled **1 ms
buckets**, not precise times. The final session-wide audio log recorded one
underrun per run outside the measured interval. Both cores reached room 2
at game time 16.535. In two separate, untimed runs, all nine PNGs at
frames 51, 121, 161, 650, 850, 1350, 1515, 2100 and 2498 were byte-identical
between backends. No claim about boss battles, other games or worst
case frame times beyond this replay.

| Staged input | SHA-256 |
|---|---|
| portable core | `0589aecfea0553251d814134c527e1300fb5c73782be4804b5ad61b954c02d36` |
| A32 core | `a057228bb4ffb71c1b377fc7f107f9bd09a7546d6f3c4e1d8c406b27b2b67b66` |
| Pietious | `c41b77659e712d37783005cd036ae2a34bd34709df6ccd6d128283e46b0a9885` |
| BIOS | `c232332b692c5bc0597510b879cc68b6e68d42f3926afbf75387f95cd37935ee` |
| Timed input | `9d0b7ca010e66beb23bfa8fa08552ce496894939c633eefa1bbb223968a0d808` |

## Same guest workloads: BMSX vs LuaJIT

The [comparison harness](../tests/benchmarks/luajit_compare/README.md)
ran identical sources on Cortex-A7 QEMU, O3 vs LuaJIT `b82d612fe` with
`-joff`. Set **`-DBMSX_ARM32_DISPATCH=ON`** in addition to the documented
flags. GCC 15.2 for BMSX. The runner's architecture string describes the
Thumb-2 C++ translation unit, not the A32 VM. Matched executed bytes to
the ELF and attributed PCs to the DynASM symbols; for stripped LuaJIT,
located the VM text using the same build's `lj_vm.o`. Counter calibration:
38 instructions, 7 reads, 5 writes. One valid envelope per invocation,
no marker read failures or traces. Source hashes and independent checksums
verified for the six fixtures. Counts are medians of five process starts,
except the two final diagnostics (one each). No empty subtraction.

**Mini columns** are physical time in microseconds per invocation, not
QEMU estimates. Linked the same ARM interpreter objects and LuaJIT archive
in a standalone static runner. Pinned to CPU 3, menu stopped, no renderer
or audio. Disabled JIT with `luaJIT_setmode`, verified `jit.status()` before
and after. 8 warm-ups (16 for records) per fresh process; four rounds in
BL/LB/LB/BL order. Median of 36 batch means per engine. Host entry and
result validation included on both sides; do not compare empty-call time
with the cost of a Lua-to-Lua call. All checksums matched on each call.

| Workload | Batch | BMSX instructions | LJ instructions | BMSX µs | LJ µs |
|---|---:|---:|---:|---:|---:|
| Empty | 10000 | 1,231 | 1,133 | 1.45 | 0.23 |
| Scalar loop | 384 | 49,937 | 44,207 | 58.6 | 52.9 |
| Field loop | 64 | 315,294 | 226,575 | 416.1 | 290.1 |
| Actor inline | 5 | 4,124,264 | 3,484,395 | 5,208 | 4,183 |
| Actor calls | 5 | 4,124,264 | 4,370,899 | 5,226 | 5,392 |
| Record construction | 24 | 599,792 | 894,431 | 1,279 | 745 |
| Open capture | 128 | 152,866 | 76,960 | 186.2 | 100.8 |
| Inline increment | 96 | 181,558 | 148,670 | 200.3 | 174.9 |
| Fixed call | 20 | 918,838 | 476,350 | 1,077 | 630.3 |
| Vararg call | 20 | 1,025,334 | 603,326 | 1,094 | 763.7 |
| Tail recursion | 24 | 701,796 | 459,974 | 706.5 | 606.2 |
| string.byte | 24 | 689,469 | 406,741 | 765.3 | 496.7 |

Record construction is particularly sensitive to measurement boundaries.
With the same standalone binary under QEMU, after 16 warm-ups, one call
gave 600k vs 891k (LJ range **366k–901k**). Counting 24 consecutive calls
instead gave **753k vs 547k per call** (LJ range 534k–563k). The isolated
call is not evidence that BMSX allocates more efficiently. Allocation and
free work changed between windows; the count alone cannot separate GC,
allocator and memory latency.

## Executed instruction accounting

- **Actor calls:** both BMSX versions run the same inlined loop, with no
  CALL to the three helpers. LuaJIT executes 12,288 such calls. Winning
  this comparison by 3% on the Mini does not mean CALL is competitive.
- **Fixed call:** get `step` from a table once before the loop. Compare
  `n = step(n)` to `n = n + 1` for 4,096 iterations starting at zero.
  The function returns `v + 1` and takes `v` or `v, ...`. The exact QEMU
  deltas per iteration are **180 vs 80** fixed and **206 vs 111** vararg.
  The differences of Mini medians divided by 4,096 are **214 vs 111 ns**
  and **218 vs 144 ns**, respectively. These include moves and return.

| Fixed path, visits per iteration | BMSX | LuaJIT | Delta |
|---|---:|---:|---:|
| Three MOVs | 32 | 27 | +5 |
| CALL, frame setup, function entry and dispatch | 71 | 29 | +42 |
| RET, caller lookup, placement and dispatch | 77 | 24 | +53 |

In [calls.dasc](../machine/cpp/machine/cpu/interpreter/arm32/calls.dasc)
the 71 are CALL 5, check_call 10, call_proto 7, call_entry 15, link 6,
ins_callt 9, enter 5, transfer 14. The 77 are RET 27, ret_proto 29,
fixed_results_end 2, results_end 6 and transfer_admitted 13.
LuaJIT takes CALL 15, IFUNCF 14 and RET1 24. A BMSX snapshot cannot
persist a host pointer, and a writable guest call site can change. That
does **not** prove the current lookup and receiver checks are necessary
on each immutable ROM return.

- **Field loop:** in the first capture (315,294 vs 222,479), 4,098
  GETUPs cost 27 vs 13 each (+57,372); 3,072 field reads 36 vs 29
  (+21,504); 1,026 writes 43 vs 35 (+8,208); additions +2,048 and
  loop control +3,577. Remaining difference 106 including entry/exit.
  In [scalar.dasc](../machine/cpp/machine/cpu/interpreter/arm32/scalar.dasc)
  the upvalue path checks the closure tag and capture count and resolves
  guest addresses before reading the cell. Do not misattribute this to
  hash lookup. LuaJIT's field loop varied from 222,479 to 234,775.
- **Tail recursion:** `step(n,v)` returns v at zero, otherwise
  `return step(n-1,v+1)`, starting at (4096,0). Both execute CALLT
  4,097 times. Transfer including entry costs 90 vs 49. The BMSX
  condition plus taken jump costs 36 vs 18. No stack growth is not the
  same as an equally cheap transfer.
- **Fast function:** bind `local first = string.byte` inside the fixture
  before summing `first("A")` 4,096 times (266240; BMSX `--bios-libs`).
  [LuaJIT](../third_party/luajit/src/vm_arm.dasc#L1745) has a specific
  one-argument body. [BMSX](../machine/cpp/machine/cpu/interpreter/arm32/fast_functions.dasc#L422)
  enters assembly but runs the generic slice and copy loop even here:
  **58 vs 13** in the function body, **29 vs 15** in call dispatch,
  **16 vs 16** for result adjustment. This is a concrete gap in the
  port, not a Lua 5.5 or console requirement.

These are observed differences, not a justification for the excess.
The unexplained overhead remains open. No runtime changes in this report.
