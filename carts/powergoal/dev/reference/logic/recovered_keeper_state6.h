#ifndef POWERGOAL_RECOVERED_KEEPER_STATE6_H
#define POWERGOAL_RECOVERED_KEEPER_STATE6_H

#include "recovered_keeper.h"

/* Original task registers survive the outer1bed0/974 yield. After2b22a
 * claims the ball,411b8a no longer names the opponent; the original A3
 * still does. Keep this state independently for each keeper task and
 * clear it when that task/scenario is reset. No private host state is
 * written into guest RAM. Entry1daac initializes a3 from the real owner. */
typedef struct {
    uint32_t a3;
} powergoal_keeper_state6_state;

/* The original b8a request following the opponent task's a36 resume.
 * id=task ID, p1=whether that task has a registered callback, address=actor.
 * The pending-bit2/+82 writes precede this event regardless of acceptance.
 * Other event kinds have the unchanged recovered_keeper.h contract. */
enum { POWERGOAL_KEEPER_STATE6_CALLBACK = 10 };

/* Render source corresponding to the same index in keeper.events.
 * Original21380 draws A3, whereas the other sequence helpers draw A2.
 * Preserve the world anchor as it was at the call, separately from all
 * six original queue arguments in the ordinary RENDER event. */
typedef struct {
    uint32_t actor;
    uint16_t x, y, height, reserved;
} powergoal_keeper_state6_draw_source;

typedef struct {
    powergoal_keeper_result keeper;
    uint16_t handled;
    /* True only when this family has handed control to a different original
     * state/program. A requested state change still runs at the next real
     * keeper dispatch. Packed0501d914 is included in this family's recovery
     * and is therefore not a finished action. No host reset is requested. */
    uint16_t finished;
    powergoal_keeper_state6_draw_source draw_sources[16];
} powergoal_keeper_state6_result;

/* One original inner call, ending at its real RTS to1bed0. The outer
 * dispatcher, projection and yield remain outside this function. Resume
 *1daac/state6 plus its saved continuations and the reached1d914..1da60 tail.
 * Other entries return handled=0/external_entry unchanged without writes.
 * registered_callback_mask uses bit task-ID for the current registrations;
 * the original callback return does not branch this keeper routine, but
 * its accepted/rejected request is exposed for the host task dispatcher.
 * The ROM, valid actor/context and camera fields have the existing keeper
 * contract. state->a3 is a live original register, not a guessed owner. */
powergoal_keeper_state6_result powergoal_keeper_state6_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    uint32_t context_address, uint32_t original_entry,
    powergoal_keeper_state6_state *state, uint32_t registered_callback_mask,
    const uint8_t *program, const int16_t cosine_q15[256]);

/* Original state10,1e006..1e180. This separately reached goal-flow coroutine
 * uses ordinary keeper events and only its own cached body projection.
 * Matchstate2 intentionally keeps1e018 alive until an original controller
 * callback or a real state guard changes it; there is no fabricated timeout.
 * Its packed0501d914 possession handoff uses the state6 recovery above.
 * Unsupported entries retain the usual explicit external_entry contract. */
powergoal_keeper_result powergoal_keeper_state10_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    uint32_t context_address, uint32_t original_entry,
    const uint8_t *program, const int16_t cosine_q15[256]);

#endif
