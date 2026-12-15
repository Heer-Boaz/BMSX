#ifndef POWERGOAL_RECOVERED_WALK_ANIMATION_H
#define POWERGOAL_RECOVERED_WALK_ANIMATION_H

#include <stdint.h>

/* ROM 0x17116..0x1716e, after projection/visibility and before sprite submission.
 * phase is actor.word[0x58]; speed_word is actor.word[0x88]; facing_word is
 * actor.word[0x5e]. All words retain their raw guest bit patterns.
 * graphic_base is caller D5.w, phase_limit is caller D6.w (normally 0x50).
 * shared_sound_phase is the shared byte at 0x410842, not a per-actor field.
 * sound_command receives 0 for no request, or the original 0x65/0x66 command.
 * The original sound subsystem may suppress a request with its own guards.
 * All pointers must be non-null. Call only when the original draw path runs;
 * offscreen projection branches and other game states can skip this update. */
uint16_t powergoal_walk_animation_tick(uint16_t *phase,
                                      uint16_t speed_word,
                                      uint16_t facing_word,
                                      uint16_t graphic_base,
                                      uint16_t phase_limit,
                                      uint8_t actor_flags1,
                                      uint8_t *shared_sound_phase,
                                      uint16_t *sound_command);

#endif
