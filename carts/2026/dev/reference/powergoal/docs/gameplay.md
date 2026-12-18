# Recovered actor movement and ball physics

This milestone adds **three executable C routines** from the supplied Power Goal
2.5O program: actor movement, one ball integration step, and the ball update that
also computes eleven future positions. The implementation is
`logic/recovered_movement.c`, with its public contract in
`logic/recovered_movement.h`. It has passed **10,428 differential cases** against
the original MC68020 instructions. Separate before/after captures from MAME
confirm one real actor movement and one real ball integration step.

This is a recovered portion of gameplay. Player selection, the full controller,
AI, possession, kick creation, collision responses, scoring and special-shot
states are still outside these three routines. The unknown flag meanings below
are intentionally left unnamed.

## Evidence and program version

All game addresses in this document refer to the reconstructed main CPU program
for **Taito Power Goal, version 2.5O, 1994/11/03**, and its live Work RAM. The
populated program is 1 MiB, SHA-256:

```text
3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
```

The validator rejects a different program checksum. The source of the gameplay
facts here is the supplied program, its actual disassembly, and the captures
listed below. Ghidra pseudocode was a navigation aid; the C arithmetic and
state changes were checked against instructions and execution.

| Reconstructed C entry | Original entry | What the contract includes |
|---|---:|---|
| `powergoal_move_actor` | `0x023448` | Store speed; update one actor's X and Y coordinates |
| `powergoal_step_ball` | `0x02ad4e` | Gravity, vertical integration, ground correction, bounce, ground drag, curvature and horizontal displacement |
| `powergoal_update_ball` | `0x02ace4` | One actual ball step, state writeback, ground bookkeeping, eleven further predicted XYZ triples |

The first entry is observed in the goalkeeper's steering path: a call at
`0x01c32e` returns to `0x01c332`, with actor pointer `A2=0x412dc8`. The ball
handler at `0x02a40c` loads `A2=0x413b48`; its caller increments the ball age at
`0x02a410`. The recovered ball wrapper itself does not advance the stored age.

## Object layout established so far

Live player records occupy **22 slots with a 0x100-byte stride**, from
`0x4123c8` through `0x4138c8`. The first team's ten field players begin at
`0x4123c8`; its goalkeeper is at `0x412dc8`. The second team's ten field players
begin at `0x412ec8`; its goalkeeper is at `0x4138c8`.

The ball collision traversal at `0x02aa74` selects field-player bases
`A5+0x23c8` and `A5+0x2ec8`; the inner loop starts with counter 9 at
`0x02aa9c` and advances its actor pointer by 0x100 at `0x02ac02`. Live captures
provide the complementary goalkeeper records. This identifies the pool and
several fields, not every byte in each object.

### Actor fields used by the reconstructed movement routine

| Actor offset | Storage | Established behavior |
|---:|---|---|
| `+0x04` | Big-endian word | Speed copied from the original D1 low word |
| `+0x06` | Big-endian signed word | X coordinate, updated with 16-bit wrapping |
| `+0x08` | Big-endian signed word | Y coordinate, updated with 16-bit wrapping |

These are game coordinates; a conversion to screen pixels is not part of this
routine. Other actor paths also use `+0x0a` as a height coordinate. Fields at
the same offsets in different record types must not be assigned a common
meaning automatically. For example, an actor's `+0x20` is used by a drawing
path for palette information, while ball `+0x20` is the direction word.

### Ball record, base `0x413b48`

All multibyte fields below are big-endian in the original RAM image.

| Offset | Storage | Established interpretation or operation |
|---:|---|---|
| `+0x00` | Byte | Flags; bit 0 bypasses the vertical/curve path; bit 7 selects one branch of ground drag |
| `+0x01` | Byte | Flags; bit 1 bypasses ground drag |
| `+0x06` | Signed word | X position |
| `+0x08` | Signed word | Y position |
| `+0x0a` | Signed word | Height |
| `+0x20` | Word | Direction; only the low eight bits index trigonometry |
| `+0x22` | Word | Horizontal speed; multiplication interprets this as signed 16-bit |
| `+0x24` | Signed word | Last X displacement |
| `+0x28` | Signed word | Last Y displacement |
| `+0x2c` | Signed 16.16 long | Vertical velocity |
| `+0x3c` | Word | Age/counter; low two bits control curve cadence |
| `+0x3e` | Word | Set to `0xffff` when actual height is zero; broader meaning unresolved |
| `+0x40` | 11 × 6 bytes | Eleven predicted X, Y, height triples, ending at `+0x81` |
| `+0x82` | Byte | Curve increment, added modulo 256 to the direction byte |

The word at global address **`0x411b88`** is also set to `0xffff` when the
actual ball height is zero. Its higher-level meaning is not established.
`logic/gameplay_layout.json` records this layout with source addresses and
evidence status.

