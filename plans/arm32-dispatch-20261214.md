# ARM32 as the main interpreter loop, 14 December 2026

The [six-op prototype](arm32-dispatch-prototype-20261214.md) was slower
on the Mini despite a cheaper fixed call. This comparison uses two builds
of `aec561a13`: portable dispatch vs `BMSX_ARM32_DISPATCH=ON`. Both have
one prepared word per instruction and no arithmetic fusions. A grant
ending after the first arithmetic word stops there, including before a
shift/XOR that used to be fused with it.

## What stays in the loop

The assembly in [runLoop](../machine/cpp/machine/cpu/interpreter/dispatch.cpp)
now owns ordinary dispatch, including the first word after a runtime
operation. The GCC 10 disassembly has no call to an assembly trampoline.
On the A7, 107 of 123 opcodes have assembly paths. A handler can still
hand off **before issue**, e.g. for a metamethod, a black-table barrier,
watched RAM, MMIO or a call that needs preparation. C++ then issues and
charges that same word. A grant stop instead publishes the successor of
the last issued word. Debug hooks use the C++ interpreter.

As in [LuaJIT BC_FNEW, BC_TNEW and BC_TDUP](../third_party/luajit/src/vm_arm.dasc),
allocation is a runtime operation with the frame published. Successful
allocation can resume dispatch directly; final GC marking still requires
the published boundary. No separate ARM allocator, collector or bus.

## Matched ARM instruction counts, not time

[Comparison harness](../tests/benchmarks/luajit_compare/README.md), Cortex-A7
QEMU, GCC 10 Mini flags for dispatch, eight warmups. BMSX checksums and
guest cycles agree. LuaJIT reference: the interpreter-only captures from
the [register-pressure study](arm-call-register-pressure-20261214.md).
Steady-state iterations reconstructed from the executed instruction edges:

| Loop | C++ | ARM | LuaJIT -joff |
|---|---:|---:|---:|
| Integer arithmetic | 191 | 109 | 84 |
| Field operations | 997 | 655 | 440 |
| Increment without call | 78 | 48 | 36 |
| Increment through fixed call | 342 | 241 | 116 |
| Fixed minus inline | 264 | 193 | 80 |
| Variadic minus inline | 310 | 220 | 111 |

Fixed difference: 74 CALL + 83 RET + three MOVs at 12. There are no
SP-relative accesses in the steady-state ARM loop (79 in the portable
fixed loop). **The gap is not just GCC spills.** LuaJIT loads a native
code pointer from the closure and saves the native return PC. BMSX
resolves guest function records twice (13 instructions each), encodes
and recovers the guest return index and tracks grant and predecessor
state at both transfers. Host pointers must not leak into guest slots.
The whole O3 actor fixture drops from 7,293,880 to 4,510,804 instructions.

For the same 2026 match ticks [1200,1210) as the prototype, all 4 MiB RAM,
2 MiB VRAM and cycle log bytes match (end cycle 700,951,578). The 15,800
bytes from ARM row setup through the last handler in the QEMU runner
also occur byte-for-byte in the measured Mini core.

| Executed ARM instructions, ten ticks | C++ | ARM |
|---|---:|---:|
| Entire measured window | 80,313,542 | 62,845,268 |
| Inside runLoop, excluding callees | 26,007,192 | 15,879,348 |
| Of those, SP-relative operands | 4,611,916 | 397,212 |
| publishScalarFrontier | 2,042,621 | 396,136 |

The assembly loop dispatched 556,786 words and handed 12,755 to C++
unissued. It completed 544,031 words in 12,866 entries, **42.28 per
entry**, up from 1.12 in the prototype. The other 111 exits were grant
stops. The release shared object's text grows by 19,016 bytes.

## Physical SNES Mini

Same previously built 2026 ROM, BIOS and 94-event paced timeline as the
[register-pressure study](arm-call-register-pressure-20261214.md#physical-snes-mini),
not a newer cart revision. GCC 10 Release, GLES2, audio on, rewind off.
ABBA order, 120 warmup + 3,180 measured host frames per run. Device
hashes verified each time; core SHA-256 prefixes A = `41b3cd6656e5`,
B = `785d84c52fb2`. Each run uploaded 9,991,300 bytes in 28,177 commands.
The physical replay and QEMU window are separate workloads. Matching
upload totals are not proof of byte-identical physical gameplay.

| retro_run (ms) | Means by run | Mean | p99 | p99.9 | Max | Over 16.9653 ms | Missed deadlines |
|---|---|---:|---:|---:|---:|---:|---:|
| A, C++ | 11.442 / 11.442 | 11.442 | 16.881 | 19.073 | 21.012 | 56 | 84 |
| B, ARM | 10.228 / 10.280 | 10.254 | 15.692 | 17.371 | 20.516 | 11 | 20 |

Nearest ranks from the pooled >15 ms observations with 6,360 frames
per build. No dropped presentations or ALSA underruns during timing;
one shutdown underrun per run outside timing. All eight pre/post HDMI
checks passed with ep952_task at 7 ticks per 5 seconds (limit 25).

**Decision:** enable assembly for the SNES Mini Release core. Mean time
fell 10.4% and over-budget frames fell 80%, but the worst frames still
miss the budget. Rebuilding the normal Mini core target from a previously
portable build produced a byte-identical copy of B. Debug and generic
CMake builds keep the portable default.
