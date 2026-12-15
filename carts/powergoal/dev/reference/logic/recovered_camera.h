#ifndef POWERGOAL_RECOVERED_CAMERA_H
#define POWERGOAL_RECOVERED_CAMERA_H
#include <stdint.h>

/* Original task8 carries A2 and a 60-byte stack-local record addressed by A6.
 * The record remains in its original Work RAM location. Task6's two-byte local
 * and D2..D5 low words are transported separately, without changing RAM slots. */
typedef struct { uint32_t actor, context; } powergoal_camera_follow_state;
typedef struct { uint16_t y, angle, focal, height, refresh; } powergoal_camera_projection_state;
typedef struct { uint16_t remaining, finished; } powergoal_camera_settle_state;

enum { POWERGOAL_CAMERA_TILE_STRIP=1, POWERGOAL_CAMERA_BACKGROUND=2,
       POWERGOAL_CAMERA_SOUND=3, POWERGOAL_CAMERA_SOUND_STOP=4 };
typedef struct { uint32_t entry; uint16_t kind, value; } powergoal_camera_event;
typedef struct {
    uint16_t wait_ticks, finished, event_count, reserved;
    powergoal_camera_event events[8];
} powergoal_camera_result;

/* Read the actual saved974 frames in the supplied RAM. Returns0 on a missing
 * task or a continuation outside the ordinary6dfc/445e pair. No RAM writes,
 * no imported future capture and no synthesized camera position. */
int powergoal_camera_import(const uint8_t ram[0x20000],
    powergoal_camera_follow_state *follow, powergoal_camera_projection_state *projection);

/* One original6dfc..8dec follow interval. Emit the external tile/background
 * requests in order. Background8dec has its own audio prefix, exposed below;
 * the remaining background renderer does not feed camera state back. */
powergoal_camera_result powergoal_camera_follow_tick(uint8_t ram[0x20000],
    powergoal_camera_follow_state *state, const uint8_t program[0x100000]);

/* One original445e..974 interval, after task8 and before selectors/actors.
 * video maps original620000..62ffff. NULL discards only those video writes;
 * all coefficient and row-table Work RAM writes still execute exactly. */
powergoal_camera_result powergoal_camera_projection_tick(uint8_t ram[0x20000],
    powergoal_camera_projection_state *state, const uint8_t program[0x100000],
    uint8_t video[0x10000]);

/* Original8d6a, the sound/state prefix of the background service8dec. Call
 * exactly once for each BACKGROUND event before the following task6 update. */
powergoal_camera_result powergoal_camera_background_sound(uint8_t ram[0x20000],
    const uint8_t program[0x100000]);

/* Task36 entry6e76 and its6e78/6e9c continuation. The host chooses the actual
 * allocation slot and starts it on its next eligible turn. */
void powergoal_camera_settle_begin(powergoal_camera_settle_state *state);
powergoal_camera_result powergoal_camera_settle_tick(uint8_t ram[0x20000],
    powergoal_camera_settle_state *state);
#endif
