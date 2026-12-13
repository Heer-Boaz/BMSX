# Possession, dribbling, ground kicks and the ball-frame prefix

The new native module is `logic/recovered_ball_control.c`, with its contract in
`recovered_ball_control.h`. It retains the original RAM layout so captured
states, actor pointers and unexplained fields remain directly comparable.
The host passes the 128 KiB Work RAM image explicitly; the module runs no
original processor instructions.

## Recovered entries

| Native entry | Original entry | Included behavior |
|---|---|---|
| `powergoal_claim_ball` | `0x2b22a` | Ownership flags, previous-owner release, owner/last-owner pointers, history, timers and curve reset |
| `powergoal_release_ball` | `0x2b288` | Release only when the caller really owns the ball |
| `powergoal_ground_kick` | `0x2af96`, `0x2af9e`, `0x2afa6` | Curve selection, sound request `0x69`, then the common impulse writes |
| `powergoal_apply_ground_kick` | `0x2afb4` | Common impulse writes, preserving the existing curve and issuing no extra sound request |
| `powergoal_dribble_follow` | `0x2ae20` | Follow the owner, turn the ball, small dribble hops, speed adjustment and owner-sensitive field bounds |
| `powergoal_collect_slow_ball` | Low-speed path of `0x2aa74` | Traverse the two ten-fielder pools and claim a nearby eligible ball; precondition: speed at most 16 |
| `powergoal_tick_ball_core` | `0x2a410..0x2a478`, with early exit to `0x2a4ec` | Age, timers, flag maintenance, possession following, then actual ball integration and eleven predicted positions |

The full contact routine includes high-speed reactions and scheduler calls.
Those paths are **not** replaced by the low-speed function. Goalkeepers are not
part of this routine's twenty-fielder traversal. The native experiment invokes
it only when its explicit speed precondition is satisfied.

## Possession and the original history

Ball flag-byte bit 7 means the ball is in the possession path. The current
owner pointer is at `0x411b8a`; the last owner/recipient pointer is at
`0x411b8e`. Actor flag-byte `+1` bit 6 is the corresponding possession flag.
The claim routine clears a previous owner's flag when needed, sets the new
owner, and copies the actor's team bit into ball flag bit 6. Reclaiming the
same already-owned ball is an early return.

The routine also calls original helper `0x68c8`. That helper shifts 31 actor
pointers at `0x41009c..0x410118` and inserts the new owner at the front. The C
port includes this complete 32-pointer history update. Ownership changes also
reset age and curve and set both the ball bookkeeping word and global word
`0x411b88` to `0xffff`. The broader use of those bookkeeping words remains
separate from their established effect here.

Release preserves the original stale pointer values: it changes flags and
resets age/curve, without inventing a null-pointer convention.

## Ground-kick details

The common impulse entry receives angle, horizontal speed and raw signed-16.16
vertical velocity. It releases the actor's possession flag, changes ball flags,
updates both goalkeeper direction words, writes the ball's velocity and
computes its first horizontal displacement with the original Q14 table.
Its reset countdown uses the low nibble of the existing game random word and
actor byte `+0x4a`; no host random-number generator is substituted.

The distinction between wrapper and common entry is observable. The wrappers
choose a curve byte and issue sound `0x69`. The input-controlled straight-kick
path can enter directly at `0x2afb4`, preserving curve and producing no extra
request there. Its higher-level routine already issues sound `0x69` before
choosing the curve branch. Consequently a curved path can contain two original
requests. The player and sound modules preserve their order.

The source of the shot's strength, charge timing and release conditions is
handled in `recovered_player.c`, not guessed inside the ball impulse kernel.

## Dribbling and external effects

Possession following uses the owner's facing, direction to the ball, distance
to the ball and movement speed. It can turn the ball by eight angle units,
reposition it at a bounded distance from the owner, generate a small hop or
adjust its speed. Signed field-edge comparisons depend on whether the owner
has itself crossed that edge; clamping the ball unconditionally would differ
from the original.

The original routine sometimes requests a visual effect through `0x52be`.
The native API returns that request as a `powergoal_ball_effect` containing
kind, position, height and angle. The rendering allocator is a separate
boundary. The validator records the original call and makes the external
allocator report unavailable, so no renderer state is silently claimed as
reconstructed.

The sound dispatcher is likewise an explicit boundary in the ball-kernel test.
Its requested ID is compared; the separately reconstructed sound module has
its own full state-and-packet validation.

## Angle and distance

`logic/recovered_geometry.c` reconstructs original `0x2bc3a` and `0x2bc1c`.
It uses the original 513-byte angle table at `0x2bcc2` and Q15 cosine table at
`0x208a`. The calculation retains octant selection, unsigned division and word
wrap, including the unusual double-`-32768` input case. It does not substitute
host `atan2` or `sqrt` rounding.

This geometry is used to update the selected actor's ball direction at `+0x70`
and distance at `+0x72`, and by the player's original goal-angle adjustment.

## Verification

`build/pwrgoal/ball-control/validation.json` records **11,616** original-code
comparisons:

| Contract | Cases |
|---|---:|
| Claim possession | 1,024 |
| Release possession | 512 |
| Curve-entry ground kicks | 5,376 |
| Common ground-kick entry | 512 |
| Dribble following | 1,968 |
| Low-speed fielder contact | 1,200 |
| Ball-frame prefix | 1,024 |

The tests compare the full Work RAM image, apart from 32 explicitly bounded
stack-scratch bytes and the synthetic return address. Original write events
are checked against the relevant state and stack spans. There are no unexpected
writes. Sound/effect call arguments are checked at the documented external
boundaries. Registers not in the semantic contract, CPU flags and cycle timing
are outside the native equivalence claim.

The independent geometry suite passes **8,682** cases, including all octants,
small integer vectors, zero, signed-word extremes and seeded random vectors.

Four additional real MAME captures verify complete entry/end boundaries:

- Claim: `0x2b22a → 0x3e2de`, including the history update.
- Dribble: `0x2ae20 → 0x2a44c`; ball `(25,8934,0) → (98,8859,0)`.
- Ground kick: `0x2afb4 → 0x15af0`, angle 96, speed 62, vertical velocity 32.0.
- Ball-frame prefix: `0x2a410 → 0x2a478`; ball
  `(-7082,3442,122) → (-7136,3403,90)`.

All four have identical complete Work RAM after the native operation, excluding
bounded callee stack scratch. The three subroutine captures verify the stacked
return address and four-byte SP advance; the prefix capture verifies its exact
end PC and unchanged SP. These captures contain no requested visual allocation,
which allows the stronger full-RAM comparison without replacing that effect.

## Repeat

```bash
python scripts/validate_ball_control.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/pwrgoal/ball-control/validation.json
python scripts/validate_geometry.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/pwrgoal/ball-control/geometry-validation.json
```

The original-instruction checks require the analysis requirements and a C11
compiler. `scripts/probe_ball_control.py --help` describes the independent MAME
captures. Use a fresh output directory for each capture.
