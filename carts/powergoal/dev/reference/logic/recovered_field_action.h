#ifndef POWERGOAL_RECOVERED_FIELD_ACTION_H
#define POWERGOAL_RECOVERED_FIELD_ACTION_H
#include "recovered_player.h"
#include "recovered_ai_animation.h"

/* Native storage for original3271a/32722 and shared32ee8 continuation.
 * D6.w is the live movement speed, initialized by the original MOVEQ32.
 * A3 and D5.w become live only in the common recovery sequence. Actor+58
 * and+5a remain the original word countdown and literal pose in game RAM. */
typedef struct {
    uint32_t entry,continuation,sequence;
    uint16_t speed,pose;
    uint8_t finished,reserved[3];
} powergoal_field_action_state;

enum {
    POWERGOAL_FIELD_ACTION_BODY=1,
    POWERGOAL_FIELD_ACTION_SHADOW=2,
    POWERGOAL_FIELD_ACTION_CLAIM=3,
    POWERGOAL_FIELD_ACTION_SOUND=4,
    POWERGOAL_FIELD_ACTION_RELEASE=5
};
typedef struct {
    uint16_t kind,id;
    uint32_t entry;
} powergoal_field_action_event;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,fault_entry,render_helper;
    uint16_t render_base,render_height,event_count,reserved;
    uint8_t yielded,finished,claimed,shadow_requested;
    powergoal_field_action_event events[8];
} powergoal_field_action_events;

void powergoal_field_action_begin(powergoal_field_action_state *state,uint32_t entry);
/* Execute3271a (shot) or32722 (pass) through the next original974 yield or
 * real RTS32f2e. No incoming D-register is an action argument. Every interval
 * emits at most one body. Helper32924 uses six bases329a6 and direction words
 *32996 plus the literal actor pose;1796e uses a direct render_base. Candidate
 * body/shadow precede claim. The original32924 clip suppresses BOTH requests.
 * Direct releases2afa6/2b0e2 clear curve and request exactly one sound69/68;
 * they do not call the curved aerial wrappers32f92/32f42. Actor XY movement
 * uses the unchanged2062 Q14 table, and original ADD.B/LSR.B retain high
 * bytes in contact and ball-placement lookup indices. Full game RAM is
 * updated except renderer projection/cache and audio publication boundaries.
 * Resume the real selector/attacking caller in the SAME update after32f2e;
 * never substitute14ba8. Unknown continuations are explicit external_entry.
 */
powergoal_field_action_events powergoal_field_action_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_field_action_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const uint8_t atan_table[513]);

/* Original32924 image decision after45fa projection: wrapping unsigned clip
 * (x+224)<448 and(y+128)<384, raw projected_scale<0x20000 selects lod+3 and
 * doubles scale before4730. Direction uses FULL facingword>>5 into32996.
 * This helper is read-only. Original+4c/+4e writes happen even when clipped;
 * original raw+54 is written only if visible. They belong to the projection
 * boundary. Shadow177fa separately projects ground XY, uses3d5/renderword0.
 * Valid originalLOD is0..2; otherLOD returns32924 as external_entry.
 */
powergoal_ai_high_ball_image_result powergoal_field_action_images(
    const uint8_t actor[256],const uint8_t *program,uint16_t lod,
    uint32_t projected_scale,uint16_t projected_x,uint16_t projected_y);
#endif
