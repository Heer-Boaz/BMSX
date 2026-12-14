# ARM32 scalar dispatch experiment, 14 December 2026

The [register-pressure study](arm-call-register-pressure-20261214.md)
compared the portable interpreter with LuaJIT. This experiment compares
**the same BMSX bytecode** with and without a register-resident ARM loop,
both with the inline field probes from `dc8f8d58c`.

The prototype adapts the vendored LuaJIT ARM interpreter. The ordinary
dispatch row starts runs at CALL and FORLOOP. Inside a run, MOV, integer
ADDVK/ADDVV, integer FORLOOP, fully supplied prepared fixed calls and
ordinary single-result returns go directly to the next dispatch. Register
base, instruction pointer, prepared code, grant and dispatch row stay in
r9, r6, r5, r4 and r7 respectively. No host call at a guest CALL/RET.

An unhandled word goes to its C++ handler already fetched but uncharged;
an exhausted grant publishes the successor and exact issuing PC. Hooked
execution stays in C++. The ARM path never calls the runtime with hidden
state. The existing grant sweep now covers both prepared fixed calls and
relocated varargs, including stops at CALL and RET.

## ARM counts, not time

Use the [comparison build](../tests/benchmarks/luajit_compare/README.md)
with `-DBMSX_ARM32_DISPATCH=ON` for the experiment. Same fixtures, funding,
checksums and guest cycle counts as the register-pressure study. GCC 10
Mini flags for dispatch, GCC 15 control. The 1,424 bytes of Arm32Run,
including the relative dispatch table, match the experimental Mini core.

| Steady state, ARM instructions | C++ GCC 10 | ARM GCC 10 | C++ GCC 15 | ARM GCC 15 |
|---|---:|---:|---:|---:|
| Integer scalar loop | 192 | 109 | 202 | 109 |
| Increment without call | 79 | 48 | 83 | 48 |
| Increment through fixed call | 341 | 227 | 347 | 227 |
| Difference attributable to fixed call, RET and MOVs | 262 | 179 | 264 | 179 |
| Increment through variadic call | 390 | 495 | 399 | 480 |
| Field loop | 998 | 1,139 | 1,052 | 1,110 |

Fixed difference: 66 CALL + 77 RET + three MOVs at 12. LuaJIT takes
80 for this difference. The long uninterrupted path benefits; mixed
execution pays for handoffs. The whole O3 actor fixture on GCC 10 goes
from 7,298,007 to 8,080,468 instructions.

## Why the game differs

In the same QEMU 2026 match window [1200,1210), total instructions rose
from 80,484,000 to 82,723,540. End cycle 700,951,578, all 4 MiB RAM and
2 MiB VRAM matched. The ARM loop issued **16,548 instructions in 14,735
entries**: 746 runs of length zero, 11,440 of length one, 2,539 of length
two and ten of length three. It handled 8,747 calls but only ten returns.
Of 14,723 unissued words handed to C++, the leading reasons were GETFIELD
(5,236), MULVK (2,165), LOADK (1,883) and GETUP (1,493). Twelve other
exits were grant boundaries.

To separate opcode coverage from implementation cost, reconstruct handler
order from the QEMU edge log and both dispatch rows. Count an ARM handler
at its debit, not at a rejected attempt. The resulting 556,237 entries
match the C++ histogram by handler (the two fused labels sharing an
address count together). Group consecutive labels **as if** every path
of each named opcode were implemented, with entry possible anywhere:

| Cumulative opcode groups | Share | Mean contiguous length |
|---|---:|---:|
| The six prototype opcodes | 25.4% | 1.68 |
| + LOADK, KSMI, KBOOL, GETUP, GETFIELD, SELF, SETFIELD/K | 44.0% | 2.27 |
| + ADD, SUB, MUL, IDIV, BAND, BOR, BXOR, SHL, SHR in all operand forms | 71.3% | 4.04 |
| + JMP, JMPIF/NOT and comparisons | 89.4% | 9.31 |

These are groupings of a trace, **not** predictions of speed or actual
run lengths. They ignore operand types, grant boundaries and slow paths.
Adding a single field handler would not solve the transition problem.

## Physical check

Same 94-event paced 2026 replay as the register-pressure study, GCC 10
Release, GLES2 with audio. A = portable `8ecdc379d53f` (the B of the
preceding comparison); B = ARM prototype `063fa5ce83e5`. Order ABBA,
120 warmup + 3,180 measured host frames per run. Each run uploaded
9,991,300 bytes in 28,177 commands. The physical replay is not the
10-tick QEMU input sequence.

| retro_run (ms) | Means by run | Mean | p99 | p99.9 | Max | Over 16.9653 ms | Missed deadlines |
|---|---|---:|---:|---:|---:|---:|---:|
| A, C++ | 11.428 / 11.423 | 11.4255 | 17.167 | 19.107 | 21.004 | 78 | 116 |
| B, ARM | 11.785 / 11.805 | 11.795 | 17.275 | 20.170 | 22.116 | 81 | 119 |

No dropped presentations or ALSA underruns during timing.
The shutdown counters read one each, outside the measured interval. All pre/post HDMI/I2C checks passed.
The 24 CPU tests passed both in the native portable build and under
Cortex-A7 QEMU with assembly enabled, including the expanded grant sweep.

**Decision:** leave the prototype opt-in. The fixed-call gain is real in
instruction counts but the game did not get faster. If pursuing this
further, change the handoff boundary and cover consecutive instruction
families together. Do not select individual handlers based on isolated
loop wins.
