# Keeper animation, held-ball graphics and receiving poses

This milestone translates the two keeper sequence interpreters, both held-ball
graphic helpers and ten sequence selectors into native C. It exports the
normal-positioning, low-shot catch, holding, throw, kick, deflection, dive-catch and recovery tables,
plus the ordinary fielder receiving reaction. Separate real MAME recordings
confirm an airborne action window and a complete initialized throw sequence.

The original is the supplied Power Goal 2.5O program, whose first 1 MiB has
SHA-256 `3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.
The source is [`recovered_keeper_animation.c`](../logic/recovered_keeper_animation.c),
with its contract in the [header](../logic/recovered_keeper_animation.h).

## Native functions and event boundary

| Original entry | Native function | Behavior |
|---|---|---|
| `0x228e2` | `powergoal_keeper_animation_tick` | Draw the current sequence pose with the direction offset and the original height-dependent render word, then update frame/countdown |
| `0x22996` | `powergoal_keeper_animation_plain_tick` | Same sequence timing and visibility gate; draw the explicit graphic ID without a direction offset or height substitution |
| `0x22a2e` | `powergoal_keeper_ball_overlay` | Request the separate held-ball graphic from the word table at actor `+0xf6`; no actor mutation |
| `0x22a5c` | `powergoal_keeper_ball_plain_overlay` | Same word-table draw without the `+0xec` direction addition |
| `0x20ab8`, `0x20b6a`, `0x20c1c`, `0x20cce`, `0x1fd42`, `0x2002a`, `0x20312`, `0x20800`, `0x20d2c`, `0x20ec8`, `0x21098` | `powergoal_keeper_select_animation` | Select the original `+0xe6`/`+0xf6` pointers from team, direction and LOD; preserve the selectors' distinct `+0xec` writes; no timer update or draw |

The actor is the original 256-byte record, with its big-endian byte layout
preserved. The program argument contains the original ROM tables. Each call
returns a `powergoal_keeper_render` event:

```c
typedef struct {
    uint16_t requested, graphic_id, render_word;
    uint16_t projected_x, projected_y, draw_word_50, sort_word_52;
} powergoal_keeper_render;
```

These are the arguments supplied to the original sprite-queue entry `0x31a0`.
`requested` records that the caller reached that entry. It does not assert
that the separate queue accepted the sprite: `0x31a0` has its own global guard.
The meanings of `draw_word_50` and `sort_word_52` remain bounded by their source
fields; the C port does not replace them with guessed host units.

The queue, world-to-screen projection, actor scheduling and choice of sequence
remain separate contracts. A native host can consume the event and use its
own explicit display projection. In that case the actor's cached original
projection fields must still be initialized to a suitable test position if
the original interpreter is expected to request a draw.

## Original state and update order

| Actor offset | Use in these functions |
|---|---|
| `+0x00`, bit 0 | Choose render word `0x31` or `0x32` for the directional interpreter's height override |
| `+0x0a`, signed word | Height threshold: override applies at 10 or greater |
| `+0x20`, word | Normal render word |
| `+0x4c`, `+0x4e`, words | Cached projected coordinates and the original visibility test |
| `+0x50`, `+0x52`, words | Remaining draw/sort arguments |
| `+0x58`, word | Sequence frame index |
| `+0x5a`, word | Countdown |
| `+0xe6`, longword | Sequence pointer, masked to 24 bits |
| `+0xec`, word | Direction/graphic offset used by `0x228e2` and `0x22a2e` |
| `+0xf6`, longword | Held-ball word-table pointer, masked to 24 bits |

The body interpreters draw **before** changing the frame index or countdown.
Each sequence entry is four bytes: a countdown word followed by a graphic-ID
word. A countdown value of 2 therefore lasts three interpreter calls. Timing
is retained as integer game updates; the viewer uses the pinned F3 clock,
`26,686,000 / 4 / 432 / 262`, approximately 58.9438 updates per second.

The draw gate uses unsigned 16-bit arithmetic:

```text
(uint16_t)(projected_x + 0xe0) < 0x1c0
(uint16_t)(projected_y + 0x70) < 0x170
```

The countdown advances even when this test rejects the draw. A negative signed
frame index draws entry zero. At an entry's end, a following graphic word
`0xffff` loops to entry zero. A following zero writes frame index `0xffff`
and countdown zero. That is a caller-visible terminal flag, not a permanent
stop enforced by the helper: calling it again still follows the original
negative-index behavior.

A caller can also enter with index `-1` and countdown zero. That call draws
the first pose and only then loads entry zero's countdown. It contributes an
extra startup draw before the table's normal duration. The real held-ball
queue capture below observes exactly that case. The gallery's table duration
therefore describes initialized entries, not every possible caller's startup
or interruption schedule.

`0x228e2` adds `actor+0xec` to the sequence graphic as a wrapping word. It uses
the actor's normal render word below signed height 10, otherwise `0x31` for
team flag zero or `0x32` for flag one. `0x22996` does neither substitution.
This difference matters in the recorded airborne action: the actor's offset
is 5, but its selected graphic is the unmodified table ID, and its render word
stays 5 even at large positive heights.

The ball helper reads
`table[max(signed_frame_index, 0)] + actor.word[0xec]` with word wraparound.
It supplies render word zero and always requests a draw, including coordinates
outside the body interpreter's visibility window. It does not update the
frame or countdown. The low catch continuation at `0x1ca34` calls this helper
before the body interpreter, so the two requests use the same old frame index.

The selector API takes `(actor, original_entry, lod)` and returns 1 for those
ten supported entries. Other entries return 0 without mutation. The first
three holding selectors write both E6/F6, independent of LOD. `0x20cce` writes
only E6 and deliberately preserves F6. The throw/kick selectors use `EC & 7`;
directions 2 and 6 share a team-dependent branch. LOD values 0 and 1 select
the same release tables; all other word values select the smaller tables.

## Exported original tables

The atlas metadata is generated directly by
[`powergoal.keeper_animations`](../powergoal/keeper_animations.py).
The named families identify bounded table selections, not all keeper states.

| Family | Original sequence tables | Pose durations in updates | Directions |
|---|---|---|---:|
| Standing | `0x218ac`, `0x218bc`, `0x218cc` | 3 poses; 16/16/16 for the first two tables, 11/11/11 for the third | 8 |
| Moving | `0x218dc`, `0x218f8`, `0x21914` | 6 poses × 3 | 8 |
| Preparing | `0x21930`, `0x2195c`, `0x21988` | 10 poses × 2 | 8 |
| Holding the ball | `0x21f24`, `0x21f2c`, `0x21f2c` | 1 pose × 41 | 8 |
| Catch sequence | `0x21f34`, `0x21f44`, `0x21f44` | 2 / 2 / 41 | 8 |
| Single stance | `0x218a4` | 1 pose × 11 | 8 |
| Observed airborne action | `0x22170` | 3 / 14 / 11 / 6 | Explicit poses; no offset |
| Recovery table | `0x222b4` | 11 / 9 / 7, then terminal flag | Explicit poses; no offset |
| Release recovery | `0x21894`, `0x2189c`, `0x218a4` | 1 pose × 11; continuation controls overall duration | 8 |
| Holding selector `0x20ab8` | `0x2235c`, `0x22394` | 13 entries, 252 updates | Explicit poses; team selects table |
| Holding selector `0x20b6a` | `0x223cc`, `0x223ec` | 7 entries, 96 updates | Explicit poses; team selects table |
| Holding selector `0x20c1c` | `0x2240c`, `0x22414` | 1 entry, 41 updates | Explicit poses; team selects table |
| Holding selector `0x20cce` | `0x2241c`, `0x2242c` | 11 / 11 / 31 | Explicit poses; team selects table |
| Throw selector `0x1fd42` | 6 tables from `0x21b04`, plus 6 from `0x21bac`, stride `0x1c` | 6 / 6 / 8 / 4 / 5 / 11; terminal | Direction/team select table |
| Kick selector `0x2002a` | 6 tables from `0x21c54`, plus 6 from `0x21d74`, stride `0x30` | 7 / 7 / 7 / 5 / 5 / 5 / 7 / 7 / 7 / 5 / 11; terminal | Direction/team select table |
| Jumping-deflection selector `0x21514` in the keeper core | `0x21f74`, `0x21f80`; `0x21f8c`, `0x21fac` | Ordinary: 28 / 6; directed: 2 / 2 / 6 / 11 / 4 / 3 / 3; looping tables, caller-controlled end | Ball-byte/team/seed/LOD select table; interpreter adds EC |
| Dive-catch selector `0x20312` | 24 tables from `0x21fcc`, stride `0x14` | 3 / 14 / 11 / 6; terminal | EC/team/shot-byte select explicit table and replace EC |
| Get-up with ball `0x20d2c` | `0x22224`, `0x2223c`, `0x22254`, `0x2226c` | 11 / 9 / 7 / 7 / 31; terminal | Facing/team/shot-byte select table; EC preserved |
| Reposition while carrying | `0x219b4`, `0x219e0`, `0x21a0c` | 10 poses × 3; loop | 8 |

The three normal-positioning tables are selected by original LOD values
0, 1, or otherwise. Aliased addresses in the hold/catch families are retained
in the metadata. For the single-table families, the exporter does not invent
other LOD choices. Caller transitions can interrupt any displayed table
duration: the low-shot experiment's held-ball continuation is bounded by the
keeper logic, not by the 41-update graphic-table cycle.

The two held-ball word tables are `0x226f0` and `0x226f2`. Their exported
directional IDs span `0x2321` through `0x2340`, 32 original graphics. The first
is selected by the low catch path at `0x1c964`; the second by the earlier
catch preparation path at `0x1c714`.

The holding plain-overlay tables are `0x225d0`, `0x225ea`, `0x22604`,
`0x22612`, `0x22620` and `0x22622`. The throw family adds six tables at
`0x22624 + group*12`; the kick family adds six at `0x2266c + group*22`.
These are explicit poses: adding the direction to the graphic ID would be
incorrect. The caller at `0x1e8f8` draws the `0x20cce` body without this
overlay, using the separately moving ball instead.

The exporter reads selected pointers from the original `MOVE.L` instruction
immediates and retains their literal addresses. The manifest contains all
672 selector mappings for both team flags, eight directions and LOD 0/1/2,
including both signed shot-direction-byte choices for the deflection and dive selectors.
Shared outcomes reference one variant; the viewer lists original table
addresses and the team/direction/LOD combinations selecting each one.

### Deflection and get-up selectors

M8 adds selector `0x20800..0x20a76` and recovery selector
`0x20ec8..0x20fba`. The first stores the original rounded facing in actor
`+0xec`: `ADD.B #16` preserves the facing word's high byte before `LSR.W #5`.
Only the indirect dispatch index is masked to eight directions. Team flag
zero uses pointer table `0x20a78`; flag one uses `0x20a98`. Direction buckets
0 and 4 additionally use the sign of the low shot-direction byte at `+0xf1`.
The selected body comes from 22 distinct sequence tables; LOD 0 and 1 share
large tables and all other LOD words select the other original table.

