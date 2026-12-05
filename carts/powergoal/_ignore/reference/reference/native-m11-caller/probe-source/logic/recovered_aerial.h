#ifndef POWERGOAL_RECOVERED_AERIAL_H
#define POWERGOAL_RECOVERED_AERIAL_H
#include "recovered_player.h"

/* Explicit continuation for the four original standing aerial-action entries
 * 3225e/32266/3226e/32276. Original pose/timer/variant fields remain in RAM;
 * only the coroutine program position is held here. Begin does not change RAM. */
typedef struct {
    uint32_t entry;
    uint16_t phase,reserved;
} powergoal_aerial_state;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,fault_entry;
    uint8_t yielded,finished,claimed,shadow;
} powergoal_aerial_events;

void powergoal_aerial_begin(powergoal_aerial_state *state,uint32_t entry);
/* Run through the next real yield974 or action RTS323f4. On finish the
 * continuation marker is323f4: the original action returned, and the host
 * must resume its retained caller. A selector caller continues at2fe7e and
 * produces D0=-1; outer2f79a resets choices, but attacking callers31100/3125c
 * instead execute the distinct tail below. Attract150a8 can also call this
 * action directly and return14bfe. No universal caller reset is implied.
 * Body179d0 and ground shadow177fa are separate original render events.
 * No player selection, other actor, scheduler, ball update or renderer runs. */
powergoal_aerial_events powergoal_aerial_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_aerial_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const uint8_t atan_table[513]);

/* ROM32416 and shared31bd6: standing contact window, original ball claim,
 * history and held-ball flags. Returns1 when the claim path executes, else0. */
uint16_t powergoal_aerial_contact(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor);
/* Original successful attacking caller tails3110e..3111c and3125e..3127c.
 * Both clear the four actor input bytes and set actor+c2=ffff, then RTS to
 * the attacking outer caller2f7b0→2f77e. They do not execute reset_choices. */
void powergoal_aerial_attack_return(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor);
/* ROM32f42/32f92 select original curvature from table32fe2. Curved variants
 * intentionally request the same sound twice (wrapper then launch); straight
 * requests it once. Pass uses height-corrected2b0d2/da/e2/f0; shot2af96/9e/a6. */
powergoal_aerial_events powergoal_aerial_pass(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t angle,
    uint16_t distance,uint16_t speed,const uint8_t *program,
    const int16_t cosine_q14[256]);
powergoal_aerial_events powergoal_aerial_shot(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t angle,
    uint16_t speed,uint32_t vertical_velocity,const uint8_t *program,
    const int16_t cosine_q14[256]);
#endif
