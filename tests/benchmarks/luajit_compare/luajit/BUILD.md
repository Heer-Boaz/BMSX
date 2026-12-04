# Pinned LuaJIT ARM32 reference

The [source](../../../../third_party/luajit/) and its
[upstream pin](../../../../third_party/luajit.upstream) are in an ordinary BMSX
clone. Build from the repository root with `arm-linux-gnueabihf-gcc`, an ARMhf
libc development sysroot and ARM user-mode QEMU. Set `BMSX_QEMU_ARM` to the
absolute QEMU executable and export `ARM_RUNTIME_SYSROOT` for both engines.
Counting runs need QEMU with plugins and Capstone; a trace-only run does not.

Upstream builds in place. Its generated files (including `src/jit/vmdef.lua`)
are ignored. Pass the pinned commit time to upstream's version generator:
the tracked `.relver` is a Git archive placeholder, not a BMSX timestamp.

```sh
. ./third_party/luajit.upstream
qemu="\"$BMSX_QEMU_ARM\" -cpu cortex-a7 -L \"$ARM_RUNTIME_SYSROOT\""
npm run test:exec -- make -C third_party/luajit -j2 \
  "GIT_RELVER=echo $relver > luajit_relver.txt" \
  HOST_CC=arm-linux-gnueabihf-gcc CROSS=arm-linux-gnueabihf- \
  TARGET_CFLAGS='-mcpu=cortex-a7 -mfpu=neon-vfpv4 -mfloat-abi=hard' \
  "MINILUA_X=$qemu host/minilua" "BUILDVM_X=$qemu host/buildvm"
```

This runs the two 32-bit generators under the same ARM QEMU used for the
fixtures. The original capture used `HOST_CC=i686-linux-gnu-gcc`,
`HOST_LDFLAGS=-static` and `qemu-i386` for the generators instead. Both
recipes respect upstream's [pointer-size requirement](../../../../third_party/luajit/doc/install.html).
Run `make -C third_party/luajit clean` before switching target or toolchain.

Build the counting plugin for the **host**, with its GLib development headers:

```sh
comparison_tools="$PWD/tests/benchmarks/luajit_compare/luajit"
npm run test:exec -- \
  gcc -O2 -std=c11 -Wall -Wextra -Werror -fPIC -shared -fvisibility=hidden \
  $(pkg-config --cflags glib-2.0) \
  -o "$comparison_tools/count_plugin.so" "$comparison_tools/count_plugin.c" \
  $(pkg-config --libs glib-2.0)
```

All actual fixture executions must run through the parent repository's
`npm run test:exec` gate.

Run the unchanged fixture suite (default warmups are eight, or sixteen only
for `record_construction`):

```sh
npm run test:exec -- "$comparison_tools/run_suite.sh" "$LUAJIT_RESULTS" "$BMSX_QEMU_ARM" 1
```

`LUAJIT_RESULTS` is an absolute output directory. Append fixture names for a
subset, or pass `0` instead of `1` for trace exports without dynamic counts.
The default needs neither `LUAJIT_SOURCE` nor `LUAJIT_BINARY`. To select a
separate build of the **same pin**, point `LUAJIT_SOURCE` at that built tree;
its executable and JIT modules are used together. An explicit `LUAJIT_BINARY`
must match those modules. `LUAJIT_COMPARE_FIXTURES`, `LUAJIT_COMPARE_PLUGIN`
and `LUAJIT_COMPARE_WARMUPS` select alternative fixtures, plugin or warm-ups
for a separately labeled experiment.

LuaJIT generates **A32 ARM mode** code. It does not generate Thumb-2 code.
Every exported trace word is four bytes. This ISA difference must be disclosed
when comparing instruction counts and byte sizes with BMSX Thumb-2 output.

The exact shared fixture contract is: the source chunk returns a no-argument
function. The source chunk runs once outside measurement. The function runs
eight warmups (sixteen for record construction) and exactly one measured invocation; it resets its own input
state each time and returns a numeric checksum. The observation harness does
not compile. Standard LuaJIT optimization and hotness defaults are retained.
Preliminary results with three warmups were retained separately in the capture workspace;
the two actor workloads each compiled one extra trace during that preliminary
measured invocation, so the final captures increase both engines to eight
warmups to separate warmed execution from compilation.
Construction alone was subsequently increased to sixteen in both engines
because a rare BMSX continuation first became hot during invocation nine.
The complete eight-warmup construction capture is retained under
`record_construction/preliminary-8warmups/`. Final LuaJIT measurement compiled
no additional trace in any fixture. The constructor's observed GC activity also
changed: the eight-warmup call used 39 `lj_gc_step_jit` calls, while the final
sixteen-warmup call used zero. These are exact invocation counts, not a
GC-phase-independent allocation cost.

