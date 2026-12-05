/* Main-CPU command production recovered from the user-supplied Power Goal ROM.
 * Hand-written C, not decompiler output. See docs/sound-commands.md. */
#include "recovered_sound_commands.h"

#include <string.h>

#define TABLE_ADDRESS 0x0ebf16u
#define MAXIMUM_ADDRESS 0x0ec25au
#define PRODUCER 0x480u
#define CONSUMER 0x482u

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

static unsigned producer(const powergoal_sound_context *context)
{
    return read16(context->shared + PRODUCER) >> 1;
}

static void publish(powergoal_sound_context *context, unsigned cursor)
{
    write16(context->shared + PRODUCER, (uint16_t)(cursor * 2u));
}

/* ROM 0x17d8. The length byte is included, and every increment wraps at 1 KiB.
 * The original writer does not inspect the consumer or detect a full ring. */
static void emit_scratch(powergoal_sound_context *context, unsigned *cursor)
{
    unsigned size = context->scratch[0];
    for (unsigned i = 0; i < size; ++i) {
        context->shared[*cursor] = context->scratch[i];
        *cursor = (*cursor + 1u) & 0x3ffu;
    }
}

static void packet3(powergoal_sound_context *context, unsigned *cursor,
                    uint8_t opcode, uint8_t a)
{
    context->scratch[0] = 3;
    context->scratch[1] = opcode;
    context->scratch[2] = a;
    emit_scratch(context, cursor);
}

static void packet4(powergoal_sound_context *context, unsigned *cursor,
                    uint8_t opcode, uint8_t a, uint8_t b)
{
    context->scratch[0] = 4;
    context->scratch[1] = opcode;
    context->scratch[2] = a;
    context->scratch[3] = b;
    emit_scratch(context, cursor);
}

static void note_off(powergoal_sound_context *context, unsigned *cursor,
                     uint8_t group, uint8_t slot, uint8_t note)
{
    context->scratch[0] = 5;
    context->scratch[1] = 0x8f;
    context->scratch[2] = group;
    context->scratch[3] = slot;
    context->scratch[4] = note;
    emit_scratch(context, cursor);
}

static int transport_valid(const powergoal_sound_context *context)
{
    uint16_t pointer = read16(context->shared + PRODUCER);
    return (pointer & 1u) == 0 && pointer <= 0x7feu;
}

/* Validate the complete used record before changing state. The supplied ROM
 * has only record types 0, 2, 3. Other data layouts are outside this contract. */
static const uint8_t *record(const powergoal_sound_context *context,
                            const uint8_t *rom, size_t size, uint16_t id)
{
    if (!rom || size < MAXIMUM_ADDRESS + 2u || (id & 0x8000u)
        || id > read16(rom + MAXIMUM_ADDRESS) || !transport_valid(context))
        return NULL;
    size_t entry = (size_t)context->table_address + (size_t)id * 4u;
    if (entry > size || size - entry < 4u)
        return NULL;
    uint32_t address = read32(rom + entry);
    if (address >= size || size - address < 3u)
        return NULL;
    const uint8_t *p = rom + address;
    if (p[0] == 0)
        return p[1] < 128 ? p : NULL;
    if (p[0] == 2) {
        if (size - address < 8u || p[1] < 1 || p[1] > 2 || p[3] < 1 || p[3] > 8)
            return NULL;
        return p;
    }
    if (p[0] == 3)
        return size - address >= (size_t)p[1] + 2u ? p : NULL;
    return NULL;
}

void powergoal_sound_reset_link(powergoal_sound_context *context)
{
    memset(context->shared, 0, sizeof(context->shared));
    context->table_address = TABLE_ADDRESS;
    context->guard_40e7cc = 0;
}

void powergoal_sound_init(powergoal_sound_context *context)
{
    memset(context, 0, sizeof(*context));
    powergoal_sound_reset_link(context);
}

int powergoal_sound_start(powergoal_sound_context *context,
                         const uint8_t *rom, size_t size, uint16_t id)
{
    /* ROM 0x1886..0x189a: both mode<0 and flag bit6 can allow the call. */
    if (context->guard_408110
        || (!(context->mode_41011d & 0x80u) && !(context->flags_40f7aa & 0x40u)))
        return POWERGOAL_SOUND_NO_PACKET;
    return powergoal_sound_start_inner(context, rom, size, id);
}

int powergoal_sound_start_inner(powergoal_sound_context *context,
                               const uint8_t *rom, size_t size, uint16_t id)
{
    if (context->guard_40e7cc)
        return POWERGOAL_SOUND_NO_PACKET;
    if (!rom || size < MAXIMUM_ADDRESS + 2u)
        return POWERGOAL_SOUND_INVALID;
    if ((id & 0x8000u) || id > read16(rom + MAXIMUM_ADDRESS))
        return POWERGOAL_SOUND_NO_PACKET;
    const uint8_t *p = record(context, rom, size, id);
    if (!p)
        return POWERGOAL_SOUND_INVALID;
    unsigned before = producer(context), cursor = before;
    if (p[0] == 0) {
        /* ROM 0x18f0. */
        context->sequences[p[1]] = p[1];
        packet3(context, &cursor, 0x81, p[1]);
        packet4(context, &cursor, 0x86, p[1], p[2]);
    } else if (p[0] == 2) {
        /* ROM 0x19a6. Preserve statement order and the original byte layout. */
        unsigned index = ((unsigned)p[1] - 1u) * 8u + p[3];
        uint8_t *note = context->slots_and_timers + index - 1u;
        uint8_t *timer = context->slots_and_timers + 14u + index * 2u;
        if (read16(timer) && *note)
            note_off(context, &cursor, p[1], p[3], *note);
        context->scratch[0] = 6;
        context->scratch[1] = 0x8d;
        context->scratch[2] = p[1];
        context->scratch[3] = p[3];
        context->scratch[4] = p[4];
        context->scratch[5] = p[5];
        emit_scratch(context, &cursor);
        context->scratch[0] = 6;
        context->scratch[1] = 0x8e;
        context->scratch[2] = p[1];
        context->scratch[3] = p[3];
        context->scratch[4] = p[6];
        context->scratch[5] = p[2];
        emit_scratch(context, &cursor);
        *note = p[6];
        uint16_t duration = p[7] & 0x80u ? (uint16_t)(0xff00u | p[7])
                                       : (uint16_t)((p[7] ? p[7] : 1u) * 60u);
        write16(timer, duration);
    } else {
        /* ROM 0x1a36 copies exact bytes and does not touch packet scratch. */
        for (unsigned i = 0; i < p[1]; ++i) {
            context->shared[cursor] = p[2u + i];
            cursor = (cursor + 1u) & 0x3ffu;
        }
    }
    publish(context, cursor);
    return cursor == before ? POWERGOAL_SOUND_NO_PACKET : POWERGOAL_SOUND_EMITTED;
}

