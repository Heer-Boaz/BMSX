# Native exit census

Pass the cartridge build target as the positional argument. With its release
ROM in `dist/` and the BIOS in `dist/system/`, from the checkout:

```sh
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py capture nemesis_s
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py capture pietious --ticks 73 --press 60 --release 63 --mask 0x8000000 --until pietious.room.populate.end
```

The first command captures 120 logical ticks from boot, without controller input
or a game-specific marker. The second reproduces the measured Pietious first-room
workload. Both use the same diagnostic C++ core with the compiler worker off.
Reports go to `${XDG_CACHE_HOME:-$HOME/.cache}/bmsx/native-trace/captures/<cart>/report.md`.
Use `--output DIR` to keep distinct captures of a cart for comparison. Use
`--rom PATH` for another build of the named cart, and `--help` for all options.
A requested but missing marker or a mismatched program is an error.

`--peak-from` takes the **maximum individual host call** in one paced guest-tick
timing log, not the p99 bucket. It selects the absolute `tick_before` and
`tick_after` recorded on that call. A maximum that completed no tick is reported
as such, not replaced with the next slow gameplay tick. Use the same ROMs and
controller timeline as the physical run. For example:

```sh
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py capture pietious --peak-from /path/to/mini-release.log \
  --input-timeline tests/carts/pietious/pietious_demo.json
```

Alternatively select `--first-tick 1469 --ticks 1470`. These numbers are
absolute scheduler ticks; frame zero of `--input-timeline` starts after the
first completed tick in a cartridge domain, like the paced host. This accepts
frame-indexed keyboard button events (capture requests do not alter input).
Input snapshots are stored only at input changes. The report retains the timing
log hash, raw maximum in nanoseconds, host frame, canonical input hash, physical
and replay machine clocks. The synchronous census is not a wall-time measurement
and cannot reconstruct the publication schedule of a live compiler worker.

```sh
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py report DIR --site collect_event_list
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py compare BEFORE AFTER
npm run test:exec -- python3 tests/benchmarks/native_trace/report_test.py
```

* **Exclusive work**: which instruction, source line and function actually used the
  interpreter. **Attribution**: which earlier exit sent that work there, even if it
  ran in another function, crossed a grant or lasted past an output marker.
  These are partitions of the same guest debit. Spending cycles after an exit
  does not prove that removing that exit saves that many cycles.
* **Exit, intended target, actual first scalar instruction, remaining credit**, route
  (direct activation transfer, builtin, general gate), refusal reason, parent
  guard root, original decoded selector, active recorder, warm-dispatch flag,
  native source eligibility and actual scalar path. An unused public entry, a private
  trace body and a guard replay are not interchangeable. Publication is historical,
  not proof that a body was still resident at the instant of an exit.
* **Every charged instruction** contributes to `dispatch.tsv`. This distinguishes
  running during final remark, recording, ordinary bytecode, and a one-shot restart;
  it does not extrapolate the state at the first instruction to a whole scalar tail.
  `sides.tsv` distinguishes a cold snapshot from one with no remaining attempts,
  a full family, a busy recorder, or a requested recording. It joins recorder
  outcomes at the same parent/receiver; these are not counts of taken exits.
  `continuations.tsv` joins funded missing entrances to the decision at that
  traversal (e.g. cold public receiver, cold private snapshot, write watch,
  attempts spent or actually started recording) and all subsequently charged
  scalar work. This is measured, not inferred from later code publication.
* **Recorder**: start, stop, empty recording and abort, with root, actual triggering
  instruction, row count and reason. An inner compiled loop, excessive inner-loop
  unrolling and running out of code pages are different stops. Public admission
  misses such as a short backing stack are labelled by the failing machine branch.
* **A/B** refuses different ROM hashes, control input/window, complete output/marker
  stream including ticks, or total guest cycles. It ranks the signed change in
  *exclusive* work per function. It never uses an attributed tail as an A/B result.
* **Cost and bounds**: ordinary builds have no observer calls, generated probes or
  per-instruction I/O. Only the diagnostic binary hashes guest debits in RAM;
  it streams aggregates at marker/tick boundaries. Live RAM is proportional to
  the distinct charged instruction/exit pairs in that interval, not the length of
  the replay. Offline symbolization verifies full linked program bytes before
  using reconstructed symbols for a stripped ROM. The reporter cross-checks the
  tier total, actual charged PCs and episodes, including each exit-to-resume pair.
  This is not a host wall-time or Mini frame-rate benchmark.

