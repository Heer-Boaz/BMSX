# BMSX / LuaJIT ARM32 comparison

This is a focused comparison of real compiled Lua programs. The same fixture
file is compiled by the BMSX TypeScript frontend and loaded by LuaJIT. BMSX
executes the resulting ROM through its normal C++ CPU and SLJIT backend; LuaJIT
executes the source through its normal ARM32 interpreter and tracing compiler.
No fixture is replaced by handwritten BLUA32 or host assembly.

The production BMSX baseline is
`eb92ab91381755018014b4c23ef4f0895861f0ec`. The comparison adds test tooling;
it does not change production compiler or runtime behavior. The LuaJIT
reference is official upstream commit
`b82d612fe6d4d9901e63cb9fb9d7ddd201b03180` on `v2.1`.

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

The initial three-call warm-up left trace compilation in LuaJIT's actor
measurements, so both engines were moved to eight calls. BMSX's construction
case still promoted one infrequent continuation during invocation nine: a
110-byte region for the loop-index increment and jump after an indexed-table
store. That case alone was repeated with sixteen warm-up calls in both engines.
The complete eight-call construction capture is retained under
`record_construction/preliminary-8warmups/`; it is not the final construction
measurement. The final BMSX construction interval publishes and evicts no
regions.

## Toolchain and build configuration

The captured comparison uses GCC/G++ 14.2.0, QEMU 10.0.13 with its official
plugin API v4, and Capstone 5.0.7. QEMU must support ARM32 user-mode plugins
and instruction disassembly. A QEMU build without Capstone can execute the
program but does not provide the mnemonic evidence used here.

BMSX emits Thumb-2 code. LuaJIT emits A32 ARM code. Both execute with QEMU's
`cortex-a7` CPU selection and the same ARM hard-float runtime sysroot. Keep the
ISA difference visible when comparing code bytes and instruction counts.

Build only the comparison executable and its dependencies. Run commands from
the repository root with the ARM cross-compilers available in `PATH`:

```sh
bash tests/benchmarks/luajit_compare/run_bounded.sh cmake \
  -S machine/cpp -B build-jit-compare-arm -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_SYSTEM_NAME=Linux \
  -DCMAKE_SYSTEM_PROCESSOR=arm \
  -DCMAKE_C_COMPILER=arm-linux-gnueabihf-gcc \
  -DCMAKE_CXX_COMPILER=arm-linux-gnueabihf-g++ \
  '-DCMAKE_C_FLAGS=-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard' \
  '-DCMAKE_CXX_FLAGS=-mcpu=cortex-a7 -mthumb -mfpu=neon-vfpv4 -mfloat-abi=hard' \
  -DBMSX_BUILD_TESTS=ON \
  -DBMSX_ENABLE_NATIVE_BLOCKS=ON \
  -DBMSX_NATIVE_COMPILER_WORKER=OFF \
  -DBMSX_NATIVE_PERF_MAP=ON \
  -DBMSX_DIAGNOSTIC_CPU_SLICES=OFF \
  -DBMSX_BUILD_LIBRETRO=OFF \
  -DBMSX_ENABLE_GLES2=OFF \
  -DBMSX_ENABLE_ZLIB=OFF

bash tests/benchmarks/luajit_compare/run_bounded.sh cmake \
  --build build-jit-compare-arm \
  --target bmsx_luajit_compare_runner --parallel 2
```

The compiler worker is disabled so publication occurs synchronously. Runtime
history remains disabled. The perf map records actual published allocations.
`BMSX_DIAGNOSTIC_CPU_SLICES` is deliberately disabled: enabling it inserts
native counter instructions for operations such as table creation, field
writes and calls, which would change the generated code being compared.

The runner reads the existing native-compilation profile to report publication
and eviction. It does not install an instruction observer, execution hook,
stop target, save-state restore or per-opcode diagnostic path. It does not call
the native compiler directly or precompile the fixture artificially.

The [bounded wrapper](run_bounded.sh) invokes the existing `npm run test:exec`
gate. The kernel must already provide, or that gate must install, a memory
limit of at most 8 GiB. The wrapper does not raise that limit. Its private
`/tmp` mount keeps PID-named perf maps separate when independent execution
namespaces use the same visible process ID. Use at most two build workers.

See [the LuaJIT build notes](luajit/BUILD.md) for the corresponding ARM32
reference build, the 32-bit host generators, and the counting-plugin build.

## Compile a source fixture

Set an absolute output directory and choose a fixture:

