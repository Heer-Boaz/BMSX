# Test rebuild: status and open work

Paused 2026-12-11. The suites are being rebuilt top-down from
[tests/CONTRACTS.md](../tests/CONTRACTS.md): per area, new behaviour tests go in
and the old test files of that area go out. This file is the only work list;
the older review and selection documents were removed because the rebuild
replaced their approach.

## Where it stands

On master since the merge `65e4896ea`; the work branch is deleted.

| | Test files (`*.test.ts`) |
|---|---:|
| Before (master `17551f4b9`) | 976 |
| Now | 386 |

- **Studio (contracts 12–16): done and committed** (`4f68a2ef5`, `5b5548a8d`).
  13 flow files replaced 540 old files; about 120,000 lines removed.
- **Machine (contracts 1–7): partly done, committed (`2300331f7`).** 20 new files in
  `tests/machine/`, 80 old files removed (about 24,500 lines), plus the helper,
  the native runner and three product changes listed below. `npm test -- machine`
  is green on both machines: 1019 passed, 16.7 s wall.
- Compiler and language help (8–10), cartlib (11), hosts (17): not started.

## The form of a machine test

A case is a small program and the values it returns.
[tests/helpers/machine_program.ts](../tests/helpers/machine_program.ts) runs it at
O0 and O3, interpreted and as generated code, through the production frame loop;
`sameOnNativeMachine()` at the end of each file reruns the same ROMs through
`build-cpp-tests/bmsx_program_runner`
([tests/cpp/program_runner.cpp](../tests/cpp/program_runner.cpp)) and compares.

- `outcome()`: a system program without the BIOS. `cartOutcome()`: a cart on
  the real BIOS library.
- `pictureOutcome()`: also the picture the PCRTC latched. `soundOutcome()`: also
  the output frames the host took from the APU. Picture and sound are compared
  per ROM (interpreter, generated code and C++), not between O0 and O3.
- Both runners service the GPU backend between ticks as the hosts do; the
  machine only records GP0.
- Expected values state Lua 5.5 or the manual. A deviation that is not a BLua
  extension is a `todo` test. Error wording and prices are not checked.
- Emit command words as hexadecimal literals: a decimal of 2^31 or more is a
  Float and loses its low bits.

## Product changes that came with the machine tests

- `machine/bios/library.lua` installs all library globals; `main.lua` requires it.
- `machine/bios/tty/console.lua` is the console device only; the on-screen part
  moved to `tty/console_display.lua`.
- Vibration intensity saturates at 1 in both machines
  (`devices/input/contracts.ts` and `.h`).
- `docs/book1/blua-programs.md`: the `blua32.numeric_lt/numeric_le` row removed.

## Open: machine area

Done: language, language extensions, BIOS library (base, table, string, utf8,
math, os, coroutine, load), CPU exceptions, memory, memory bus, DMA, input,
system, GTE, GPU, PCRTC, APU.

To write:

1. GEO (`docs/book1/geo.md`).
2. IMGDEC (`docs/book1/imgdec.md`).
3. Cartridge controller, system RESET, the monitor request line and the BIOS
   monitor.
4. Contract 6: cart boot and reset validation fault codes.
5. Contract 7: determinism, including the same outcome with small cycle grants.

Left out of the device files written so far:

- GPU: interlace line skipping, GP0 through DMA.
- PCRTC: interlaced pictures, settings taking effect only at VBlank.
- APU: stereo BADP and BADP seeking, live changes through the selected-slot
  registers, upload by DMA.

Then remove the old files in `tests/machine/` those tests replace
(`geometry_*`, `imgdec*`, `cartridge_*`, `rom_image_validation`,
`runtime_timing`) and decide on the ones with no contract yet: `compiled32`,
`firmware_frame_evaluation`, `hash_map`, `binary_*`, `dlmalloc_wasm`,
`ram_history`, `ram_instruction_watch_retirement`,
`emulator_runtime_ram_accounting`, `machine_model_registry`,
`runtime_save_state_codec` (save state is "not protected").

## Open: other areas

- **Compiler and language help (8–10).** Old files: `compiler_*`,
  `function_inlining`, `arithmetic_optimization`, `compiler32` and similar in
  `tests/machine/`, and 62 language-help files in `tests/studio/`. Includes a
  test that capital letters in names are refused.
- **Cartlib (11).** The old cartlib tests outside cartlib were removed on
  2026-12-12 (branch `feature/rom-tables-20261211`). Cartlib is cart software,
  not part of the machine or BIOS, so its tests do not belong in the emulator
  suites. They ran against a mini-BIOS assembled from hand-written module lists
  (`tests/helpers/cartlib_cpu.ts`, `world_cpu.ts`). What was removed:
  - the 43 cartlib files in `tests/machine/`;
  - the cartlib case in `preload_module`;
  - `tests/studio/model_asset_runtime` and `rom_directory_reload`;
  - the cartlib run in the packed-texture case of `gx_texture_contract`;
  - the `cartlib/testing` lifecycle vector in `tests/helpers/coroutine.ts`, replaced by a plain coroutine vector that keeps the failed-thread check of `coroutine_runner.cpp`;
  - the `firmware-fsm-parity` conformance suite, with its C++ runner;
  - the `construction_ownership` benchmark.

  Contract 11 still needs its cases in test carts, run on the real BIOS
  (`cartlib/testing`, `tests/carts/cartlib_test`). Two kinds of coverage went
  with the old files and have no replacement yet:
  - the BIOS display set-up: `gpu/gpu` `reset_320x240` and `prepare_supervisor`, from `gx_gpu_lua`; this is a machine contract (4);
  - the cartlib FSM evaluator giving the same cycles on all four backends.

  The remaining helpers find BIOS and cartlib modules by following require
  ([tests/helpers/required_modules.ts](../tests/helpers/required_modules.ts)),
  not from lists.
- **Hosts (17).** 30 machine and host files still in `tests/studio/`;
  `audio_output_resampler`, `headless_present_surface`, `webgl_backend_state`,
  `device_quantize_lut` in `tests/machine/`.
- **C++ tests** (79 `*_test.cpp`) and `tests/conformance/`: not inventoried.

## Budget

CONTRACTS.md sets 20 s summed for the whole fast suite. The machine suite alone
sums to 91 s (16.7 s wall); most of that is the old compiler and cartlib files
still in `tests/machine/`. Each new file takes 0.4 to 4 s on its own. A case
costs four machine constructions (about 7 ms each) and two native runs; running
O3 only under the compiler contract would halve that.

## Findings to decide on

Written as `todo` tests unless noted.

- Lua deviations: string-to-number coercion in arithmetic, arithmetic and
  bitwise metamethods, `<close>`, the position prefix of `error`, `\u{…}`,
  `tonumber()` and `ipairs()` without an argument, a non-string `__tostring`,
  `rawlen`, `table.move`, `string.len/upper` with a Number, missing-argument
  checks, the pattern `'a)'`, most of `utf8`, `math.type()`, `modf` with a
  float whole part.
- `asin`, `acos` and `atan` are accurate to two digits only.
- No test: `math.frexp/ldexp` are absent.
- No test: a bus fault on `memf32le` reports access U32 (`0x401`); the manual
  says F32 (`0x1001`).
- No test: breakpoints in code inlined at O3 (open since the Studio rebuild).