The recovery selector preserves `+0xec` and chooses one of `0x22284`,
`0x22294`, `0x222a4`, `0x222b4`. It reads the sign of the facing byte, with
shot-direction disambiguation at facing byte `0x80` for team flag zero and
`0x00` for flag one. All LOD branches select the same recovery pointers.
Both new selectors preserve the held-ball pointer `+0xf6`.

Both actions draw through the **plain** interpreter `0x22996`; adding the
facing index to a selected graphic or using the directional height palette
would be incorrect. The moving deflection caller `0x1cbf4..0x1cc34` draws
the body, submits original ground-shadow graphic `0x3d5` with render word 0
to the separate queue at `0x3220`, and only then moves the keeper. Body and
shadow use the same pre-move actor X/Y anchor, with no added world or pixel
offset. The gallery draws the shadow behind the body. The get-up caller
`0x1cdb4` draws only its body; no shadow request is added there.

The gallery contains all these original tables, their precise countdowns,
and selector input records. It shows initialized table durations. The actual
moving caller starts frame `-1`/countdown 0, adds the original initial draw,
and changes phase after 30 updates. Its action state and events are explained
separately in [keeper-deflect.md](keeper-deflect.md); table playback is not a
substitute for that original caller.

### Dive catch, get-up with ball and repositioning

