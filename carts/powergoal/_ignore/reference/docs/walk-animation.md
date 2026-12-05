# Ordinary walking, kicking and stationary sprite families

The ordinary walking animation is now executable in C, independently compared
with the original instructions, and checked against a complete visible pose
traversal in an input-driven MAME match. Its original sprite frames are exported
in native RGBA atlases together with the ordinary ground-kick, reversal and
stationary families needed by the player controller.

This is the speed-dependent path around `0x17102`. The earlier close-up running
path at `0x1660c`, documented in [animations.md](animations.md), has a different
phase layout and fixed two-update timing. They remain separate implementations.

## The ordinary walking kernel

[`logic/recovered_walk_animation.c`](../logic/recovered_walk_animation.c)
reconstructs the instruction span `0x17116` through `0x1716c`, stopping before
the jump to the renderer at `0x1716e`. Projection, visibility checks and the
outer actor scheduler run before this span in the original game.

| Input or state | Original location | Meaning |
|---|---|---|
| Phase | Actor word `+0x58` | Counter used to choose the walking pose |
| Speed | Actor word `+0x88` | Signed speed input to the animation increment |
| Facing | Actor word `+0x5e` | Smoothed display direction |
| Graphic base | Caller `D5.w` | Selected family and level of detail |
| Phase limit | Caller `D6.w` | Normally `0x50`, or 80 |
| Event enable flag | Bit 6 of actor byte `+1` | Enables the two phase-linked sound requests |
| Last sound phase | Shared byte `0x410842` | Suppresses repeated requests while a pose is held |

The update is:

```text
effective_speed = max(signed_speed_word, 10)
next_phase = (phase + (effective_speed >> 3)) modulo 65536
if next_phase >= unsigned_phase_limit:
    next_phase = 0
pose_offset = next_phase & 0x78
graphic_id = graphic_base + pose_offset + quantized_facing
```

The addition wraps as a 16-bit word before the unsigned limit comparison. On
crossing the phase limit, the code resets to zero and discards the overshoot.
It does not subtract 80 or take a remainder. A negative signed speed uses the
minimum increment of one. This remains the behavior if the routine is called
at zero speed, but the normal stationary game states select other routines;
the host must not animate walking merely because the player is still present.

Direction rounding adds `0x10` to the low facing byte with byte wrap, retains
the high byte, then shifts the complete word right five bits. Normal facing
values occupy the low byte. The C implementation preserves the entire guest
word contract, including boundary values outside ordinary gameplay.

With limit 80 there are ten poses, each occupying eight phase units. Direction
is the inner index: `base + pose * 8 + direction`. Speed 32 increments phase by
four and holds each pose for two updates. Speed 28 increments by three and
produces a 27-update cycle, with pose durations
`3, 3, 2, 3, 3, 2, 3, 3, 2, 3` when starting at phase zero. Actual acceleration,
deceleration and visibility gating can change the observed timing each update.

This counter is linked to the requested movement speed, not to a newly measured
Euclidean distance. The field-player movement routine at `0x16f38` reads the
same `+0x88` speed and `+0x5c` movement direction. The wrapper at `0x16f30` then
smooths the displayed facing at `+0x5e`. Field clamping, state transitions and
the renderer's visibility branches can make movement and visual updates differ.
The player module owns that surrounding behavior.

### C API

```c
uint16_t powergoal_walk_animation_tick(
    uint16_t *phase,
    uint16_t speed_word,
    uint16_t facing_word,
    uint16_t graphic_base,
    uint16_t phase_limit,
    uint8_t actor_flags1,
    uint8_t *shared_sound_phase,
    uint16_t *sound_command);
```

It updates `phase` and the shared event byte, returns the original graphic ID,
and sets `sound_command` to zero, `0x65` or `0x66`. All pointers must be valid.
The shared event byte belongs to the game context rather than an individual
actor. A native host should feed nonzero requests into the reconstructed sound
module; the sound module still applies the original audio guards.

The corresponding Python function is `advance_walk` in
[`powergoal/walk_animations.py`](../powergoal/walk_animations.py). It returns
the new phase, graphic ID, shared sound byte and requested sound ID.

## Independent original-instruction comparison

[`scripts/validate_walk_animation.py`](../scripts/validate_walk_animation.py)
compares the compiled C function with the original MC68020 instructions in
Unicorn 2.1.4. **All 63,720 cases pass.**

| Case group | Cases | Coverage |
|---|---:|---|
| Phase, speed and event conditions | 31,200 | Every phase 0–79, speeds 0–64, enabled/disabled sound flag and three shared-byte states |
| Direction and detail selection | 24,576 | All 256 angle bytes with representative phase boundaries, speeds and all four ordinary graphic bases |
| Raw word boundaries | 1,800 | Signed speed limits, word-addition overflow, unusual phase limits, high facing bytes and graphic-ID wrap |
| Shared event-byte combinations | 6,144 | Every shared-byte value at both event poses and non-event poses, including unrelated flag bits |

