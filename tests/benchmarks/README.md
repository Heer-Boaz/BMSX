# CPU execution gate

## Native Windows test gate

Native Windows executables use the approved Job Object runner, not the Linux
cgroup launcher. From 64-bit Windows PowerShell/PowerShell:

```powershell
& .\scripts\test-windows.ps1 -FilePath 'C:\path\test.exe' `
  -WorkingDirectory 'C:\path' -TimeoutSeconds 600 -ArgumentList @('argument', 'with spaces')
```

The default is a hard **8 GiB job-wide committed-memory limit**, shared by the
test and its ordinary child-process tree. `-MemoryLimitBytes` may only lower it.
The runner creates a non-inheritable kill-on-close job, installs/query-verifies
its limits, atomically assigns the suspended process, confirms membership and
only then resumes execution. No breakaway or elevation is used. The executable
receives inherited input/output/error streams, cwd and environment without shell
interpretation. Its exit code is preserved; timeout returns 124, launcher/setup
failure 125, and an observed memory-limit notification 137. Root exit terminates
remaining descendants; cleanup has its own finite deadline. Killing the runner
closes the last job handle and terminates the tree.

After cleanup, stderr reports the kernel's cumulative user/kernel CPU times in
integer 100 ns units and total process count, including terminated descendants.
This is whole-job CPU accounting (startup and teardown included), not wall time,
sampled function attribution or a warmed emulator-only execution measurement.

This cap concerns Windows aggregate committed/private memory, **not Linux RSS
or cgroup OOM semantics**. Windows does not guarantee delivery of hard-limit
notifications. Every observed notification fails the run, including when the
child would return zero, but absence of a notification cannot prove that no
allocation was denied. Known allocation failure is never accepted as a passing
test or retried without the cap. Processes delegated to external services are
not ordinary descendants; this launcher is not a system-wide sandbox.

The small Windows-only gate regressions are
`tests/platform/test_windows_job.ps1`. They exercise exit propagation,
descendant cleanup, timeout, rejection of a raised limit, and a 64 MiB job
denying a 128 MiB untouched commit. The denial test fails explicitly if its
notification is missing; it does not claim that Windows guarantees delivery.
No 8 GiB allocation or BMSX runtime is needed for these gate checks.

## Identical-ROM interpreter comparison

Build the C++ runner in a Release tree with `BMSX_BUILD_TESTS=ON`. Run the
same workloads through both interpreters:

```sh
npm run test:exec -- cmake --build build-cpp-tests --target bmsx_cpu_execution_benchmark
npm run test:exec -- node --import tsx tests/benchmarks/cpu_execution.ts 100000 3 \
  --interpreter build-cpp-tests/bmsx_cpu_execution_benchmark
```

Record the compiler, CPU and build flags alongside results. Do not compare Debug
with Release, or treat QEMU throughput as hardware throughput.

For native field-lookup timing, build the separate
`bmsx_cpu_throughput_benchmark` target and run it through
`npm run test:exec -- <build-dir>/bmsx_cpu_throughput_benchmark --field-misses`.
It executes the same four-instruction loop with a missing field at the end
of a 1-, 16- or 64-node hash chain. Table construction and verification are
outside the timed grants. Compare the reported active cycles, wall time and
guest MHz on the target device; this isolates CPU time, not whole-frame cost.

The default compiler optimization level is O3; `--opt-level 0` tests unoptimized
Lua. Optional `--filter 'math|concat|closure'` selects workloads and
`--grants 256,4096` selects CPU slice sizes. Omit `--interpreter` for TS alone.
Each JSON line records workload, backend, grant, actual guest cycles, wall
time and ROM/state SHA-256 provenance.

`dynamic_calls_32` and `dynamic_calls_128` traverse distinct function bodies
through table-selected calls, with three nested activations per iteration.
They retain real CALL/RET traffic at O3 and vary the executable working set,
rather than reusing one closure body at many table entries. For the small direct
`calls`/`closures` fixtures, also run `--opt-level 0`: O3 may inline those helpers.
`mixed_mmio` alternates RAM and the IRQ mask register at the same load/store
sites, exercising memory dispatch without running device time or
raising interrupts. It does not measure IRQ delivery, DMA or scheduler costs.

## Measurement and verification

- Each sample starts with a fresh process and machine. `--warmup-passes`
  (default 0) re-enters the function on the same machine before the measured
  invocation. `firstPassMilliseconds` records the first invocation and
  `milliseconds` the final one. The timer includes guest GC. V8 may optimize
  during a pass.
- Setup, process startup, Lua compilation/linking, serialization, file IO and
  verification are outside the CPU timer. Repetitions reverse backend order.
- Workloads run to a normal root return, without HALT/wait or idle-cycle credit.
  Total consumed guest cycles and the completion PC must match exactly across
  both interpreters. An instruction can exceed the remaining grant. The
  runner records the maximum overrun, slice count and final budget.
- Every sample is compared with the complete decoded existing runtime save
  state, including RAM, roots, object graph and device state, across backends,
  repetitions and grant sizes. Snapshots are deleted after comparison; an
  explicit output directory retains the input ROMs.
- Counted-store fixtures seed source registers before timing and check both ends
  of the destination RAM span. Their iteration count scales by span length, with
  at least 64 iterations, including the maximum 32,767-word operand.

This is an **active CPU execution** gate, not a scheduler, render, audio, browser
or complete-game FPS test. Repeat on representative hardware and validate those
surfaces separately. Shared-host timing is provisional; report distributions,
not a single best number.

The measurement boundaries follow [V8's benchmark setup/run/teardown separation](https://github.com/v8/v8/blob/main/test/js-perf-test/base.js).
Separate baseline executables and repeated comparisons are also used by
[Luau's benchmark driver](https://github.com/luau-lang/luau/blob/master/bench/bench.py).

## Real BIOS/cartridge execution with rendering

`runtime_execution.ts` boots the stock BIOS and a real cartridge. Build
`bmsx_runtime_execution_benchmark` in a Release tree with `BMSX_ENABLE_GLES2=ON` and
`BMSX_BUILD_TESTS=ON`. This target currently requires Linux/EGL. For example:

```sh
GALLIUM_DRIVER=d3d12 EGL_PLATFORM=surfaceless npm run test:exec -- \
  npx tsx --tsconfig tsconfig.base.json tests/benchmarks/runtime_execution.ts \
  --interpreter build-runtime-interpreter/bmsx_runtime_execution_benchmark \
  --system-rom dist/system/bmsx-bios.rom --rom dist/2025.rom \
  --timeline /path/to/keyboard-timeline.json \
  --frames 1000 --warmup 200 --rounds 4 --output /tmp/bmsx-runtime-gate
