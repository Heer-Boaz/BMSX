#ifndef POWERGOAL_RECOVERED_CONTACT_H
#define POWERGOAL_RECOVERED_CONTACT_H
#include "recovered_ball_control.h"
#include <stdint.h>

enum {
    POWERGOAL_CONTACT_CALLBACK = 1, /* Original 0xb8a, argument is actor ID. */
    POWERGOAL_CONTACT_SOUND = 2
};
typedef struct {
    uint16_t kind, id;
    uint32_t actor_address;
} powergoal_contact_event;
typedef struct {
    uint16_t original_result, event_count, contact_count, reserved;
    uint32_t contacted_actor, fault_entry;
    powergoal_contact_event events[40];
} powergoal_contact_result;

/* Original 0x2aa74..0x2ac0c, both ten-fielder pools. Keepers are separate.
 * Calls to actor callbacks (0xb8a) and sound (0x1886) become ordered events.
 * Callback-dependent actor continuations must be handled by the host; this
 * function does not silently run or replace the original scheduler.
 * initial_d1_low is the original entry D1.b, used unchanged by the special
 * ball-bit0 branch. Ordinary ball paths derive the byte from team flags.
 * Actor pointers, RAM and cosine table must be valid as in the other modules.
 * fault_entry=0x2b20a exposes the original zero-divisor fault on arbitrary
 * non-gameplay speed/range combinations, after the same preceding RAM writes.
 */
powergoal_contact_result powergoal_contact_fielder_ball(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint8_t initial_d1_low,
    const int16_t cosine_q14[256]);

/* Original0x2ac0e..0x2ace2, contact with the separate object413ac8/task24.
 * This is not a goalkeeper: keeper actors are412dc8 and4138c8. The original
 * ball task calls this only when fielder contact returned zero. callback_carry
 * is the real external0xb8a result (1=no callback accepted, 0=accepted), not a
 * guessed gameplay choice. The attempted callback is always emitted when the
 * geometry reaches it; RAM after that boundary depends on this carry bit.
 */
powergoal_contact_result powergoal_contact_object_413ac8(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint8_t callback_carry,
    const uint8_t atan_table[513], const int16_t cosine_q15[256],
    const int16_t cosine_q14[256]);

/* Original 0x2b1b8: deflection toward an offset target, exact travel time and
 * vertical impulse. Returns zero on completion or original fault PC0x2b20a
 * when distance/speed yields zero ticks. speed must be nonzero; the contact
 * caller guarantees at least12. */
uint32_t powergoal_deflect_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint16_t angle, uint16_t distance, uint16_t speed,
    const int16_t cosine_q14[256]);

enum {
    POWERGOAL_RECEIVE_BEGIN=0, POWERGOAL_RECEIVE_ACTIVE=1,
    POWERGOAL_RECEIVE_COMPLETE=2, POWERGOAL_RECEIVE_EXTERNAL=3
};
typedef struct {
    uint16_t phase, sequence_index, remaining, high_ball;
    uint32_t external_entry;
} powergoal_receive_state;
typedef struct {
    uint32_t external_entry, render_table;
    uint16_t pose_offset, render_x, render_y, render_facing, sound_command;
    uint8_t rendering, completed, callback_count, reserved;
} powergoal_receive_events;

/* Ordinary fast-ball reception: dispatcher0x168d6 -> reaction0x16994,
 * including the original ball-placement/ten-update animation and reset up
 * to0x14bf4. Initialize state to zero after a callback for actor flag+3d bit1.
 * Other pending reaction bits expose their original entry as external_entry.
 * callback_count reports registrations of handler0x168d6 through0xb7e.
 * On completed=1, resume the ordinary player controller in THE SAME update
 * using the now-cleared actor inputs (FF FF FF FF), not freshly latched keys.
 * Subsequent frame input latching proceeds normally. The complete flag is an
 * integration boundary; it is not itself an additional original yield.
 */
powergoal_receive_events powergoal_receive_player_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    powergoal_receive_state *state, const uint8_t *program,
    const int16_t cosine_q14[256]);

/* Original0x2adcc: one actual ball step followed by11 identical XYZ samples.
 * The reception path calls this only while ball.height is nonzero. */
void powergoal_receive_ball_step(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    const int16_t cosine_q14[256]);
#endif
