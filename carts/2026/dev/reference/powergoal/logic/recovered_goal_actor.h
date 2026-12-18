#ifndef POWERGOAL_RECOVERED_GOAL_ACTOR_H
#define POWERGOAL_RECOVERED_GOAL_ACTOR_H
#include "recovered_match.h"

/* Original actor-task state. Actor+58 and actor fields remain in game RAM.
 * d6 retains the incoming low byte needed by action10 before its first draw;
 * d5/d7 and sequence/table preserve the original live registers over yields.
 * The selector now stores physical A3 after f5c8's signed ADDA.W. Historical
 * M16 boundary fixtures retain the earlier offset-word adapter and require
 * their documented one-time f470/f474 -> 10118/10296 conversion on import.
 * In fe08, sequence/table are physical A3/callback A4; d6 is the full
 * self-relative programme cursor defined by fe3e, then advanced via EXG.
 * It is not a walk phase and does not establish an unknown incoming D6. */
typedef struct {
    uint32_t entry,actor,sequence,table,d5,d6,d7,variant;
    uint32_t return_pc[4];
    uint8_t depth,finished,reserved[2];
} powergoal_goal_actor_state;

enum { POWERGOAL_GOAL_BODY=0,POWERGOAL_GOAL_OVERLAY=1,POWERGOAL_GOAL_SHADOW=2 };
enum { POWERGOAL_GOAL_CLAIM=13,POWERGOAL_GOAL_EFFECT=14 };
enum {
    POWERGOAL_GOAL_CACHE_NONE=0,POWERGOAL_GOAL_CACHE_PLAYER=1,
    POWERGOAL_GOAL_CACHE_OFFICIAL=2,POWERGOAL_GOAL_CACHE_OFFICIAL_DIRECT=3,
    POWERGOAL_GOAL_CACHE_PLAYER_TABLE=4
};
typedef struct {
    uint32_t helper,table;
    uint16_t base,pose,graphic,render_word,x,y,height,facing;
    uint16_t phase,event_index;
    uint8_t layer,contact_offset,cache_projection,reserved;
} powergoal_goal_actor_render;
typedef struct {
    powergoal_match_result match;
    uint32_t continuation,variant;
    uint16_t render_count,arrived;
    powergoal_goal_actor_render renders[4];
} powergoal_goal_actor_result;
typedef struct {uint32_t entry;uint8_t finished,reserved[3];} powergoal_goal_worker_state;

/* Begin only after the actual168d6/actiontable5590 dispatch selected this
 * entry. live_d6 is the genuine interrupted actor task's D6; action10 reads
 * its low byte on paths that do not first overwrite it. It is not default0.
 * This adapter does not repeat the c9ca score-award prefix. */
void powergoal_goal_actor_begin(powergoal_goal_actor_state *state,
    uint32_t actor,uint32_t entry,uint32_t live_d6);
/* One original yield interval. projected_x is the original4580 result for
 * the actor's current groundXY: f570's visibility gate consumes it. Other
 * projection/4730/queue effects stay at the explicit render boundary.
 * Render metadata matches MATCH_RENDER events by event_index; those are the
 * same ordered requests, not a second draw list. Underlay and overlay are
 * distinct. contact_offset means originaldad4 projected offsets, never world
 * offsets. The renderer owns the individual clip of each request.
 * Scorer10118 table100ae requests carry the actual D4 body height, including
 * zero-phase intervals that do NOT overwrite actor+0a, followed by a separate
 * ground shadow3220. This body is reached only after its own D6=0/4 writes;
 * it does not prove any incoming unknown D6 value. Scorer10296 table1025c
 * overlays follow an ordinary10d52 underlay, which itself defines D6.
 * Scorerfe08 draws one ground body via31a0: table is the actual basepointer
 * in410782 (fd4e, thenfc56), pose is WORD(A3), graphic adds D5.low and
 * render_word retains D5.high. No contact overlay or extra shadow follows.
 * callback_mask denotes actual registered callback acceptance. Genuine
 * formation arrival increments4106de; no readiness is manufactured.
 * cache_projection4 is the original179d0 table request: table/pose retain
 * the real scale-dependent LOD choice; graphic is only an unscaled candidate.
 * Official cache2 runs image-phase/cache writes at the renderer boundary,
 * once with actual projectedXY; the event candidate uses a pre-call copy.
 * cache3 is official7bd6 direct-image clipping and visible+28/+2a writes.
 * Completion/external_entry preserves14ba8,1bdf8 or an unported original PC.
 */
powergoal_goal_actor_result powergoal_goal_actor_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_goal_actor_state *state,
    const uint8_t *program,const int16_t cosine_q14[256],
    const int16_t cosine_q15[256],uint16_t projected_x,uint64_t callback_mask);

/* Original goal callback retry and sound/camera workers requested as task7.
 * Caller honors actual wait_ticks and task allocation/exit events. */
void powergoal_goal_worker_begin(powergoal_goal_worker_state *state,uint32_t entry);
powergoal_match_result powergoal_goal_worker_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_goal_worker_state *state,
    uint64_t callback_mask);
/* Original70e0: a registered official callback selects the first set flag
 * via70a0, preserving the interrupted continuation when no new flag wins. */
powergoal_match_result powergoal_goal_official_dispatch(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t *program);
#endif
