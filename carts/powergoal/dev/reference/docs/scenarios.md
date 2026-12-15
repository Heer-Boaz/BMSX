# Controlled gameplay scenarios

`scripts/run_scenario.py` and `mame/scenario.lua` run explicit input events with
isolated configuration and NVRAM directories. Inputs use MAME's digital
`ioport_field:set_value()` API. The runner does not write game RAM.

## Captured scenarios

| Directory | Observation |
|---|---|
| `captures/scenario-probe-002` | Credits, Ace selection, team selection, Italy–Iraq kickoff and later a goal |
| `captures/scenario-player-right-001` | Input Right held for 90 frames; every frame 3070–3220 captured |
| `captures/scenario-player-idle-001` | Same initial state and inputs, except Right is not pressed |
| `captures/scenario-player-right-early-001` | Earlier Right input at frames 2500–2590, with every frame 2480–2620 captured |

The named Right scenarios describe inputs, not an assertion that the controlled
player walks on every frame. Game state and possession can change which actor
is controlled and what a direction does. At the later capture the player marker
is over the goalkeeper; the earlier capture shows a fielder's Ace action.

The paired later runs are byte-for-byte identical across the full 128 KiB work
RAM for every captured frame 3070–3101. Right is applied after completed
frame 3100 and becomes visible in the game's sampled input state at frame 3102.
The first differences include the input state and one byte at `0x412df1`.
`captures/scenario-comparison.json` records per-frame difference counts.

These observations establish a controlled comparison for this scenario.
They do not assert that every other MAME run, input sequence or NVRAM state
will be identical.

## Run

From the project directory, with MAME installed and the ROM in `roms/`:

```bash
python scripts/run_scenario.py \
  --mame mame --rom-dir roms \
  --scenario mame/scenarios/player-right-early.lua \
  --out captures/new-player-right-run \
  --nvram-seed captures/nvram-seed-001 --sound
```

The seed directory contains a `pwrgoal/` directory with the original initial
EEPROM used for these scenarios. The runner copies it into an isolated output
directory and records each initial file's SHA-256. It also records the command,
source and resolved-scenario hashes, runner hashes, exit code and completion
reason.

`--sound` enables the emulated sound output and writes its mixed audio to WAV.
Changing this option or the initial NVRAM is a different scenario configuration.
The successful controlled-match captures use sound enabled.

## Replay a frozen plan

Each new run writes **`scenario-resolved.lua`** before applying any scenario
events. This is a standalone Lua `return` table containing the complete resolved
plan, including events inherited through `dofile()` and subsequent edits to
those events. It has no dependency on the original source files. Strings,
numbers, booleans, array indices and empty tables are preserved as Lua data.
Plans must contain plain data tables rather than metatables or cyclic objects.

Replay that file with the same ROM, MAME and runner versions, initial NVRAM and
sound configuration:

```bash
python scripts/run_scenario.py \
  --mame mame --rom-dir roms \
  --scenario captures/new-player-right-run/scenario-resolved.lua \
  --out captures/replayed-player-right-run \
  --nvram-seed captures/nvram-seed-001 --sound
```

Use the **initial** NVRAM seed, not the output run's NVRAM directory, which the
game can modify. `run.json` records the resolved snapshot's filename and
SHA-256 separately from the top-level source hash. The source copy
`scenario-source.lua` is retained for inspection; the resolved snapshot is the
file to replay. It freezes the scenario data, not the emulator or game version.

The older controlled-match captures predate this addition. Their resolved plans
remain recorded in `scenario.json`; the new executable snapshot is produced by
new runs and by the focused validation capture below.

## Frame convention

For completed screen frame F:

1. Observe registers, input-state bytes and selected ball-record fields.
2. Save requested RAM/PNG captures.
3. Apply each input event named frame F once, in its listed order.

Frame 0 follows the same convention. Its events are applied only in the actual
frame-0 callback, after observation, without an extra application during script
initialization. If an event requires frame 0 but the first callback arrives
later, the run stops with `missed_frame_zero` rather than silently dropping it.

The input can appear in the game's sampled bytes on a later frame. The actual
delay is measured from `frame-state.csv`, not assumed. Digital fields are
set active with 1 and inactive with 0; MAME applies the underlying active-low
hardware convention.

The scenario files specify an exact end frame. The independent
`--seconds-limit` is a fallback bound if the script fails to finish. A successful
process exit by itself is insufficient: `complete.json` must say
`scenario_complete`.

## Outputs

- `scenario.json`: resolved plan, MAME build, input mapping and capture phase.
- `scenario-resolved.lua`: standalone executable snapshot of the resolved plan.
- `scenario-source.lua`: copy of the selected top-level source for inspection.
- `events.jsonl`: applied input events with completed-frame numbers.
- `frame-state.csv`: observation at every completed frame.
- `frame-NNNNNN-workram.bin`: full address-ordered work RAM.
- `frame-NNNNNN-sprites.bin` and `-palette.bin`: sprite/palette data.
- `frame-NNNNNN-screen.png` and `.json`: screen and register/time metadata.
- `checkpoint.sta`: actual MAME save state, when requested by the plan.
- `run.json`: process and initial-configuration receipt.

## Focused runner verification

`scripts/validate_scenarios.py` checks the two runner contracts in real MAME:

```bash
python scripts/validate_scenarios.py \
  --mame mame --rom-dir roms \
  --out captures/new-runner-validation \
  --report build/pwrgoal/scenarios/new-runner-validation.json
```

The recorded MAME 0.276 check passed in
`captures/scenario-runner-validation-001/`, with its report at
`build/pwrgoal/scenarios/runner-validation.json`. Each run observes frames
0, 1, 2 and 3. Right is pressed exactly once at frame 0 and released exactly
once at frame 2. The original source loads a separate shared plan. Both input
source files are deleted before replaying the generated snapshot.

Replay still completes with the same plan and snapshot bytes. All ten compared
output files are byte-for-byte identical: event log, per-frame state CSV, and
Work RAM, sprite RAM, palette RAM and PNG captures at frames 0 and 2. This
checks the runner's event timing and frozen-plan behavior; it does not extend
the game's movement, animation or audio validation.

The first exploratory run, `scenario-probe-001`, stayed on the world-map join
screen. It is not used as successful gameplay evidence. The successful scenario
changes start timing, sound configuration and initial EEPROM, so the pilot
does not attribute that difference to just one of these changes.

The underlying documented APIs are:

- <https://docs.mamedev.org/luascript/ref-input.html#i-o-port-field>
- <https://docs.mamedev.org/luascript/ref-core.html#running-machine>