Selector `0x20312..0x207be` reads the **incoming EC word modulo eight**.
It does not recompute the direction from facing. Team flag zero dispatches
through `0x207c0`; flag one uses `0x207e0`. Buckets zero and four use the
sign of the low shot-direction byte at `+0xf1` to choose their neighboring
sequence. Each leaf writes its original EC literal: 1, 2, 3, 5, 6 or 7.
It also writes the body pointer E6 and held-ball pointer F6. LOD 0/1 share
the large tables; all other word values select the second set of tables.

The 24 body tables occupy `0x21fcc..0x221ab`, with four poses and a
terminal record per table. Their twelve paired overlay tables occupy
`0x22720..0x2277f`: four explicit graphic words per direction/team group.
The plain body and overlay helpers add no EC offset after this selection.
The metadata preserves the selected body/ball literal addresses and the
instruction immediate that overwrites EC.

Selector `0x20d2c..0x20ec6` prepares get-up while holding the ball. Its
facing-byte and shot-byte conditions match those of recovery selector
`0x20ec8`, including the special facing byte `0x80` for team flag zero and
`0x00` for flag one. It preserves EC and writes one of four body tables
at `0x22224 + group*0x18`, paired with five-word overlay tables at
`0x226f8 + group*10`. All LOD branches use the same pointers.