`run_fixture.lua` enables the stock dump only during warmups, disables dump I/O
before measurement, and records compact start/stop/abort/flush counters during
the measured invocation. If those events occur, their observer overhead is
included in the reported instruction count, together with actual compilation.

`count_plugin.c` uses the official unmodified QEMU v10.0.13 `qemu-plugin.h`.
It requires an ARM32 user-mode QEMU build with plugins enabled. The original
capture built that executable from source rather than using the Debian static
binary without plugin support. Capstone is required for nonempty
ARM/Thumb mnemonic strings. The shipped header's SHA-256 is
`ceca12f3ba448340b38223617b1c66d7b92e0e0d78687d1e108c42287542836e`.

The plugin switches observation at syscall entry for exact `write(2)` buffers
`BMSX_COMPARE_BEGIN` and `BMSX_COMPARE_END` (with or without one newline).
The marker window begins immediately after the BEGIN syscall instruction and
ends after the END syscall instruction. It includes guest return/preparation
instructions for the marker calls, and all guest runtime helpers, interpreter,
GC and any compilation between those markers. Host QEMU instructions, host
kernel work, and time are not measured. The empty fixture measures a separate
marker envelope; it is not automatically subtracted.

Every guest instruction visit is counted by QEMU's instruction callback,
including a conditionally encoded instruction whose predicate is false.
Every guest memory transaction is separately counted by QEMU's memory callback,
including its direction and width. A load/store-multiple instruction can create
several transactions. Per-PC rows distinguish different code bytes at one
address, preserving code patched by a JIT. Categorizing mnemonic frequencies
and actual memory transactions are different measurements.

Each PC row also counts observed successors whose address differs from the
instruction's ordinary fall-through address. For branch/link opcodes this
distinguishes taken control transfers from failed conditional guards. A branch
that intentionally targets its own fall-through address would not be recorded
as a discontinuity. Instruction frequencies, observed nonsequential transfers,
and source-level Lua calls are distinct counts.

`jit.dump.on("tbimrsT", filename)` records trace events, bytecode, IR, snapshots,
register allocation, and machine code at trace creation. Its output can become
stale after side-trace linking patches previously emitted branches.
`export_traces.lua` therefore also exports each surviving trace's final code
using `jit.util.tracemc`, its address and loop offset, a machine-readable
manifest, and final disassembly using the official ARM disassembler.

These trace exports do not include shared exit stubs, runtime helpers, the
interpreter, code that never became hot, or compiler work. Their counts are
trace-body counts, not whole-program execution counts. On ARM, guard exits can
use conditional `BL` instructions. Such instructions are architectural branch
and link operations but are not semantic Lua function calls. A side trace may
patch a conditional `BL` to a conditional `B`.

## Offline analysis and annotations

```sh
python3 "$comparison_tools/summarize_luajit.py" "$LUAJIT_RESULTS" \
  > "$LUAJIT_RESULTS/summary.json"
python3 "$comparison_tools/annotate_luajit.py" "$LUAJIT_RESULTS" \
  "$comparison_tools/../fixtures" "$COMPARISON_OUTPUT"
```

`COMPARISON_OUTPUT` receives `<case>/luajit/` with raw trace binaries,
final disassembly, warmup IR/bytecode dumps, PC counts, summaries, Dutch
annotations, and content hashes. Every observed native instruction version is
checked byte-for-byte against the final code export. The annotation generator
always explains the architectural instruction. Hand-reviewed source-variable
roles are only applied when the register/instruction shape matches the reviewed
capture; HREFK bucket offsets are taken from that run's IR. A new compilation
shape needs a new review rather than silently inheriting old register roles.

`counter_probe.S` is a deliberately bounded validation program. Between its
raw marker syscalls it executes exactly 38 instructions, seven reads (28 bytes),
five writes (20 bytes), and four nonsequential backedges among five `bne`
visits. This validates marker boundaries, instruction visits, memory accounting,
and the distinction between branch visits and nonsequential successors.