For a worked whole-cartridge and ARM32 example, see
[continuation stitching and the cost of the remaining exits](../../../plans/native-continuation-stitching.md).

## Matched LuaJIT reference

Use the ARMhf LuaJIT and Cortex-A7 QEMU from the [comparison harness](../luajit_compare/README.md).
Build its ARM `bmsx_luajit_compare_runner` with `BMSX_NATIVE_EXIT_TRACE=ON` **and**
`BMSX_NATIVE_PERF_MAP=ON`, worker off. Then:

```sh
LUAJIT_SOURCE=/path/to/arm-luajit npm run test:exec -- python3 tests/benchmarks/native_trace/focus.py \
  --runner /path/to/arm/bmsx_luajit_compare_runner --qemu /path/to/qemu-arm --output /tmp/pietious-focus
```

The default is the real recursive `collect_event_list` body and the compiled shape of
Pietious' breakablewall definition. `--source case.lua` takes any compatible
unchanged comparison fixture. `focus.md` joins actual LuaJIT `texit` events to the
guard IR of that snapshot **from the same process**, alongside BMSX's weighted
report, after matching source, warmups and checksum. One snapshot can cover several
guards. This is a focused piece of shared Lua, **not** the whole BLua32 ROM in LuaJIT.

To count the *entire* invocation, supply `--count-runner` (ARMhf, native and
perf map ON, exit observer and worker OFF), `--baseline-count-runner` for an
earlier build with the same harness, and optionally `--interpreter-runner`
(ARMhf, native OFF). The latter includes a separate LuaJIT `-joff` control.
Point `LUAJIT_COMPARE_PLUGIN` at the matching QEMU instruction/traffic plugin.
`arm-cost.tsv` counts all instructions, memory transactions and bytes, including
calls and callees. `generated-code.tsv` separates installed and visited bytes;
`cost/*/arm-owners.tsv` attributes exclusive runtime, region and gate work.
These are not instruction latency estimates.

## Cost from reset, including cold compilation

Build `bmsx_trace_tick_cost` for Linux ARMhf with tests and native ON; exit
observer, perf map, gate profiling, CPU slice diagnostics and worker OFF.
Use the same Release flags and harness for both revisions. For example:

```sh
npm run test:exec -- python3 tests/benchmarks/native_trace/report.py arm-cost pietious --runner /path/to/candidate/bmsx_trace_tick_cost \
  --baseline-runner /path/to/baseline/bmsx_trace_tick_cost --qemu /path/to/qemu-arm \
  --plugin /path/to/count_plugin.so --ticks 73 --press 60 --release 63 --mask 0x8000000
```

`--ticks 0` isolates reset and BIOS preparation. A/B compares complete ticks
and marker streams, reports ending scheduler clocks separately, and does not
assume equal mid-tick guest debit. `arm-owner-delta.tsv` includes ELF symbols
and shared libraries. Cold dynamic addresses are **not** attributed to possibly
overwritten traces using their final map.

## Local ARM: which guard, which arm, and what ran next?