The comparison checks the phase word, graphic ID, shared event byte, original
sound-call argument sequence, unchanged remaining actor bytes and restored stack
pointer. All 80,904 executed writes remain within the expected actor phase,
shared byte and temporary stack slots.

The original sound routine is entered at `0x1886`. Its real early-return guard
is enabled in these test states, so its original instructions return without
executing the separate packet writer. A code hook observes the real argument
at `SP+4`; no instruction or register return value is substituted. There are
3,668 observed requests for `0x65` and 2,060 for `0x66`. This proves event
selection and the caller boundary, while packet generation belongs to the
separate audio comparison.

The source program, tested instruction span and reconstructed C file hashes are
recorded in
[`original-instruction-validation.json`](../build/pwrgoal/walk-animations/original-instruction-validation.json).
Registers used only as scratch outputs, CPU flags, cycle timing, the projection
routine and actor scheduling are outside this bounded comparison.

## Visible controlled-match verification

The fresh capture `captures/walk-controlled-001` runs the original game with
normal input ports and the established EEPROM seed. It holds Right from frame
2500 through 2680 and records every frame from 2550 through 2690. The resolved
scenario, exact command, initial NVRAM hashes and completion receipt are retained
in that directory. No game RAM or CPU registers were changed for this capture.

The checked window is actor `0x4123c8`, frames **2568 through 2596**. It covers
acceleration from speed 14 to 28, all ten walking poses and the reset of the
phase counter to zero. Facing 128 selects direction 4. The normal LOD-2 base is
`0x1381`, giving IDs `0x1385, 0x138d, …, 0x13cd`.

[`scripts/validate_walk_capture.py`](../scripts/validate_walk_capture.py) checks
each of the 29 updates against both C and Python, including the shared sound
phase. It then assembles the selected graphic directly from ROM tile lists and
compares it with a complete native block reconstructed from the captured sprite
descriptors. All 29 native pose comparisons pass.

Finally, the verifier identifies which block owns each pixel after sprite
overlap and compares the selected player's unoccluded sprite pixels with the
following MAME screenshot. **All 16,772 RGB comparisons match exactly.** The
one-frame offset follows the already verified F3 sprite buffering. Other
sprites and playfield mixing are not claimed as a complete screen reconstruction
in this experiment.

The state and pixel results are in
[`runtime-validation/validation.json`](../build/pwrgoal/walk-animations/runtime-validation/validation.json).
The original native poses and their actual per-update speed/facing metadata are
exported under `runtime-validation/captured-walk-sequence`. That animated PNG
plays the captured sequence once. It is not presented as a universal fixed-speed
loop. The separate atlas directory contains a clearly labeled ROM-derived
constant-speed example for speed 28.

The phase-linked requests are also observed independently in the original
game's audio path. The definitive
[`sound-commands/event-map.json`](../build/pwrgoal/sound-commands/event-map.json)
contains twenty calls each for IDs `0x65` and `0x66`, all returning to `0x1715e`,
and matches them to twenty actual sound-ring publications each. See
[sound-commands.md](sound-commands.md) for that separate capture and its scope.

## Native sprite atlases

The atlas manifest is
[`atlases/atlases.json`](../build/pwrgoal/walk-animations/atlases/atlases.json).
The [offline family browser](../build/pwrgoal/walk-animations/index.html) selects
family, direction, detail level and individual pose, with playback for the known
timing. It embeds its small frame lookup and loads only local PNGs, so it also
works without an HTTP server.
Four PNG pages retain original pixel resolution and transparent padding. The
export uses the actual palette from capture frame 2580 and actor render word 6.
That is a particular observed uniform/palette choice, not every team's colors.

| Family | Base table | Poses per direction | LOD entries | Timing |
|---|---:|---:|---:|---|
| Ordinary walk | `0x156ca` | 10 | 4 | Speed-dependent phase counter |
| Ground-kick charge | `0x159cc` | 4 | 4 | 2, 2, 2, 3 updates from the original coroutine table |
| Ground-kick follow-through | `0x159c4` | 6 | 4 | 3, 7, 5, 5, 5, 5 updates |
| Direction reversal | `0x15332` | 4 | 3 | 3 updates per pose |
| Stationary hold | `0x15500` | 1 | 4 | Held until state selection changes |
| Alternate stationary hold | `0x15508` | 1 | 4 | For actor IDs `0x13` and `0x1e` |
| Stationary cycle | `0x15564` | 2 | 4 | 19 updates per pose |
| Stationary near-ball cycle | `0x155c4` | 3 | 4 | 17 updates per pose |

All families have eight directions. There are **960 pose entries and 928 unique
graphic IDs**. The reversal table's LOD entries 1 and 2 share the same 32 IDs;
the manifest's ID lookup points to one equivalent atlas location. Other families
provide four LOD entries. Reversal has only three and must not be indexed with
an invented fourth entry.

The ordinary walk bases are `[0x0abe, 0x0df2, 0x1381, 0x1980]`. For the ordinary
walking draw caller, a nonzero global detail selection with projected depth
below `0x20000` switches to entry 3. Other renderer paths make their own selection.
The pilot's interactive host uses entry 2 explicitly and describes its camera
and field presentation as simplified.

