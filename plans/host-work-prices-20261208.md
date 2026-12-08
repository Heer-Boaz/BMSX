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
