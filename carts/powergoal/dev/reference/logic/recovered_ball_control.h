#ifndef POWERGOAL_RECOVERED_BALL_CONTROL_H
#define POWERGOAL_RECOVERED_BALL_CONTROL_H
#include <stdint.h>

/* Exact Power Goal 2.5O Work RAM image in ascending guest address order.
 * Actor addresses must point to a complete valid record in 0x400000..0x41ffff.
 * Original pointers and opaque fields are retained for capture interoperability. */
#define POWERGOAL_WORKRAM_BYTES 0x20000u

typedef struct {
    uint8_t requested;
    uint16_t kind, x, y, height, angle;
} powergoal_ball_effect;

/* ROM 0x2b22a, including history helper 0x68c8. Returns 0xffff when
 * possession transfers from a different owner, otherwise zero. */
uint16_t powergoal_claim_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address);
/* ROM 0x2b288. Has no effect unless this actor currently possesses the ball. */
void powergoal_release_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address);
/* ROM 0x2af96 / 0x2af9e / 0x2afa6. Curve must be 0xff, 1 or 0.
 * Returns requested sound ID 0x69; the caller dispatches it to the audio module.
 * vertical_velocity is the original signed-16.16 raw bit pattern. */
uint16_t powergoal_ground_kick(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                              uint16_t angle, uint16_t speed, uint32_t vertical_velocity,
                              uint8_t curve, const int16_t cosine_q14[256]);
/* Common entry 0x2afb4: preserves curve and emits no sound request. The
 * straight Button1-release path enters here after its own state handling. */
void powergoal_apply_ground_kick(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                                 uint16_t angle, uint16_t speed, uint32_t vertical_velocity,
                                 const int16_t cosine_q14[256]);
/* ROM 0x2ae20, before the ordinary ball integration. Requires a valid owner
 * pointer at 0x411b8a. A requested effect replaces the rendering allocation
 * boundary at 0x52be; no effect allocator or renderer runs in this function. */
powergoal_ball_effect powergoal_dribble_follow(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                               const int16_t cosine_q14[256]);
/* Ordinary low-speed contact path of 0x2aa74. Precondition: ball.speed<=16.
 * Traverses the two ten-fielder pools. High-speed reactions and keepers are
 * outside this entry's contract. Returns 0xffff if a fielder claims the ball. */
uint16_t powergoal_collect_slow_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES]);
/* Ball-frame prefix 0x2a410..0x2a478 (or early exit to0x2a4ec): age, timers,
 * possession following and the recovered actual/predicted integration. */
powergoal_ball_effect powergoal_tick_ball_core(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                               const int16_t cosine_q14[256]);
#endif