Each JSON graphic record includes:

```text
graphics[String(graphic_id)]
  atlas: PNG filename
  rect: [x, y, width, height]
  anchor: [anchor_x, anchor_y]
  family, lod, pose, direction
  original record and tile-list addresses
  tile IDs, palette bank and native RGBA hash
```

To place a pose at projected origin `(px, py)`, draw its atlas rectangle at
`(px - anchor_x, py - anchor_y)`. Scale the anchor with the image if scaling is
used. Keeping the original anchor prevents feet or body positions from jumping
when a pose has different dimensions or transparent padding. Use nearest-neighbor
sampling to preserve the original pixels.

`manifest.ball` uses the same rectangle and anchor convention for `ball.png`.
It is original graphic `0x295`, tile 77088, with a 16 × 16 image and anchor
`(8,8)`. This graphic previously matched a native ball block in the original
capture. The current host uses one ball image; the original ball's four rotation
phases, direction-dependent selection and full LOD rendering are not implemented
by this atlas exporter.

`packing-validation.json` verifies that every lookup rectangle has exactly the
RGBA hash recorded before atlas packing. The detailed original-game pixel check
applies to the ten ordinary walking poses in the observed direction and palette.
Kick, reversal and stationary frames are source-derived exports; their complete
visible timing cycles have not been independently certified by this graphics
module. Their controller state logic is handled by the player reconstruction.

## Ground-kick and reversal event boundaries

The ordinary ground-kick path uses `0x159d4`, `0x159ea` and `0x159f4` for its
strength variants. The optional charge uses the four countdown words at
`0x15af8`. The generic coroutine at `0x17322` yields one update before each
`DBRA`, so those words describe 2, 2, 2 and 3 executed updates. Following
release, the six words at `0x15b02` describe 3, 7, 5, 5, 5 and 5 updates.
Pose offsets advance by eight to retain the eight facing alternatives.

The actual ball-release helper at `0x15a54` runs before the follow-through
sequence is drawn. It positions the ball in front of the actor, requests sound
`0x69`, and selects the corresponding original ground-kick function. The supplied
`ball-control-kick-001` debugger observation entered `0x2afb4` with return
address `0x15af0`, confirming this concrete ordinary-kick path. A short release
can skip the charge sequence; the atlas does not force all four charge poses
before every shot.

Reversal captures the original facing in actor word `+0x98`, and its images use
that saved value rather than the changing `+0x5e` facing. The controller's
`render_facing` event preserves this distinction. Its three base words are
`[0x0bd4, 0x14dc, 0x14dc]`; four poses use offsets 0, 8, 16 and 24.

The two idle counters differ subtly. The two-pose cycle reloads byte `+0xab`
with 18 and does not decrement it on that same update, giving 19 updates per
pose. The three-pose near-ball cycle reloads `+0xad` with 17 and immediately
decrements it, giving 17 updates per pose. The player controller chooses the
appropriate stationary path and keeps those byte counters separate from the
walking phase word.

## Reproduce

Run from the project directory after reconstructing the program and graphics.
The exporter and runtime comparison use Python's standard library; the latter
also compiles the C kernel. The independent instruction comparison additionally
requires `unicorn==2.1.4`.

```bash
python3 -m powergoal.walk_animations \
  --rom build/pwrgoal/regions/maincpu.bin \
  --sprite-indices build/pwrgoal/assets/sprites/tiles.indices.bin \
  --palette captures/walk-controlled-001/frame-002580-palette.bin \
  --out build/pwrgoal/walk-animations/atlases \
  --render-word 6 \
  --gallery-dir build/pwrgoal/walk-animations

python3 scripts/validate_walk_animation.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/pwrgoal/walk-animations/original-instruction-validation.json

python3 scripts/validate_walk_capture.py \
  --capture-dir captures/walk-controlled-001 \
  --rom build/pwrgoal/regions/maincpu.bin \
  --sprite-indices build/pwrgoal/assets/sprites/tiles.indices.bin \
  --out build/pwrgoal/walk-animations/runtime-validation \
  --first 2568 --last 2596

python3 scripts/validate_walk_atlases.py \
  --atlases build/pwrgoal/walk-animations/atlases

python3 -m unittest discover -s tests -p 'test_walk_animations.py'
```

The Python atlas API is
`export_walk_atlases(rom, sprite_indices, palette_dump, output_dir, render_word=6)`.
Inputs are reconstructed CPU ROM bytes, decoded sprite indices at one byte per
pixel, and a real 32,768-byte palette dump in CPU address order. The returned
dictionary is the same metadata written to `atlases.json`.

All timings retain game-update counts and the exact F3 clock fraction
`1667875 / 28296 Hz`, approximately 58.94384365 Hz, from the pinned MAME driver
referenced in [animations.md](animations.md). These kernels and atlases do not
replace the complete actor-selection system, camera, scheduler, collision
responses, goalkeeper logic or remaining animation states.
