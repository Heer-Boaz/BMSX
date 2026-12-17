# Measurement of the LuaJIT parity branch (2026-12-17)

Branch `feature/luajit-parity-20261217` at `e02bee503`; master reference `05daacc94`
(the branch base). Tools: `tests/benchmarks/luajit_compare` under a plugin-enabled
QEMU for instruction counts; the SNES Mini for frame times.

## ARM instructions per opcode (QEMU, compare runner)

Runner from `build-arm-tests` (A32 handlers, Thumb-2 C++, no LTO), one measured
invocation per fixture, O3 bytecode. Instructions per dispatch, shared tails listed
with the opcode that reaches them.

| Opcode | Instructions | Reads | Writes |
|---|---:|---:|---:|
| FUNCF | 1 | 1 | 0 |
| CALL (+ check_call 19, enter_callee 9) | 3 + 28 | | |
| IFUNCF | 18 | 7 | 0 |
| RET1 (+ ret_enter 14) | 26 + 14 | 6 | 2 |
| TSETB | 8 | 2 | 0 |
| TGETB / TDUP | 9 | 2 | 0 / 3 |
| TSETS (+ key 13-16, store 14, value 8) | 10 + ~38 | 3 | 0 |
| FNEW | 10 | 2 | 3 |
| KSHORT, KNUM, MOV, JMP, USETV (+ uset 17) | 11 | 3-5 | 0-1 |
| TNEW | 12 | 1 | 3 |
| UNM | 14 | 4 | 1 |
| TSETV | 15 | 3 | 0 |
| ISF | 16 | 5 | 0 |
| ADDVV, ADDVN, ADDNV, SUBVN, MULVN, TGETV (+ ~20) | 17 | 5 | 1 |
| UGET | 19 | 8 | 1 |
| ISLT, ISGE, ISGT | 20 | 6 | 0 |
| FORI | 23 | 7 | 0 |
| MODVN | 24 | 5 | 1 |
| FORL | 25 | 6 | 1 |
| UCLO | 26 | 9 | 0 |
| TGETS (+ place 9) | 28 + 9 | 8 | 0 |

A Lua call and its return together cost about 90 instructions
(CALL 3, check_call 19, enter_callee 9, IFUNCF 18, RET1 26, ret_enter 14).

Totals per fixture, against the 2026-12-15 measurement
(`plans/arm32-luajit-measurement-20261215.md`, BMSX `fb7f41c07`, LuaJIT `-joff`):

| Fixture | BMSX 12-15 | BMSX now | LuaJIT |
|---|---:|---:|---:|
| Empty | 1,231 | 1,090 | 1,133 |
| Scalar loop | 49,937 | 48,779 | 44,207 |
| Field loop | 315,294 | 286,497 | 226,575 |
| Actor inline | 4,124,264 | 4,294,444 | 3,484,395 |
| Actor calls (inlined at O3) | 4,124,264 | 4,294,444 | 4,370,899 |
| Record construction | 599,792 | 587,687 | 894,431 |
| Open capture | 152,866 | 108,459 | 76,960 |

Actor inline rose 4%; the cause was not investigated. Field reads dominate that
fixture: TGETS with its tail is about 50% of the instructions. Record construction
spends 44% outside the asm VM (allocator 10%, template copy 5%, memcpy 4%).

## SNES Mini: paced runs with input

Production cores (GCC 10.2, Release, LTO), each with its own BIOS and ROMs. One run
per game and core, `--paced-timeline`, audio on, PMU counter preloaded (user-mode
events on the main thread). Timelines: Pietious and Nemesis S the `nocap` recordings,
2025 the 329-press recording, 2026 the field recording (coin, start, field play).
`core_without_present`, milliseconds; p99.9 read from 1 ms buckets.

| Game | Core | avg | p99 | p99.9 | max | >15 ms | instr/frame | L1I refills/frame |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Pietious (2150) | master | 3.60 | 6 | 24 | 25.9 | 10 | 1.16 M | 9,454 |
| | branch | 4.25 | 7 | 25 | 41.2 | 12 | 1.15 M | 9,538 |
| | branch -marm | 3.95 | 6 | 33 | 44.7 | 11 | 1.16 M | 9,666 |
| Nemesis S (1000) | master | 3.18 | 6 | 18 | 18.8 | 5 | 0.77 M | 10,369 |
| | branch | 3.18 | 6 | 28 | 28.6 | 5 | 0.76 M | 10,255 |
| | branch -marm | 3.41 | 8 | 26 | 26.4 | 5 | 0.75 M | 11,027 |
| 2025 (2000) | master | 3.57 | 5 | 13 | 23.1 | 2 | 1.07 M | 9,676 |
| | branch | 3.57 | 5 | 22 | 23.8 | 4 | 1.08 M | 9,556 |
| | branch -marm | 3.64 | 5 | 22 | 27.4 | 4 | 1.07 M | 9,901 |
| 2026 field (2200) | master | 18.52 | 29 | 36 | 55.4 | 1846 | 3.42 M | 10,220 |
| | branch | 18.06 | 32 | 43 | 49.7 | 1692 | 3.43 M | 9,968 |
| | branch -marm | 21.36 | 38 | 53 | 54.9 | 1929 | 3.58 M | 11,975 |

Findings:

- Branch and master execute the same number of instructions per frame in all four
  games. The parity work did not change the cost of the games on the Mini.
- In Pietious, Nemesis S and 2025 every frame above 15 ms lies in the first 100
  frames (start-up). In those frames the main thread used 2-3 ms of CPU while the
  process used 10-17 ms: the main thread waits for other threads. After start-up no
  frame exceeds 15 ms on any core. p99.9 and max of these games therefore describe
  start-up, and one run cannot rank the cores on them.
- 2026 field play does not hold real time on the Mini, on master as well as on the
  branch: about 1,700-1,900 of 2,199 frames above 15 ms (frame period 16.97 ms),
  about 1,740 presentations dropped, 165-352 ALSA underruns. In the slowest frames
  the main thread used 2-10 ms of CPU against 11-18 ms for the process.
- `-marm` for the C++ runtime: text 9.7% larger (3.64 MB against 3.32 MB), no fewer
  instructions (2026 +4%), 1-20% more L1I refills, no frame-time gain; 2026 is
  slower with it (avg 21.4 ms against 18.1 ms, twice the underruns). Not adopted.

Earlier series the same day (unpaced, with and without working sound, title screens
for 2025 and 2026) were discarded: unpaced runs block on the audio buffer and keep
caches warm, and the pre-measurement check of `scripts/snesmini/measure.sh` had
refused the device for one of them.
