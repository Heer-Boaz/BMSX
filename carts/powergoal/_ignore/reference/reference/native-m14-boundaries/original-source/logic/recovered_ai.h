#ifndef POWERGOAL_RECOVERED_AI_H
#define POWERGOAL_RECOVERED_AI_H

#include <stdint.h>
#include "recovered_ball_control.h"
#include "recovered_geometry.h"

/* A precise original control-flow boundary, with the live low-word arguments.
 * entry == 0 means the original routine returned. Shared movement entries are
 * 2f9c6, 2f9f0, 2fa30, 2fa40, 2fa86 and 2fb0a. Render/idle boundaries are
 * 17aa4 (d0 = original contact selector) and 14cd4. Other nonzero entries are
 * original game actions still to be executed by their respective modules.
 * This is not a new football decision vocabulary or a host instruction set. */
typedef struct {
    uint32_t entry;
    uint16_t d0, d1, d2, reserved;
} powergoal_ai_action;

/* ROM 2f758..2f77e: role lookup followed by the exact 2f98a initialization.
 * actor+24 and the captured team number must index valid original ROM data. */
void powergoal_ai_begin(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor,
                        const uint8_t *program);
/* ROM 2f98a: also called after an original special action has returned. */
void powergoal_ai_reset_choices(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor);

/* ROM 2fab6/2fae8, unsigned accelerate and signed approach respectively. */
void powergoal_ai_accelerate(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor,
                            uint16_t speed);
void powergoal_ai_approach_speed(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor,
                                uint16_t speed);
/* ROM 302e0: angle in .angle, original D1.w in .distance (0 while steering by
 * fourteen units, ffff when taking the stored direction directly). */
powergoal_polar powergoal_ai_steer(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                 uint32_t actor);
/* ROM 30336: rejected returns entry=0,d0=ffff. A selected external action is
 * returned before that handler executes; original angle writes are retained. */
powergoal_ai_action powergoal_ai_near_action(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                           uint32_t actor,const uint8_t *program,
                                           uint16_t angle,uint16_t distance);
/* ROM 50f0: original close-opponent displacement/speed gate; selector 0..3.
 * Any nonnegative actor+78 references a valid opponent through actor+7a. */
uint16_t powergoal_ai_contact(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
                             const int16_t cosine_q14[256]);

/* Shared AI movement to the first original idle/render/game-action boundary.
 * This executes direction geometry, speed changes, facing, field movement and
 * 50f0. It does not execute the returned renderer, coroutine yield or action. */
powergoal_ai_action powergoal_ai_move(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,powergoal_ai_action action,const int16_t cosine_q14[256],
    const int16_t cosine_q15[256],const uint8_t atan_table[513]);

/* ROM 30c48..3127c: offensive/own-last-side field-player decisions. Valid
 * actor/team/nearby records and current global ball relations are required.
 * Returns a shared movement boundary or an exact external action boundary;
 * no renderer, general scheduler, receiver input or ball physics is run. */
powergoal_ai_action powergoal_ai_attack(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,const int16_t cosine_q15[256]);
/* ROM 2fb9a or 2fb6a: choose the exact aerial/contact action boundary. The
 * latter takes an angle in d0 and active-low buttons in d1. Entry=0,d0=0
 * means no action; a returned handler has not yet executed or returned. */
powergoal_ai_action powergoal_ai_special(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,powergoal_ai_action start);

/* Individual original helpers used by attack and tested directly. */
uint16_t powergoal_ai_shot_available(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program);
powergoal_polar powergoal_ai_shot_target(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const int16_t cosine_q15[256],const uint8_t atan_table[513]);
uint16_t powergoal_ai_wide_cross_available(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor);
uint16_t powergoal_ai_cross_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    const int16_t cosine_q15[256],const uint8_t atan_table[513]);
uint16_t powergoal_ai_pass_choice(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    const uint8_t *program);
uint16_t powergoal_ai_pass_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor);
uint16_t powergoal_ai_ahead_pass_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    uint32_t receiver,const int16_t cosine_q15[256],const uint8_t atan_table[513]);
uint16_t powergoal_ai_avoid_opponents(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,const uint8_t *program,uint16_t angle);
#endif
