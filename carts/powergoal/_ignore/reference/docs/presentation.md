# Original fade and palette workers

[`recovered_presentation.c`](../logic/recovered_presentation.c) reconstructs two
presentation workers used during the goal-to-kickoff transition: task 4 at
`0x3ad6` and task 3 at `0x394c`. Both finish through the original decrement of
the shared word counter at Work RAM `0x40f546`. The native host can therefore
wait for their actual completions rather than clear the readiness counter
after a guessed delay.

The reference is the supplied Power Goal 2.5O program. The SHA-256 of its first
1 MiB is
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.
The public state and event types are in
[`recovered_presentation.h`](../logic/recovered_presentation.h).

## Task 4: line-RAM word fade

| Original address | Native operation |
|---|---|
| `0x3ac0` | `powergoal_fade_request`: toggle packed argument bit 26 and increment the shared busy counter |
| `0x3ad6` | `powergoal_fade_begin`: copy the actual task parameter and initial video word |
| `0x3ae4`–`0x3b70` | `powergoal_fade_tick`: update selected nibbles, submit the repeated-word write, yield/retry and complete |
| `0x35ea` | External queue acceptance for a 224-word fill |
| `0x3446` | Original queued transfer: repeat one big-endian word into successive video words |

The worker reads its initial word at
`0x626200 + signed_word(ram + 0x810c)`. Its high parameter byte selects four
nibbles with bits 3–0; bit 7 chooses incrementing instead of decrementing.
Each selected nibble moves by one and saturates at 0 or 15. The next parameter
byte is the remaining-count byte. The low parameter word is the interval.

Each queued fill supplies `video_address`, `value` and
`count_minus_one = 223`. A rejected queue request keeps the updated word,
subtracts 16 from the wrapping interval accumulator and yields for one update.
An accepted request also yields. Subsequent interval yields and the final
completion preserve the original signed branches and byte/word overflow.

Two details are easy to lose in a direct-looking rewrite. First, the original
`DBRA` leaves the low word of D3 equal to `0xffff`; the later longword test
therefore does not stop a saturated or unselected fade. A zero nibble mask
still performs its requested writes and yields. Second, decrementing remaining
byte `0x80` produces `0x7f` with signed overflow, so the original `BGT` does not
continue merely because the result byte looks positive. Both behaviors are
preserved and instruction-tested.

The request helper and worker are deliberately separate. A caller that has
already executed the reconstructed `0x3ac0` request passes its transformed
argument directly to `powergoal_fade_begin`; calling `powergoal_fade_request`
again would incorrectly toggle the argument and increment the counter twice.
The match controller already performs that request. The host supplies the
initial word from its video-memory mirror, applies accepted fills there, and
resumes the worker once for each original yield.

## Task 3: palette interpolation

The announcement module owns palette request `0x38f8`, descriptor allocation
and the flags set/cleared by `0x38dc`/`0x38ea`. Its task-3 allocation event
contains the address of the original ten-byte descriptor. This module owns
the worker that consumes it.

| Descriptor offset | Meaning in the original worker |
|---|---|
| `+0`, byte | Maximum interpolation count; zero defaults to 255 |
| `+1`, byte | Step per RGB component; zero defaults to 1 |
| `+2`, word | Interval accumulator increment |
| `+4`, word | Palette index, group count and source flags |
| `+6`, longword | Packed-color source address or relative-pointer table |

`powergoal_palette_begin(ram, program, program_size, state, descriptor)` reads
and decodes that record without changing Work RAM. It accepts the bounded
original allocation contract of one to four groups: 16, 32, 48 or 64 colors.
It rejects out-of-range descriptors, unavailable source words or larger
groups. The original task reserves 192 bytes each for target and current RGB;
this port does not extend those original buffers for unobserved inputs.

The destination is
`0x440000 + ((group_word & 0x01ff) << 6)`. Target data has three source forms:

- Ordinary packed 16-bit colors, read from the supplied program or Work RAM.
- Group-word bit 14 selects an all-zero target, taking priority over bit 15.
- Bit 15 selects a table of signed relative word pointers. Each pointer is
  relative to its own address and selects one 16-color block.

The packed color is decoded through the original 32-byte lookup at `0x34f8`,
using the original `0x3518` component-bit ordering. The result is a sequence
of R, G, B bytes. There is no host gamma conversion or guessed palette.

