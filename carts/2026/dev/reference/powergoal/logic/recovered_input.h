#ifndef POWERGOAL_RECOVERED_INPUT_H
#define POWERGOAL_RECOVERED_INPUT_H

#include <stdint.h>

typedef struct {
    uint8_t previous;
    uint8_t current;
    uint8_t pressed_edges_active_low;
    uint8_t released_edges;
} powergoal_input_state;

/* ROM0x7ae: stable bytes from five hardware input addresses, in the order
 * 0x4a0002,0x4a0003,0x4a0007,0x4a0012,0x4a0017. See docs/logic.md. */
void powergoal_sample_inputs(powergoal_input_state states[4],
                            const uint8_t ports[5], uint8_t force_others_ff);

#endif