The eleven trajectory samples are repeated applications of the integration
helper. They do not include future player collisions or external state changes,
so they should not be presented as eleven guaranteed future game frames.

## Exact movement arithmetic

The implementation preserves integer wrapping and shifts. It uses no host
floating point or regenerated trigonometry.

### Actor movement at `0x023448`

The input angle's low byte selects a signed cosine value from the 256-word
table at **ROM `0x00208a`**. The second component uses index
`(angle + 192) & 255`. The routine first converts each Q15 lookup value with
an arithmetic shift of `value + 1`; it then multiplies by the signed speed,
doubles the 32-bit product twice, and takes the upper word as the coordinate
delta. Both coordinates are updated with the original 16-bit wrap.

The public C function writes only actor offsets `+4..+9`. Other bytes in the
provided 256-byte record are preserved. The original guest routine also uses
four bytes of nested-call stack scratch, which is not part of the native C
state contract.

### Ball integration at `0x02ad4e`

When flag byte 0 bit 0 is clear, the original code adds `0xfffe4000` to vertical
velocity: **−1.75 in signed 16.16 units per update**. It adds the resulting
signed high word to height, using 16-bit addition before testing its sign.

When the resulting signed height is below zero:

1. Height and the local curve value are cleared.
2. A downward velocity of at most 12.0 in magnitude is stopped. A stronger
   downward velocity is negated with 32-bit wrapping and arithmetically halved
   to create the bounce.
3. Unless flag byte 1 bit 1 is set, horizontal drag is applied. Zero speed
   returns zero deltas immediately. With flag byte 0 bit 7 set, or unsigned
   speed below 32, drag is one. Otherwise drag is
   `(speed >> 1) - ((speed >> 1) >> 2)`. A remaining speed below two is clamped
   to zero and also returns zero deltas.

When the height does not become negative, every fourth age value adds the
curve byte to the direction's low byte, preserving the direction's high byte.
Flag byte 0 bit 0 bypasses this entire vertical/curve section. We have not
identified which named gameplay states set these flags; none is labelled
“supershot” merely from its physics behavior.

Horizontal displacement uses the separate 256-word **Q14 cosine table at ROM
`0x00228a`**, via the equivalent of original helper `0x002062`. Signed lookup
values are multiplied by signed 16-bit speed; the product is shifted left
twice with 32-bit wrapping, and its high word becomes the signed displacement.
Direction 0 increases X and direction 64 increases Y. Coordinates retain
the game's exact 16-bit wrap behavior.

### Actual update and eleven predictions at `0x02ace4`

The wrapper loads the ball state, executes one integration step, and writes
the actual velocity, position, direction, speed and horizontal deltas back.
If the actual height is zero, it resets the two bookkeeping words mentioned
above and clears the curve byte in memory. It then increments a **local** age
and runs eleven further integration steps, storing their XYZ outputs.

A subtle original behavior is retained: reaching **exactly zero** height can
clear the curve byte in RAM without clearing the curve value still held in
the helper's local register. The predictions can therefore retain that local
value. A below-ground correction clears the local value as well. Treating
these two cases as identical would change the original result.

### Exact trigonometric tables

The validation command exports both original tables to
`build/pwrgoal/gameplay/trig-tables.json`.

| Table | ROM span | SHA-256 of original 512 bytes |
|---|---|---|
| Q15 cosine | `0x208a..0x2289` | `ac630ad052034c1dec1385f6f7aefd1aef91de1c7924cd7dbb0cc971de82b1b9` |
| Q14 cosine | `0x228a..0x2489` | `9daea6b5a39be854642473ddebb5f32f795d9ae9b8b9e254ee042734d1085a1a` |

The tables are not interchangeable. The actor path's Q15 conversion and the
ball path's Q14 lookup have distinct rounding behavior. Their exact original
values are part of the reconstruction.

## Validation results and scope

Run from the project directory, after reconstructing `maincpu.bin`:

```bash
python3 -m pip install -r requirements-analysis.txt
python3 scripts/validate_gameplay.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/pwrgoal/gameplay/validation.json
```

The script compiles the reconstructed C using
`cc -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared`. It executes the original
ROM instructions in **Unicorn 2.1.4 with the MC68020 model**, then compares
the defined semantic outputs. Its fixed random seed is `0x95023448`.

| Original routine | Cases passed | Executed memory writes checked |
|---|---:|---:|
| Actor movement `0x023448` | 5,376 | 21,504 |
| Ball integration `0x02ad4e` | 3,348 | 6,588 |
| Ball update `0x02ace4` | 1,704 | 132,093 |
| **Total** | **10,428** | **160,185** |

There were **zero unexpected write events**. The hook checks every original
executed write's entire byte span, so a temporary out-of-contract write cannot
hide by restoring its old value later. Work RAM is also compared in full,
apart from the explicitly bounded nested-call stack scratch: four, eight or
twelve bytes for the three respective routines.

