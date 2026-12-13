# BMSX / LuaJIT ARM32 comparison

This is a focused comparison of real compiled Lua programs. The same fixture
file is compiled by the BMSX TypeScript frontend and loaded by LuaJIT. BMSX
executes the resulting ROM through its C++ interpreter. LuaJIT runs the source
through its ARM32 interpreter or tracing compiler.
No fixture is replaced by handwritten BLUA32 or host assembly.

The LuaJIT reference is the [vendored upstream tree](../../../third_party/luajit/);
its [pin](../../../third_party/luajit.upstream) matches the captured comparison.

## Fixture contract

Each source chunk returns a no-argument function. Setup outside that function
runs once. Each invocation resets the mutable inputs it uses and returns one
numeric checksum. Fixtures use small exact integers, without overflow, so
their results can be compared despite the runtimes' different number
representations. Source checksums and independently calculated expected
results are recorded in [fixtures.json](fixtures.json).

| Fixture | Work | Expected checksum | Final warm-up calls |
| --- | --- | ---: | ---: |
| `empty` | Empty invocation and marker calibration | 0 | 8 |
| `scalar_loop` | 512 updates of local numeric variables | 1059840 | 8 |
| `field_loop` | The same 512 updates through table fields | 1059840 | 8 |
| `actor_update_inline` | 32 actors, 128 steps, fields and branches | 1008355 | 8 |
| `actor_update_calls` | The same actor work split across local functions | 1008355 | 8 |
| `record_construction` | 128 escaping records with nested tables and shared group references | 94455 | 16 |

Exactly one invocation follows the warm-up calls inside the measurement
window. The source files are identical for the two engines; warm-up counts
also match between engines for each fixture. Neither harness changes hotness
thresholds or forces selected source instructions into native code.

[`open_capture.lua`](fixtures/open_capture.lua) is an optional diagnostic,
not part of the six-case reference bundle. Select `fixture=open_capture`
explicitly in the commands below. Each call creates a new closure and calls it
512 times with its captured variable still open. The expected checksum is
134919 (the sum of 7 through 518, plus the final value 519); use eight warm-ups.

## TypeScript interpreter on the same ROM

For host-side scalar timing, bundle the existing runner with the release Node
build options before running the same `fixture.rom` produced by
`bmsx_compile.ts`. Running the TypeScript directly with `tsx` is useful for
diagnostics, but its module export getters can dominate timing and even
reverse an A/B result. For example, with the full `field_loop` ROM:

```sh
runner=$(mktemp -d)/ts_interpreter.cjs
npm run test:exec -- ./node_modules/.bin/esbuild \
  tests/benchmarks/luajit_compare/bmsx_ts_interpreter.ts --bundle --platform=node \
  --conditions=bmsx-bundle,module --loader:.rgba=binary --target=node22 \
  --format=cjs --minify --keep-names --outfile="$runner"
npm run test:exec -- node "$runner" build/dispatch-field512/fixture.rom 1059840
npm run test:exec -- node "$runner" build/dispatch-field512/fixture.rom 1059840 pc-writes
```

The first Node invocation reports the median of nine batches of 32 calls
after 64 warm-ups. The second instruments only one call, in a separate
process, to count frame-PC writes. Both verify the checksum and report guest
cycles; neither timing nor the number of stores is a pass/fail criterion.

## Toolchain and build configuration

The captured comparison uses GCC/G++ 14.2.0, QEMU 10.0.13 with its official
plugin API v4, and Capstone 5.0.7. QEMU must support ARM32 user-mode plugins
and instruction disassembly. A QEMU build without Capstone can execute the
program but does not provide the mnemonic evidence used here.

The flags below build BMSX for Thumb-2. LuaJIT emits A32 ARM code. Both execute with QEMU’s
`cortex-a7` CPU selection and the same ARM hard-float runtime sysroot. Keep the
ISA difference visible when comparing code bytes and instruction counts.

