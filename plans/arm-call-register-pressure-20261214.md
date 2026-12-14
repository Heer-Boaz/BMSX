# ARM32 interpreter after P0–P2 (14 December 2026)

Question: does the remaining gap justify writing CALL and RET in assembly?
Not as isolated handlers. Register pressure is real, but much of the cost
is present outside calls. A local asm block would also inherit GCC's
choice of values to keep live across the dispatch boundary.

## What executes

Source: `63b0fc1c2`. [Comparison harness](../tests/benchmarks/luajit_compare/README.md),
ARM Linux user QEMU, Cortex-A7, eight warmups, one counted invocation,
interpreter against vendored LuaJIT `-joff` (no traces). Mini SDK GCC 10.2.1
for dispatch, and a GCC 15 control. Both use the project's ARM32 dispatch
options: `-O3 -marm --param=max-goto-duplication-insns=24 -fno-lto`.
The comparison executable links the dispatch object into the ARM harness;
it is not the Mini shared object. For the shipping GCC 10 configuration
I checked the executed words by offset from `CPU::runLoop<false>` against
the release core: all 341 fixed, 79 inline, 390 variadic and 192 scalar
loop instructions match. The unmodified field loop calls out to helpers;
the Mini links a Thumb version of the string probe, not the harness's ARM one.

Counts below are **dynamic ARM instructions, not cycles**. Reconstruct the
repeating middle of each trace from the marker-bounded PC histogram and
branch edges, checking that the reconstructed execution consumes every
edge and every PC count. Include the dispatch tail with its handler.

The paired O3 fixture loads `step` from a table before a 4,096-iteration
numeric for. Compare `n = step(n)`, with `function(v) return v+1 end`,
to `n = n + 1`. The variadic declaration is `function(v, ...)` with the
same one argument and no extras. All return 4096.

| Per iteration | Fixed loop | Inline loop | Fixed difference | Variadic difference |
|---|---:|---:|---:|---:|
| Before P0, GCC 10 | 402 | 77 | 325 | 374 |
| P0, GCC 10 | 357 | 79 | 278 | 310 |
| P0–P2, GCC 10 | 341 | 79 | 262 | 311 |
| P0–P2, GCC 15 | 342 | 80 | 262 | 317 |
| LuaJIT interpreter | 116 | 36 | 80 | 111 |

### Register pressure

Recompile dispatch with `-S -dp -fverbose-asm`, assemble with line info,
and compare the entire unrelocated scalar loop section with the traced
object before using GCC's spill annotations (`%sfp`). Both versions matched.
The fixed difference includes **three MOVs**, not just the two handlers.

| Fixed path | Instructions | Temporary spill stores + reloads | Dispatch pointer reloads | ScalarWindow loads + stores |
|---|---:|---:|---:|---:|
| GCC 10 CALL | 109 | 24 | 1 | 8 |
| GCC 10 RET | 108 | 18 | 1 | 8 |
| GCC 10 MOV × 3 | 45 | 0 | 3 | 3 |
| GCC 15 CALL | 112 | 20 | 1 | 8 |
| GCC 15 RET | 102 | 14 | 1 | 8 |
| GCC 15 MOV × 3 | 48 | 0 | 3 | 3 |

* GCC 10 keeps the post-incrementing IP in r4, budget in r5, CPU in r6,
  thread in r8 and fetched word in r9. The 60 SP-relative instructions
  inside CALL and RET are **not 60 avoidable spills**. The dispatch row
  lives at sp+36; code, slot base, size and run markers are memory fields
  of the addressable window at sp+168. No runtime call occurs in this pair.
* For example, relative to the scalar loop symbol, CALL stores capacity
  at +0x36d8, reloads it at +0x36e0 and +0x3784, then stores it to the
  window at +0x378c. RET spills the caller base at +0x3448, reloads at
  +0x3564 and writes it to the window at +0x356c. Both transfer through
  +0x3574 and the dispatch tail at +0x05f4.
* LuaJIT's [ARM interpreter](../third_party/luajit/src/vm_arm.dasc)
  dedicates r9/r6/r5/r7 to BASE/PC/KBASE/DISPATCH. Its pair is 29 for
  CALL plus function entry, 24 for RET1, 27 for the MOVs. The stack write
  in RET1 is SAVE_MULTRES. It can follow host pointers directly. BMSX
  resolves guest records in the execution image, reconstructs the caller,
  checks window and capture constraints, and accounts for precise exits.
  Even subtracting all 66 SP-relative instructions from 262, with no
  replacement work, leaves 196. This is arithmetic, not a timing prediction.

Another cut through those same instructions, **including** the spills:

| Executed region on GCC 10 (first offset) | CALL | RET |
|---|---:|---:|
| Decode, get callee / recover caller (+35d0 / +3400) | 24 | 23 |
| Resolve ROM callee / caller closure to prepared code (+3648 / +345c) | 16 | 22 |
| Admit arguments / decode caller CALL and place one result (+3688 / +34b4) | 27 | 37 |
| Install link and rebase / rebase (+36f4 / +3564) | 20 | 4 |
| Change code and PC, record run boundary, grant and dispatch (+3574) | 22 | 22 |

These are hex offsets from the function entry, following taken branches.
The common tail alone executes twice per pair. Its two jobs are different:
recovering the precise issuing PC at an exit is a machine requirement;
reloading a dispatch row at every word is not.

Two targeted GCC controls on the same source, not a flag search:
`-fira-region=one` gave 263/309 fixed/variadic on GCC 10 and 297/352 on
GCC 15. `-flive-range-shrinkage -fira-loop-pressure` gave 261/310 and
262/317. Neither warrants a project flag change.

## Ordinary code and the table probe

