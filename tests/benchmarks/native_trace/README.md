# Native exit census

With the release ROMs in `dist/`, from the checkout:

```sh
npm run test:trace:pietious
```

This builds a **separate diagnostic C++ core**, without the compiler worker. It boots
the BIOS and Pietious, supplies the same controller input on ticks 60–62, stops
the measurement on the print of `pietious.room.populate.end`, and writes
`~/.cache/bmsx/native-trace/pietious-room/report.md` and TSVs (honors XDG_CACHE_HOME).
A missing marker or a mismatched program is an error. For other windows, ROMs,
build/output directories, or a separately built runner use `-- --help`.
Keep two measurements with `-- --output DIR`.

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
* **Recorder**: start, stop, empty recording and abort, with root, actual triggering
  instruction, row count and reason. For example, an open result count, padded parameters,
  an inner compiled loop and running out of code pages are different stop
  reasons. These are not counts of taken runtime exits.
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
