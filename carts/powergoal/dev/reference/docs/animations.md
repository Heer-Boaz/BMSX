# Original animation recovery

The pilot now contains a complete original running-animation family, its frame
selection logic in readable C and Python, and one fully checked visible cycle.
The frames are assembled from the game's original tile lists. The sequence and
durations come from original program instructions. The runtime captures provide
an independent check of those results.

Open [`build/pwrgoal/animations/index.html`](../build/pwrgoal/animations/index.html)
for the gallery. The strongest single example is
[`fielder-run-01660c-facing7/animation.png`](../build/pwrgoal/animations/fielder-run-01660c-facing7/animation.png),
an animated PNG with ten original poses. Individual PNG frames, a contact sheet
and machine-readable metadata are in the same directory.

## Coverage and evidence

| Recovered item | Amount | Evidence and scope |
|---|---:|---|
| Composite graphic records | 9,987 contiguous records | Original renderer format at `0x002f80`; catalog includes dimensions, tile IDs, offsets and ROM addresses |
| Running family at `0x01660c` | 8 directions, 10 poses each: 80 pose entries | Original frame-selector instructions; direction 7 has a complete visible runtime check |
| Keeper tables at `0x0218ac` through `0x021914` | 6 sequences, 8 facing offsets each: 48 clips and 216 pose entries | Original table references and sequence interpreter; dedicated visible-cycle checks remain pending |
| Original instructions against reconstructed C | 5,120 cases | All valid running phases, both valid countdown values and every eight-bit direction angle |
| Visible running cycle | 20 updates, 10 poses | Actor state, original native sprite blocks and every opaque sprite-layer pixel match the captured game |
| Keeper sequence `0x021914` timing | 43 transitions | Actor state matched while this keeper was offscreen; this does not verify its visible pose rendering |

There are **56 distinct exported clips and 296 pose entries** across the two
families. The extra `keeper-run-021914-facing3` directory is a convenience copy
of one of the 48 keeper clips; it is excluded from those totals. Pose entries
are references in recovered sequences, not a claim that every RGBA image is
unique. Composite records are also not animation sequences: the same record can
appear in several states or use different runtime palette selections.

The catalog stops at the first record that fails the recovered format checks:
ID `0x2703`. IDs `0x0000` through `0x2702` occupy bytes `0x80000` through
`0x93817`. This establishes a contiguous catalog for this renderer; it does not
identify every game's state, animation or alternate rendering path.

## The recovered running player

The original path starts at `0x01660c`. It maintains two bytes in an actor record:

| Actor offset | Width | Meaning in this path |
|---|---:|---|
| `+0xac` | byte | Pose phase, normally 0 through 9 |
| `+0xad` | byte | Countdown, normally 0 or 1 after an update |
| `+0x5e` | word | Direction angle; the tested contract uses an eight-bit value in its low byte |
| `+0x20` | word | Runtime palette variant and reflection flags, consumed by the draw helper |

At a zero countdown, the code reloads 2 and advances the phase. It then decrements
the countdown and selects the graphic to draw. Thus the counter changes
**before drawing**, and each pose lasts two executed updates. Ten poses form a
20-update loop.

The direction selector adds `0x10` to the low angle byte with eight-bit wrap,
then shifts right five bits. The selected graphic is:

```text
direction = ((angle + 0x10) modulo 256) >> 5
graphic_id = 0x1bd4 + direction * 10 + phase
```

The implementation is in
[`logic/recovered_animation.c`](../logic/recovered_animation.c), with its public
contract in [`logic/recovered_animation.h`](../logic/recovered_animation.h).
`powergoal_run_animation_tick(state, direction_angle)` updates the state and
returns the graphic ID. It does not choose when an actor enters or leaves this
state, move the actor, select its palette or submit its sprites. Those belong to
the surrounding game logic. The equivalent Python function is
`powergoal.animations.advance_fielder_run`.

The bounded original instruction listing is retained in
[`logic/recovered_animation_original.asm`](../logic/recovered_animation_original.asm).
The original byte comparison is signed. The C condition
`phase >= 10 && phase < 128` preserves that behavior for every byte pattern
without implementation-defined signed narrowing. The original-instruction
comparison is intentionally scoped to the normal phase domain 0 through 9.
A separate C/Python agreement test covers all 256 phase bytes, countdown values
0, 1 and 255, and all 256 angles: **196,608 combinations**. Agreement between two
transcriptions is useful, but is a different kind of evidence from executing
the original ROM instructions.

### Independent instruction check

[`scripts/validate_animation.py`](../scripts/validate_animation.py) executes the
original bytes from `0x1660c` and stops at `0x1664a`, immediately before the
renderer call. It uses Unicorn 2.1.4 configured as an MC68020 and compares them
with the compiled C function. It tests:

