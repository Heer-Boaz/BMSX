#include "recovered_animation.h"

uint16_t powergoal_run_animation_tick(powergoal_run_animation *state,
                                     uint8_t direction_angle)
{
    /* ROM 0x1660c..0x16628: reload, advance modulo 10, then decrement.
     * A reload value of 2 therefore displays each pose for exactly 2 updates. */
    if (state->countdown == 0) {
        state->countdown = 2;
        state->phase = (uint8_t)(state->phase + 1);
        if (state->phase >= 10 && state->phase < 128)
            state->phase = 0;
    }
    state->countdown = (uint8_t)(state->countdown - 1);

    /* ROM 0x1662c..0x16648: eight direction groups of ten consecutive records.
     * ADDI.B wraps the low direction byte before the right shift. */
    const uint8_t rounded_angle = (uint8_t)(direction_angle + 0x10);
    const uint16_t direction = (uint16_t)(rounded_angle >> 5);
    return (uint16_t)(0x1bd4 + direction * 10 + state->phase);
}
