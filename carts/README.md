# Building and running a cart

Every cart in this directory is built and run the same way. Its own README
names only what is particular to it: what it shows, its test and its timeline.
Run all commands from the repository root; `<cart>` is the directory name.

## Layout

A cart's ROM holds its Lua sources and everything under `res/`. Whatever
makes the cart but does not ship in it — tools, source art, references —
goes in the cart's `dev/` folder, which the packer and Studio skip entirely.

## Build

```sh
npm run build:product -- --target node-headless-tooling --debug
npm run build:cart -- <cart> --debug
```

The cart build also builds the BIOS it depends on. The headless tooling only
needs rebuilding when the host sources change. Without `--debug` these
commands produce the release artifacts; `--force` rebuilds without the cache.

## Guest test

A cart's Lua tests live in `tests/carts/<cart>/`:

```sh
npm test -- cart <cart> tests/carts/<cart>/<cart>_assert.lua
```

The test runs a derived image that links the cart's program with the
assertions, on a fresh machine. Its linked addresses need not match those of
the ordinary ROM. Host options such as `--slot1 <rom>` follow the test file.

## IDE test

A test that drives the BIOS terminal or Studio with real input uses the same
host:

```sh
npm test -- ide <cart> tests/ide/<name>.idetest.js
```

## Ordinary playback

To run the ordinary ROM instead of a test image, give the tooling host an
input timeline, which may also capture frames:

```sh
npm run headless -- --tooling --debug --input-timeline tests/carts/<cart>/<timeline>.json <cart>
```

`--ttl <seconds>` bounds the run in virtual host time. Captures go to the
timeline's sibling `screenshots/` directory unless `--capture-dir` names
another one. The plain player runs the ROM without a timeline:

```sh
npm run build:product -- --target node-headless-player --debug
npm run headless -- <cart> --ttl 2
```

## Manual examples

Each `*_manual` cart is the complete program behind a section of the manual.

