# Matched Lua table/call workload

The `rebuild_modes.lua` workload: 1,825 objects, six calls and seven named
field writes per object, plus the list and its writes. The original pool,
helper functions and `frame()` are kept verbatim apart from BLua's lowercase
identifiers. `entry.lua` disables the linter for that code: adding `<const>`,
inlining the getters/setters or rewriting the nil-producing expression would
change the workload.

The variants `normal`, `ctor` and `reuse` use the same ROM. The pool is built
and kept in every variant; `reuse` still allocates a fresh list, and `ctor`
initializes the fields before writing them again. `nogc` is not supported:
there is no guest operation that stops the collector.

## Build and run

```sh
npm run build:cart -- lua_rebuild_bench -O3
```

Configure the native build with `BMSX_DIAGNOSTIC_CPU_TIMING=ON`,
`BMSX_DIAGNOSTIC_CPU_SLICES=OFF` and `BMSX_BUILD_TESTS=ON`, build the target
`bmsx_lua_rebuild_benchmark` and run it with the variant as last argument:

```sh
npm run test:exec -- <build>/bmsx_lua_rebuild_benchmark \
  dist/system/bmsx-bios.rom dist/lua_rebuild_bench.rom normal
```

The harness grants one work unit at a VBlank and waits until it has completed
and the CPU has halted; a unit may take several guest frames. It runs ten
warm-up units, one collection outside the measured intervals, then 200
measured units. Every unit must return 4,998,675.

## Reading the output

The diagnostic is Linux-only. It times the `CPU::run` slices with monotonic
and thread-CPU clocks and writes JSONL records when the run has finished:
CPU-thread time and guest cycles per completed unit, GC counts and time,
compilation work and guest ticks.

- The CPU time includes VBlank interrupt handling and the cart's completion
  protocol. It excludes device advancement, host rendering, audio, inspection
  and background compiler time.
- `beginMonotonicNs` and `endMonotonicNs` bound each whole unit for
  correlation with host samples; that interval also contains device
  advancement and harness control.
- Keep units with and without a collection apart.
- Use identical ROMs on x86 and ARM.
- `BMSX_NATIVE_PERF_MAP=ON` publishes the generated-code ranges for `perf`.

The benchmark boots the BIOS and advances all devices but renders nothing.