Build only the comparison executable and its dependencies. Run commands from
the repository root with the ARM cross-compilers available in `PATH`:

```sh
npm run test:exec -- cmake \
  -S machine/cpp -B build-jit-compare-arm -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_SYSTEM_NAME=Linux \
  -DCMAKE_SYSTEM_PROCESSOR=arm \
  -DCMAKE_C_COMPILER=arm-linux-gnueabihf-gcc \
  -DCMAKE_CXX_COMPILER=arm-linux-gnueabihf-g++ \
  '-DCMAKE_C_FLAGS=-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard' \
  '-DCMAKE_CXX_FLAGS=-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard' \
  -DBMSX_BUILD_TESTS=ON \
  -DBMSX_DIAGNOSTIC_CPU_SLICES=OFF \
  -DBMSX_BUILD_LIBRETRO=OFF \
  -DBMSX_ENABLE_GLES2=OFF \
  -DBMSX_ENABLE_ZLIB=OFF

npm run test:exec -- cmake \
  --build build-jit-compare-arm \
  --target bmsx_luajit_compare_runner --parallel 2
```

See [the LuaJIT build notes](luajit/BUILD.md) for the corresponding ARM32
reference build, the 32-bit host generators, and the counting-plugin build.

## Compare the interpreters

Use the same ROM, warm-up count and measured call for every BMSX run.
For LuaJIT run the same `luajit/run_fixture.lua` command with `-joff` before
the script name. Check the checksum, a single marker envelope, and zero traces.
Do not install an execution hook. That measures debugger dispatch.

## Compile a source fixture

Install the checkout's Node dependencies (`npm ci`), set an absolute output
directory and choose a fixture:

```sh
export BMSX_COMPARE_OUTPUT="$(pwd)/build-jit-compare-arm/evidence"
fixture=field_loop

npm run test:exec -- node --import tsx \
  tests/benchmarks/luajit_compare/bmsx_compile.ts \
  "tests/benchmarks/luajit_compare/fixtures/$fixture.lua" \
  "$BMSX_COMPARE_OUTPUT/$fixture/bmsx" 3
```

[bmsx_compile.ts](bmsx_compile.ts) uses `parseLuaChunk`,
`compileLuaChunkToProgram` and the existing test-image linker. Optimization
level 3 is the captured configuration. The optional final argument also
accepts 0 for explicitly separate experiments.

The compiler writes `fixture.rom`, an unchanged `source.lua` copy,
`bytecode.json`, and `bytecode.txt`. The JSON contains source SHA-256, function
records, code addresses, encoded instruction bytes, operands and source
ranges. `pc` identifies the single four-byte BLua32 instruction.

Use `node --import tsx` instead of the `tsx` CLI in environments that prohibit
the CLI's local IPC listener. The frontend command still runs through the
same memory gate.

## Capture one measured BMSX invocation

Configure these paths for the installed tools:

```sh
export BMSX_QEMU_ARM=/absolute/path/to/qemu-arm-plugin
export ARM_RUNTIME_SYSROOT=/absolute/path/to/arm-linux-gnueabihf
export LUAJIT_COMPARE_TOOLS="$(pwd)/tests/benchmarks/luajit_compare/luajit"
export LUAJIT_COMPARE_PLUGIN="$LUAJIT_COMPARE_TOOLS/count_plugin.so"
```

Use eight warm-up calls for the first five fixtures and sixteen for
`record_construction`:

```sh
warmups=8
if [ "$fixture" = record_construction ]; then warmups=16; fi

npm run test:exec -- "$BMSX_QEMU_ARM" \
  -cpu cortex-a7 -L "$ARM_RUNTIME_SYSROOT" \
  -plugin "$LUAJIT_COMPARE_PLUGIN,out=$BMSX_COMPARE_OUTPUT/$fixture/bmsx/counts.tsv" \
  "$(pwd)/build-jit-compare-arm/bmsx_luajit_compare_runner" \
  "$BMSX_COMPARE_OUTPUT/$fixture/bmsx/fixture.rom" \
  "$BMSX_COMPARE_OUTPUT/$fixture/bmsx" \
  100000000 "$warmups"
```

