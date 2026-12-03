# Pinned LuaJIT ARM32 reference

Official upstream: https://github.com/LuaJIT/LuaJIT

Branch inspected: `v2.1`.

Pinned source commit: `b82d612fe6d4d9901e63cb9fb9d7ddd201b03180` (2026-11-28).

The upstream cross-compilation instructions in `doc/install.html` require host
build tools and target code to use the same pointer size. On an amd64 host, use
a 32-bit x86 host compiler. Linking the build tools statically avoids requiring
the i386 runtime loader at `/lib/ld-linux.so.2`.

Required Debian packages are `gcc-arm-linux-gnueabihf`, its matching ARMhf libc
development sysroot, `gcc-i686-linux-gnu`, its matching i386 libc development
sysroot, and `qemu-user`. The native counting plugin additionally needs GLib
development headers. QEMU must have both plugins and Capstone enabled.

Build the pinned source through the repository's bounded execution gate. Set
`BMSX_REPO`, `LUAJIT_SOURCE`, `BMSX_TOOLCHAIN`, and `ARM_RUNTIME_SYSROOT` to the
appropriate absolute paths; source the provided toolchain environment first.

```sh
"$BMSX_REPO/tests/benchmarks/luajit_compare/run_bounded.sh" \
  make -C "$LUAJIT_SOURCE" -j2 HOST_CC=i686-linux-gnu-gcc HOST_LDFLAGS=-static \
  CROSS=arm-linux-gnueabihf- \
  TARGET_CFLAGS='-mcpu=cortex-a7 -mfpu=neon-vfpv4 -mfloat-abi=hard' \
  "MINILUA_X=$BMSX_TOOLCHAIN/root/usr/bin/qemu-i386 host/minilua" \
  "BUILDVM_X=$BMSX_TOOLCHAIN/root/usr/bin/qemu-i386 host/buildvm"
```

This environment's host kernel cannot directly execute i386 ELF. Both 32-bit
host generators therefore run under QEMU i386 using the supported `MINILUA_X`
and `BUILDVM_X` Makefile overrides. No LuaJIT source modifications are needed.

Build the host plugin (this is an amd64 shared library, not ARM code):

```sh
comparison_tools="$BMSX_REPO/tests/benchmarks/luajit_compare/luajit"
"$BMSX_REPO/tests/benchmarks/luajit_compare/run_bounded.sh" \
  gcc -O2 -std=c11 -Wall -Wextra -Werror -fPIC -shared -fvisibility=hidden \
  -I"$BMSX_TOOLCHAIN/root/usr/include/glib-2.0" \
  -I"$BMSX_TOOLCHAIN/root/usr/lib/x86_64-linux-gnu/glib-2.0/include" \
  -o "$comparison_tools/count_plugin.so" "$comparison_tools/count_plugin.c" \
  -l:libglib-2.0.so.0
```

All actual fixture executions must run through the parent repository's
`npm run test:exec` gate.

Run the unchanged fixture suite (default warmups are eight, or sixteen only
for `record_construction`):

```sh
"$BMSX_REPO/tests/benchmarks/luajit_compare/run_bounded.sh" \
  bash "$comparison_tools/run_suite.sh" "$LUAJIT_RESULTS" \
  "$BMSX_TOOLCHAIN/bin/qemu-arm-plugin" 1
```

`LUAJIT_RESULTS` is an absolute output directory. Set
`LUAJIT_COMPARE_WARMUPS` to deliberately override the count for a separately
labeled experiment. `LUAJIT_COMPARE_FIXTURES`, `LUAJIT_BINARY`, and
`LUAJIT_COMPARE_PLUGIN` can override their normal paths. The source fixture
always returns a no-argument function and is identical for both engines.

The single-fixture underlying command is:

```sh
"$BMSX_REPO/tests/benchmarks/luajit_compare/run_bounded.sh" \
  env "LUA_PATH=$LUAJIT_SOURCE/src/?.lua;;" \
  "$BMSX_TOOLCHAIN/bin/qemu-arm-plugin" -cpu cortex-a7 \
  -L "$ARM_RUNTIME_SYSROOT" \
  -plugin "$comparison_tools/count_plugin.so,out=$LUAJIT_RESULTS/field_loop.counts.tsv" \
  "$LUAJIT_SOURCE/src/luajit" "$comparison_tools/run_fixture.lua" \
  "$BMSX_REPO/tests/benchmarks/luajit_compare/fixtures/field_loop.lua" \
  "$LUAJIT_RESULTS/field_loop" 8
```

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
It requires an ARM32 user-mode QEMU build with plugins enabled. The packaged
Debian static `qemu-arm` has no plugin support, so the parent toolchain builds
a matching plugin-enabled QEMU from source. Capstone is required for nonempty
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
  "$BMSX_REPO/tests/benchmarks/luajit_compare/fixtures" "$COMPARISON_OUTPUT"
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
