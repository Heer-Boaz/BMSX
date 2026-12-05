#ifndef POWERGOAL_RECOVERED_AI_ACTIONS_H
#define POWERGOAL_RECOVERED_AI_ACTIONS_H
#include "recovered_player.h"

/* Explicit coroutine for original AI turn, ground shot and distance-based
 * pass/lob. Sequence table/counters are original ROM values, not host timing. */
typedef struct {
    /* counts preserves original A4: sequence counter pointer, or the held
     * controller ability address across the optional pass-bonus yield. */
    uint32_t entry,table,counts;
    uint16_t phase,index,remaining,kind;
} powergoal_ai_actions_state;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,fault_entry;
    uint8_t yielded,finished,reserved[2];
} powergoal_ai_action_events;

/* Supported entrypoints:15442,15790,157a6,157b0,157b8,159d4,159ea,159f4.
 * Begin changes only host continuation state; tick executes the original
 * entry through its next real yield or completion boundary. */
void powergoal_ai_actions_begin(powergoal_ai_actions_state *state,uint32_t entry);
powergoal_ai_action_events powergoal_ai_actions_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_ai_actions_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const uint8_t atan_table[513]);

/* Original15886: caller supplies established pass fields and eligibility.
 * Includes original source sound ID, initial ball placement, curve wrapper,
 * launch target and a3 flag. No preparation/follow-through or task reset. */
powergoal_ai_action_events powergoal_ai_launch_pass(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    const int16_t cosine_q14[256]);
#endif