The catch caller `0x1cd1a..0x1cd3e` can submit **three distinct layers**:
optional held-ball overlay, body, then original ground shadow `0x3d5` to
its separate background queue. Body and ball use the cached actor
projection; the shadow uses the same world X/Y at height zero. A host must
keep the held ball and ground shadow separately and project their anchors
at the appropriate heights. The gallery draws shadow, optional ball, body
at their native image pivots and explicitly omits a world-height trajectory.
It does not turn a world-height word into a pixel offset.

The get-up caller `0x1cecc` draws ball then body, without a separate shadow.
Its 65-update initialized table is preceded by the original frame=-1,
countdown=0 startup draw. Table termination and later keeper-state changes
belong to the action controller.

The carrying continuation `0x1cace..0x1cbce` supplies directional body tables
`0x219b4/0x219e0/0x21a0c` and overlay `0x22780` through helpers `0x228e2`
and `0x22a2e`. Here both helpers **do** add EC. The gallery includes all
eight directions even though this particular caller sets facing to zero
or `0x80`. Its complete looping table has 30 updates; the caller owns the
actual duration of the carrying movement.

### Fielder receiving reaction

Routine `0x16994` uses four graphic bases from `0x1696c`:
`0x0962`, `0x0d0a`, `0x11e9`, `0x1876`. For a signed ball height below 192,
the duration/pose table at `0x16a9c` selects pose offsets 40, 48, 40. The other
table at `0x16a8e` selects offsets 0, 8, 0. Both use durations 3, 4, 3 updates
and eight facing directions. The three entries refer to only two distinct
poses per branch. Both branches over four LODs therefore add 192 pose entries
and 128 distinct graphic IDs. The exporter reads both the countdown and pose
words from the ROM; their source addresses remain in the manifest.

These poses support the separate native receiving logic. This graphics
milestone does not claim a fully observed MAME receiving cycle.

### Jumping deflection from `0x1cfc6`

This action uses the existing directional interpreter `0x228e2`. The four
new sequence tables are independent of the plain dive/catch tables:

| Table range, end exclusive | Entries | Original countdown words | Initialized cycle |
|---|---:|---|---:|
| `0x21f74..0x21f80` | 2 plus loop sentinel | 27, 5 | 34 updates |
| `0x21f80..0x21f8c` | 2 plus loop sentinel | 27, 5 | 34 updates |
| `0x21f8c..0x21fac` | 7 plus loop sentinel | 1, 1, 5, 10, 3, 2, 2 | 31 updates |
| `0x21fac..0x21fcc` | 7 plus loop sentinel | 1, 1, 5, 10, 3, 2, 2 | 31 updates |

Private keeper selector `0x21514` reads the ball-direction byte, actor team
bit, global random low three bits and LOD. It preserves EC. Team 0 uses an
unsigned comparison of `(ballbyte+32)&255` against 64; team 1 uses a signed
comparison of `(ballbyte-32)&255` against 64. A matching angular branch
selects the directed table only when `seed&7 == 0`. Otherwise it selects the
ordinary table. The routine also writes context byte `+0x32`, which controls
the actual contact behavior. LOD 0 uses the first table of each pair; all
nonzero LOD values use the second. The image interpreter subsequently adds
EC as a word. This selector stays in the keeper core because its global and
context inputs belong to that action; no new animation API was introduced.

The manifest retains 192 branch-boundary examples and their literal ROM
addresses. The sequence proof matches the exporter against **all 12,288
original-ROM/native-C selector cases** in the independent
[keeper jump report](../build/pwrgoal/keeper-jump/validation.json): both teams,
all 256 ball-direction bytes, all eight random low-bit values and three
ordinary LOD inputs. The existing instruction suite tests both interpreters
on all four new tables, including countdown, sentinel and raw integer cases.

The jump caller starts with index −1/countdown zero, adding an initial
first-pose draw. It owns the actual end condition, so the complete 34-/31-update
table cycles in the gallery are not a claim that the jump plays each whole
cycle. For a counter starting at zero, the jump requests **24 body draws**.
The 24 actor-height words at `0x227e6..0x22816` reach 432. Counter 24 then
reads the next header word, **14 at `0x22816`**, before the end test; it does
not produce another jump-body draw. The metadata stores this separately as
`last_height_probe`, not as a fabricated 25-update animation curve.

