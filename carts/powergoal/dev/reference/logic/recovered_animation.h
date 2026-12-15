#ifndef POWERGOAL_RECOVERED_ANIMATION_H
#define POWERGOAL_RECOVERED_ANIMATION_H

#include <stdint.h>

/* Actor byte offsets in the original game: phase=0xac, countdown=0xad.
 * This is the running path at ROM 0x1660c, not a universal actor animation API.
 * Valid running states have phase 0..9 and countdown 0..1. Direction is the
 * eight-bit angle stored in the low byte of actor.word[0x5e]. */
typedef struct {
    uint8_t phase;
    uint8_t countdown;
} powergoal_run_animation;

/* Update once per executed running-animation tick, then return the graphic ID
 * drawn by that update. Leaving this game state can suspend/reset its counters.
 * The caller owns actual game-state scheduling and palette selection. */
uint16_t powergoal_run_animation_tick(powergoal_run_animation *state,
                                     uint8_t direction_angle);

#endif
