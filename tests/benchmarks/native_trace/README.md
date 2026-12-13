# ARM interpreter measurements

Build `bmsx_trace_tick_cost` for Linux ARMhf with tests enabled.
Use the same Release flags and harness for both revisions. For example:

```sh
npm run test:exec -- python3 tests/benchmarks/native_trace/arm_cost.py pietious --runner /path/to/candidate/bmsx_trace_tick_cost \
  --baseline-runner /path/to/baseline/bmsx_trace_tick_cost --qemu /path/to/qemu-arm \
  --plugin /path/to/count_plugin.so --ticks 73 --press 60 --release 63 --mask 0x8000000
```

`--ticks 0` isolates reset and BIOS preparation. A/B compares complete ticks
and marker streams, reports ending scheduler clocks separately, and does not
assume equal mid-tick guest debit. `arm-owner-delta.tsv` includes ELF symbols
and shared libraries.

## Interpreter timing

For a comparison with LuaJIT, give **the same Lua input** to both engines.
The positional argument is a [shared workload](../luajit_compare/README.md#fixture-contract),
not a BLua32 ROM (LuaJIT cannot execute the BIOS, MMIO or cartridge bytecode).
There are no per-cartridge run targets.

```sh
case=tests/benchmarks/luajit_compare/fixtures/pietious_collect_events.lua
npm run test:exec -- python3 tests/benchmarks/native_trace/opcodes.py "$case" --output /tmp/opcodes
```

For interpreter coverage outside the game's instruction mix, pass
`tests/benchmarks/native_trace/fixtures/opcode_paths.lua` separately. Don't
average its synthetic mix into the game.

The command accepts `--warmups N` (eight by default), prints the report path
and preserves raw evidence and hashes. Without `--output` the location is
`~/.cache/bmsx/native-trace/opcodes/<source-stem>/` (honors XDG).
Configure the tools once via the environment, or see the command’s `--help`.
* **Opcode timing**: `GEM5_ARM` selects a debug-enabled ARM SE `gem5.opt`
  executable or launcher (tested with 24.0.0.0). Both interpreter ELFs must
  be static Linux ARMhf, unstripped and built with the same toolchain/sysroot.
  For `BMSX_TIMING_RUNNER` use the [comparison build](../luajit_compare/README.md) with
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