**Loaded actor height and cached body draw height are separate.** The body
interpreter uses the projection cached by the actor front door. The caller
submits original shadow `0x3d5`, word 0, on current ground X/Y before movement.
The next recovery body can still use the earlier cached height while the
actor itself has already been grounded. The gallery aligns original sprite
pivots without inventing a world-height trajectory. It draws the original
shadow before the body, with no ball overlay for this action.

Two natural MAME recordings cover the ordinary table `0x21f80` and directed
table `0x21fac`: 53 and 26 intervals. The directed capture includes the
original match-state-4 end branch. Their state, raw renderer arguments and
queue order are proved in the separate keeper report. They do not establish
full-screen F3 pixel equality for these new jump images.

### Approach and ordinary pickup from `0x1e364`

M11 adds a new keeper **control route**, with no new graphic family or image
helper. This reconstructed route covers the original non-mode-2 branch;
the mode-2 continuation at `0x1ec66` remains an explicit external boundary.
The original code reuses four fully exported families:

| Original choice | Existing family and tables | Draw contract |
|---|---|---|
| Context byte `+2` is zero, selector at `0x1e3b6` | `ready`: `0x21930`, `0x2195c`, `0x21988` | Directional body through `0x228e2`, before contact and movement. |
| Context byte `+2` is nonzero, selector at `0x1e38a` | `release_recovery`: `0x21894`, `0x2189c`, `0x218a4` | Same body interpreter; an arrival stance does not invent a new pose family. |
| Possession with nonzero matchstate, selector at `0x1e442` | `standing`: `0x218ac`, `0x218bc`, `0x218cc` | An additional body can be requested in the same interval. Both requests remain in the original event sequence. |
| Pickup settling at `0x1e520` | `held_ball`: `0x21f24` / `0x21f2c`; overlay `0x226f0` | Directional ball overlay `0x22a2e` before body `0x228e2`; no ground shadow. |

Each three-way selector uses LOD 0, LOD 1, or its original otherwise branch.
The settling counter is initialized to 30 and decremented **before** drawing,
so this route submits **29 overlay/body intervals**, followed by a drawing-free
return that saves continuation `0x1e60a`. The existing held-state initializer
runs on the next original dispatch. Its duration differs from the exported
held-ball table's complete 41-update cycle; the controller owns the limit.
Direction adjustment through `0x1fa78` is likewise owned by the keeper core.

The [keeper-approach proof](../build/pwrgoal/keeper-approach/validation.json)
contains 21,942 original-instruction cases and two unchanged MAME recordings
of 98 intervals each. One recording also retains the original caller into
this action. The recordings contain **184 sprite requests in total**, with
no shadow or effect requests. In each, settling runs on intervals 68–96;
interval 97 has no draw, and interval 98 enters the existing held logic.

The [sequence receipt](../build/pwrgoal/keeper-animations/atlases/sequence-validation.json)
binds **32 original sequence selections**, their **40 renderer requests**,
and all **196 natural intervals / 184 sprite requests** to the existing
atlas. It verifies all 806 inventoried capture files, original pointer
immediates, both natural 29-interval overlay/body runs and their drawing-free
handoffs. The six raw renderer arguments are compared by the core proof;
the asset check resolves their original IDs/render words without converting
projected coordinates into guessed world or pixel offsets. The atlas and
all pre-existing keeper gallery PNG bytes are unchanged from M10.

Four additional review images show the reused `ready`, `release_recovery`,
`standing` and `held_ball` choices at original LOD 1, direction 4 and body
render word 2. The settling image has the original word-0 ball layer before
the body, with no added shadow. The gallery validator also executes all
32 core-proved approach/settling selection rows and checks their 40 exact
image/renderword requests, layer order and shared native pivots. These new
screenshots illustrate existing assets; they do not add new atlas images or
replace the controller's 29-update settling limit with the gallery cycle.

## M13: state6 contact, possession recovery and goal-state waiting

The new selector `0x21098..0x21360` uses dispatch words at `0x21360..0x21380`.
It preserves incoming `actor+0xec`; the eight directions select group
`[0,1,team?0:3,2,3,4,team?0:3,5]`. Each group chooses body table
`0x22528 + group*0x1c` and ball table `0x22794 + group*0x0c`.
The three original LOD branches alias these same pairs. All48 exported
team/direction choices retain these aliases. No new direction normalization
or actor timer write is inserted.

The `state6_contact` family uses directional body table`0x21f14` and has23
normal table ticks. Starting at index−1/count0 draws the first body once before
advancing, so the controller has **24 initial contact draws**. Its six plain
`state6_possession_recovery` variants have49 table ticks and **50 initialized
draws**, with `0x22a5c` ball before `0x22996` body. There is no added shadow.

