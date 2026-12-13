#ifndef POWERGOAL_RECOVERED_SOUND_COMMANDS_H
#define POWERGOAL_RECOVERED_SOUND_COMMANDS_H

#include <stddef.h>
#include <stdint.h>

/* Compact view of the original main-CPU sound state. Slot note bytes and
 * countdown words retain their original byte layout and byte order.
 * Multi-byte fields in these arrays are big endian.
 * No audio CPU, synthesizer or PCM player is hidden behind this interface. */
typedef struct {
    uint8_t guard_408110;
    uint8_t mode_41011d;
    uint8_t flags_40f7aa;
    uint8_t guard_40e7cc;
    uint32_t table_address;             /* original long at 0x40e7c8 */
    uint8_t sequences[128];             /* 0x40e7d0..0x40e84f */
    uint8_t scratch[256];               /* 0x40e850..0x40e94f */
    uint8_t slots_and_timers[64];       /* 0x417c00..3f; first48bytes used */
    uint8_t shared[2048];               /* 0xc00000..0xc007ff */
} powergoal_sound_context;

enum powergoal_sound_status {
    POWERGOAL_SOUND_INVALID = -1,
    POWERGOAL_SOUND_NO_PACKET = 0,
    POWERGOAL_SOUND_EMITTED = 1
};

/* IDs proved by original callsites. These identify game events, not guessed
 * spoken phrases or a promise that each command uses exactly one waveform. */
enum powergoal_sound_event_id {
    POWERGOAL_SOUND_POSSESSION_PHASE_00 = 0x65,
    POWERGOAL_SOUND_POSSESSION_PHASE_28 = 0x66,
    POWERGOAL_SOUND_LOB_SETUP = 0x68,
    POWERGOAL_SOUND_KICK_SETUP_2AFAA = 0x69,
    POWERGOAL_SOUND_CONTACT_REACTION = 0x6f
};

/* Host-side fresh-state initializer. mode_41011d is left at its actual zero
 * reset value: start calls stay guarded until the caller supplies game state. */
void powergoal_sound_init(powergoal_sound_context *context);

/* ROM 0x17b0: reset shared RAM, set the original table pointer and clear only
 * guard_40e7cc. It deliberately preserves sequence/slot state and other guards. */
void powergoal_sound_reset_link(powergoal_sound_context *context);

/* ROM 0x1886: start an ID with all original guards. Returns whether packets
 * were emitted, or INVALID for inputs outside this ROM/table contract. The
 * original routine silently ignores negative/out-of-range start IDs; these
 * also return NO_PACKET here. The ROM must be the verified pwrgoal main image. */
int powergoal_sound_start(powergoal_sound_context *context,
                         const uint8_t *rom, size_t rom_size, uint16_t sound_id);

/* ROM 0x189c: same start dispatcher after the first three guards. It still
 * respects guard_40e7cc. Exposed for precise entry-point differential tests. */
int powergoal_sound_start_inner(powergoal_sound_context *context,
                               const uint8_t *rom, size_t rom_size, uint16_t sound_id);

/* ROM 0x1a4e: conditional stop using the currently tracked sequence/note.
 * Unlike the ROM's unchecked caller contract, malformed IDs return INVALID. */
int powergoal_sound_stop(powergoal_sound_context *context,
                        const uint8_t *rom, size_t rom_size, uint16_t sound_id);

/* ROM 0x1818: one caller tick of positive note countdowns. Each duration unit
 * in a type-2 record is 60 ticks; this API imposes no host timebase. */
int powergoal_sound_tick(powergoal_sound_context *context);

/* ROM 0x1b18: stop tracked sequences, then tracked direct notes. */
int powergoal_sound_stop_all(powergoal_sound_context *context);

/* Host transport helper, not a reconstruction of the audio-CPU interpreter.
 * Pops one complete length-prefixed packet and advances the consumer pointer.
 * Returns its byte length, 0 for no packet, -1 for malformed state/capacity.
 * Production uses the original unchecked wrapping ring: drain it regularly. */
int powergoal_sound_pop_packet(powergoal_sound_context *context,
                              uint8_t *packet, size_t packet_capacity);
size_t powergoal_sound_pending_bytes(const powergoal_sound_context *context);

#endif
