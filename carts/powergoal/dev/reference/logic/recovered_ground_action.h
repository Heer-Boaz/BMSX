#ifndef POWERGOAL_RECOVERED_GROUND_ACTION_H
#define POWERGOAL_RECOVERED_GROUND_ACTION_H
#include "recovered_player.h"

/* Original15b18 ground challenge. Counters corresponding to live D6/D7/A4
 * survive each original974 yield here; pose, velocity and contact bits stay
 * in the original actor record. This is not a saved scheduler-stack loader. */
typedef struct {
    uint32_t entry,continuation;
    uint16_t phase,index,remaining,hit_kind;
} powergoal_ground_action_state;
typedef struct {
    uint32_t actor;
    uint16_t id,reserved;
} powergoal_ground_action_callback;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,fault_entry;
    powergoal_ground_action_callback callbacks[2];
    uint8_t yielded,finished,claimed,callback_count;
} powergoal_ground_action_events;

void powergoal_ground_action_begin(powergoal_ground_action_state *state,uint32_t entry);
/* Complete original15b18 ->1761a ->15cb2/17322 interval. Render179d0 uses
 * post-move actor XY; recovery17368 uses the pre-move XY retained in D2/D3.
 * The52be effect allocator is the same explicit output boundary as ordinary
 * movement/dribbling: player.effect records kind0/XYZ/facing, not pool writes.
 * Callback0xb8a requests retain original order, target actor and actor ID.
 * On completion continuation is14ba8 (reset entry, NOT yet executed), or
 *15b94 (the actual RTS). A caller that JMPs from defensive316fa returns via
 *3127e's original caller2f7b8 ->2f77e, with no reset_choices. Resume the
 * retained caller in the same game update. No ball tick or other actor runs.
 */
powergoal_ground_action_events powergoal_ground_action_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_ground_action_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const int16_t cosine_q15[256]);

/* Original15ba4..15c90: nearby ball-owner reaction request. Includes the
 * original older4ea8 geometry, byte-wrapped stat/random comparison and1fbe
 * random-state step; does not execute the requested actor+60 reaction. */
void powergoal_ground_action_opponent(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,const int16_t cosine_q15[256]);
/* Original5250: signed-height guard and unsigned, wrapping actor-relative
 * ball rectangle. Returnsffff on contact, zero on miss, and writes no RAM. */
uint16_t powergoal_ground_action_ball_window(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    uint16_t forward,uint16_t half_x,uint16_t half_y,uint16_t height,
    const int16_t cosine_q14[256]);
/* Original51b6 with521a: nearest-actor rectangle, owner/height/flags guards,
 * exact reaction-bit/facing writes and one callback on success. */
powergoal_ground_action_events powergoal_ground_action_nearest(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t hit_kind,
    uint16_t forward,uint16_t half_x,uint16_t half_y,
    const int16_t cosine_q14[256]);
#endif