| Steady-state loop | GCC 10 | GCC 15 | LuaJIT interpreter |
|---|---:|---:|---:|
| scalar_loop (5 dispatches) | 192 | 196 | 84 |
| field_loop (21 dispatches) | 1,088 | 1,080 | 440 |

Neither loop executes a guest CALL in its body. Both return 1,059,840.
GCC 10 spends 39/37 instructions on ADDVK/ADDVV and 40 on FORLOOP,
against 16/16 and 20. The field loop has eight upvalue loads (36 vs 13
each), six field reads (70 vs five at 29 and one at 37), two writes
(96 vs 35 each), four register adds and one loop branch. This is not
excess bytecode in this pair.

The original noinline decision in `4798c983c9` cited ARM counts, not a
wall-clock comparison. Re-test with P0–P2 together, same ROMs, checksums
and guest cycle debits. Native inlining only; no BLua compiler changes.

| GCC 10 variant | Native calls per field iteration | Field iteration | O3 actor update, whole invocation | O0 actor update, whole invocation |
|---|---:|---:|---:|---:|
| Current or remove noinline | 8 | 1,088 | 8,066,355 | 10,935,949 |
| Force stringNode and tryOverwriteString | 10 | 1,132 | 8,427,572 | 11,297,166 |
| Also inline getStringKey, findNode, hashCanonicalTableKey and overwriteNode | 0 | 998 | 7,298,007 | 10,167,601 |

In the middle variant GCC calls the *parent* getStringKey instead, and
calls the hash and overwrite helpers on stores. Inspect final call sites,
not the presence of a specific symbol. The full experiment costs 60 per
read and 81 per write, with the same scalar and fixed-call counts. All
998 words match the experimental Mini core. GCC 15 also removes all eight
calls but field_loop only drops from 1,080 to 1,052, while scalar_loop
goes from 196 to 202 and the fixed difference rises to 264. A global
always-inline policy does not follow from these results.

## Match control, not an actor/FSM stress test

Use the same previously built 2026 ROM as the physical P0–P2 comparison
(SHA-256 `a98fd4251b13b574b3b7e237275e7ba8205b67ad1e37ac5eb96e644b6c9d7225`,
BIOS `a6dd86fb783aa163bb227b15caa75bc14467be76e3ea6905ee7fcd44726a3c36`).
This is not a prediction for the ongoing cart refactor.

For QEMU, use native_trace/replay.cpp with Digit5 at ticks [90,96),
Digit1 at [150,156), then X for two ticks every eight starting at 210.
Count complete ticks [1200,1210) including software graphics and audio,
not startup or the final state comparison. The pitch and players were
visible in VRAM. All three builds reached cycle 700,951,578 with identical
4 MiB RAM and 2 MiB VRAM byte for byte. The dispatch entry counts include
61,453 MOVs, 51,561 GETFIELDs, 16,869 GETUPs and 9,493 CALLs.

| Whole 10 ticks, GCC 10 dispatch | Current | Two inline hints | Full probe inline |
|---|---:|---:|---:|
| ARM instructions | 81,094,298 | 81,433,323 | 80,484,000 |
| Read events | 22,710,313 | 22,818,030 | 22,421,944 |
| Write events | 11,127,673 | 11,155,678 | 10,721,341 |

53,100 calls to stringNode became 53,100 calls to getStringKey with
the two hints. The full variant removes these and 9,244 calls to
tryOverwriteString. Total instructions drop 0.75%, but the mix changes:
694,701 fewer memory events. Neither is a clock measurement.

## Physical SNES Mini

Separate workload: existing 94-event host replay (SHA-256
`b01c6e5a238f34a1590fa5fc5f268dd3aa2c311ecd49b942d972279e381b929e`),
paced GLES2 with audio and rewind off. Release GCC 10.2.1, same host,
ROM and BIOS. A = current core `2f94f2fc1bc3`, B = full table probe
inline `8ecdc379d53f`. No experiment with the partial hints on hardware.
Ran ABBA, 3,300 host frames each less 120 warmup, with identical upload
totals (28,177 commands, 9,991,300 bytes per run). Quantiles are nearest
rank over pooled frame times from the >15 ms log, not averages of p99s.

The initial preflight stopped before staging: HDMI=0, I2C SDA stuck low,
ep952_task 433 ticks/5 s. After cold boot, all pre/post checks passed
with HDMI=1 and 7 ticks/5 s (limit 25).

| retro_run (ms) | Mean by run | Mean | p99 | p99.9 | Max | Over 16.9653 ms | Missed deadlines |
|---|---|---:|---:|---:|---:|---:|---:|
| A, 6,360 frames | 11.353 / 11.480 | 11.4165 | 17.292 | 19.232 | 21.208 | 78 | 113 |
| B, 6,360 frames | 11.470 / 11.438 | 11.454 | 17.180 | 19.991 | 20.420 | 82 | 120 |

A2 dropped one presentation; the other runs dropped none. No ALSA
underruns during timing. The process counter printed at shutdown was one
in each run, outside the timed interval.

**Timing result:** the 0.0375 ms
mean difference is smaller than the 0.127 ms difference between the two
controls. No demonstrated gain or reliable regression. Do not extrapolate
the actor microbenchmark to this cart or interpret an instruction count
as a frame time. Keep the build flags. Adopt the full inline probe (B)
to match LuaJIT's BC_TGETS/BC_TSETS, not as a measured Mini speedup.

If pursuing ARM assembly, first test a continuous dispatch loop with
register-resident base, PC and dispatch row, not calls into individual
assembly helpers. Compare the same guest code and exit semantics on
hardware before committing to a second implementation. This investigation
does not measure such a backend.
