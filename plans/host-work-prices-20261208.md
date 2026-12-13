# Guest prices from host work (trial, 2026-12-08)

Status: experiment on `experiment/host-work-prices-20261208`, based on
`5e0b74a97`. Only the four price tables changed (C++ and TS). No test was
adapted or run; tests that assert cycle counts are expected to fail. Not a
delivery.

## Decision being tried (user, 2026-12-08)

- The clock stays 34 MHz (680.6k cycles per 50 Hz frame).
- A price follows the host work of the operation, relative to `MOV` = 2
  cycles. No factor inherited from the earlier table.
- No metering of variable work. An operation whose work varies gets one
  honest, larger fixed price.

## Measurement

Executed ARM instructions, counted with the QEMU count plugin on the
interpreter-only Thumb-2 runner (`build-arm-interp`, as in
`tests/benchmarks/luajit_compare`). Each fixture is a 1000-iteration loop
whose body repeats one operation; the empty loop is subtracted. Fixture
sources: scratchpad `price/src` (not in the repository).

`MOV` executes 17 instructions, so one cycle stands for 8.5 instructions.

| operation | instructions | old | trial |
|---|---:|---:|---:|
| MOV, KSMI, LOADK | 17-18 | 2 | 2 |
| KBOOL | 23 | 2 | 3 |
| ADD/SUB/MUL (VV 30, VK 34), bit ops, UNM, NOT | 30-34 | 2 | 4 |
| DIV, MOD, FLOORDIV | 50 | 32-34 | 6 |
| EQ/LT/LE | ~38 | 2 | 4 |
| JMP | 20-28 | 2 | 3 |
| FORLOOP | 39 | 2 | 5 |
| GETGL / SETGL | ~30 / ~46 | 3 / 4 | 4 / 5 |
| GETUP / SETUP | ~45 / ~76 | 3 / 4 | 5 / 9 |
| GETFIELD | 71 | 16 | 8 |
| SELF | 76 | 17 | 9 |
| GETI / GETT | ~70 / ~88 | 8 / 16 | 8 / 10 |
| SETFIELD, existing key | 104 | 16 | 32 |
| SETFIELD, new key, presized / growing | 490-545 / 871 | 16 | 32 |
| SETI / SETT, existing slot | ~100-117 | 8 / 16 | 24 / 32 |
| SETT, appending to a growing array | ~500 | 16 | 32 |
| LEN | 194 | 3 | 23 |
| CALL + RET (Lua to Lua) | 289 | 32 + 16 | 16 + 18 |
| NEWT (empty, collector included) | 991 | 24 | 160 |
| CLOSURE (no capture / one capture) | 939 / 1127 | 8 | 120 |
| CONCAT (two short strings) | 1011 | 2 | 120 |
| ITERN | ~260 | 8 | 30 |

Builtins, instructions for the whole call including `CALL`; the trial price
is what remains after the 16-cycle `CALL`:

| builtin | instructions | old | trial |
|---|---:|---:|---:|
| string.byte | 470 | 2 | 39 |
| getmetatable | 574 | 2 | 52 |
| rawget / rawset / next | ~700 | 1 | 66-67 |
| select | 770 | 1 | 75 |
| string.char | ~1000 | 2 | 100 |
| string.sub | 1083 | 2 | 111 |
| type | 1140 | 1 | 118 |
| table.concat of 8 numbers (TableJoin) | ~2500 | 2 | 255 |

Not measured, priced by judgment: POW 24, VARARG 12, SETLIST 32, CONCATN 160,
FORPREP 10, the coroutine, frame and remaining builtins (48-160), TableCopy
255. Left unchanged because unmeasured: memory loads and stores, MFC0, MTC0,
RFE, HALT, TBC, ISNEXT, LOADKR.

Judgment in the fixed prices: a store that adds a key costs 5 to 8 times a
store that overwrites. 32 cycles overprices an overwrite 2.7 times and
underprices a new key 2 to 3 times. An eight-field object costs 945 cycles
of host work and 416 trial cycles (152 before).

