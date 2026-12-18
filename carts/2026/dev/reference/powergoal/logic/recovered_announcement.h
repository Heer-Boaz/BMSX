#ifndef POWERGOAL_RECOVERED_ANNOUNCEMENT_H
#define POWERGOAL_RECOVERED_ANNOUNCEMENT_H
#include <stdint.h>
#include "recovered_ball_control.h"

enum {
    POWERGOAL_ANNOUNCEMENT_VIDEO_WRITE=1,
    POWERGOAL_ANNOUNCEMENT_VIDEO_QUEUE=2,
    POWERGOAL_ANNOUNCEMENT_SOUND=3,
    POWERGOAL_ANNOUNCEMENT_TASK_ALLOC=4,
    POWERGOAL_ANNOUNCEMENT_TASK_CALLBACK=5,
    POWERGOAL_ANNOUNCEMENT_REGISTER=6
};
/* Direct writes: address,value,size (2/4),count consecutive values.
 * Queues: entry35f0/363e, address destination, value fill/source, count DBRA+1;
 * accepted is the externally supplied enqueue result. No queue is fabricated.
 * 35f0 fills count32-bit values.363e enqueues34a8: read count packed16-bit
 * palette words and expand via ROM34f8 into count32-bit00RRGGBB values.
 * Tasks: id,entry and value (allocation argument), as the original call. */
typedef struct {
    uint16_t kind,id,size,count;
    uint32_t entry,address,value;
    uint8_t accepted,reserved[3];
} powergoal_announcement_event;
typedef struct {
    uint16_t count,wait_ticks;
    uint32_t external_entry;
    uint8_t finished,reserved[3];
    powergoal_announcement_event events[320];
} powergoal_announcement_result;
typedef struct {
    uint32_t entry,erase_cursor,line_address,storage_address;
    uint16_t id,counter,scroll_phase,scroll_step;
    uint16_t score_first,score_second,score_extra_first,score_extra_second;
    int16_t erase_step;
    uint8_t finished,reserved;
    uint8_t context[128];
} powergoal_announcement_state;
typedef struct {
    uint32_t entry,line_address,storage_address,d5,d6;
    uint16_t opacity;
    uint8_t finished,reserved;
} powergoal_announcement_effect_state;

/* Task25 829a..893c. Ordinary ROM text, score34 and special GOAL30.
 * storage_address is an explicitly reserved 256-byte Work RAM coroutine area
 * for the separately requested task7/8858, not an invented game timer. */
void powergoal_announcement_begin(powergoal_announcement_state *state,
    uint32_t storage_address);
/* One original yield interval. Caller honors wait_ticks and drives requested
 * task3 palette effects and task7 effects. 3b74 waits on real RAM40f546.
 * queue_complete reports completion of the accepted363e palette-copy job.
 * Mid-scroll queue failure returns the original diagnostic entry8640.
 * The original final-clear enqueue result is deliberately ignored. */
powergoal_announcement_result powergoal_announcement_resume(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_announcement_state *state,
    const uint8_t *program,int queue_accept,int queue_complete);
/* Original task7 programs8878 and8858; caller schedules them independently. */
void powergoal_announcement_effect_begin(powergoal_announcement_effect_state *state,
    uint32_t original_entry,uint32_t storage_address);
void powergoal_announcement_effect_signal(powergoal_announcement_effect_state *state);
powergoal_announcement_result powergoal_announcement_effect_resume(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_announcement_effect_state *state,
    int queue_accept);
/* Original3664 compressed tilemap decoder, also used by5d5e/5daa. Emits every
 * ordered original32-bit video write. Source may point into ROM or Work RAM. */
powergoal_announcement_result powergoal_announcement_draw_record(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t *program,
    uint32_t destination,uint32_t record,uint16_t style);
#endif
