#ifndef POWERGOAL_RECOVERED_KEEPER_H
#define POWERGOAL_RECOVERED_KEEPER_H
#include "recovered_ball_control.h"
#include <stdint.h>

#define POWERGOAL_KEEPER_CONTEXT_BYTES 58u

enum {
    POWERGOAL_KEEPER_SOUND = 1,
    POWERGOAL_KEEPER_TASK_STOP = 2,
    POWERGOAL_KEEPER_MATCH_WAKE = 3,
    POWERGOAL_KEEPER_EFFECT = 4,
    POWERGOAL_KEEPER_RENDER = 5,
    POWERGOAL_KEEPER_TASK_RESUME = 6,
    POWERGOAL_KEEPER_SOUND_STOP = 7,
    POWERGOAL_KEEPER_TASK_CREATE = 8,
    POWERGOAL_KEEPER_GROUND_SHADOW = 9,
    /* Kind10 belongs to the separate state6 callback contract. */
    POWERGOAL_KEEPER_RENDER_STATE = 11
};
enum {
    POWERGOAL_KEEPER_BODY_STATE_ENABLED = 1,
    POWERGOAL_KEEPER_BODY_STATE_TRUNCATED = 2
};
/* Ordered original external calls. Render: id=graphic, p1=render word,
 * p2/p3=projected XY, p4=draw word, address=sort word. Effect: id=kind,
 * p1/p2/p3=world XYZ. Sound/task events use id. Task-create also uses
 * address for its original entry pointer. Ground-shadow: id=graphic3d5,
 * p1/p2=worldXY before movement, render word/height zero. Its separate
 *4580/4716 projection and3220 background allocation remain render boundaries.
 * RENDER_STATE is native presentation metadata, not an extra original queue
 * call: id is the exact following RENDER event index, p1/p2/p3 are actor
 * worldX/Y/height at that body request, p4=0, address is228e2 or22996.
 * It is emitted only for a requested body, when ready-jump1c7e6 enabled
 * BODY_STATE_ENABLED in result.reserved for this interval. Later bodies in
 * the same interval also receive their own state, including reset heights.
 * Original RENDER projected/cache arguments remain unchanged; world metadata
 * does not authorize reprojection of that original cached body request. */
typedef struct {
    uint16_t kind, id, p1, p2, p3, p4;
    uint32_t address;
} powergoal_keeper_event;
typedef struct {
    uint32_t external_entry, next_entry;
    uint16_t event_count, original_result;
    /* reserved retains its ABI slot and carries BODY_STATE_* flags. A full
     * event buffer sets TRUNCATED rather than appending metadata past16;
     * the original render request takes priority. Normal proved ready paths
     * leave TRUNCATED clear. */
    uint16_t external_d0, external_d1, external_d2, reserved;
    powergoal_keeper_event events[16];
} powergoal_keeper_result;
typedef struct { uint16_t angle, distance; } powergoal_keeper_polar;
typedef struct { uint16_t x, y; } powergoal_keeper_point;

/* Older geometry0x4ea8 used by keeper AI. This intentionally uses ROM's
 *65-byte ratio table0x4e66 and scratch byte40fc94; it is different from the
 * already recovered geometry0x2bc3a. */
powergoal_keeper_polar powergoal_keeper_geometry(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint16_t dx, uint16_t dy,
    const uint8_t *program, const int16_t cosine_q15[256]);
/* Original0x22a86, the keeper's position target around its own goal mouth. */
powergoal_keeper_point powergoal_keeper_target(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    uint16_t source_x, uint16_t source_y, const uint8_t *program,
    const int16_t cosine_q15[256]);
/* Original0x22eea..0x23138, including original intercept/height prediction
 * and curved-flight adjustment. Updates58-byte A6 context and actor facing.
 * All planner modes40..44/48 are retained. The keeper_tick continuation
 * includes ordinary low mode40 and the1cc36 dive/catch/deflection path;
 * remaining planner-selected alternatives retain explicit boundaries. */