The [state6 asset proof](../build/pwrgoal/keeper-animations/state6-sequence-validation.json)
binds128 original complete scenarios and16,128 runtime-word sprite requests.
Another768 synthetic requests deliberately use full renderword`0x1234` to
prove unchanged bit propagation. Their graphic geometry exists, but no matching
captured-palette RGBA export is claimed for that artificial word.

The natural `keeper-state6-002` capture supplies84 consecutive updates and141
visible sprite requests. Six belong to the affected actor through`0x21380`:
the source is live A3, its ID is`0x146e + (facing.W >> 5)` without rounding,
and it keeps its own world XYZ and renderword. The original helper also writes
sign-extended worldheight D4.L to that actor's`+0x54`, rather than a projected
scale. This helper is owned by the [state6 core](keeper-state6.md), not duplicated
inside the animation module. These actor images are not keeper-local overlays.

The same proof binds the natural state10 goal-wait continuation:639 updates,
28 actually visible body requests and the captured registered`0x1bedc` callback.
It reuses the existing `release_recovery` tables`0x21894/0x2189c/0x218a4`.
The other611 intervals are not counted as visible sprite draws. No new assets
or guessed animation timeout are required for this continuation.

Finally, the original goal action12 selects24 keeper poses`0x2232..0x2249`
from base table`0x1054c` and count/pose table`0x10552`. These are exported under
`goal_keeper_support` in all four established keeper words. They are separate
actor-program data, not another`0x228e2` interpreter family; see
[goal-animation.md](goal-animation.md) and the
[goal sequence proof](../build/pwrgoal/ai-animations/goal-sequence-validation.json).

## Atlas and host contract

Open the [offline viewer](../build/pwrgoal/keeper-animations/index.html) to select
the 25 families, direction/table variant, render word and individual pose. Its timing
comes from the original tables. Its held-ball display draws the separate ball
and body at their original anchors; it does not implement the complete F3
sprite queue or world projection.

The [atlas manifest](../build/pwrgoal/keeper-animations/atlases/atlases.json)
contains six PNG pages:

| Render word | Content | Distinct images |
|---|---|---:|
| `0x0000` | Held-ball/release overlays and original ground shadow | 341 |
| `0x0002` | Keeper body graphics | 1,098 |
| `0x0005` | Keeper body graphics, default lookup | 1,098 |
| `0x0031` | Keeper body graphics | 1,098 |
| `0x0032` | Keeper body graphics | 1,098 |
| `0x0006` | Fielder receiving poses | 128 |

There are **1,551 keeper pose entries**, including LOD aliases; **192 receiving
pose entries**; **1,567 distinct graphic IDs** including the separate balls;
and **4,861 rendered image variants**. These are counts within this export,
not an additive count of every asset already exported elsewhere in the pilot.

Lookup:

```javascript
const graphic = manifest.render_variants[String(event.render_word)]
                        .graphics[String(event.graphic_id)];
// graphic.atlas: PNG filename relative to the manifest
// graphic.rect: [source_x, source_y, width, height]
// graphic.anchor: [anchor_x, anchor_y]
// Place the crop at origin_x - anchor_x, origin_y - anchor_y.
```

`manifest.graphics[id]` is an alias of render word 5, for hosts using the
existing simple graphic lookup. Preserve the event's render word when using
airborne substitution, a held-ball overlay or a fielder reaction. Unsupported
render words must not silently fall back to another palette.

The atlas palette is the actual
`captures/walk-controlled-001/frame-002580-palette.bin` snapshot already used
by the native walking preview. Its hash is recorded. The separate airborne
runtime comparison uses each frame's own palette from the original capture;
the atlas is not a claim that those different match contexts have identical
team colors. Dynamic palette changes, additional uniforms and flip render-word
variants are outside this export.

## Evidence

### Original instruction comparison

[`validate_keeper_animation.py`](../scripts/validate_keeper_animation.py)
compares C with the original MC68020 instructions under Unicorn 2.1.4.
The [receipt](../build/pwrgoal/keeper-animations/original-instruction-validation.json)
records **46,427 passing cases**, **95,339 observed writes**, zero unexpected
writes and **10,709 exact renderer calls**. It compares all 128 KiB of Work
RAM, excluding four bounded callee-stack bytes, plus return PC/stack and every
draw argument. The overlay helper is additionally required not to write actor
memory. Only the body of `0x31a0` is replaced by a return instruction; the
fifteen function entries under comparison execute their original instruction bytes.

