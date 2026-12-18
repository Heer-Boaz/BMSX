#ifndef POWERGOAL_RECOVERED_MOVEMENT_H
#define POWERGOAL_RECOVERED_MOVEMENT_H

#include <stdint.h>

/* Raw two's-complement guest fields. Keeping unsigned storage makes wrapping
 * explicit and avoids implementation-defined signed narrowing in host C. */
typedef struct {
    uint32_t vertical_velocity; /* signed 16.16, original D2 */
    uint16_t x, y, height;      /* original D3.w, D4.w, D5.w */
    uint16_t angle, speed;      /* original D6.w, D7.w */
    uint16_t age, curve;        /* original A0.w, A1.w; only curve's byte used */
    uint16_t dx, dy;            /* returned D0.w, D1.w */
    uint8_t flags0, flags1;     /* original global ball bytes 0x413b48/49 */
} powergoal_ball_step_state;

/* ROM 0x23448: write speed and update actor coordinates at offsets 4,6,8.
 * Uses the original Q15 cosine table from ROM 0x208a (256 signed words). */
void powergoal_move_actor(uint8_t actor[256], uint16_t angle, uint16_t speed,
                         const int16_t cosine_q15[256]);

/* ROM 0x2ad4e: one ball integration step. All parameters are explicit; no host
 * floating point, no host trigonometric approximation, no hidden game globals.
 * Uses the Q14 cosine table from ROM 0x228a (256 signed words). */
void powergoal_step_ball(powergoal_ball_step_state *state,
                         const int16_t cosine_q14[256]);

/* ROM 0x2ace4: apply one actual step to ball record 0x413b48, then produce
 * 11 future XYZ samples at record+0x40. global_word_411b88 is RAM word 0x411b88.
 * The age counter is incremented by the caller, not by this routine. */
void powergoal_update_ball(uint8_t ball[256], uint16_t *global_word_411b88,
                           const int16_t cosine_q14[256]);

#endif