```text
10 phases × 2 countdown values × 256 angles = 5,120 cases
```

All cases agree on both state bytes and the low-word graphic ID in D0. The whole
256-byte actor record remains unchanged except for those two fields. All
10,496 executed memory-write events lie at actor offsets `+0xac` and `+0xad`.
There are no unmodeled dependencies in this bounded span under the stated
eight-bit-angle contract. Registers used as scratch outputs, CPU flags, cycle
timing, the renderer and the scheduler are outside this comparison.

The report records the original program and instruction-span SHA-256 hashes:
[`original-instruction-validation.json`](../build/pwrgoal/animations/original-instruction-validation.json).
The verified program's first MiB has SHA-256
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

### Complete visible runtime check

`captures/animation-attract-001` contains every completed frame from 1500 through
1619 of an unmodified MAME 0.276 attract-mode run. Its `run.json` records the
invocation and initial EEPROM source. Use captures from this same run together;
equal frame numbers from differently configured runs do not establish equal
game state.

Actor `0x4123c8` executes the recovered running path. During the checked cycle,
its angle is 224, selecting direction 7, and its render word is zero. Frames
1504 through 1523 cover phases 0 through 9, each twice; frame 1524 returns to
the starting phase and countdown. Their graphic IDs are `0x1c1a` through
`0x1c23`.

[`tools/verify_animation_capture.py`](../tools/verify_animation_capture.py)
checks three linked facts for all 20 updates:

1. The observed actor phase and countdown agree with both C and Python updates.
2. The graphic assembled directly from the ROM exactly matches an original
   native sprite block reconstructed from the captured sprite descriptors.
3. Every nontransparent pixel in the reconstructed sprite layer matches the
   screenshot from the following frame, accounting for the observed F3 sprite
   buffer delay.

All checks pass. The last comparison covers **113,837 exact RGB pixel matches**
across the 20 complete sprite layers, including other visible sprites in those
layers. It is not a claim that 113,837 pixels belong only to the selected player.
The detailed report is
[`fielder-run-validation/validation.json`](../build/pwrgoal/animations/fielder-run-validation/validation.json).
This verifies the complete cycle, including its loop boundary, for this
direction, palette and captured situation.

## Composite graphics, palette and timing

At `0x80000`, the original renderer indexes eight-byte records using a graphic
ID. Each record contains a control word, signed-byte X and Y anchor offsets,
and a long pointer to a tile list. That list begins with three words:

```text
columns_minus_one
rows_minus_one
count_code = columns * rows - rows_minus_one
```

The following tile IDs are in column-major order. Tile data at or above address
`0x0d87be` uses the upper sprite bank. The exporter preserves each tile's source
word address and position. It applies the original reflection controls and
runtime palette selection, then normalizes each pose onto a shared canvas using
its original anchor. The checked player clip has a 128 × 192 canvas and an
anchor at `(64, 176)`.

Palette colors come from an actual 32,768-byte capture of palette RAM in CPU
byte order, with entries `xx RR GG BB`. The record's palette byte is adjusted by
four times the actor render word's low byte, with byte wrap. The F3 sprite pen
mask and palette-index construction remain explicit. A single captured palette
does not establish the correct colors for every team, scene or visual effect.
The checked cycle uses its observed palette; the other exported clips use the
same palette snapshot and are labeled accordingly.

As a second graphics check, 20 of 20 native blocks from the earlier attract
capture were reproduced from composite records, cropping blank tile padding
that the sprite renderer omits. Some records are reflected equivalents and
therefore have more than one matching record/flag combination. These alternatives
are retained in
[`graphic-validation.json`](../build/pwrgoal/animations/graphic-validation.json).

Timing follows the exact frame clock specified by the pinned MAME F3 driver:

```text
26,686,000 / 4 / 432 / 262 = 1,667,875 / 28,296 Hz
                         ≈ 58.94384365281312 Hz
```

Two ticks are approximately 33.9306003 milliseconds, and the 20-tick cycle is
approximately 0.339306 seconds. JSON retains integer tick counts and the exact
clock fraction. Animated PNG delay fields store a close rational approximation
within their format limits. Playback in a browser is a convenient preview;
the integer tick schedule is the authoritative exported timing.