## Result on the SNES Mini (production core, input timelines)

`fs` = `fbdb6236e`, `hp` = trial prices. `core_without_present`.

| game (frames) | core | avg ms | max ms | frames over the period |
|---|---|---:|---:|---:|
| Nemesis S (1200) | fs | 5.99 | 46.5 | 8 |
| | hp | 5.68 | 29.3 | 9 |
| 2025 (600) | fs | 5.98 | 37.1 | 6 |
| | hp | 5.95 | 28.7 | 8 |
| Pietious (2400) | fs | 6.52 | 46.7 | 23 |
| | hp | 6.38 | 40.3 | 18 |

- Startup burst frames: Pietious 22-47 ms over 23 frames became 16-41 ms
  over about 32 frames; Nemesis S 27-47 ms over 7 frames became 19-30 ms
  over 10; 2025 16-37 ms over 8 became 19-29 ms over 9.
- Guest time of the first markers moved later by the longer burst only:
  Pietious first room load 1.370 s to 1.525 s, Nemesis S init end 1.096 s
  to 1.152 s. The later stage build in Nemesis S keeps the same offset
  (11.303 s to 11.336 s), so ordinary play is not slowed.
- Average frame time outside bursts is unchanged.

## Reading

The direction works, but these prices are still too low for a burst: a full
frame of priced work would be about 5.8M runner instructions, roughly 7 ms on
the Mini, and burst frames still take 20-30 ms. What a burst frame does beyond
the priced interpreter work: stores that add keys (underpriced above),
interpreter/native transitions, recording and compiling, first execution of
code, and the collector beyond what the NEWT fixture amortizes.

Open:

- The mix of overwriting and key-adding stores in the three games, to set
  the fixed store price; or move the expected growth into NEWT.
- Measured prices for the operations priced by judgment.
- Production-core instruction counts (ARM mode, native blocks) instead of
  the runner's.
- AGENTS.md still states that host measurements must not change guest
  tariffs; that wording is the user's to change.
- Tests and fixtures that assert cycle counts.

## Second trial: stores at 64 cycles (user decision, 2026-12-08)

SETFIELD, SETT and SETI cost 64 cycles each. Growth is not moved into NEWT:
that price would depend on how a cart happens to fill its tables.

| game (frames) | core | avg ms | max ms | frames over the period |
|---|---|---:|---:|---:|
| Nemesis S (1200) | fs | 5.99 | 46.5 | 8 |
| | stores 32 | 5.68 | 29.3 | 9 |
| | stores 64 | 5.75 | 30.3 | 6 |
| 2025 (600) | fs | 5.98 | 37.1 | 6 |
| | stores 32 | 5.95 | 28.7 | 8 |
| | stores 64 | 6.05 | 26.7 | 3 |
| Pietious (2400) | fs | 6.52 | 46.7 | 23 |
| | stores 32 | 6.38 | 40.3 | 18 |
| | stores 64 | 6.33 | 35.9 | 14 |

Startup burst with stores at 64: Pietious 15-36 ms over about 38 frames,
most frames 15-20 ms; Nemesis S 16-31 ms over 13 frames; 2025 17-27 ms over
10 frames. First room load in Pietious at 1.621 s guest time (1.370 s
before the trial).

## Tests after the price change (2026-12-08, user decision)

The tests that failed under the new table were removed, by the user's
decision: they assert a literal cycle amount, a remaining budget, or give a
fixed literal grant (`cpu.run(100)`, `cycleBudgetRemaining: 100`) and expect
a particular stop inside it.

- TypeScript: the failing `test()` cases in 23 files under `tests/machine`,
  6 under `tests/studio` and 1 under `tests/rompacker`;
  `tests/machine/compiled_history_sequence.test.ts` had nothing left.