int powergoal_sound_stop(powergoal_sound_context *context,
                        const uint8_t *rom, size_t size, uint16_t id)
{
    const uint8_t *p = record(context, rom, size, id);
    if (!p)
        return POWERGOAL_SOUND_INVALID;
    unsigned before = producer(context), cursor = before;
    if (p[0] == 0) {
        uint8_t sequence = context->sequences[p[1] & 127u];
        if (sequence) {
            context->sequences[p[1] & 127u] = 0;
            packet4(context, &cursor, 0x86, sequence, 0);
            packet3(context, &cursor, 0x82, sequence);
        }
    } else if (p[0] == 2) {
        unsigned index = ((unsigned)p[1] - 1u) * 8u + p[3];
        uint8_t *note = context->slots_and_timers + index - 1u;
        uint8_t *timer = context->slots_and_timers + 14u + index * 2u;
        uint8_t old_note = *note;
        if (read16(timer) && old_note) {
            write16(timer, 0);
            *note = 0;
            note_off(context, &cursor, p[1], p[3], old_note);
        }
    }
    publish(context, cursor);
    return cursor == before ? POWERGOAL_SOUND_NO_PACKET : POWERGOAL_SOUND_EMITTED;
}

int powergoal_sound_tick(powergoal_sound_context *context)
{
    if (!transport_valid(context))
        return POWERGOAL_SOUND_INVALID;
    unsigned before = producer(context), cursor = before;
    for (unsigned group = 1; group <= 2; ++group) {
        for (unsigned slot = 1; slot <= 8; ++slot) {
            unsigned index = (group - 1u) * 8u + slot;
            uint8_t *timer = context->slots_and_timers + 14u + index * 2u;
            uint16_t value = read16(timer);
            if (!value || (value & 0x8000u))
                continue;
            value = (uint16_t)(value - 1u);
            write16(timer, value);
            uint8_t *note = context->slots_and_timers + index - 1u;
            if (!value && *note) {
                uint8_t old_note = *note;
                *note = 0;
                note_off(context, &cursor, (uint8_t)group, (uint8_t)slot, old_note);
            }
        }
    }
    publish(context, cursor);
    return cursor == before ? POWERGOAL_SOUND_NO_PACKET : POWERGOAL_SOUND_EMITTED;
}

int powergoal_sound_stop_all(powergoal_sound_context *context)
{
    if (!transport_valid(context))
        return POWERGOAL_SOUND_INVALID;
    unsigned before = producer(context), cursor = before;
    for (unsigned i = 0; i < 128; ++i) {
        uint8_t sequence = context->sequences[i];
        if (sequence) {
            context->sequences[i] = 0;
            packet4(context, &cursor, 0x86, sequence, 0);
            packet3(context, &cursor, 0x82, sequence);
        }
    }
    for (unsigned group = 1; group <= 2; ++group) {
        for (unsigned slot = 1; slot <= 8; ++slot) {
            unsigned index = (group - 1u) * 8u + slot;
            uint8_t *timer = context->slots_and_timers + 14u + index * 2u;
            uint8_t *note = context->slots_and_timers + index - 1u;
            uint8_t old_note = *note;
            if (read16(timer) && old_note) {
                write16(timer, 0);
                *note = 0;
                note_off(context, &cursor, (uint8_t)group, (uint8_t)slot, old_note);
            }
        }
    }
    publish(context, cursor);
    return cursor == before ? POWERGOAL_SOUND_NO_PACKET : POWERGOAL_SOUND_EMITTED;
}

size_t powergoal_sound_pending_bytes(const powergoal_sound_context *context)
{
    return ((read16(context->shared + PRODUCER) >> 1)
            - (read16(context->shared + CONSUMER) >> 1)) & 0x3ffu;
}

int powergoal_sound_pop_packet(powergoal_sound_context *context,
                              uint8_t *packet, size_t capacity)
{
    if (!packet || !transport_valid(context))
        return -1;
    uint16_t consumer = read16(context->shared + CONSUMER);
    if ((consumer & 1u) || consumer > 0x7feu)
        return -1;
    size_t pending = powergoal_sound_pending_bytes(context);
    if (!pending)
        return 0;
    unsigned cursor = consumer >> 1;
    unsigned size = context->shared[cursor];
    if (size < 2 || size > pending || size > capacity)
        return -1;
    for (unsigned i = 0; i < size; ++i)
        packet[i] = context->shared[(cursor + i) & 0x3ffu];
    write16(context->shared + CONSUMER, (uint16_t)(((cursor + size) & 0x3ffu) * 2u));
    return (int)size;
}