The public `powergoal_palette_expand_word(program, packed)` exposes this same
conversion as one `0x00RRGGBB` value. The host also uses it for the direct
palette-copy queue `0x363e` and its original executor `0x34a8`: that operation
reads two packed source bytes and writes four destination bytes per color.
It is a conversion, so a four-byte raw copy would produce incorrect colors.
The announcement validator separately compares this executor with the
original instructions.

`powergoal_palette_tick(ram, state, queue_accepted, queue_busy, palette_rgb)`
runs one original resume, ending at its next one-update yield or completion.
Its queue events use this contract:

| Event | Original request / transfer | Host operation |
|---|---|---|
| `POWERGOAL_PALETTE_READ_RGB` | `0x364c` / `0x349c` | Read `color_count` video longwords, discard each upper byte and provide R, G, B bytes through `palette_rgb` when the request is accepted |
| `POWERGOAL_PALETTE_WRITE_RGB` | `0x3644` / `0x348c` | Write the event's RGB bytes as big-endian video longwords `0x00RRGGBB` |

Both supply `video_address` and `count_minus_one = color_count - 1`. The event's
RGB pointer refers to storage in the worker state. A host should consume or
copy it before the next interpolation update. `palette_rgb` is required for
an accepted read; other calls may pass `NULL`.

The initial read retries if refused and always yields after acceptance. Only
on the following resume does the original worker clear the descriptor's first
longword, allowing the original allocator to reuse that descriptor. The copied
parameters and RGB buffers remain in the worker's own state.

Each update moves every unequal component toward its target by the parameter
step, saturating at the target. An accepted write yields before testing its
queue-status byte. A **positive signed** status byte continues the wait;
`0x80` and `0xff` do not. Queue refusals, busy waits and interval waits retain
the original accumulator changes. Reaching the target on a changed update
does not immediately count as the unchanged completion condition: the worker
checks the original changed flag and remaining count in their actual order.

When complete, the worker decrements `0x40f546` once. Further ticks on the
finished state are inert. Neither the host nor the announcement controller
should substitute a separate completion countdown or clear that counter.

Announcement ID 30 uses group word `0x0248`, which selects 32 colors at
`0x441200`. Its three observed start configurations are included explicitly
in the instruction suite: parameters `0x00040010` and `0x00020010` with source
`0x467b2`, and `0x00080010` with source `0x3bc0`. Their completion times depend
on the current video colors and queue schedule. The test examples deliberately
start with white RGB and record that input assumption.

## Evidence

The validators execute the supplied instructions in Unicorn's MC68020 model
and compare the C worker after every yield. Queue acceptance, copied video
data and task deletion are explicit boundaries; the original scheduler and
hardware queue allocation bodies are not reconstructed by these tests.

| Check | Task 4 | Task 3 |
|---|---:|---:|
| Cases | 643 | 178 |
| Task-request cases, separate from worker runs | 192 | 0 |
| Fully completed worker cases | 384 | 126 |
| Explicitly bounded worker prefixes | 67 | 52 |
| Original coroutine segments compared | 13,740 | 5,734 |
| Original yields compared | 13,356 | 5,608 |
| Queue attempts | 4,417 | 1,738 |
| Queue rejections | 146 | 29 |
| Accepted palette writes | — | 1,531 |
| Original memory-write events checked | 36,552 | 105,531 |
| Unexpected write events | 0 | 0 |

Task 4 compares the full Work RAM at each case end except 14 bytes of its
bounded task stack. At every segment it also compares original queue
arguments, yield addresses/counts, D2/D4 words, packed-parameter bytes and the
shared counter. Task 3 excludes its 410-byte bounded stack region from the
full-RAM comparison, while comparing every target/current RGB byte, queue
payload, parameter, interval, descriptor, counter and yield boundary.
Writes outside the corresponding stack/descriptor/counter contract fail the
test. Seeded raw intervals that can delay completion for many updates are
reported as bounded prefixes, not claimed as completed executions.

The receipts include program and reconstructed-source hashes:

- [Task-4 instruction receipt](../build/pwrgoal/presentation/original-instruction-validation.json)
- [Task-3 instruction receipt](../build/pwrgoal/presentation/palette-instruction-validation.json)

Reproduce them from the project directory with Unicorn 2.1.4 available:

```bash
python3 scripts/validate_presentation.py
python3 scripts/validate_palette_task.py
```

These are instruction and queue-contract comparisons. They do not establish
an exact MAME screenshot of the complete goal-to-kickoff transition. Native
video-buffer execution and simplified-screen integration have their own host
checks; the original field renderer, camera and complete scheduler remain
separate reconstruction work.
