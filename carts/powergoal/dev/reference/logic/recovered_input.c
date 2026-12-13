/*
 * Readable reconstruction of Power Goal's input sampling at ROM 0x0007ae.
 * Original instruction range: 0x0007a4..0x0008cd (including the early-return tail).
 *
 * Each hardware input bit is active low. The original keeps four bytes per
 * player at WORK_RAM offsets 0x13c48, 0x13cc8, 0x13d48, 0x13dc8.
 * This pure function uses a compact 4x4-byte representation instead.
 *
 * Scope: equivalence of the 16 output state bytes for stable input-port values.
 * It does not preserve guest registers, SR/condition codes, bus access timing,
 * or model changing hardware inputs between the routine's repeated reads.
 */
#include "recovered_input.h"

static void update_state(powergoal_input_state *state, uint8_t sample)
{
    const uint8_t previous = state->current;
    state->previous = previous;
    state->current = sample;
    state->pressed_edges_active_low = (uint8_t)(sample | (uint8_t)~previous);
    state->released_edges = (uint8_t)(sample & (uint8_t)~previous);
}

/* Inputs are bytes read at 0x4a0002, 0x4a0003, 0x4a0007, 0x4a0012,
 * and 0x4a0017, in that order. force_others_ff is the byte at 0x40810f.
 * Its gameplay meaning has not yet been identified; the observed behavior is
 * to overwrite every byte of players 2-4's input states with 0xff.
 */
void powergoal_sample_inputs(powergoal_input_state states[4],
                            const uint8_t ports[5], uint8_t force_others_ff)
{
    const uint8_t p1 = (uint8_t)(((ports[0] & 0x10u) << 3) |
                                ((ports[1] & 0x07u) << 4) |
                                (ports[2] & 0x0fu));
    update_state(&states[0], p1);
    if (force_others_ff != 0) {
        for (unsigned player = 1; player < 4; ++player) {
            states[player].previous = 0xff;
            states[player].current = 0xff;
            states[player].pressed_edges_active_low = 0xff;
            states[player].released_edges = 0xff;
        }
        return;
    }
    const uint8_t p2 = (uint8_t)(((ports[0] & 0x20u) << 2) |
                                (ports[1] & 0x70u) | ((ports[2] & 0xf0u) >> 4));
    const uint8_t p3 = (uint8_t)(((ports[0] & 0x40u) << 1) |
                                ((ports[3] & 0x07u) << 4) | (ports[4] & 0x0fu));
    const uint8_t p4 = (uint8_t)((ports[0] & 0x80u) |
                                (ports[3] & 0x70u) | ((ports[4] & 0xf0u) >> 4));
    update_state(&states[1], p2);
    update_state(&states[2], p3);
    update_state(&states[3], p4);
}
