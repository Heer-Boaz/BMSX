#ifndef POWERGOAL_RECOVERED_RESTART_H
#define POWERGOAL_RECOVERED_RESTART_H
#include "recovered_match.h"
#include "recovered_player.h"

typedef struct {
    uint32_t entry,actor,pool,position;
    uint16_t x,y,announcement,reserved;
    uint8_t finished,padding[3];
} powergoal_restart_match_state;

typedef struct {
    uint32_t entry,actor,target,sequence;
    uint16_t remaining,buttons,announcement,reserved;
    uint8_t finished,padding[3];
} powergoal_corner_state;

typedef struct {
    uint32_t entry;
    uint16_t controller,reserved;
    uint8_t finished,padding[3];
} powergoal_restart_worker_state;

typedef struct {
    powergoal_match_result match;
    powergoal_player_events player;
    uint32_t render_helper;
    uint16_t graphic_id,render_word,render_height,reserved;
    uint8_t direct_graphic,claimed,released,padding;
} powergoal_restart_result;

/* Native continuation of original matchtask557c -> state4 entryd160.
 * One call advances through its next original974 yield or true b18 exit.
 * callback_mask gives actual accepted task IDs. Other restarts retain their
 * original external entries; no guessed rule or synthetic actor is selected.
 * Waits depend on live announcement/actor state, never host readiness edits. */
void powergoal_restart_match_begin(powergoal_restart_match_state *state);
powergoal_restart_result powergoal_restart_match_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_restart_match_state *state,
    const uint8_t *program,uint64_t callback_mask);

/* Enter only after real action5 callback dispatch selectede810. The state
 * preserves the approach target, live sequence pointer and countdown across
 * real yields. Completion is the original JMP14ba8, not a generic reset.
 * Draw requests retain original helper and world anchor. Direct graphic
 * candidates use original LOD/facing/phase; original4580/4730 cache and clip
 * remain an explicit presentation boundary handled by the host. */
void powergoal_corner_begin(powergoal_corner_state *state,uint32_t actor);
powergoal_restart_result powergoal_corner_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_corner_state *state,
    const uint8_t *program,const int16_t cosine_q14[256],
    const int16_t cosine_q15[256]);

/* Actual allocated task7 bodiese438 and1091a. The latter advances original
 * aim radius/countdowns/readiness and emits its12 world-space indicator draws;
 * neither task fabricates announcement completion or button input. Tick in
 * the externally established original task order. Other worker entries are
 * explicit boundaries. */
void powergoal_restart_worker_begin(powergoal_restart_worker_state *state,
    uint32_t entry);
powergoal_restart_result powergoal_restart_worker_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_restart_worker_state *state,
    const int16_t cosine_q14[256]);
#endif