| Cart | Shows | Manual |
|---|---|---|
| [apu_manual](apu_manual/README.md) | Four audio sources: ROM PCM, sample RAM, square, BADP | [apu](../docs/book1/apu.md#sec-apu) |
| [apu_download_manual](apu_download_manual/README.md) | Sample-RAM readback by DMA with surplus prefetch | [apu](../docs/book1/apu.md#sec-apu-worked-download-requested-data-and-surplus-prefetch) |
| [bios_base_manual](bios_base_manual/README.md) | BIOS base globals (`assert`, `tonumber`, `next`, `select`, ...) | [bios-base](../docs/book1/bios-base.md#sec-bios-base-programming-examples) |
| [bios_format_manual](bios_format_manual/README.md) | `string.format` conversions and errors | [bios-string](../docs/book1/bios-string.md#sec-bios-string-example-formatted-text) |
| [bios_loader_manual](bios_loader_manual/README.md) | Runtime compilation with `load` and syntax trees | [bios-loader](../docs/book1/bios-loader.md#sec-bios-loader) |
| [bios_math_manual](bios_math_manual/README.md) | BIOS `math` library calls | [bios-math](../docs/book1/bios-math.md#sec-bios-math-programming-examples) |
| [bios_os_manual](bios_os_manual/README.md) | `os.clock`, `os.time`, `os.date`, `os.difftime` | [bios-os](../docs/book1/bios-os.md#sec-bios-os-example-time-and-calendar-operations) |
| [bios_pack_manual](bios_pack_manual/README.md) | `string.pack`, `unpack` and `packsize` records | [bios-string](../docs/book1/bios-string.md#sec-bios-string-example-a-packed-record) |
| [bios_pattern_manual](bios_pattern_manual/README.md) | String pattern search, captures and `gsub` | [bios-string](../docs/book1/bios-string.md#sec-bios-string-example-patterns-and-substitutions) |
| [bios_string_manual](bios_string_manual/README.md) | Base `string` functions on UTF-8 text | [bios-string](../docs/book1/bios-string.md#sec-bios-string-example-codepoints-and-mapped-utf-8) |
| [bios_table_manual](bios_table_manual/README.md) | `table` library: pack, unpack, concat, sort | [bios-table](../docs/book1/bios-table.md#sec-bios-table-programming-examples) |
| [cartridge_manual](cartridge_manual/README.md) | Two sockets, mailboxes, DMA between cards | [cartridge](../docs/book3/cartridge.md#sec-cartridge-two-card-programming-example) |
| [coroutines_manual](coroutines_manual/README.md) | `pcall`, `xpcall`, `error` and coroutines | [coroutines](../docs/book1/coroutines.md#sec-coroutines-programming-examples) |
| [cpu_manual](cpu_manual/README.md) | Number and word arithmetic, byte views, calls, closures | [cpu](../docs/book1/cpu.md#sec-cpu-worked-computation-numbers-words-and-stored-bytes) |
| [cpu_values_manual](cpu_values_manual/README.md) | Powers, Number text, Table keys, metatables | [cpu](../docs/book1/cpu.md#sec-cpu-worked-values-signed-zero-and-inherited-fields) |
| [cpu_irq_manual](cpu_irq_manual/README.md) | Reading CP0 inside a VBlank interrupt handler | [cpu](../docs/book1/cpu.md#sec-cpu-read-cp0-in-a-cartridge-irq) |
| [display_manual](display_manual/README.md) | Two VRAM pictures shown A, B, A redrawn | [gpu](../docs/book1/gpu.md#sec-memory-prepare-publish-and-reuse-two-surfaces) |
| [dma_manual](dma_manual/README.md) | Three DMA transfers: ROM to RAM, both channels, to GPU | [dma](../docs/book1/dma.md#sec-dma-program-a-transfer) |
| [geo_manual](geo_manual/README.md) | XFORM2, SAT2, OVERLAP2D, fault and recovery on two squares | [geo](../docs/book1/geo.md#sec-geo) |
| [geo_scene_manual](geo_scene_manual/README.md) | Two drones with hull and GEO-result overlays | [geo](../docs/book1/geo.md#sec-geo-an-authored-sprite-and-its-collision-hull) |
| [gpu_manual](gpu_manual/README.md) | One static picture exercising the main GPU primitives | [gpu](../docs/book1/gpu.md#sec-gpu-program-a-complete-picture-in-blua) |
| [gpu_coverage_manual](gpu_coverage_manual/README.md) | Shared triangle edges and repeated polyline points | [gpu](../docs/book1/gpu.md#sec-gpu-see-shared-edges-and-repeated-writes) |
| [gpu_dither_manual](gpu_dither_manual/README.md) | Dithering on textured quads versus rectangles | [gpu](../docs/book1/gpu.md#sec-gpu-compare-polygon-dither-with-a-rectangle-control) |
| [gpu_dma_manual](gpu_dma_manual/README.md) | 9 × 9 image upload and readback by DMA | [gpu](../docs/book1/gpu.md#sec-gpu-move-a-raw-image-through-dma) |
| [gte_manual](gte_manual/README.md) | Animated lit triangle, double buffered | [gte](../docs/book1/gte.md#sec-gte-hardware-frame-sequence) |
| [gte_clip_manual](gte_clip_manual/README.md) | Near-plane clipping of one triangle | [gte](../docs/book1/gte.md#sec-gte-near-plane-clipping-actual-output) |
| [gte_cue_manual](gte_cue_manual/README.md) | Depth-cue and material swatches | [gte](../docs/book1/gte.md#sec-gte-depth-cued-color-four-equal-swatches) |
| [imgdec_manual](imgdec_manual/README.md) | Four decoder jobs, then the decoded texture displayed | [imgdec](../docs/book1/imgdec.md#sec-imgdec-programming-imgdec-in-blua) |
| [input_manual](input_manual/README.md) | Latched input sampling and software key edges | [input](../docs/book1/input.md#sec-input-sample-input-in-blua) |
| [irq_manual](irq_manual/README.md) | Masked GPU markers: coalescing, delivery, acknowledgement | [irq](../docs/book1/irq.md#sec-irq-program-and-service-a-gpu-marker) |
| [iterators_manual](iterators_manual/README.md) | Generic `for`: false enters the body, nil stops | [blua-programs](../docs/book1/blua-programs.md#sec-blua-programs-generic-for) |
| [language_manual](language_manual/README.md) | BLua calls, values, strings versus byte storage | [blua-programs](../docs/book1/blua-programs.md#sec-memory-language-execution-storage-and-byte-ram) |
| [loops_manual](loops_manual/README.md) | Numeric `for`: header evaluation, mutation, zero step | [blua-programs](../docs/book1/blua-programs.md#sec-blua-programs-numeric-for) |
| [memory_manual](memory_manual/README.md) | Copy ROM records to BSS through typed views | [blua-programs](../docs/book1/blua-programs.md#sec-blua-programs-worked-static-storage) |
| [memory_fault_manual](memory_fault_manual/README.md) | Unmapped load inspected in the BIOS monitor | [bios-monitor](../docs/book1/bios-monitor.md#sec-memory-inspect-an-actual-unmapped-load) |
| [memory_recovery_manual](memory_recovery_manual/README.md) | Repair a faulting pointer from the monitor and continue | [bios-monitor](../docs/book1/bios-monitor.md#sec-memory-repair-a-word-load-and-retry) |
| [modules_manual](modules_manual/README.md) | Module initialization, shared state, exports, globals | [blua-programs](../docs/book1/blua-programs.md#sec-blua-programs-module-modes-static-imports-and-init) |
| [pcrtc_window_manual](pcrtc_window_manual/README.md) | Source position versus window position, two circuits | [pcrtc](../docs/book1/pcrtc.md#sec-pcrtc-5-source-origin-and-display-window-position) |
| [pcrtc_sampling_manual](pcrtc_sampling_manual/README.md) | Horizontal sampling with unequal step and magnification | [pcrtc](../docs/book1/pcrtc.md#sec-pcrtc-6-horizontal-source-sampling) |
| [pcrtc_mix_manual](pcrtc_mix_manual/README.md) | PMODE mixing: constant, source alpha, background | [pcrtc](../docs/book1/pcrtc.md#sec-pcrtc-7-composition-constant-coefficient-and-source-alpha) |
| [system_manual](system_manual/README.md) | TIME_MS intervals, ignored user-mode commands, diagnostic line | [system](../docs/book1/system.md#sec-system) |

The BIOS library examples (`bios_*`, `coroutines_manual`, `iterators_manual`)
are also checked together by the shared
[BIOS suite](../docs/guest_testing.md#running-the-suites).

## Projects

| Cart | What it is |
|---|---|
| [bricklane](bricklane/README.md) | Brick-breaker game authored in Studio |
| [starcatch](starcatch/README.md) | Top-down shooter with GTE-projected ships |
| [runtime_bench](runtime_bench/README.md) | Interpreter, native and renderer benchmark in three modes |
| [lua_rebuild_bench](lua_rebuild_bench/README.md) | Matched table and call workload for the native benchmark |