```

The D3D12 environment selects the WSL GPU driver on supported hosts; it is not
a portable default. Inspect the recorded GL vendor/renderer/version: a working
EGL context may otherwise be software rendering. No libretro frontend or
custom host is used by this executable.

The renderer ablation runs `commands`, `software` and `gles2` by default;
`--renderers commands,software` selects a subset. Every mode runs the real
scheduler, devices, audio emulation and guest BIOS/cartlib. Commands mode retires
the same command prefixes without host rasterization or scanout, and rejects
workloads needing GPU readback. It cannot be used to model arbitrary GPU-reading
carts. The other modes perform rendering and presentation into an offscreen
target. GLES explicitly waits for completion each presentation. There is no
window swap, audio sink, CRT, rewind or wall-clock pacing: this is **not** a
measurement of frontend FPS or asynchronous GPU throughput.

Input uses keyboard button timeline entries (`frame`, `event.type = "button"`,
`event.deviceId = "keyboard:0"`, `event.code`, `event.down`). Frame indices count
host steps from BIOS boot, unlike the custom libretro host's cartridge-start
clock. The host delta is fixed at the initial display period. Verify the captured
scene before assigning a workload or scene label to a timing result.

Verification records actual GPU emissions, separately from untraced timed runs:

- Final CPU/heap/RAM/device state and cached VRAM bytes must match across all
  modes. This does **not** compare GPU-rendered VRAM contents.
- Raw command words and latched draw state must match across all modes.
- Command timestamps must match across renderers.
- Final captures are retained as raw RGBA with dimensions in stdout. This
  does not establish software/GLES pixel parity.

Timed repetitions reverse order and verify final state again. `schedulerMs`
includes CPU execution and devices, but excludes the separately
timed rendering scopes. `renderMs` includes driver work and GLES completion,
not pure GPU time. `totalMs` additionally includes presentation selection and
audio output servicing. Timings exclude warmup; tick/command/presentation counts
cover the whole run. ROM, binary and input hashes are recorded in provenance.

The direct executable accepts the same inputs positionally:
`BIOS CART INPUT_WORDS RENDERER WARMUP FRAMES STATE TRACE_PREFIX_OR_DASH
[--profile-steps JSONL]`. Run profilers through `npm run test:exec` too.
Sampling profiles describe on-CPU time, not blocked GPU waits. Callgrind counts
instructions under instrumentation; its wall time and simulated caches are not
hardware performance measurements.

The separate render ablation follows
[MAME's benchmark video/sound controls](https://github.com/mamedev/mame/blob/master/src/osd/modules/lib/osdobj_common.cpp);
real system boot and frame-driven regression execution are also used by
[DuckStation's regression host](https://github.com/stenzek/duckstation/blob/master/src/duckstation-regtest/regtest_host.cpp).
