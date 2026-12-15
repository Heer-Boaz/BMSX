#ifndef POWERGOAL_RECOVERED_SELECTION_H
#define POWERGOAL_RECOVERED_SELECTION_H
#include <stdint.h>
#include "recovered_ball_control.h"

/* ROM 0x2c204. Choose among the four current-distance candidates at team+0x2c,
 * with the original ball-relative rectangle and controller-direction preference.
 * Returns the original actor address, or zero when no candidate passes.
 * No RAM is modified. program supplies the direction table at 0x2c29e. */
uint32_t powergoal_selection_candidate(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t team_address, uint32_t controller_address, const uint8_t *program);

/* One original task-0x20 interval from 0x2bef6 through 0x2c508, immediately
 * before controller-marker rendering, team-label animation and scheduler yield.
 * Includes nearest-opponent fields for all ten fielders, team possession/score
 * bookkeeping, skip-button detection, all controller masks 0..15, actor binding,
 * input copying and switch timers. No CPU emulation or guessed actor choice.
 *
 * Preconditions match the original game: two complete eleven-actor rosters,
 * team+0x4c roster base, side byte+0x17 in {0,255}, controller mask+0x16 in0..15,
 * round-robin index+0x50 in0..3, valid ball owner and controller bindings, and
 * four valid pointers in each candidate list at team+0x2c and team+0x3c.
 * The separate original ball-relations update prepares those candidate lists.
 * Each actor also has the preceding projection coordinates at+0x4c/+0x4e.
 * A sparse exercise must not leave candidate pointers to unexecuted actors.
 * Program is the verified Power Goal 2.5O ROM; q15 is its table at0x208a. */
void powergoal_selection_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t team_address, const uint8_t *program, const int16_t q15[256]);
#endif
