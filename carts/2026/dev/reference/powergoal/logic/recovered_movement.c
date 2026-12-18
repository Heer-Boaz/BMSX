/*
 * Power Goal 2.5O movement and ball integration, reconstructed from the user's
 * original program and checked against original MC68020 instructions.
 *
 * These functions reproduce bounded gameplay state changes. They are not yet
 * the whole player controller, collision system or ball state machine.
 */
#include "recovered_movement.h"

static uint16_t read16(const uint8_t *p)
{
    return (uint16_t)(((uint16_t)p[0] << 8) | p[1]);
}

static uint32_t read32(const uint8_t *p)
{
    return ((uint32_t)read16(p) << 16) | read16(p + 2);
}

static void write16(uint8_t *p, uint16_t value)
{
    p[0] = (uint8_t)(value >> 8);
    p[1] = (uint8_t)value;
}

static void write32(uint8_t *p, uint32_t value)
{
    write16(p, (uint16_t)(value >> 16));
    write16(p + 2, (uint16_t)value);
}

static int32_t signed16(uint16_t value)
{
    return value < 0x8000u ? (int32_t)value : (int32_t)value - 0x10000;
}

static int64_t signed32(uint32_t value)
{
    return value < 0x80000000u ? (int64_t)value : (int64_t)value - INT64_C(0x100000000);
}

static int32_t floor_half(int32_t value)
{
    return value >= 0 ? value / 2 : -((-value + 1) / 2);
}

static uint32_t arithmetic_half32(uint32_t value)
{
    return (value >> 1) | (value & 0x80000000u);
}

/* M68K MULS.W, ASL.L #2, SWAP: return the resulting low word. */
static uint16_t scaled_delta(int32_t factor, uint16_t speed)
{
    const int64_t product = (int64_t)factor * signed16(speed);
    const uint32_t shifted = (uint32_t)product * UINT32_C(4);
    return (uint16_t)(shifted >> 16);
}

void powergoal_move_actor(uint8_t actor[256], uint16_t angle, uint16_t speed,
                         const int16_t cosine_q15[256])
{
    const uint8_t direction = (uint8_t)angle;
    const int32_t xfactor = floor_half((int32_t)cosine_q15[direction] + 1);
    const int32_t yfactor = floor_half((int32_t)cosine_q15[(uint8_t)(direction + 192u)] + 1);
    const uint16_t dx = scaled_delta(xfactor, speed);
    const uint16_t dy = scaled_delta(yfactor, speed);
    write16(actor + 4, speed);
    write16(actor + 6, (uint16_t)(read16(actor + 6) + dx));
    write16(actor + 8, (uint16_t)(read16(actor + 8) + dy));
}

void powergoal_step_ball(powergoal_ball_step_state *state,
                         const int16_t cosine_q14[256])
{
    if ((state->flags0 & 1u) == 0) {
        /* Signed 16.16 gravity of -1.75, with exact 32-bit guest wrap. */
        state->vertical_velocity += UINT32_C(0xfffe4000);
        state->height = (uint16_t)(state->height + (uint16_t)(state->vertical_velocity >> 16));
        if (signed16(state->height) < 0) {
            state->height = 0;
            state->curve = 0;
            if (signed32(state->vertical_velocity) >= -INT64_C(0x000c0000))
                state->vertical_velocity = 0;
            else
                state->vertical_velocity = arithmetic_half32(UINT32_C(0) - state->vertical_velocity);

            if ((state->flags1 & 2u) == 0) {
                uint16_t drag;
                if (state->speed == 0) {
                    state->dx = 0;
                    state->dy = 0;
                    return;
                }
                if ((state->flags0 & 0x80u) != 0 || state->speed < 0x20u)
                    drag = 1;
                else {
                    drag = (uint16_t)(state->speed >> 1);
                    drag = (uint16_t)(drag - (drag >> 2));
                }
                state->speed = (uint16_t)(state->speed - drag);
                if (state->speed < 2) {
                    state->speed = 0;
                    state->dx = 0;
                    state->dy = 0;
                    return;
                }
            }
        } else if ((state->age & 3u) == 0) {
            /* ADD.B changes the angle's low byte only. */
            state->angle = (uint16_t)((state->angle & 0xff00u) |
                                     (uint8_t)(state->angle + state->curve));
        }
    }
    const uint8_t direction = (uint8_t)state->angle;
    state->dx = scaled_delta(cosine_q14[direction], state->speed);
    state->dy = scaled_delta(cosine_q14[(uint8_t)(direction + 192u)], state->speed);
    state->x = (uint16_t)(state->x + state->dx);
    state->y = (uint16_t)(state->y + state->dy);
}

void powergoal_update_ball(uint8_t ball[256], uint16_t *global_word_411b88,
                           const int16_t cosine_q14[256])
{
    powergoal_ball_step_state state = {
        .vertical_velocity = read32(ball + 0x2c),
        .x = read16(ball + 6), .y = read16(ball + 8), .height = read16(ball + 10),
        .angle = read16(ball + 0x20), .speed = read16(ball + 0x22),
        .age = read16(ball + 0x3c), .curve = ball[0x82],
        .dx = 0, .dy = 0, .flags0 = ball[0], .flags1 = ball[1]
    };
    powergoal_step_ball(&state, cosine_q14);
    if (state.height == 0) {
        *global_word_411b88 = 0xffff;
        write16(ball + 0x3e, 0xffff);
        ball[0x82] = 0;
        /* Do not clear the local curve here: the original clears memory, not
         * A1. A step that reaches exactly height zero can retain A1 for its
         * predictions. Only a below-ground correction clears A1 in the helper. */
    }
    write16(ball + 0x24, state.dx);
    write16(ball + 0x28, state.dy);
    write32(ball + 0x2c, state.vertical_velocity);
    write16(ball + 6, state.x);
    write16(ball + 8, state.y);
    write16(ball + 10, state.height);
    write16(ball + 0x20, state.angle);
    write16(ball + 0x22, state.speed);
    for (unsigned sample = 0; sample < 11; ++sample) {
        state.age = (uint16_t)(state.age + 1);
        powergoal_step_ball(&state, cosine_q14);
        write16(ball + 0x40 + sample * 6, state.x);
        write16(ball + 0x42 + sample * 6, state.y);
        write16(ball + 0x44 + sample * 6, state.height);
    }
}
