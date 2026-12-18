#ifndef POWERGOAL_RECOVERED_BALL_LAUNCH_H
#define POWERGOAL_RECOVERED_BALL_LAUNCH_H
#include "recovered_ball_control.h"
#include "recovered_geometry.h"

/* Original0x2b01e: release an actor's ball, clear curve, derive the arc from
 * distance/speed and publish the target. The original does not subtract the
 * current ball height in this variant. Returns0 on completion, or the exact
 * original divide-fault PC after the same preceding RAM changes. */
uint32_t powergoal_kick_to_distance(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint16_t angle,uint16_t distance,uint16_t speed,
    const int16_t cosine_q14[256]);

/* Original0x2b00c/0x2b004: the same distance-based kick with curve byte 1/ff.
 * These wrappers enter at2b022 and therefore preserve the just-set curve.
 * The caller owns sound and the ball's initial position. */
uint32_t powergoal_curved_kick_to_distance(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint16_t angle,uint16_t distance,uint16_t speed,
    uint8_t curve,const int16_t cosine_q14[256]);

/* Original0x2b0f0: height-corrected release used by the keeper's throw.
 * Preserves curve, sets the two original keeper flags and publishes target.
 * Does not emit sound; the original caller owns that event. Same fault API. */
uint32_t powergoal_throw_to_distance(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint16_t angle,uint16_t distance,uint16_t speed,
    const int16_t cosine_q14[256]);

/* Original0x30460: restart/release angle and distance, including original
 * match-state branches, fixed random bytes and first/second team candidate.
 * Fallback actor/team pointers must be valid. This routine writes no game RAM.
 * program provides the original angle byte table and513-byte atan lookup. */
powergoal_polar powergoal_release_target(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,const uint8_t *program,const int16_t cosine_q15[256]);
#endif
