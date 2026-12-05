# Native exit census

Pass the cartridge build target as the positional argument. With its release
ROM in `dist/` and the BIOS in `dist/system/`, from the checkout:

```sh
npm run trace:jit-exits -- nemesis_s
npm run trace:jit-exits -- pietious --ticks 73 --press 60 --release 63 --mask 0x8000000 --until pietious.room.populate.end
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
npm run trace:jit-exits -- pietious --peak-from /path/to/mini-release.log \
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
npm run trace:jit-cost -- pietious --runner /path/to/candidate/bmsx_trace_tick_cost \
  --baseline-runner /path/to/baseline/bmsx_trace_tick_cost --qemu /path/to/qemu-arm \
  --plugin /path/to/count_plugin.so --ticks 73 --press 60 --release 63 --mask 0x8000000
```

`--ticks 0` isolates reset and BIOS preparation. A/B compares complete ticks
and marker streams, reports ending scheduler clocks separately, and does not
assume equal mid-tick guest debit. `arm-owner-delta.tsv` includes ELF symbols
and shared libraries. Cold dynamic addresses are **not** attributed to possibly
overwritten traces using their final map.
