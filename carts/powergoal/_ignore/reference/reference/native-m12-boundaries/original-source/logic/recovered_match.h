#ifndef POWERGOAL_RECOVERED_MATCH_H
#define POWERGOAL_RECOVERED_MATCH_H
#include "recovered_field.h"
#include <stdint.h>

enum {
    POWERGOAL_MATCH_SOUND=1, POWERGOAL_MATCH_SOUND_STOP=2,
    POWERGOAL_MATCH_TASK_RESTART=3, POWERGOAL_MATCH_TASK_WAKE=4,
    POWERGOAL_MATCH_TASK_ALLOC=5, POWERGOAL_MATCH_CALLBACK=6,
    POWERGOAL_MATCH_REGISTER=7, POWERGOAL_MATCH_SCORE_DRAW=8,
    POWERGOAL_MATCH_PRESENTATION=9, POWERGOAL_MATCH_TASK_KILL=10,
    POWERGOAL_MATCH_TASK_EXIT=11, POWERGOAL_MATCH_RENDER=12
};
typedef struct {
    uint16_t kind,id;
    uint32_t entry,arg0,arg1,arg2;
} powergoal_match_event;
typedef struct {
    uint16_t count,wait_ticks;
    uint32_t external_entry,fault_entry;
    uint8_t finished,reserved[3];
    powergoal_match_event events[64];
} powergoal_match_result;
typedef struct { uint16_t x,y; } powergoal_match_point;
typedef struct {
    uint32_t entry,actor,scoring_pool,other_pool;
    uint32_t after_announcement;
    uint16_t announcement,own_goal,ready_target,formation_d0,formation_d1;
    uint8_t registered_skip,finished;
} powergoal_match_state;
typedef struct {
    uint16_t phase,sequence_index,remaining,render_word;
    uint32_t actor;
} powergoal_kickoff_state;

/* Begin after the already recovered goal-award prefix has run exactly once.
 * The ordinary/own-goal continuations start at ca22/cc30 respectively. */
void powergoal_match_goal_begin(powergoal_match_state *state,
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],const powergoal_goal_award *award);
/* One original match-task yield interval. callback_mask supplies the actual
 * externally accepted callback IDs (bitID); unavailable callbacks retain the
 * original retry waits/lists. The caller must honor wait_ticks and drive the
 * separately requested actor/presentation tasks; this is not a task scheduler.
 * RAM readiness gates are never manufactured:410162 announcement,4106de actor
 * arrivals,4106c4 result presentation and410841 replay completion. */
powergoal_match_result powergoal_match_resume(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    powergoal_match_state *state,const uint8_t *program,uint64_t callback_mask);
/* Original registered callback c636. Returns0 unless the goal task has
 * actually registered this callback; acceptance selects the original skip
 * path, not a host reset. Player input/skip-task signaling remains external. */
int powergoal_match_request_goal_skip(powergoal_match_state *state);
/* Original2d662. Ineligible actor+1 bit0 preserves the supplied D0/D1 words.
 * Valid actors/team formation tables are required. May claim the kickoff ball
 * through2b22a, including ownership history, exactly like the original. */
powergoal_match_point powergoal_match_formation_position(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *program,
    uint16_t incoming_d0,uint16_t incoming_d1);
/* Score VRAM preparation2c6fe. Emits the original3664 destination, ROM record
 * and style; no Work RAM is changed by this helper. */
powergoal_match_result powergoal_match_score_draw(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t team,const uint8_t *program);
/* Original14604 replay-marker inspection. Returns1 at original14664 when a
 * replay must be awaited, otherwise includes14690..14698 and returns0.
 * Uses the original128KiB RAM mirror for418000+record offsets; a valid recorded
 * stream with terminators is required, as by the original unbounded scan. */
int powergoal_match_inspect_replay(uint8_t ram[POWERGOAL_WORKRAM_BYTES]);
/* Original10754..107a2, after callback registration and before pose timing. */
void powergoal_match_kickoff_prepare(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,const int16_t cosine_q15[256]);
/* Original actor14 entry106be..106f8, before the idle drawing/alignment call.
 * Registers the real kickoff callback10748 immediately; no idle completion
 * is fabricated. Enter only after the actual reaction dispatcher chose14. */
powergoal_match_result powergoal_match_kickoff_register(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor);
/* Original168d6 dispatch up to the first actual handler. Highest pending bit
 * wins. Bit0 follows55e0, clearing only that pending bit and selecting the
 * original action table5590. Other handlers remain explicit external entries.
 * With no pending bits the original callback is registered and this returns. */
powergoal_match_result powergoal_match_dispatch_reaction(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *program);
/* Original14ba8..14bf4. Stops at168d6 if a reaction remains pending, preserving
 * all writes before that call. Otherwise performs the normal reset and
 * registers168d6, stopping at normal-control continuation14bf4. The reset of
 * the emulated stack pointerA7=A6 belongs to the external task context. */
powergoal_match_result powergoal_match_player_reset(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor);
/* Original kickoff callback10748 through1081e. First call initializes from
 * the actor14 callback context; subsequent calls advance one original yield.
 * The player must have reached this real callback before beginning. Uses the
 * original target selection5070, geometry4ea8, release2b01e and pose sequence.
 * Rendering block107e6..10812, including cached projection fields and calls
 *4580/4730, is an explicit world-coordinate/graphic event. Its camera writes
 *are external. Completion stops at player-reset entry14ba8. */
void powergoal_match_kickoff_begin(powergoal_kickoff_state *state,
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor);
powergoal_match_result powergoal_match_kickoff_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_kickoff_state *state,
    const uint8_t *program,const int16_t cosine_q14[256],const int16_t cosine_q15[256]);
/* Match task557c, state5 -> d3f2 -> b18: the keeper owns the continuation. */
powergoal_match_result powergoal_match_keeper_possession(void);
#endif
