#ifndef POWERGOAL_RECOVERED_NEAR_ACTION_H
#define POWERGOAL_RECOVERED_NEAR_ACTION_H
#include "recovered_player.h"
#include "recovered_ai_animation.h"

/* Original16142/17830 continuation. D6 is defined by the body (3 then6).
 * MOVE.W/DBRA preserve incoming D7.high; unknown native CPU bits must stay
 * unknown in d7_known_mask. An inactive old scorer is not an input context. */
typedef struct {
    uint32_t entry,continuation,sequence,counts,d6,d7,d7_known_mask;
    uint8_t finished,reserved[3];
} powergoal_near_action_state;
typedef struct { uint32_t actor;uint16_t id,reserved; } powergoal_near_action_callback;
enum {
    POWERGOAL_NEAR_CALLBACK=1,POWERGOAL_NEAR_MATCH_WAKE=2,
    POWERGOAL_NEAR_SOUND=3,POWERGOAL_NEAR_RENDER=4
};
typedef struct { uint16_t kind,id;uint32_t actor; } powergoal_near_action_event;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,render_helper;
    powergoal_near_action_callback callback;
    uint16_t event_count,original_result;
    uint8_t yielded,finished,callback_requested,match_wake;
    powergoal_near_action_event events[4];
} powergoal_near_action_events;

void powergoal_near_action_begin(powergoal_near_action_state *state,
    uint32_t entry,uint32_t incoming_d7,uint32_t incoming_d7_known_mask);
/* Run to the next actual974 wait (word1) or original1619c RTS /14ba8 reset.
 * 17830 renders21 times (3,4,11,3); its contact test occurs AFTER each yield
 * of phase2. Seven15510/1556c idle yields follow. The final interval has no
 * invented wait. Resume the retained caller in that same update: original
 * AI30358 JSR returns3035e (MOVEQ0), then31644; player14db8 is a direct branch.
 * Output17188: table1613a, pose0..5, ground XY, NO rounded-facing addition,
 * NO shadow and NO world-height projection although actor.height is1.
 * Output179d0: ordinary idle table/pose and rounded full-word facing.
 * Renderer/cache, callback dispatch, sound queue and task21 scheduling are
 * explicit output boundaries. Callback, match wake, sound, render order is
 * retained in events; actual target-actor and match RAM writes happen here.
 */
powergoal_near_action_events powergoal_near_action_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_near_action_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const int16_t cosine_q15[256]);
/* Original51ce (not stricter51b6): height and ball-owner bit6 do NOT gate
 * this path. Original521a rectangle, target bit5, reaction bit, full facing
 * words and callback actor/id are retained. The caller owns actor+96/+a6. */
powergoal_near_action_events powergoal_near_action_contact(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t kind,
    uint16_t forward,uint16_t half_x,uint16_t half_y,
    const int16_t cosine_q14[256]);
/* Original7d98..7ea8 with7d64,4ea8,1fbe and5514. Returnsffff on rejection,
 * zero on accepted foul/match-state3, with original task21 wake event. */
powergoal_near_action_events powergoal_near_action_foul(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint32_t target,
    const uint8_t *program,const int16_t cosine_q15[256]);
/* Read-only17192..171e8 after original4580. LOD0 keeps word0; nonzeroLOD
 * and scale<20000 select word3 and double scale for4730. Unsigned wrapping
 * clips are(x+224)<448,(y+128)<384. No facing addition or shadow. Caller
 * applies original projected cache writes and31a0 queue submission. */
powergoal_ai_high_ball_image_result powergoal_near_action_images(
    const uint8_t actor[256],const uint8_t *program,uint16_t pose,uint16_t lod,
    uint32_t projected_scale,uint16_t projected_x,uint16_t projected_y);
#endif
