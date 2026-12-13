#ifndef POWERGOAL_RECOVERED_PLAYER_REACTION_H
#define POWERGOAL_RECOVERED_PLAYER_REACTION_H
#include "recovered_player.h"

/* Original reactions16ab2/16b66/16cfe and their shared16c16 lying/get-up tail. Live D4
 * height, D6/D7 countdowns and A1/A4 sequence indices survive original974
 * yields here. This state is not an original scheduler-stack loader. */
typedef struct {
    uint32_t entry,continuation;
    uint16_t phase,index,remaining,height;
} powergoal_player_reaction_state;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,render_helper;
    uint16_t render_height,shadow_offset;
    uint8_t yielded,finished,shadow_requested,release_called;
} powergoal_player_reaction_events;

void powergoal_player_reaction_begin(powergoal_player_reaction_state *state,
    uint32_t entry);
/* One original yield interval. Valid entries:16ab2,16b66,16cfe, or shared16c16.
 * Callback dispatcher168d6 has already selected the entry and set actor
 * flagsC000; this function does not repeat the dispatcher or callback.
 * Original body179c4 uses post-moveXYZ; shadow177fa uses the same groundXY.
 * Lying17a3a uses ground projection/4716; get-up17368 uses PRE-moveXY.
 *16ab2 moves forward at16 via16f30 and bodytable16aaa;16b66 moves backward
 * at2 via16f38 and bodytable16b5e. Both preserve the original33-yield fall.
 * 16cfe uses speed16 without turning, initial impulse40 and direct pose1717c.
 * player.render_table/pose/facing plus render_helper/height retain those
 * exact output boundaries. The fall's D4 height is separate from actor+0a.
 * release_called means the original conditional release2b288 was invoked;
 * whether it releases possession is decided by that unchanged C helper.
 * Completion clears pending reactions+3c and actor bits7/6, then reports
 *14ba8 BEFORE reset. Resume reset and outer dispatch in the SAME update.
 * No other actor, input latch, ball step, sound engine or scheduler runs.
 * Unknown entries remain explicit in player.external_entry/continuation. */
powergoal_player_reaction_events powergoal_player_reaction_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_player_reaction_state *state,const uint8_t *program,
    const int16_t cosine_q14[256]);
#endif
