#ifndef POWERGOAL_RECOVERED_OFFICIAL_CONTACT_H
#define POWERGOAL_RECOVERED_OFFICIAL_CONTACT_H
#include "recovered_goal_actor.h"

/* Original registered-official reactions71ea/738a and shared recovery through
 *7338 ->6fa8. Reuses the official task's existing coroutine storage: sequence
 *is liveA3; D5/D6/D7 are FULL registers. No replacement scheduler is created.
 *The real70e0 dispatcher must already have consumed the callback and chosen
 *the reaction. A later70e0 callback may interrupt the last six recovery draws
 *after7340 has registered it again; retain the coroutine when70e0 returns.
 *
 *Each call advances to the next original974 yield or genuine6fa8 boundary.
 *The latter is an unconditional shared tail, not RTS: resume the existing
 *goal_actor6fa8 reset/normal loop in the SAME task update. Sound/register
 *events are in original order. Unknown entries return unchanged/external.
 *
 *Rendering events are candidates at the explicit projection/clip boundary.
 *The body uses71cc or7bd6, height is the exact current actor+0a word, and
 *airborne3220 shadow is an independent ground request even if body clips.
 *The alternate74c4 route requests two ordered graphics: body then overlay,
 *second exactly15 higher. Their common anchor is ground height0. Apply
 *powergoal_official_contact_project to each non-shadow candidate using the
 *actual45fa/4580 projected coordinates;4730 scale and queue remain external.
 *No phase, facing or timer is changed by the rendering adapter.
 */
powergoal_goal_actor_result powergoal_official_contact_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_goal_actor_state *state,
    const uint8_t *program,const int16_t cosine_q14[256]);

/* Original7c08 clip and7be0 visible-cache write. Unsigned WORD wrapping:
 *(px+224)<448 and(py+112)<368. Returns1 and writes actor+28/+2a only when
 *visible; otherwise returns0 without RAM writes. D0 graphics, D4 scale and
 *the31a0/3220 queue are deliberately outside this projection boundary. */
int powergoal_official_contact_project(uint8_t actor[256],
    uint16_t projected_x,uint16_t projected_y);
#endif
