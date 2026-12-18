# Runtime capture and verification

`mame/capture.lua` captures the real game's RAM, CPU registers and screen at
bounded frame boundaries. It does not modify emulated memory. In this pilot it
was run successfully against the supplied, verified `pwrgoal` ROM with **MAME
0.276**. The resulting captures are under `captures/`.

This document describes the original general-purpose captures. The subsequent
movement/ball measurements are described in [gameplay.md](gameplay.md), the
full visible animation-cycle check in [animations.md](animations.md), controlled
input and frozen-plan replay in [scenarios.md](scenarios.md), and audio-register
traces plus isolated command scans in [audio.md](audio.md).

## Observed results

| Run | Evidence | Result |
|---|---|---|
| `attract-001` | Eight frame captures, 300 through 1560 | Frames 1200, 1380 and 1560 show colored demo play |
| `attract-adjacent-001` | Four neighboring frames, 1559 through 1562 | Matching palette, sprite RAM, other RAM and PNG for each frame |
| `logic-001` | MAME debugger disassembly and 200-step instruction trace | Main-loop breakpoint at `0x000662` observed `A5=0x00410000`, `SP=0x004080FC` |
| `gameplay-trace-001` | 100,000 executed instructions around demo frame 1560 | 2,367 distinct instruction addresses and 132 observed call-successor pairs |
| `attract-adjacent-001/attract-full.wav` | 30 seconds of emulator audio | Stereo, 48 kHz, signed 16-bit PCM |

The neighboring-frame run enabled sound; the first attract run disabled sound.
Their palettes and sprite RAM at nominal frame 1560 differ. Pair captures from
the **same run**. Matching frame numbers alone do not prove identical game state.

The 10-second `attract-excerpt-20s-30s.wav` is a slice of the emulator's mixed
audio output. `audio.json` records its source, sample range, format and hashes.
This is an audible reference, not a separation of original music and sound
effects.

## Run a capture

Run the following from the project directory with MAME installed. `roms/` must
contain the complete `pwrgoal.zip`. Use a new capture directory for every run.

Linux/macOS shell:

```bash
mkdir -p captures/run-001
PWRGOAL_CAPTURE_DIR="$PWD/captures/run-001" \
PWRGOAL_CAPTURE_START=1200 \
PWRGOAL_CAPTURE_INTERVAL=60 \
PWRGOAL_CAPTURE_COUNT=4 \
mame pwrgoal -rompath roms -autoboot_delay 0 \
  -autoboot_script mame/capture.lua
```

PowerShell:

```powershell
New-Item -ItemType Directory -Force captures/run-001 | Out-Null
$env:PWRGOAL_CAPTURE_DIR = (Resolve-Path captures/run-001).Path
$env:PWRGOAL_CAPTURE_START = "1200"
$env:PWRGOAL_CAPTURE_INTERVAL = "60"
$env:PWRGOAL_CAPTURE_COUNT = "4"
.\mame.exe pwrgoal -rompath roms -autoboot_delay 0 -autoboot_script mame/capture.lua
```

In PowerShell the environment settings persist in that terminal. Use another
directory when starting a new run. The script refuses to overwrite an existing
`session.json` or capture file.

`START` and `INTERVAL` count completed frames after the script starts. They are
decimal integers. Defaults are start 300, interval 30, count 8. Count is bounded
to 120 captures. The script stops capturing on a reset or save-state load, and
writes `complete.json` with its reason and completed count.

For a selected event, set `PWRGOAL_CAPTURE_MODE=manual`, enable MAME's Lua
console with `-console`, and call `powergoal_capture_now()`. This requests a
capture on the next completed frame. The same count limit applies.

## What each capture contains

| File suffix | CPU address | Length |
|---|---:|---:|
| `workram.bin` | `0x400000` | `0x20000` |
| `palette.bin` | `0x440000` | `0x08000` |
| `sprites.bin` | `0x600000` | `0x10000` |
| `playfields.bin` | `0x610000` | `0x0C000` |
| `text.bin` | `0x61C000` | `0x02000` |
| `characters.bin` | `0x61E000` | `0x02000` |
| `lines.bin` | `0x620000` | `0x10000` |
| `pivot.bin` | `0x630000` | `0x10000` |