- C++: the failing functions in `cpu_table_index_work`, `cpu_table_metamethod`,
  `cpu_nominal_costs`, `cpu_string_work`, `cpu_shared_stack`,
  `system_controller` and `frame_scheduler`; the whole of `cpu_bulk_costs`,
  `cpu_table_length_work`, `cpu_backend_diagnostics`, `cpu_compiled_compare`,
  `geometry_runtime_timing`, and the `division-budget` scenario.

Lost with them, because they sat behind a literal grant and were not about
prices: save-state identity of cartridge closures, the completion-call return
latch across save-state and collection, the cartridge IRQ vector while a BIOS
function runs, the debugger control plans, parked table writes before VBlank.
These need new tests that fund their work from the price tables.

Run after the removal: `test:machine`, `test:studio`, `test:rompacker`,
`test:lua`, `test:toolchain`, `test:hosts`, `test:coroutines`,
`test:table-iteration`, `test:cartridge-conformance`, `test:runtime-replay`,
`test:hot-resume`; ctest 107/107 (native blocks) and 99/99 (interpreter).
Remaining failures are the ones from before the change: `affine_visuals`
image catalog, three actor viewport tests, three `function_probe` TODOs.
AGENTS.md now states the calibrated fixed table.

## Production-core check: guest profile and saturated workloads (2026-12-08)

Question: do Pietious and Nemesis S lose their frames to glyph-by-glyph
string processing of their data, and to the calls that come with it?
Measured on `998b9e782` (the price table above).

Method. A temporary guest profiler in an interpreter-only x86 build counts
every issued word per guest PC and every builtin call per call site, and
takes a guest call-stack sample each 256 issued cycles; release ROMs built
with symbols name the functions. Guest work is the same on every backend, so
these counts hold for the Mini. Host time comes from the Mini itself: the
games' own frames, and two mini-carts whose phases run one workload back to
back for 24 frames, so a frame spends its whole 680,600-cycle grant on it.
Each was timed with the production core and with an interpreter-only core
(`BMSX_ENABLE_NATIVE_BLOCKS=OFF`). The patch, scripts, mini-carts and raw
results are outside the repository in `~/.cache/bmsx/guest-profile-20261208/`.

Guest work (old-price cycles are the table before this trial):

| window | guest words | Lua calls | builtin calls | old-price cycles | new-price cycles |
|---|---:|---:|---:|---:|---:|
| Pietious startup (to frame 200) | 2.21 M | 75,300 | 33,569 | 16.6 M (24 frames) | 28.3 M (42 frames) |
| Nemesis S startup (to frame 200) | 1.18 M | 35,200 | 8,479 | 8.1 M (12 frames) | 12.8 M (19 frames) |
| Pietious room change | 60,400 | 1,487 | 1,281 | 0.40 M | 0.54 M |
| Pietious play, per frame | 6,600 | 293 | 1 | 54,000 | 49,000 |

Share of the startup's new-price cycles by what is on the guest stack:

| | Pietious | Nemesis S |
|---|---:|---:|
| BIOS compiler (`compiler/*`), called by cartlib at admission | 35.1% | 18.8% |
| `cartlib/fsm/*` | 31.9% | 38.0% |
| `cartlib/timeline/*` | 15.1% | 18.4% |
| `cartlib/input/*` | 14.0% | 15.0% |
| `cartlib/bin` (decoding the cooked data) | 5.2% | 3.4% |
| BIOS string library or a string builtin | 9.3% | 1.6% |

(Rows overlap: the compiler runs under fsm, timeline and input.) Pietious
calls `compile_syntax` 82 times during startup, Nemesis S 16 times. The
string builtins of the Pietious startup: 14,787 `string.byte`, 4,752
`string.sub`, 1,566 `from_bytes`. In a room change `collision.rebuild` is
20.9% of the cycles; its glyph loop is about half of that.

Host time of one saturated frame on the Mini, less the idle frame (2.3 ms):