For actor movement, all 256 bytes of the inspected record are compared. For
the integration helper, the full 32-bit vertical velocity and nine modeled
16-bit register outputs are compared; no gameplay-memory writes are allowed.
For the wrapper, all 256 ball bytes, including all eleven predictions, and the
global bookkeeping word are compared. The original routine's permitted write
spans are listed explicitly in the validator.

Directed cases cover all 256 angles, boundary speeds, coordinate wrap,
gravity, bounce thresholds, drag branches, curve cadence and bypass flags.
Random cases extend this across raw integer states. Pathological inputs test
machine arithmetic; they do not prove those states are reachable in normal
play. This is bounded differential validation, not a proof over all possible
states. CPU condition flags, incidental register clobbers, bus timing and
cycle counts are outside the native C contract.

### Independent MAME evidence

`captures/gameplay-objects-001/` contains the real actor call at `0x023448`:

- Actor `0x412dc8`, direction 219, speed 20.
- X/Y changed from **(6710, 4000)** to **(6722, 3984)**.
- The native C produces the identical complete 256-byte actor record.
- The captured return PC is `0x01c332`, with the stack advanced by four bytes.

`captures/ball-step-001/` contains the real ball helper call at `0x02ad4e`:

- X/Y/height changed from **(−7082, 3442, 122)** to **(−7136, 3403, 90)**.
- Vertical velocity changed from `0xffe24000` to `0xffe08000`.
- All modeled C outputs match MAME's captured register outputs.
- The captured return PC is `0x02ad04`, with the stack advanced by four bytes.

The validator checks each captured return PC against the return address stored
on the original stack before the call. It also checks the four-byte stack
advance. This matters because a debugger's step-out command can otherwise
stop on an intervening interrupt return. These two observations independently
support the kernel behavior; they are not whole-match equivalence tests.

The portable capture helper was also run successfully for both routines in
`captures/gameplay-recheck/`. Its actor capture observes the preceding real
movement, from **(6699, 4017)** to **(6710, 4000)** at direction 217 and speed
20; the native result matches. The ball capture reproduces the same ball
state listed above. `build/pwrgoal/gameplay/recheck-validation.json` records
the second comparison run. Repeating the suite does not increase its count of
distinct synthetic test cases.

## Repeat the live captures

The following commands require a MAME build with its Qt debugger. The helper
sets Qt's offscreen platform, uses a fresh configuration and starts at attract
frame 1560. It changes no game RAM, registers or input ports. It records
registers and Work RAM at entry, then uses a breakpoint at the stacked return
address with the expected stack pointer to stop after the complete call.

```bash
python3 scripts/probe_gameplay.py \
  --mame /path/to/mame --rom-dir /path/to/roms \
  --kind actor --out captures/recheck/gameplay-objects-001

python3 scripts/probe_gameplay.py \
  --mame /path/to/mame --rom-dir /path/to/roms \
  --kind ball --out captures/recheck/ball-step-001

python3 scripts/validate_gameplay.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --captures captures/recheck \
  --output build/pwrgoal/gameplay/recheck-validation.json
```

Use new empty output directories. A relocated MAME package may need its own
shared-library directory on `LD_LIBRARY_PATH`. Each capture records its exact
arguments, debugger script checksum, before/after registers, RAM checksums and
verified return in `run.json`. The reference run used **MAME 0.276**. A different
MAME build or initial NVRAM can change which play appears at the trigger frame;
the reconstruction compares whichever complete call was actually captured.

The debugger commands follow MAME's official documentation for
[breakpoints](https://docs.mamedev.org/debugger/breakpoint.html),
[expressions and memory reads](https://docs.mamedev.org/debugger/index.html#debugger-expression-syntax),
and [execution control](https://docs.mamedev.org/debugger/execution.html).

## Remaining gameplay work

The next integration boundary is a complete **controlled player → kick → ball
flight → contact** sequence. The existing field-player movement entry
`0x016f38` reads speed from actor `+0x88` and direction from `+0x5c`; it is a
distinct path from the reconstructed keeper movement. The collision traversal
starting at `0x02aa74` is identified but not yet reconstructed. The surrounding
ball handler and its indirect state transitions also remain to be mapped.

To finish that boundary, we need to connect the selected input record to the
controlled actor, recover directional/acceleration decisions and animation
state changes, identify the writes that create ordinary kick velocity, then
reconstruct possession and collision responses. Controlled input captures
must be compared with matching idle captures so camera motion, AI motion and
player movement are distinguished. Special shots need their own observed
entry conditions and state transitions; a bypass bit alone is insufficient.

Animation playback and sound reconstruction are separate modules in this
project. The eventual native game must call them from recovered game events,
and must also reproduce rules, score/time state, teams, menus, camera and the
coroutine scheduler. Neither the number of disassembled functions nor these
three passing kernels provides a reliable percentage of whole-game completion.
