#ifndef POWERGOAL_RECOVERED_AI_ANIMATION_H
#define POWERGOAL_RECOVERED_AI_ANIMATION_H
#include <stdint.h>
#include "recovered_ball_control.h"

typedef struct {
    uint16_t graphic_id;
    int16_t pixel_dx, pixel_dy;
} powergoal_ai_animation_image;

typedef struct {
    uint32_t external_entry;
    uint16_t render_word, sound_command;
    uint8_t count, wait_ticks;
    powergoal_ai_animation_image images[2];
} powergoal_ai_animation_result;

typedef struct {
    uint16_t body_graphic_id, body_render_word;
    uint16_t shadow_graphic_id, shadow_render_word;
    uint8_t body_visible;
} powergoal_ai_aerial_image_result;

typedef struct {
    uint16_t body_graphic_id, body_render_word;
    uint16_t shadow_graphic_id, shadow_render_word;
    uint8_t body_visible, shadow_requested;
} powergoal_ai_contact_action_image_result;

typedef struct {
    uint32_t external_entry, scale_for_conversion;
    uint16_t body_graphic_id, body_render_word;
    uint16_t shadow_graphic_id, shadow_render_word;
    uint8_t body_visible, shadow_requested;
} powergoal_ai_high_ball_image_result;

/* Original31e82/321d0: XYZ body, then original177fa ground shadow. Both
 * requests are suppressed when wrapping unsigned (x+224)<448 or
 * (y+128)<384 fails. These are the original coordinates AFTER45fa.
 * projected_scale is the complete45fa D0, including its height term.
 * Unsigned scale<0x20000 selects lod+3 (including lod0), then doubles the
 * scale before4730. Otherwise the normal lod0..2 table word is selected.
 * 31e82 uses bases31ef2 and ((facing>>4)&12)+actor.poseword(+5a).
 * 321d0 uses bases32252 and the original WORD table at32242 indexed by
 * the full unsigned facingword>>5, plus the same literal poseword.
 * The full actor+20 body renderword is preserved; shadow is3d5/word0.
 * No counters or actor bytes change here. Original cache writes to+4c/+4e
 * and, only on visibility, raw scale+54 remain at the projection boundary.
 * The shadow needs its own ground projection at actorXY/height0; no world
 * height is interpreted as a pixel offset. entry and lod outside these
 * stated domains return external_entry without image requests.
 */
powergoal_ai_high_ball_image_result powergoal_ai_high_ball_images(
    const uint8_t actor[256],const uint8_t *program,uint32_t entry,
    uint16_t lod,uint32_t projected_scale,
    uint16_t projected_x,uint16_t projected_y);

/* Original10dd6..10e0a after external projection/scale conversion. The live
 * D0.w base receives only the rounded LOW facing byte: MOVEQ16 + ADD.B
 * actor+5f + LSR.W5, so the facing high byte is deliberately ignored.
 * projected_x/y are original D2.w/D3.w, tested with wrapping unsigned words:
 * (x+224)<448 and (y+112)<368. The full actor+20 render word is preserved.
 * This read-only helper returns count0/1 and does not yield, request sound,
 * add a shadow, or allocate the sprite queue. World anchors/cache stay with
 * the caller. Passing a visible coordinate explicitly asks for a candidate
 * image; it does not establish that the real projected body was visible.
 */
powergoal_ai_animation_result powergoal_ai_restart_body(
    const uint8_t actor[256],uint16_t base,
    uint16_t projected_x,uint16_t projected_y);

/* Original10d24/10d52/10d7c after4580/4730, including shared10da2..10e0a.
 * entry10d24 uses six bases at10d18, entry10d7c those at10d70; index is
 * lod0..2 plus3 when actor.byte1 bit5 is set. Entry10d52 uses only the
 * three bases at10d4c and ignores that actor flag. All update actor+58 with
 * word-wrapped phase+(speed>>3), reset at unsigned>=80, and copy speed+88
 * to+4 BEFORE the late10dd6 clip test. No footstep sound is requested.
 * Only these original entry/LOD domains are supported; otherwise return
 * external_entry without writes. The result has wait_ticks0: caller yields.
 * The original shared tail leaves D6 = ((phase&0xff00)|(phase&0xf8))>>2
 * with a zero high word. Callers preserving live registers must retain that
 * value, not the initial MOVEQ80 constant used for the phase limit.
 */
powergoal_ai_animation_result powergoal_ai_restart_walk_tick(
    uint8_t actor[256],const uint8_t *program,uint32_t entry,uint16_t lod,
    uint16_t projected_x,uint16_t projected_y);