| workload | production core, ms | interpreter-only, ms | ratio | per item, production core |
|---|---:|---:|---:|---|
| `string.byte(row, x)` per glyph, store to `u8` | 1.1 | 9.3 | 0.12 | 0.17 µs per glyph |
| `row:sub(x, x) == '#'` per glyph | 0.4 | 7.2 | 0.06 | 0.10 µs per glyph |
| table read per glyph | 1.1 | 11.2 | 0.10 | 0.08 µs per glyph |
| arithmetic loop | 0.9 | 7.8 | 0.11 | |
| field reads in a loop | 0.3 | 7.3 | 0.04 | |
| field stores (existing keys) in a loop | 0.2 | 1.7 | 0.10 | |
| new table with seven new fields | 6.0 (frames to 14.2) | 8.9 | 0.67 | 5.9 µs per table |
| BIOS `find` (plain) and `match` | 7.4 | 8.5 | 0.87 | 126 µs per pair |
| BIOS `string.format('%s.%d')` | 11.2 | 10.1 | 1.11 | 69 µs per call |
| `event_matcher.compile` (cartlib, BIOS compiler) | 15.1 (frames to 26.0) | 9.6 | 1.57 | 2.0 ms per compile |
| empty Lua function call in a loop | 19.8 | 7.2 | 2.75 | 1.38 µs per call |
| Lua call with three arguments | 17.6 | 8.1 | 2.19 | 1.53 µs per call |
| method call (`o:get()`) | 16.4 | 9.1 | 1.81 | 1.47 µs per call |
| two calls with field access per iteration | 8.0 | 3.9 | 2.06 | 1.34 µs per call |

The games on the Mini, production core against interpreter-only:

| | production core | interpreter-only |
|---|---:|---:|
| Pietious startup, sum of the burst frames | 747 ms (38 frames) | 630 ms (40 frames) |
| Pietious startup, frames over 20 ms | 15 | 7 |
| Nemesis S startup, sum of the burst frames | 249 ms (13 frames) | 215 ms (13 frames) |
| Pietious play (frames 900-1300), average frame | 7.9 / 7.1 ms | 6.4 / 6.4 ms |
| Nemesis S play (frames 200-1150), average frame | 5.9 / 6.2 ms | 5.7 / 5.4 ms |

A Pietious room change adds about 10 ms of host time over two frames
(10.5 and 13.8 ms against 7.3 ms); neither frame exceeds the period.

Findings.

- Glyph-by-glyph string processing is not what costs host time. It is the
  cheapest guest work measured: a frame that does nothing else costs the Mini
  about 1 ms. The Pietious startup frames that are 43-72% string work
  (castle load) are its fastest (12-16 ms); they make the most builtin calls
  (2,400-3,600 a frame) and the fewest table allocations.
- A Lua-to-Lua call from native code costs about 1.4 µs on the Mini, 2 to
  2.75 times the interpreter's call. (Cause found later: the native call guard
  refused every call while any capture was open; see
  `plans/native-call-guard-and-jit-policy-20261208.md`.) Callgrind on x86 shows about 1,000 host
  instructions per empty call and return: `tryCallNativeFrame` and
  `tryReturnNativeFrame` 309, `runLoop` 222, generated code 140,
  `NativeSnapshotMap::restore` 108, the rest in frame publication and entry
  lookup. Call-heavy guest code is therefore slower with native blocks than
  without them, and both games are call-heavy: the interpreter-only core is
  faster at startup and during play.
- The startup is dominated by admission work in cartlib: definitions are
  compiled in the guest by the BIOS compiler and built into tables. The
  compile workload is the only one whose saturated frame exceeds the period.
- The price table follows interpreter work, so work the native compiler
  handles well is priced 10 to 20 times above its host cost on the production
  core, and call-heavy work is priced below it.

## Opcode mix and store outcomes in the games (2026-12-09)