```sh
export BMSX_COMPARE_OUTPUT="$(pwd)/build-jit-compare-arm/evidence"
fixture=field_loop

bash tests/benchmarks/luajit_compare/run_bounded.sh node --import tsx \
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
ranges. For a BLUA32 WIDE instruction, `pc` identifies the prefix/instruction
start, `bodyPc` identifies the decoded operation word, and `encodedBytes`
includes both words. This distinction matters when matching native entry PCs.

Use `node --import tsx` instead of the `tsx` CLI in environments that prohibit
the CLI's local IPC listener. The frontend command still runs through the
same memory gate.

## Capture one measured BMSX invocation

Configure these paths for the installed tools:

```sh
export BMSX_QEMU_ARM=/absolute/path/to/qemu-arm-plugin
export BMSX_ARM_SYSROOT=/absolute/path/to/arm-linux-gnueabihf
export LUAJIT_COMPARE_TOOLS="$(pwd)/tests/benchmarks/luajit_compare/luajit"
export BMSX_COUNT_PLUGIN="$LUAJIT_COMPARE_TOOLS/count_plugin.so"
```

Use eight warm-up calls for the first five fixtures and sixteen for
`record_construction`:

```sh
warmups=8
if [ "$fixture" = record_construction ]; then warmups=16; fi

bash tests/benchmarks/luajit_compare/run_bounded.sh "$BMSX_QEMU_ARM" \
  -cpu cortex-a7 -L "$BMSX_ARM_SYSROOT" \
  -plugin "$BMSX_COUNT_PLUGIN,out=$BMSX_COMPARE_OUTPUT/$fixture/bmsx/counts.tsv" \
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
`runUntilDepth`; it does not reboot or reconstruct the source between calls.

## Capture the same LuaJIT invocation

Set `LUAJIT_SOURCE` to the pinned LuaJIT checkout, then use the same source,
QEMU, plugin, CPU selection, sysroot and per-fixture warm-up count:

```sh
mkdir -p "$BMSX_COMPARE_OUTPUT/$fixture/luajit"

bash tests/benchmarks/luajit_compare/run_bounded.sh env \
  "LUA_PATH=$LUAJIT_SOURCE/src/?.lua;;" \
  "$BMSX_QEMU_ARM" -cpu cortex-a7 -L "$BMSX_ARM_SYSROOT" \
  -plugin "$BMSX_COUNT_PLUGIN,out=$BMSX_COMPARE_OUTPUT/$fixture/luajit/counts.tsv" \
  "$LUAJIT_SOURCE/src/luajit" \
  "$LUAJIT_COMPARE_TOOLS/run_fixture.lua" \
  "$(pwd)/tests/benchmarks/luajit_compare/fixtures/$fixture.lua" \
  "$BMSX_COMPARE_OUTPUT/$fixture/luajit/capture" "$warmups"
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
benchmark invocation: generated code, native gates/exit stubs, runtime
helpers, interpreter, allocation, GC and any compilation that actually occurs.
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

## Native-code and source evidence

The BMSX runner captures native code before and after the measured invocation.
It scans the existing execution image's live native block descriptors and
matches their executable entries and allocation sizes to existing perf-map
records. It copies only live native regions and the process-lifetime gate;
appended perf-map records for retired code are not blindly dereferenced.

| File | Evidence |
| --- | --- |
| `result.json` | Checksum, number representation, guest-cycle debit, warm-up debit, and native publication/eviction counters |
| `native.json` | Live allocations, actual addresses, entry offsets, source PCs, source extents, terminal exits and side exits |
| `region-*.bin` | Final instruction-allocation bytes for each live native region |
| `bmsx_native_gate_*.bin` | Actual shared native gate segments |
| `native-final.map` | Final live region/gate address ranges |
| `perf.map` | Full append-only publication map for that process |
| `before/` | The equivalent snapshot immediately before the markers |
| `elf-modules.json` | Guest ELF load biases and PT_LOAD segments for runtime/helper attribution |
| `counts.tsv` and its summary | All executed instruction versions and actual data-memory transactions within the same process's markers |

The published evidence additionally retains the exact runner ELF, its demangled
symbol table, ELF attributes, per-run command/working-directory metadata and
source/runner hashes. Use a fixture's own `elf-modules.json` load bias when
resolving its PCs. Do not combine code addresses from different processes.

BLUA32 instructions and native entry points have explicit source mappings.
The existing backend does not expose a distinct Lua source range for every
lowered host instruction: guards, register transport, cycle accounting,
side-exit code and shared helpers implement broader parts of the operation.
Per-instruction assembly explanations must preserve that distinction.
Allocation byte sizes can also include embedded constants; a linear decode of
every allocation byte is not evidence that every decoded word is an instruction.

Published code may be patched after it is created. For example, BMSX initially
points a rewritable native edge at its local cold exit; resolving the native
destination patches that edge to the destination body. LuaJIT can patch earlier
trace exits when a side trace is linked. Final raw code contains the final
version, while `counts.tsv` preserves each version that actually executed.
Warm-up creation-time dumps alone therefore do not define final machine code.

Read `measurementPublishedRegions`/`measurementEvictedRegions` and LuaJIT's
measured trace-event counters before describing any result as warmed execution.
A run with compilation still has valid all-code counters, but its compilation
must be disclosed and its final-code attribution may need the before snapshot
and multiple instruction versions. Keep any repeated run's complete previous
evidence in a separate preliminary directory.

This harness has no automatic CTest registration and requires no full suite.
Changes to its capture or metadata code need only its executable target rebuilt
and the affected fixture rerun under the bounded gate.