void powergoal_keeper_plan(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address, uint32_t context_address, const uint8_t *program,
    const int16_t cosine_q15[256]);
/* Original0x213aa. Same-team clearances stop at the exact still-external
 * ball-launch call0x2b0f0/0x2b01e with its arguments and prior RAM changes.
 * Opponent contacts return original_result=ffff (eligible to claim). */
powergoal_keeper_result powergoal_keeper_contact(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    uint32_t context_address, const uint8_t *program);

/* Original2162e..2176e including2b1b8: exact three-way ball deflection,
 * byte-angle/random arithmetic, sound89/6b and ownership/history writes.
 * Synchronous helper; the caller owns its preceding6f sound, context+32
 * selection and whether recoil starts this interval or on the next one. */
powergoal_keeper_result powergoal_keeper_deflect(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,const uint8_t *program);

/* Original0x22c1c, including backward straight/curved flight evaluation.
 * Returns the original D0.w/D1.w pair; mode10 stores its actual target at
 * context+16/+18 and returns predicted height/targetX as the original does. */
powergoal_keeper_point powergoal_keeper_lofted_plan(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,const int16_t cosine_q15[256]);
/* Original231ce..2327a, including its non-linear23056 fallback. Consumes the
 * established target/height in context+16/+18/+1a. Its fallback receives the
 * original timing deficit, not a newly predicted ball height. */
void powergoal_keeper_lofted_intercept_plan(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,const uint8_t *program,
    const int16_t cosine_q15[256]);

/* Original release caller0x1f978 (throw) or0x1f9cc (kick), including its
 * sound-stop, ball-task resume, sound request and original launch kernel.
 * Used separately for replay of original inner entry/return captures. */
powergoal_keeper_result powergoal_keeper_release(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,uint32_t original_entry,const uint8_t *program);

/* One original keeper coroutine yield interval. Supply a valid actor and
 * its58-byte A6 context copied from an original capture or initialized by the
 * original game. actor+de/e2/e4 preserve dispatch and continuation state.
 * Supported: normal positioning, original shot planning, ordinary low
 * mode40 movement/wait/contact, catch, held-state13, throw/kick/recovery,
 * and state12 return toward normal play. Includes normal lofted-ball caller
 *1c130..1c1bc and231ce interception planning. The newly selected reaction
 * states retain their existing explicit boundaries. Includes2162e deflection,
 * caller-correct1cbd0 recoil/get-up and state9 return toward normal play.
 * Includes1cc36 dive guards, original213ce contact, catch/deflect intervals,
 * held-ball get-up and1cace carrying reposition to original held-state13.
 * Includes1cfc6 jumping deflection, original21514 selection,24-step height
 * loop and its same-interval get-up/state9 or actual state1 return.
 * Includes the separate ready-jump prefix1c7e6: signed WORD indexing into
 *227dc+10, including counter24's next-header read, then ground shadow before
 * the shared1c82a overlay/body/contact/movement/unsigned-counter tail.
 * This prefix neither yields nor substitutes the distinct1cfc6 deflection.
 * Includes state13's actual1e364 non-mode2 approach/contact and30-count
 * catch settlement, byte-facing1fa78 and plain1e60a saved continuation.
 * State13 is also the approach state; packed0d01e60a bypasses that entry.
 * The separate context-mode2 route retains its original1ec66 boundary.
 * Unrecovered alternatives stop at external_entry, never guessed AI.
 * The outer projection/scheduler loop remains the host's responsibility;
 * caller supplies actor+4c..52 projection fields before each tick. */
powergoal_keeper_result powergoal_keeper_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    uint32_t context_address, const uint8_t *program,
    const int16_t cosine_q15[256]);

/* Resume at a captured original inner entry without re-running dispatch.
 * A debugger may stop at a fall-through label before actor+de has been
 * updated; this entry preserves that exact captured actor state. */
powergoal_keeper_result powergoal_keeper_continue(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    uint32_t context_address, uint32_t original_entry,
    const uint8_t *program, const int16_t cosine_q15[256]);
#endif