/* Original official image routes7b76/7ba2 after7b30 and4580. First7c08
 * clipping precedes all image-state writes: unsigned wrapping(x+224)<448
 * and(y+112)<368. Idle7b76 clears actor+4; walk7ba2 adds(speedword+30>>3)
 * to phaseword+36, with WORD wrapping and unsigned>=80 reset. The low-byte
 * f8 mask preserves the instruction width. Three basewords at7b66/7b94
 * select LOD0..2. Facing uses only lowbyte+2d, rounded ADD.B16 then>>5.
 * Visible calls write projectedXY to+28/+2a and request renderword0.
 * No+4c..57 player projection-cache bytes are written. Original7b30 idle
 * look logic, projection, conversion4730 and the queue are separate calls.
 * The original walk entry leaves D6=80 even when clipped; idle preserves
 * incomingD6. This function does not own caller registers or yield.
 * For an unclipped presentation candidate invoke a PRE-call actor copy;
 * apply this helper exactly once to real state with real projectedXY.
 */
powergoal_ai_animation_result powergoal_ai_official_tick(
    uint8_t actor[256],const uint8_t *program,uint32_t entry,uint16_t lod,
    uint16_t projected_x,uint16_t projected_y);

/* Original32d02: pose word +5a==0 selects literal base13d1 through XYZ
 * helper17960 and then original177fa ground shadow3d5/word0. A nonzero
 * pose selects word-wrapped base0f7c+(pose<<3) through ground helper1796e,
 * with no shadow. Both add ADD.B16/LSR.W5 rounded facing, preserving the
 * incoming facing high byte. There is no LOD table in this helper.
 * body_visible is the original projected clipping result. A requested
 * shadow is still submitted when the body is clipped. World XY/height,
 * projection-cache writes and sprite queues are separate runtime inputs;
 * this helper only returns original image arguments and changes no RAM.
 */
powergoal_ai_contact_action_image_result powergoal_ai_contact_action_images(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    uint8_t body_visible);

/* Original3244e: six-pose standing aerial body, then original177fa shadow.
 * Both use the current actor+6/+8 ground anchor with no pixel/world offset.
 * Projection, the twelve projection-cache bytes and queue allocation remain
 * external. body_visible is the original179d0 clipping result; the shadow
 * submission still occurs when that body is clipped. lod is original0..2.
 * A nonzero lod with original projected scale<0x20000 selects table word3
 * (enlarged=1); lod0 always keeps word0. These read-only image arguments do
 * not advance the action's original counters or decide its movement/contact.
 * Original submission order is body then shadow; the shadow uses the separate
 * background queue, render word0, and fixed graphic0x3d5.
 */
powergoal_ai_aerial_image_result powergoal_ai_aerial_images(
    const uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t *program,
    uint32_t actor,uint16_t lod,uint8_t body_visible,uint8_t enlarged);

/* ROM17aa4: choose an original draw/contact path, preserving fd/60 writes and
 * contact-direction publication to the other actor. selector is original D0.w
 * in0..3, opponent is original A0 when selector2/3 is used. Returned entries:
 * 156f0 ordinary,15634/1563c contact layers,32d26 condition walk,32bd8 external
 * complete contact action. This helper performs no movement or rendering.
 * Relevant original angle words have a zero high byte, as in actual actors. */
uint32_t powergoal_ai_animation_route(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                    uint32_t actor, uint16_t selector,
                                    uint32_t opponent);

/* Original animation state after external projection, for entries156f0,
 * 15634/1563c,32d26,32ddc and32e78. lod is original0..2; enlarged is the
 * original projected-scale branch (<0x20000), not a host scale heuristic.
 * body_visible reports the original visibility result. The contact overlay
 * advances even when its preliminary body draw was outside that gate.
 * projected_scale is original D4.w: low/high bytes scale dad4 X/Y offsets;
 * a zero component preserves the unscaled offset. The fixed-LOD host uses0.
 * Returned offsets are original pre-screenflip pixels relative to the body
 * anchor. With the exported screen_flip=true atlases, subtract both offsets
 * from the body's final screen anchor. ROM tables and
 * palette/renderword remain original. Camera, queue allocation and F3 drawing
 * are external. One accepted call represents one original1-update yield.
 */
powergoal_ai_animation_result powergoal_ai_animation_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES], const uint8_t *program,
    uint32_t actor, uint32_t entry, uint16_t lod,
    uint8_t body_visible, uint8_t enlarged, uint16_t projected_scale);

/* ROMdad4: attachment offset indexed by lod/facing/current body phase. */
void powergoal_ai_contact_offset(const uint8_t *program, uint16_t lod,
                                uint16_t facing, uint16_t phase,
                                uint16_t projected_scale,
                                int16_t *pixel_dx, int16_t *pixel_dy);
#endif
