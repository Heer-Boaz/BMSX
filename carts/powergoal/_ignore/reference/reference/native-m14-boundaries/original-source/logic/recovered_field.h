#ifndef POWERGOAL_RECOVERED_FIELD_H
#define POWERGOAL_RECOVERED_FIELD_H
#include "recovered_ball_control.h"

enum { POWERGOAL_FIELD_SOUND=1, POWERGOAL_FIELD_TASK=2,
       POWERGOAL_FIELD_MATCH_WAKE=3, POWERGOAL_FIELD_NET_DRAW=4 };
typedef struct {
    uint16_t kind,id;
    uint32_t entry;
} powergoal_field_event;
typedef struct {
    uint16_t count,match_request;
    powergoal_field_event events[8];
} powergoal_field_events;
/* Original 0x2b2aa, including 0x5514 state publication. net_depth is the
 * sixteen ROM words at0x2b8ec. Renderer helpers and task activation are events.
 * Invoke at the original caller boundary (0x40fc4a must be zero there). */
powergoal_field_events powergoal_field_boundaries(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint16_t net_depth[16]);

/* Original0x2b924: update all22 actors' current/predicted ball geometry and
 * both teams' nearest-four lists, retaining stale entries exactly as original.
 * Team records must have valid pool pointers and at least valid retained list
 * pointers for the final candidate check. */
void powergoal_update_ball_relations(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    const uint8_t atan_table[513],const int16_t q14[256],const int16_t q15[256]);

typedef struct {
    uint32_t actor_address,team_address,continuation;
    uint8_t own_goal;
} powergoal_goal_award;
/* Original goal-award prefix0xc9ca, stopping before0x2c6fe is called at ca22
 * or cc30. Applies original score/person/controller counters and release.
 * Call once after the match-state2 event. Celebration/restart remains external. */
powergoal_goal_award powergoal_begin_goal_award(uint8_t ram[POWERGOAL_WORKRAM_BYTES]);
#endif