The cases cover all 100 selected sequence addresses, terminal indices,
countdown wrap, clipping edges, signed heights, direction/render-word integer
boundaries, masked pointer high bytes, seeded states, both overlay interpreters
and all eleven selectors. The earlier selectors account for 1,596 cases.
The two deflection selectors add 14,560 cases over all facing bytes, both
team flags, both signs of the low shot-direction byte, raw high facing bytes
and representative raw LOD/EC words.
The dive-catch/get-up selectors add **14,630 cases**, distinguishing incoming
EC from facing, overwritten EC literals from preserved EC, and the low
shot-direction byte from its unrelated high byte. Newly included body and
ball tables are also covered by the interpreter/overlay cases.
Raw integer cases establish arithmetic behavior; they do not establish that
all such states are reachable during gameplay.

### Real visible keeper action

The input-free scenario
[`keeper-attract-firstboot.lua`](../mame/scenarios/keeper-attract-firstboot.lua)
runs a fresh, isolated MAME instance with empty NVRAM and captures every frame
from 1480 through 1630. `captures/keeper-visible-001/run.json` retains the
scenario and run provenance. The visible right keeper is actor `0x4138c8`.

[`validate_keeper_capture.py`](../scripts/validate_keeper_capture.py)
checks frames **1544–1572**, while that actor executes the explicit-pose
sequence `0x22170`. All **29 sequence state updates**, all four graphic IDs
`0x1f93`–`0x1f96`, their exact native sprite blocks, and **13,144 unoccluded
RGB pixels** agree. Original sprite-buffer timing requires comparing the
descriptors from frame N with the MAME screen from N+1. The proof retains
each frame's pose ID, palette choice, matching native block and pixel count
in the [runtime receipt](../build/pwrgoal/keeper-animations/runtime-validation/validation.json).

The [captured action export](../build/pwrgoal/keeper-animations/runtime-validation/captured-action/index.html)
contains those 29 actual updates and plays once. The full sequence table is
34 updates; the caller interrupts it. The capture confirms a missed airborne
action, not a successful save. Caller motion/projection fields are supplied
from the real frame; only the sequence frame/countdown is advanced by the
native C interpreter in this particular comparison. Keeper decisions, flight
physics and ball ownership are not proved by the graphics comparison.

### Actual held-ball queue entries

The separate unmodified-MAME capture `captures/keeper-catch-001` surrounds
continuation `0x1ca34` for keeper `0x412dc8`. The
[queue comparison](../build/pwrgoal/keeper-animations/queue-capture-validation.json)
checks both original queue allocations against the C events: ball graphic
`0x2325` with render word 0, followed by body graphic `0x1fab` with render word
2. Both preserve projected coordinates `(11, 89)` and the remaining draw/sort
words exactly. Allocation order, order in the original sorted linked list
and the sequence-state update from `ffff0000` to `00000028` also agree.

Unlike the instruction comparison, this check reads the real queue written
by MAME; its body is not stubbed. It verifies one observed held-ball update,
not the complete catch action or its visible screen pixels. The validator is
[`validate_keeper_queue_capture.py`](../scripts/validate_keeper_queue_capture.py).

### Complete initialized throw sequence

`captures/keeper-release-visible-001` is an input-free, read-only MAME run
from empty NVRAM. The capture starts automatically when a keeper selects a
throw/kick table. Actor `0x412dc8` selects throw table `0x21c00` at frame 3931.
Frames **3932–3971** cover all **40 initialized table updates**, all six body
poses `0x21c4`–`0x21c9`, and the terminal frame index `0xffff`. The initial
startup draw at frame 3931 is retained in the capture but is outside this
40-update comparison. The actor subsequently selects recovery `0x218a4`.

The [release receipt](../build/pwrgoal/keeper-animations/release-runtime-validation/validation.json)
confirms every animation update, every full native body block and all **80
original body/overlay queue allocations**, including their order. The queue
head is already consumed by the renderer at the completed-frame boundary;
the checked records remain in the original allocation range, bounded by its
free pointer. Overlay helper `0x22a5c` is checked against those actual records.

All **23,884 compared RGB pixels** match. The static `GAME OVER` text covers
part of the keeper, so the complete predeclared rectangle `[128,120,72,8]`
is excluded from this screen comparison. It contains 3,674 keeper pixel
observations across the run. The rectangle is independent of mismatching
pixels; complete native body-block comparisons still include that area.

The [MAME screen APNG](../build/pwrgoal/keeper-animations/release-runtime-validation/captured-screen.png)
contains the actual compared screens, including the text overlay. The
[body sequence export](../build/pwrgoal/keeper-animations/release-runtime-validation/captured-action/index.html)
separately shows the original body poses with their observed timing. This
proves complete table playback for this observed throw, while the independent
keeper logic validation establishes the caller's decisions and ball physics.

