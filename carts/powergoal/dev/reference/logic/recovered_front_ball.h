#ifndef POWERGOAL_RECOVERED_FRONT_BALL_H
#define POWERGOAL_RECOVERED_FRONT_BALL_H
#include "recovered_player.h"
#include "recovered_ai_animation.h"

/* Original31810/31818 standing and319ce/319d6 jumping actions. Actor+58
 * and+5a stay in game RAM. speed/impulse retain live D6.w/D7.w across974;
 * standing leaves those words unchanged. Jump initialization owns both words.
 * No incoming register other than those preserved words is an action argument.
 */
typedef struct {
    uint32_t entry,continuation;
    uint16_t speed,impulse;
    uint8_t finished,reserved[3];
} powergoal_front_ball_state;
enum {
    POWERGOAL_FRONT_BALL_BODY=1,POWERGOAL_FRONT_BALL_SHADOW=2,
    POWERGOAL_FRONT_BALL_CLAIM=3,POWERGOAL_FRONT_BALL_SOUND=4,
    POWERGOAL_FRONT_BALL_RELEASE=5
};
typedef struct {uint16_t kind,id;uint32_t entry;} powergoal_front_ball_event;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,fault_entry,render_helper;
    uint16_t render_height,event_count;
    uint8_t yielded,finished,claimed,shadow_requested;
    powergoal_front_ball_event events[8];
} powergoal_front_ball_events;

void powergoal_front_ball_begin(powergoal_front_ball_state *state,uint32_t entry,
                               uint16_t incoming_d6,uint16_t incoming_d7);
/* One original974 interval or real RTS3198c/31bae. The render event carries
 * table31c4a and pose_offset=(actor+5a)<<3. 31c1a uses ground179d0;31c32 uses
 * height179c4. Both request an independent ground shadow177fa even when body
 * clipping rejects the body. Events preserve body/shadow/claim/sound/release
 * order. Direct uncurved releases2afa6/2b0e2 request exactly69/68. Jump landing
 * requests74 before its first recovery draw. Projection/cache and sound queue
 * publication remain named host boundaries. Resume the actual selector/AI
 * caller in the SAME update after the real RTS, with no invented player reset.
 */
powergoal_front_ball_events powergoal_front_ball_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_front_ball_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const uint8_t atan_table[513]);

/* Read-only179da..17a38 decision shared by31c1a/31c32. Original unsigned
 * wrapped clip:(x+224)<448,(y+128)<384. LOD0 keeps table word0 and raw scale;
 * only nonzeroLOD with raw scale<0x20000 selects word3 and doubles scale.
 * Facing ADD.B followed by LSR.W preserves the full source high byte. Body
 * uses actor+20; independently requested shadow is graphic3d5/renderword0.
 */
powergoal_ai_high_ball_image_result powergoal_front_ball_images(
    const uint8_t actor[256],const uint8_t *program,uint16_t lod,
    uint32_t projected_scale,uint16_t projected_x,uint16_t projected_y);
#endif
