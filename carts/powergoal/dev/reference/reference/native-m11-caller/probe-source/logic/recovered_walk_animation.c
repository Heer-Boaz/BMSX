#include "recovered_walk_animation.h"

uint16_t powergoal_walk_animation_tick(uint16_t *phase,
                                      uint16_t speed_word,
                                      uint16_t facing_word,
                                      uint16_t graphic_base,
                                      uint16_t phase_limit,
                                      uint8_t actor_flags1,
                                      uint8_t *shared_sound_phase,
                                      uint16_t *sound_command)
{
    /* CMP.W/BGE is signed; LSR.W and the later BCS boundary are unsigned.
     * Express the signed test without implementation-defined narrowing. */
    uint16_t effective_speed = speed_word;
    if (speed_word < 10 || speed_word >= 0x8000)
        effective_speed = 10;

    uint16_t next = (uint16_t)(*phase + (effective_speed >> 3));
    if (next >= phase_limit)
        next = 0;
    *phase = next;

    const uint16_t pose_offset = (uint16_t)(next & 0x0078);
    *sound_command = 0;
    if ((actor_flags1 & 0x40) != 0 &&
        (pose_offset == 0 || pose_offset == 0x28) &&
        *shared_sound_phase != pose_offset) {
        *shared_sound_phase = (uint8_t)pose_offset;
        *sound_command = (uint16_t)(pose_offset == 0 ? 0x65 : 0x66);
    }

    /* ADDI.B changes only the low byte, then LSR.W consumes the whole word.
     * Normal actor facings have a zero high byte; preserve all guest patterns. */
    const uint16_t rounded = (uint16_t)((facing_word & 0xff00) |
                                       (uint8_t)(facing_word + 0x10));
    return (uint16_t)(graphic_base + pose_offset + (rounded >> 5));
}
