#ifndef POWERGOAL_RECOVERED_KEEPER_ANIMATION_H
#define POWERGOAL_RECOVERED_KEEPER_ANIMATION_H
#include <stdint.h>

/* Arguments originally supplied to sprite queue entry 0x31a0.
 * requested records the call, before that separate queue's global guard.
 * Coordinates and the remaining two words preserve their guest bit patterns. */
typedef struct {
    uint16_t requested, graphic_id, render_word;
    uint16_t projected_x, projected_y, draw_word_50, sort_word_52;
} powergoal_keeper_render;

/* Original 0x228e2..0x22994. actor is a valid 256-byte record. program contains
 * the original ROM addressed by the masked 24-bit pointer at actor+0xe6.
 * Frames at +0x58 index four-byte countdown/graphic pairs; the caller must
 * supply a valid sequence and reachable index (or -1). Drawing uses the old
 * frame before the countdown changes. Adds actor+0xec; at signed height>=10
 * the render word becomes 0x31/0x32 according to the original team flag.
 * The sprite queue itself is an explicit event boundary. */
powergoal_keeper_render powergoal_keeper_animation_tick(uint8_t actor[256],
                                                        const uint8_t *program);

/* Original 0x22996..0x22a2c: same timing/visibility, without facing offset or
 * airborne render-word substitution. Used by explicit-pose sequence paths. */
powergoal_keeper_render powergoal_keeper_animation_plain_tick(uint8_t actor[256],
                                                              const uint8_t *program);

/* Original 0x22a2e..0x22a5a: a ball held by the keeper is a separate graphic.
 * actor+0xf6 points to u16 graphic IDs; the index is max(signed actor+0x58,0).
 * Adds actor+0xec, supplies render word zero, and always requests the draw.
 * No visibility test or actor mutation occurs in this helper. */
powergoal_keeper_render powergoal_keeper_ball_overlay(const uint8_t actor[256],
                                                      const uint8_t *program);

/* Original 0x22a5c..0x22a84: explicit-pose held-ball table, without +0xec. */
powergoal_keeper_render powergoal_keeper_ball_plain_overlay(const uint8_t actor[256],
                                                            const uint8_t *program);

/* Original selectors 0x20ab8, 0x20b6a, 0x20c1c, 0x20cce, 0x1fd42,
 * 0x2002a, 0x20312, 0x20800, 0x20d2c, 0x20ec8 and 0x21098. Writes the original E6/F6 sequence pointers;
 * 20cce/20800/20ec8 preserve F6. 20800 additionally writes EC from facing,
 * preserving ADD.B/LSR.W behavior before its masked directional dispatch.
 * 20312 uses incoming EC&7 and F1's sign, writes E6/F6 and replaces EC with
 * the original direction literal. 20d2c preserves EC and writes E6/F6.
 * 20800/20d2c/20ec8 retain original signed shot-direction-byte choices for the
 * ambiguous facing directions. lod is the original word at global 0x40fc48. The release
 * selectors use actor+0xec modulo 8 and actor[0] bit 0. The 21098 selector
 * uses the same six directional groups; its three original LOD branches
 * alias the same body/ball pair and EC is preserved. No animation clock
 * or draw is performed. Returns 1 for a supported selector, otherwise 0
 * with the actor unchanged. */
int powergoal_keeper_select_animation(uint8_t actor[256], uint32_t original_entry,
                                      uint16_t lod);
#endif
