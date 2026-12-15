#ifndef POWERGOAL_RECOVERED_PLAYER_H
#define POWERGOAL_RECOVERED_PLAYER_H
#include <stdint.h>
#include "recovered_input.h"
#include "recovered_ball_control.h"

enum {
    POWERGOAL_PLAYER_NORMAL = 0,
    POWERGOAL_PLAYER_GROUND_CHARGE = 1,
    POWERGOAL_PLAYER_GROUND_RELEASE = 2,
    POWERGOAL_PLAYER_GROUND_FOLLOW = 3,
    POWERGOAL_PLAYER_TURN = 4,
    POWERGOAL_PLAYER_EXTERNAL = 5
};

/* Explicit continuation state replacing only the recovered player's coroutine.
 * Initialize to zero for a player already in the ordinary controlled state.
 * This is not a loader for arbitrary saved original coroutine contexts. */
typedef struct {
    uint32_t external_entry;
    uint16_t phase, sequence_index, remaining, reserved;
} powergoal_player_state;

typedef struct {
    uint32_t external_entry;  /* Nonzero: original state needs another module. */
    uint32_t render_table;    /* ROM LOD-base table; zero means ordinary walk. */
    uint16_t pose_offset, render_x, render_y, render_facing;
    uint16_t sound_commands[2];
    uint8_t sound_count, kicked, rendering, reserved;
    powergoal_ball_effect effect;
} powergoal_player_events;

/* Human BSR14c0c, relative selector14c26 and possession action15dc4.
 * pc is the actual action entry, wait return, or caller return (14c10).
 * next_count is A4's ROM byte address; height/D6 use only their low word.
 * Render and sound requests stop at the same callee boundary as player events. */
typedef struct {
    uint32_t pc,next_count;
    uint16_t height,remaining;
} powergoal_special_state;
uint32_t powergoal_player_select_special(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,const uint8_t *program);
powergoal_player_events powergoal_player_special_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,powergoal_special_state *state,const uint8_t *program,
    const int16_t cosine_q14[256]);

/* Actor/controller addresses must reference valid complete Work RAM records.
 * ROM 0x2c1bc: input latch after the original selector has chosen the actor.
 * This function does not reconstruct the automatic actor-selection algorithm. */
uint32_t powergoal_latch_player_inputs(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                     uint32_t controller_address);
/* ROM 0x14d14 and original 16-word table at 0x14cf4. */
void powergoal_decode_player_direction(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address);
/* ROM 0x170b0. */
void powergoal_player_facing(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                             uint16_t desired_angle);
/* ROM 0x16f38, including projection-gated original field/goal boundaries.
 * Reads captured camera coefficients/table from RAM; no approximate host math. */
void powergoal_move_field_player(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                                 const int16_t cosine_q14[256]);
/* ROM0x16f6e: shared projection-gated field/goal bounds, without movement.
 * This direct helper does not apply the outer16f38 global bypass tests. */
void powergoal_bound_field_player(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address);
/* ROM 0x16f30: movement followed by facing smoothing. */
void powergoal_move_and_turn_player(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                                    const int16_t cosine_q14[256]);
/* ROM 0x14c4c..0x14ca2 and helper 0x14ff8. Returns 1 for the movement path,
 * 0 for stationary-facing path 0x14cd4. Visual allocation becomes an event.
 * Nonnegative actor+0x6e must be a valid controller index 0..3. */
uint16_t powergoal_update_player_speed(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                                      powergoal_ball_effect *effect);
/* ROM 0x303ba: original goal-angle adjustment; atan bytes come from 0x2bcc2. */
uint16_t powergoal_player_shot_angle(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                    uint32_t actor_address, uint16_t angle,
                                    const uint8_t atan_table[513]);

/* One original yield interval of ordinary controlled movement, Button1 ground
 * charge/release/follow-through, or reversal. The input is the four bytes from
 * recovered_input, copied exactly to actor+0x28 before resuming the state.
 * Call once per original game update. This function does not advance the ball,
 * renderer, audio, AI or other actors. Unimplemented transitions are reported
 * by original entry address and stop this actor's continuation explicitly. */
powergoal_player_events powergoal_player_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    const powergoal_input_state *input, powergoal_player_state *state,
    const int16_t cosine_q14[256], const uint8_t atan_table[513]);

/* Same controlled continuation, but completed actions stop at the exact
 * original outer dispatch boundary. Ground follow returns14ba8 before reset;
 * human reversal returns14bf0 before the outer height-clear/ownership test.
 * This lets a roster host respect selection changes during a live action. */
powergoal_player_events powergoal_player_tick_to_dispatch(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
    const powergoal_input_state *input, powergoal_player_state *state,
    const int16_t cosine_q14[256], const uint8_t atan_table[513]);
/* Original14cd4 through idle-state selection: facing and idle timers only,
 * with original render parameters. Does not read/copy/decode controller input. */
powergoal_player_events powergoal_player_idle(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address);
/* Original15a54: caller has set shot speed/height and established eligibility.
 * Executes input direction, ball placement, angle/curve and sound requests;
 * does not start preparation/follow-through or reset the actor. */
powergoal_player_events powergoal_player_launch_ground_shot(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    const int16_t cosine_q14[256],const uint8_t atan_table[513]);
#endif
