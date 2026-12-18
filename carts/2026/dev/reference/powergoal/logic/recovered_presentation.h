#ifndef POWERGOAL_RECOVERED_PRESENTATION_H
#define POWERGOAL_RECOVERED_PRESENTATION_H
#include <stdint.h>

/* Native state for original task 4, entry 0x3ad6. One tick runs until the
 * next original one-update yield or task completion. Internal fields retain
 * the original D2/D4 words and packed task-parameter bytes. */
typedef struct {
    uint32_t video_address;
    uint16_t value, accumulator, interval;
    uint8_t control, remaining, phase;
} powergoal_fade_state;

typedef struct {
    uint32_t video_address;
    uint16_t value, count_minus_one;
    uint8_t queue_requested, yielded, finished;
} powergoal_fade_event;

/* 0x3ac0: toggle parameter bit 26, increment original busy counter 0x40f546,
 * and return the transformed argument supplied to the task-4 start event.
 * Starting/scheduling the task itself remains the caller's responsibility. */
uint32_t powergoal_fade_request(uint8_t ram[0x20000], uint32_t packed_argument);

/* 0x3ad6..0x3ae2. task_argument is already the original task parameter;
 * this function does not increment the busy counter again. video_word is
 * the word read at 0x626200 + signed_word(ram+0x810c). Video RAM and the
 * queued 224-word fill are explicit host boundaries. */
void powergoal_fade_begin(const uint8_t ram[0x20000], powergoal_fade_state *state,
                         uint32_t task_argument, uint16_t video_word);

/* 0x3ae4..0x3b70. queue_accepted supplies the result of original 0x35ea if
 * a request occurs during this tick. Rejection preserves the pending value,
 * changes the original interval accumulator and yields for one update.
 * Completion decrements 0x40f546 exactly once; repeated completed ticks are
 * inert and report finished. */
powergoal_fade_event powergoal_fade_tick(uint8_t ram[0x20000],
                                       powergoal_fade_state *state,
                                       uint8_t queue_accepted);

/* Original palette task 3, 0x394c..0x3abc. The bounded caller contract is
 * 1..4 palette groups (16..64 colours), supplied ROM or Work RAM source,
 * and a valid ten-byte descriptor. Its allocation and counter increment
 * belong to original 0x38f8, reconstructed by the announcement module. */
/* Original packed-colour expansion used by3518 and queued transfer34a8.
 * Returns a32-bit video colour00RRGGBB using ROM lookup34f8. */
uint32_t powergoal_palette_expand_word(const uint8_t *program,uint16_t packed);
enum { POWERGOAL_PALETTE_READ_RGB=1, POWERGOAL_PALETTE_WRITE_RGB=2 };
typedef struct {
    uint32_t descriptor_address, video_address;
    uint16_t color_count, interval, accumulator;
    uint8_t remaining, step, phase, changed;
    uint8_t target[192], current[192];
} powergoal_palette_state;
typedef struct {
    uint32_t video_address;
    const uint8_t *rgb;
    uint16_t count_minus_one;
    uint8_t operation, queue_requested, yielded, finished;
} powergoal_palette_event;

/* Decode original packed targets using the ROM lookup at 0x34f8. Supports
 * normal, zero-target (bit 14) and relative-pointer (bit 15) source forms.
 * Returns 1 on valid bounded inputs, or 0 without changing Work RAM. */
int powergoal_palette_begin(const uint8_t ram[0x20000], const uint8_t *program,
                            uint32_t program_size, powergoal_palette_state *state,
                            uint32_t descriptor_address);

/* One original coroutine resume. queue_busy is the original queue-status
 * byte (a positive signed byte waits). palette_rgb supplies color_count*3
 * bytes for an accepted READ_RGB event; other calls may pass NULL. The
 * host applies WRITE_RGB as 32-bit 0x00RRGGBB video colours and preserves
 * the original queued-write/yield ordering. */
powergoal_palette_event powergoal_palette_tick(uint8_t ram[0x20000],
    powergoal_palette_state *state, uint8_t queue_accepted, uint8_t queue_busy,
    const uint8_t *palette_rgb);
#endif
