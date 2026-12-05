#ifndef POWERGOAL_RECOVERED_CONTACT_ACTION_H
#define POWERGOAL_RECOVERED_CONTACT_ACTION_H
#include "recovered_player.h"

/* Original32bd8 contact action. D6 horizontal speed and D7 vertical impulse
 * survive974 yields; the original height accumulator remains actor+9a.
 * This is a native coroutine position, not an original task-stack loader. */
typedef struct {
    uint32_t entry,continuation;
    uint16_t phase,velocity,impulse,reserved;
} powergoal_contact_action_state;
typedef struct {
    uint32_t actor;
    uint16_t id,reserved;
} powergoal_contact_action_callback;
typedef struct {
    powergoal_player_events player;
    uint32_t continuation,render_helper;
    powergoal_contact_action_callback callback;
    uint16_t render_base,render_height;
    uint8_t yielded,finished,callback_requested,claim_called;
    uint8_t shadow_requested,reserved[3];
} powergoal_contact_action_events;

void powergoal_contact_action_begin(powergoal_contact_action_state *state,
    uint32_t entry);
/* Run32bd8 through the next real974 yield or RTS32cd6. Entry reloads its
 * victim from actor+7a; no live incoming D-register is an action input.
 * Original order: victim flags/pending bit6/attacker pointer, callbackb8a,
 * sound6a, conditional claim2b22a, body. The callback requests another task;
 * this function does not execute that task or reaction16ab2 immediately.
 * player.rendering marks a DIRECT base, given by render_base, NOT a ROM LOD
 * table. Body17960 uses currentXYZ and ground shadow177fa; body1796e uses
 * currentXY with no shadow. Add the original ADD.B16/LSR.W5 facing index.
 * There are4 preparation,10 airborne and6 recovery yields. The landing
 * movement runs before the first recovery draw in that same interval.
 * On completion continuation32cd6 denotes the executed RTS: resume the
 * retained caller in the SAME update, without an invented reset. The AI
 * movement tail2fab0/17aa4 returns to its outer attack/defense caller.
 * Callback dispatch, sound producer, other actors, ball tick and renderer
 * remain explicit host/subsystem boundaries. Unknown entries stay explicit.
 */
powergoal_contact_action_events powergoal_contact_action_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_contact_action_state *state,const int16_t cosine_q14[256]);
#endif
