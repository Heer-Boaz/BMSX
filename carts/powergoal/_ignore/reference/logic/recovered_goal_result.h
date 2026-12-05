#ifndef POWERGOAL_RECOVERED_GOAL_RESULT_H
#define POWERGOAL_RECOVERED_GOAL_RESULT_H
#include "recovered_announcement.h"

#define POWERGOAL_GOAL_RESULT_VIDEO_BYTES 0x300000u

/* Original task2b (9dda) and task2c (4324c). The18-byte context corresponds
 * to the original A6 allocation. A2/A3/A4 and D7 retain live values across
 * yields; registered_callback is an actual b7e registration, not readiness. */
typedef struct {
    uint32_t entry,actor,plane_address,sequence_first,sequence_second,d7;
    uint32_t registered_callback,copy_source,copy_destination;
    uint16_t task_id,copy_count,d6;
    uint8_t finished,reserved;
    uint8_t context[18];
} powergoal_goal_result_state;

/* task_id must be2b or2c. actor is the genuine stack argument passed to the
 *2c wake;2b does not consume it. Begin does not repeat the score prefix or
 *change4106c4. */
void powergoal_goal_result_begin(powergoal_goal_result_state *state,
    uint16_t task_id,uint32_t actor);

/* Accept only a currently registered original callback, consume it, and
 *select its true entry. Caller schedules it at this task's actual next slot;
 *acceptance must not recursively run a task that has already had its turn. */
int powergoal_goal_result_signal(powergoal_goal_result_state *state);

/* One original yield interval. video is the existing3MiB host mirror with
 *address A at video[A-400000]; it is read only here. All direct video writes,
 *35f0 fills,363e packed-palette copies, palette-task allocations, callbacks
 *and registrations are returned in original order using announcement events.
 *Apply those requests exactly once.375e reads old tiles from video and emits
 *the real copy-then-clear writes. queue_accept is the actual enqueue result;
 *queue_complete is the observed completion of a previously accepted363e job.
 *A successful blocking copy still yields at380e before testing completion.
 *callback_mask denotes actual registered recipient IDs. The original caller
 *ignores carry on its three b8a requests; rejection does not invent a retry.
 *2c waits on the real scorer-written4123c2 byte.2b clears4106c4 only at9f6c.
 *Unknown/unbounded input branches retain their concrete original entry.
 */
powergoal_announcement_result powergoal_goal_result_resume(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],powergoal_goal_result_state *state,
    const uint8_t *program,const uint8_t video[POWERGOAL_GOAL_RESULT_VIDEO_BYTES],
    int queue_accept,int queue_complete,uint64_t callback_mask);
#endif