Temporary counters (not committed) at the handler labels and in
`TableRecord::newKey` / `resize`, on the SNES Mini interpreter core of
`feature/string-library-bios-20261209` (find, match and format in BIOS Lua),
master's cart ROMs. Builtin prices are not in these figures. `newKey` and
`resize` also count calls that do not come from a store opcode, so the
key-adding share is an upper bound.

| Window | opcodes/frame | opcode cycles/frame | stores, share of cycles | stores adding a key | stores resizing |
|---|---:|---:|---:|---:|---:|
| Pietious frames 0-96 | 21,401 | 249,695 | 32.7% | 39.8% | 13.7% |
| Pietious frames 96-1300 | 4,296 | 32,867 | 22.3% | 1.9% | 0.65% |
| Nemesis S frames 0-80 | 9,433 | 107,667 | 32.9% | 42.9% | 13.5% |
| Nemesis S frames 80-1150 | 4,475 | 36,990 | 29.2% | 4.9% | 1.3% |

With the three stores at 16 instead of 64 the opcode cycles would be 76%
(Pietious startup), 83% (play), 75% (Nemesis S startup) and 78% (play) of
the present totals.

Against a PlayStation, costing each opcode as the MIPS code a C compiler
would emit for the same statement (DuckStation: instruction 1, RAM load +6,
multiply 6-13, divide 36; the mapping is an estimate), the measured mix costs
1.6-1.8 times the PlayStation in play and 2.5-2.7 times at startup; with
stores at 16 that is 1.3-1.4 and 1.9-2.0.

## PSX-parity pass on simple operations (user decision, 2026-12-09)

Decision: "we should be much closer to the real PSX"; lower simple operations
selectively. Reference is DuckStation's model: one cycle per instruction, six
more for a RAM load, nothing extra for a store.

| Operations | Old | New |
|---|---|---|
| MOV, LOADK, LOADNIL, KSMI, LOADKR, TBC, ISNEXT, MFC0, MTC0, RFE, HALT | 2 | 1 |
| KBOOL, JMP, LOAD_MEM_D, STORE_MEM_D, STORE_MEM_WORDS | 3 | 2 |
| ADD, SUB, MUL, bitwise, shifts, UNM, NOT, BNOT, EQ, LT, LE, JMPIF, JMPIFNOT, GETGL | 4 | 2 |
| GETUP, SETGL, FORLOOP | 5 | 3 |
| SETUP, SELF | 9 | 8 |
| GETT | 10 | 8 |
| FORPREP | 10 | 4 |
| LEN | 23 | 8 |
| CALL | 16 | 12 |
| RET | 18 | 12 |

Unchanged: NEWT 160, TDUP 187, CLOSURE 120, CONCAT 120, CONCATN 160,
DIV/MOD/FLOORDIV 6, POW 24, GETI/GETFIELD 8, ITERN 30, SETLIST 32, VARARG 12.

Stores (user decision, 2026-12-09): SETT, SETI and SETFIELD cost a flat 16,
down from 64. There is no surcharge for a store that adds a key: charging one
needs the writer to report the insertion to the interpreter's slow store, the
JIT's inline NEWREF and the JIT's slow exits (which existing keys also reach),
and that is the outcome accounting the "no table field miss tariff" decision
removed. Host work for comparison (2026-12-08, not re-measured): overwrite
about 12 cycles, added key about 60, growing store about 100. Stores that add
a key are 2-5% of the stores in play and about 40% at startup.

Estimated BMSX/PSX cycle ratio for the measured opcode mix (Pietious / Nemesis S;
derived from the mix, not re-measured): gameplay 1.56 / 1.80 before, about
0.96 / 1.06 now; startup 2.48 / 2.65 before, about 1.50 / 1.62 now.

Tests: assertions that held a literal price or a literal remaining budget now
derive both from `BASE_CYCLES`, or were dropped where the remaining budget was
the only thing they checked.