### Packed data and viewer

The [packing receipt](../build/pwrgoal/keeper-animations/atlases/packing-validation.json)
checks **4,861 PNG crops** against their original composed RGBA hashes and
**7,133 family/direction/LOD/render-word lookups** plus288 goal-keeper pose lookups. The
[viewer receipt](../build/pwrgoal/keeper-animations/gallery-validation.json)
exercises the actual gallery JavaScript with a DOM event harness and real
PNG/canvas operations: 131 family/table combinations, navigation, the ball layer,
deflection body/shadow composition and body-only get-up,
render variants and timed playback. An additional **1,248 new-family draw
checks** cover every dive/recovery/carrying table, direction and render word,
first/middle/last poses, ball toggles, native pivots and the three-layer
shadow/ball/body composition. Another **576 jumping-deflection draw checks**
cover every pose in all four tables, eight directions and four body render
words, with exact shadow/body crops and native pivots. It is not a
browser-engine/layout test.

The [sequence data receipt](../build/pwrgoal/keeper-animations/atlases/sequence-validation.json)
binds 100 body tables, 43 overlay tables and 720 selector mappings to their
original ROM bytes and the instruction-validated C helpers. All **4,613
initialized sequence updates** reproduce the exported timing through the
loop or terminal boundary. These are data/helper integration checks, not
additional original-instruction comparison cases. The new jump binding also
checks all 12,288 private-selector mappings, 192 exported branch examples,
96 entry draws across the four tables, the 24 actor-height words and the
separate terminal header read. These remain data/proof integration checks.

The current direct visual review is
[`m13-gallery-review.json`](../build/pwrgoal/ai-animations/m13-gallery-review.json):
68 images, including13 directly inspected new goal/official/keeper images and
55 earlier inspections retained only by exact complete-file SHA256 identity.
The historical M8–M12 reviews remain available. An additional432 state6
contact/recovery gallery draws check every original table, direction, pose,
renderword and keeper ball/body pivot. The other actor is deliberately absent
from the keeper-only table gallery; its independent world anchor is tested
and shown by the original sequence proof and native client.

## Reproduce

After the standard ROM/tile extraction and the existing controlled-walk
palette capture:

```bash
python3 -m powergoal.keeper_animations \
  --rom build/pwrgoal/regions/maincpu.bin \
  --sprite-indices build/pwrgoal/assets/sprites/tiles.indices.bin \
  --palette captures/walk-controlled-001/frame-002580-palette.bin \
  --out build/pwrgoal/keeper-animations/atlases \
  --gallery-dir build/pwrgoal/keeper-animations

PYTHONPATH=/path/to/analysis-deps python3 scripts/validate_keeper_animation.py
python3 scripts/validate_keeper_atlases.py
python3 scripts/validate_keeper_sequences.py
python3 scripts/validate_keeper_state6_sequences.py
python3 scripts/validate_keeper_queue_capture.py
NODE_PATH=/path/to/node_modules node scripts/validate_keeper_gallery.cjs
```

The sequence validator also requires the current passed
`build/pwrgoal/keeper-jump/validation.json` and
`build/pwrgoal/keeper-approach/validation.json`. It verifies their recorded
source hashes before accepting the private-selector mappings or the new
route's literal-table choices and original capture inventories.

The instruction validator needs Unicorn; the gallery harness needs
`@napi-rs/canvas`. The export and PNG validation use the standard Python library.
For a new capture, use an empty output directory and isolated MAME config:

```bash
python3 scripts/run_scenario.py \
  --mame /path/to/mame \
  --rom-dir roms \
  --scenario mame/scenarios/keeper-attract-firstboot.lua \
  --out captures/keeper-visible-new \
  --seconds-limit 30

python3 scripts/validate_keeper_capture.py \
  --capture-dir captures/keeper-visible-new
```

The first-boot NVRAM state matters: a previously initialized attract sequence
can show another match or an offscreen keeper. The new validation directory
and captures should retain their own run receipt.

Capture and validate the release sequence separately:

```bash
python3 scripts/capture_keeper_release.py --mame /path/to/mame \
  --out captures/keeper-release-visible-new
python3 scripts/validate_keeper_capture.py \
  --capture-dir captures/keeper-release-visible-new --actor 0x412dc8 \
  --first 3932 --last 3971 \
  --out build/pwrgoal/keeper-animations/release-runtime-validation \
  --exclude-rect 128,120,72,8 --check-plain-overlay --screen-animation \
  --label 'Original keeper throw · verified body sequence'
```