First use `report.py capture <cart>` to rank the actual cartridge's scalar
work. For a comparison with LuaJIT, give **the same Lua input** to both engines.
The positional argument is a [shared workload](../luajit_compare/README.md#fixture-contract),
not a BLua32 ROM (LuaJIT cannot execute the BIOS, MMIO or cartridge bytecode).
There are no per-cartridge run targets.

```sh
case=tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua
npm run test:exec -- python3 tests/benchmarks/native_trace/decisions.py "$case" --output /tmp/decisions
npm run test:exec -- python3 tests/benchmarks/native_trace/opcodes.py "$case" --output /tmp/opcodes
```

For interpreter coverage outside the game's instruction mix, pass
`tests/benchmarks/native_trace/fixtures/opcode_paths.lua` separately. Don't
average its synthetic mix into the game.

Both commands accept `--warmups N` (eight by default), print the report path
and preserve raw evidence and hashes. Without `--output` the location is
`~/.cache/bmsx/native-trace/{decisions,opcodes}/<source-stem>/` (honors XDG).
Configure the tools once via the environment, or see each command's `--help`
for explicit path arguments:

* **Decisions**: use the [ARMhf Release build and QEMU plugin](../luajit_compare/README.md#toolchain-and-build-configuration).
  Configure a separate native comparison runner with `BMSX_NATIVE_DECISION_MAP=ON`,
  perf map on, worker and exit observer off. Point `BMSX_DECISION_RUNNER` at
  the resulting executable; keep its sibling `native-decision-sources/` for
  interpreting guard expressions from that build. Set `BMSX_QEMU_ARM`,
  `ARM_RUNTIME_SYSROOT` and `LUAJIT_COMPARE_PLUGIN` as in the
  [plugin instructions](../luajit_compare/luajit/BUILD.md) and rebuild the plugin.
  Run `npm run test:exec -- tests/benchmarks/native_trace/luajit/build.sh /absolute/new-directory`
  and set `BMSX_DECISION_LUAJIT` to that directory. This builds the pinned
  Git tree with a compiler journal in a separate directory; no edits to the
  vendored reference. Both engines emit their ordinary native instructions.
* **Opcode timing**: `GEM5_ARM` selects a debug-enabled ARM SE `gem5.opt`
  executable or launcher (tested with 24.0.0.0). Both interpreter ELFs must
  be static Linux ARMhf, unstripped and built with the same toolchain/sysroot.
  For `BMSX_TIMING_RUNNER` use the comparison build above in another
  directory with native blocks, decision and perf maps **off**,
  `BMSX_COMPARE_ARM_TIMING_MODEL=ON` and
  `CMAKE_ASM_COMPILER=arm-linux-gnueabihf-gcc`. For `LUAJIT_TIMING_RUNNER`
  build the **unmodified** pinned LuaJIT for ARMhf using that toolchain, then:
  ```sh
  model=tests/benchmarks/native_trace/model
  npm run test:exec -- arm-linux-gnueabihf-gcc -O2 -mcpu=cortex-a7 -mfpu=neon-vfpv4 -mfloat-abi=hard \
    -I"$LUAJIT_SOURCE/src" "$model/luajit_interpreter.c" "$model/work.S" \
    "$LUAJIT_SOURCE/src/libluajit.a" -lm -ldl -static -no-pie -o "$LUAJIT_TIMING_RUNNER"
  ```
  Debian 11 ARMhf glibc 2.31 worked with gem5 24; not every newer libc's
  startup syscalls are implemented in that simulator. No hardware counters
  or external device are required.

**Read the decision report** in this order:

1. `report.md` counts guard holds/misses **separately** from the first observed
   scalar dispatch, direct native link, or native resumption via a gate/helper.
   It ranks real scalar causes and the most expensive named runtime calls
   (QEMU ARM instruction visits, *not cycles*).
2. `source-comparison.md` pairs predicates and compiler evidence at a source
   location. BMSX names the instruction being issued/replayed. In LuaJIT a
   snapshot names the *resume* PC, not proof the guarded operation originated
   there; folds have the recording PC when available. `decisions.tsv`
   distinguishes guard held, guard missed, installed-but-unvisited and
   no machine guard emitted. The latter is a compiler observation, not a
   made-up number of dynamic successes. It includes observed fold/CSE/DCE
   and recorded lowering proofs, **not** an explanation of every conceivable
   check a compiler never requested.
3. `continuations.tsv` follows failed guards, branch links and publication
   in order until the real continuation. Several reasons can describe one
   episode; don't add their individual counts as exits. `branches.tsv` gives
   the actual destinations of internal conditional arms and transfers.
   `native-calls.tsv` charges named calls for work outside generated code
   including their callees, until generated code runs again. Unknown targets
   remain machine addresses; they are not guessed to be interpreter exits.

This is a stable-code, single-thread, warmed invocation. The offline join
rejects compilation/eviction and a mismatch between final machine bytes,
ordered control flow and per-PC counts. QEMU stores one eight-byte record
per discontinuity, not text per instruction. Uninstrumented builds have no
decision-map storage or execution probes.

**Read the interpreter report**: `opcodes.tsv` has every architectural BMSX
opcode, its observed intervals and inclusive mean, with the weighted mean for
the relevant LuaJIT handler family. `handlers.tsv` also has internal/fused
selectors and LuaJIT function headers/fast functions. Distinct bytecode sets
do not imply a one-to-one pairing: for example, LuaJIT splits a call across
CALL, function entry and sometimes a fast-function handler. Unvisited means
unknown, not zero cycles. A BLua32 device operation need not have a LuaJIT
counterpart. The time from entry to the first retired dispatch-table load,
all completed dispatch-to-dispatch intervals and the final dispatch through
return add to the entire work item. gem5's commit trace is compressed on disk
and processed as a stream. These are **cycles of the specified timing model**,
not QEMU instruction counts, guest tariffs, hardware cycles or frame times.

[Measured Pietious examples and the reference mechanisms](../../../plans/local-arm-decisions.md).