The ranges come from
[`taito_f3_state::f3_map`](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3.cpp).
Reads use [`space:read_range(..., 8)`](https://docs.mamedev.org/luascript/ref-mem.html#address-space),
so file bytes follow ascending emulated addresses. Interpret multi-byte values
as big endian. A Power Goal palette entry occupies four bytes `xx RR GG BB`.
The Work RAM mirror at `0x420000` is omitted.

The JSON sidecar records the screen-frame number, relative-frame count,
emulated time, available CPU registers, exact file ranges and screenshot.
`session.json` records the MAME build and capture settings. A capture is complete
only when its JSON sidecar exists. Files left by an interrupted write may be
partial.

The callback uses
[`emu.add_machine_frame_notifier`](https://docs.mamedev.org/luascript/ref-common.html#emulator-interface).
MAME 0.276 exposes screen-frame number as a method; current documentation
describes a property. Both representations are accepted. PNGs use
[`screen:snapshot`](https://docs.mamedev.org/luascript/ref-devices.html#screen-device).

These are observations, not complete MAME save states. The F3 sprite buffering
and scanline effects mean the visible screenshot need not correspond directly
to the currently writable sprite list. Use adjacent frames and the renderer's
buffer timing when reconstructing assembled sprites or full screens.

For the supplied adjacent sequence, reconstruction from sprite RAM in frame
1559 matches every one of the 11,390 opaque reconstructed sprite pixels in
screen frame 1560. The next two pairs also match completely. This establishes
the one-frame sprite delay for these observations; the comparison data is in
`build/pwrgoal/frame-validation/comparisons.json`.

## Reproducible scenarios

Keep the ROM hashes, MAME version, initial NVRAM/EEPROM, configuration and input
sequence together. Use a fresh directory for configuration and NVRAM when
establishing a baseline. To record inputs, add `-record powergoal.inp`; replay
with `-playback powergoal.inp` from the same initial conditions. Input recording
does not independently guarantee replay equivalence. Compare captured RAM or
screens before treating two runs as the same scenario. MAME options are listed
by `mame -showusage` and in its
[command-line documentation](https://docs.mamedev.org/commandline/commandline-all.html).

For the first football experiments, record separate scenarios for standing
still, movement, a normal shot, and a supershot. Candidate player and ball fields
should explain repeated observations before they receive semantic names. A
candidate routine needs matching input/output state in the original game before
its translation can be called verified.

## Debugger commands

Start `mame pwrgoal -rompath roms -debug`. The following use explicit main-CPU
selection. Unprefixed debugger numbers are **hexadecimal**, while `#200` is
decimal. [Device and expression syntax](https://docs.mamedev.org/debugger/index.html).

```text
focus maincpu
dasm reset.asm,f2,140,1,maincpu
dasm inline-string-routine.asm,2684,100,1,maincpu
save workram.bin,400000:maincpu,20000
save palette.bin,440000:maincpu,8000
```

`dasm` is a linear disassembly; it does not identify data or recover function
boundaries. [Memory commands](https://docs.mamedev.org/debugger/memory.html).

A short trace can start at the observed main-loop entry:

```text
bpset 662:maincpu
g
trace main-tick.trace,maincpu,noloop
step #200
trace off,maincpu
```

The breakpoint pauses before that instruction. A trace captures execution,
whereas a static disassembly lists decoded bytes.
[Breakpoints](https://docs.mamedev.org/debugger/breakpoint.html) and
[trace/step commands](https://docs.mamedev.org/debugger/execution.html).

This watchpoint observes writes to the main-loop synchronization byte identified
in the program analysis:

```text
wpset 408116:maincpu,1,w
g
wplist
wpclear
```

Do not watch the entire Work RAM range during normal play; it will stop on a
large volume of unrelated accesses.
[Watchpoint commands](https://docs.mamedev.org/debugger/watchpoint.html).

The successful automated run used `-debugger qt` with Qt's offscreen platform and
`-debugscript captures/logic-001/probe.debug`. In the tested build,
`-debugger none` did not execute the debugger script. The saved `debug.log`
confirms the breakpoint, register values and bounded stepping.

## Trace observed gameplay code

`mame/trace_window.lua` requests a debugger stop at `PWRGOAL_TRACE_FRAME`
(default 1560). Its `trigger.json` distinguishes the PC seen at the frame
callback from the point at which the CPU next stops. An accompanying debugger
script starts a trace, executes a fixed step count, stops tracing, and exits.
The recorded invocation is in `captures/gameplay-trace-001/run.json`; the
debugger commands are in that directory's `probe.debug`.

The debugger stopped in IRQ2 at `0x0005F8`, after the callback observed the
main wait loop at `0x00023A`; the first recorded trace instruction is `0x0005FE`.
It records exactly 100,000 instructions, reaching
2,367 distinct PCs between `0x000230` and `0x03C8EC`. These provide verified
instruction starts for subsequent static analysis. They do not all denote
function entries, and one short demo trace cannot establish whole-game coverage.

To index another trace:

```bash
python3 mame/summarize_trace.py your-gameplay.trace captures/your-new-index
```

The output contains the unique instruction starts and observed call-successor
pairs. A successor can be an interrupt entry if an interrupt intervenes; verify
the call instruction and control flow before naming it as a called function.