Source: the versioned
[`taito_f3_state::f3` screen setup](https://github.com/mamedev/mame/blob/639adca12184cbbf9d4e4f073d0b05d265af0d49/src/mame/taito/taito_f3.cpp)
and its local copy in `reference/mame/taito_f3.cpp`. ROM control-flow evidence is
in the program disassembly and the bounded instruction comparison above.

## Keeper sequence interpreter

The separate interpreter at `0x0228e2` uses a 24-bit-masked sequence pointer at
actor `+0xe6`, a signed frame-index word at `+0x58`, and a countdown word at
`+0x5a`. Each sequence entry has two words: countdown and graphic ID. The word
at actor `+0xec` adds a facing offset to the selected graphic.

This path **draws before decrementing** the countdown. On a borrow, it advances
the sequence. A graphic ID of `0xffff` loops to the first entry. ID zero sets
the frame index to -1 and countdown to zero for the caller's state handling.
A stored countdown of 2 therefore lasts three updates in this interpreter.
Its semantics differ from the running-player path.

| Sequence address | Poses per facing | Stored countdown | Cycle ticks |
|---|---:|---:|---:|
| `0x0218ac` | 3 | 15 | 48 |
| `0x0218bc` | 3 | 15 | 48 |
| `0x0218cc` | 3 | 10 | 33 |
| `0x0218dc` | 6 | 2 | 18 |
| `0x0218f8` | 6 | 2 | 18 |
| `0x021914` | 6 | 2 | 18 |

All six tables terminate with the loop sentinel. The exporter provides facing
offsets 0 through 7 for each. The original keeper-state code references these
tables; that is stronger than treating arbitrary ROM words as guessed animation
records. The sequence interpreter and metadata are implemented in
`read_sequence`, `advance_sequence` and `export_sequence` in
[`powergoal/animations.py`](../powergoal/animations.py).

For keeper actor `0x412dc8`, 43 consecutive transitions match sequence
`0x021914` during frames 1500 through 1543. Its draw coordinates put it offscreen
in this observation. Consequently
[`keeper-timing-validation.json`](../build/pwrgoal/animations/keeper-timing-validation.json)
claims only counter-timing validation. No keeper clip is labeled as a complete
visible runtime match.

Animation routines also depend on caller scheduling. A controlled match
capture, for example, holds a pose while awaiting input. Reading the table alone
does not tell when a game state pauses the interpreter, switches a sequence or
triggers a sound. That outer state machine remains part of the reconstruction.

## Reproduce the exports and checks

Run these commands from the project directory after reconstructing the ROM
regions and sprite indices. The gallery generator uses Python's standard
library. The runtime comparison also needs a C compiler. The original-instruction
comparison additionally needs `unicorn==2.1.4` importable by Python.

```bash
python3 tools/recover_animations.py \
  --rom build/pwrgoal/regions/maincpu.bin \
  --sprite-indices build/pwrgoal/assets/sprites/tiles.indices.bin \
  --palette captures/animation-attract-001/capture-005-frame-000001504-palette.bin \
  --out build/pwrgoal/animations

python3 tools/verify_animation_capture.py \
  --capture-dir captures/animation-attract-001 \
  --rom build/pwrgoal/regions/maincpu.bin \
  --sprite-indices build/pwrgoal/assets/sprites/tiles.indices.bin \
  --out build/pwrgoal/animations/fielder-run-validation \
  --first 1504 --ticks 20

python3 scripts/validate_animation.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/pwrgoal/animations/original-instruction-validation.json

python3 -m unittest discover -s tests -p 'test_animations.py'
```

Run the gallery generator again after the runtime comparison to incorporate the
verified status. It only promotes the direction-7 clip if the existing report
passes and the generated native graphic hashes match the observed hashes. A
different palette therefore does not inherit the same pixel-validation claim.

The Python export API is:

```python
export_fielder_run(
    rom, sprite_indices, palette_dump, output_dir,
    direction=7, render_word=0, screen_flip=True, pen_mask=63,
)

export_sequence(
    rom, sprite_indices, palette_dump, sequence_address, output_dir,
    frame_offset=0, render_word=0, screen_flip=True, pen_mask=63,
    label=None,
)
```

Inputs are reconstructed CPU ROM bytes, decoded 16 × 16 sprite indices at one
byte per pixel, and a real palette-RAM dump. Each export returns the same
metadata written to `animation.json`: frame/graphic IDs, original addresses,
tile placements, flags, palette hash, original anchors, per-pose tick durations,
and normalized-image hashes.

## What remains

This is one proven animation family plus six recovered keeper tables. Ordinary
distance-dependent walking, kicking, tackles, goalkeeper transitions, supershots,
celebrations, UI animation and cinematic states use additional paths. Their
state transitions, timing, palette changes and sound triggers have not all been
reconstructed. In particular, the regular walking routine near `0x017102` is
speed-dependent and should not be replaced with this fixed two-tick running
loop. The catalog and validated composition pipeline provide a basis for
recovering those paths without guessing their sprite assembly.