The C++ CLI is:

```text
bmsx_luajit_compare_runner SYSTEM_ROM OUTPUT_DIRECTORY [CYCLE_GRANT] [WARMUPS]
```

Its defaults are a 100,000,000-cycle grant and eight warm-up invocations.
Every setup/warm-up/measured phase gets the independently chosen fixed grant.
Completion requires the normal return boundary, zero frame depth, no IRQ halt
and no guest fault. The runner compares all warm-up checksums with the measured
checksum. Compare the result with `fixtures.json` as a separate check.

The chunk's returned closure is held in an existing host-created global root
so completion-latch replacement cannot collect it. The fixture never reads
that root. The host calls the same closure through `beginCompletionCall` and
`CPU::run`; it does not reboot or reconstruct the source between calls.

## Capture the same LuaJIT invocation

After [building the local reference](luajit/BUILD.md), use the same fixture,
QEMU, plugin and ARMhf sysroot. The runner selects the binary and JIT modules
from `third_party/luajit/src` by default; no external LuaJIT checkout is needed.

```sh
npm run test:exec -- "$LUAJIT_COMPARE_TOOLS/run_suite.sh" \
  "$BMSX_COMPARE_OUTPUT/luajit-raw" "$BMSX_QEMU_ARM" 1 "$fixture"
```

The LuaJIT observation harness remains interpreted, while fixture functions
can trace normally. Stock hotness and optimization defaults remain enabled.
The stock JIT dump is enabled during warm-up and disabled before measurement.
A small in-memory observer records compilation events during measurement; its
event work is included if an event occurs. Final trace bodies are exported
after the measured invocation through LuaJIT's existing inspection APIs.

## What the counters measure

The QEMU plugin starts and stops on exact `write(2)` buffers:

```text
BMSX_COMPARE_BEGIN\n
BMSX_COMPARE_END\n
```

Observation changes at syscall entry. The interval includes the return from
the BEGIN write and the preparation for the END write, as well as the complete
benchmark invocation, including allocation, GC and any LuaJIT compilation.
It excludes QEMU's host instructions, host kernel work and elapsed time. The
empty fixture measures each engine's own invocation/marker overhead separately;
the reported totals do not silently subtract it.

The TSV uses named columns:

| Column | Meaning |
| --- | --- |
| `address`, `size`, `bytes` | Actual executed instruction address, length and byte version |
| `executions` | QEMU instruction callback count for that version |
| `read_events`, `write_events` | Observed guest data-memory transactions |
| `read_bytes`, `write_bytes` | Sum of actual transaction widths |
| `nonsequential_successors` | Observed next PC differs from this instruction's fall-through PC |
| `disassembly` | QEMU/Capstone decoding with the execution's ARM or Thumb mode |

Memory transactions are not inferred from mnemonic counts. A load/store
multiple instruction can generate several transactions. Nonsequential
successors are observed transfers, not a count of Lua function calls or every
conditional branch opcode. Conditional instructions that fall through remain
visible in instruction frequencies. The plugin distinguishes multiple code
byte versions at one PC, so JIT branch patching is preserved in the evidence.

The assembly calibration program verifies 38 instruction callbacks, seven
read transactions, five write transactions, and four taken loop backedges
across five visits to its conditional branch. Each final summary must also
report one BEGIN marker, one END marker, a valid single envelope, and zero
marker-memory read failures.

BMSX's `measuredGuestCycles` is the consumed BLUA32 work tariff:
`cycleGrant - instructionBudgetRemaining`. It is independent of the host
instruction counter. QEMU's Cortex-A7 selection validates the selected ISA;
this harness does not model Cortex-A7 pipeline timing, caches, branch prediction
or hardware cycles. An instruction-count ratio is not a measured wall-clock
speedup.
