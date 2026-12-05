#ifndef POWERGOAL_RECOVERED_HIGH_BALL_H
#define POWERGOAL_RECOVERED_HIGH_BALL_H
#include "recovered_player.h"

/* Native storage for the actual four coroutine entries. D7.w is the live
 * vertical impulse; A3 and D5.w survive the recovery-helper yields. Original
 * actor counters, pose words and the height accumulator remain in game RAM. */
typedef struct {
    uint32_t entry,continuation,sequence;
    uint16_t impulse,pose;
    uint8_t finished,reserved[3];
} powergoal_high_ball_state;

enum {
    POWERGOAL_HIGH_BALL_BODY=1,
    POWERGOAL_HIGH_BALL_SHADOW=2,
    POWERGOAL_HIGH_BALL_CLAIM=3,
    POWERGOAL_HIGH_BALL_SOUND=4,
    POWERGOAL_HIGH_BALL_RELEASE=5
};
typedef struct {
    uint16_t kind,id;
    uint32_t entry;
} powergoal_high_ball_event;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,fault_entry,render_helper;
    uint16_t render_base,render_height,event_count,reserved;
    uint8_t yielded,finished,claimed,shadow_requested;
    powergoal_high_ball_event events[8];
} powergoal_high_ball_events;

void powergoal_high_ball_begin(powergoal_high_ball_state *state,uint32_t entry);
/* Run31c52/31c5a or31f16/31f1e through the next real974 yield or true RTS.
 * No incoming D-register is a live action input: the entries initialize D7.
 * Each interval emits at most one body. For31e82/321d0 render_table denotes
 * their SIX-base table and pose_offset is the literal actor+5a word (not*8).
 * Use the matching AI-image helper: both body and shadow candidates disappear
 * together when the original custom clip fails. For1796e render_base is a
 * direct image base; the original ground helper owns facing and clipping.
 * Events preserve candidate body/shadow, claim, sound and release order.
 * Claim follows body/shadow. Release events denote original possession-clear
 * instructions2afb4/2b0f0, after their one/two sound commands and before draw.
 * player is a convenient summary of those same events, not extra requests.
 * Projection/cache, sound publication, ball tick and other actors are external.
 * Finished continuation32ed4 or32f2e is the actual action RTS. Resume the
 * retained selector/attacking caller in the SAME update; never insert14ba8.
 * Unknown entry/continuation remains an explicit player.external_entry.
 */
powergoal_high_ball_events powergoal_high_ball_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_high_ball_state *state,const uint8_t *program,
    const int16_t cosine_q14[256],const uint8_t atan_table[513]);
#endif
