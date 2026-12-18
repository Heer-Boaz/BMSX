/* Original Power Goal2.5O 16ab2/16b66/16cfe falls and16c16 recovery.
 * Render/shadow/sound calls are explicit outputs; movement and possession
 * execute the existing original-instruction-validated native helpers. */
#include "recovered_player_reaction.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
enum { START,FALL_AFTER_YIELD,LYING_AFTER_YIELD,GETUP_AFTER_YIELD,FINISHED,EXTERNAL };

void powergoal_player_reaction_begin(powergoal_player_reaction_state *s,uint32_t entry)
{
    memset(s,0,sizeof(*s));s->entry=entry;
}
static void render(powergoal_player_reaction_events *out,const uint8_t *a,
    uint32_t helper,uint32_t table,uint16_t pose,uint16_t x,uint16_t y,uint16_t height)
{
    out->player.rendering=1;out->player.render_table=table;
    out->player.pose_offset=pose;out->player.render_x=x;out->player.render_y=y;
    out->player.render_facing=r16(a+0x5e);
    out->render_helper=helper;out->render_height=height;
}
powergoal_player_reaction_events powergoal_player_reaction_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_player_reaction_state *s,const uint8_t *program,const int16_t q14[256])
{
    powergoal_player_reaction_events out={0};uint8_t *a=ram+actor-0x400000u;
    if(s->phase==FINISHED){out.finished=1;out.continuation=s->continuation;return out;}
    if(s->phase==EXTERNAL){out.player.external_entry=s->continuation;out.continuation=s->continuation;return out;}
    if(s->phase==START){
        if(s->entry==0x16c16u)goto lying_begin;
        if(s->entry!=0x16b66u && s->entry!=0x16ab2u && s->entry!=0x16cfeu){s->phase=EXTERNAL;s->continuation=s->entry;
            out.player.external_entry=s->entry;out.continuation=s->entry;return out;}
        /*16b66..16b9a: ADDI.B preserves the high byte of facing. */
        uint16_t facing=r16(a+0x5e);
        if(s->entry==0x16ab2u)w16(a+0x5c,facing);
        else if(s->entry==0x16cfeu)w16(a+0x88,16);
        else{w16(a+0x88,2);w16(a+0x5c,(uint16_t)((facing&0xff00u)|(uint8_t)(facing+128u)));}
        a[0]|=0x80u;powergoal_release_ball(ram,actor);out.release_called=1;
        s->height=1;w16(a+0x9a,s->entry==0x16cfeu?40:32);w16(a+0x58,0);s->index=0;
        s->remaining=r16(program+(s->entry==0x16cfeu?0x16d90u:s->entry==0x16ab2u?0x16b50u:0x16c6au));s->phase=FALL_AFTER_YIELD;
        goto fall_render;
    }
    if(s->phase==FALL_AFTER_YIELD){
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            s->index++;w16(a+0x58,(uint16_t)(r16(a+0x58)+1u));
            s->remaining=r16(program+(s->entry==0x16cfeu?0x16d90u:s->entry==0x16ab2u?0x16b50u:0x16c6au)+s->index*2u);
            if(s->remaining&0x8000u){if(s->entry==0x16b66u)w16(a+0x5c,r16(a+0x5e));goto lying_begin;}
        }
        goto fall_render;
    }
    if(s->phase==LYING_AFTER_YIELD){
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            /*16c48..16c56 ->17322. */
            w16(a+0x5c,r16(a+0x5e));w16(a+0xa4,0);s->index=0;
            s->remaining=r16(program+0x16b48);s->phase=GETUP_AFTER_YIELD;
            goto getup_render;
        }
        goto lying_render;
    }
    if(s->phase==GETUP_AFTER_YIELD){
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            s->index++;w16(a+0xa4,(uint16_t)(r16(a+0xa4)+8u));
            s->remaining=r16(program+0x16b48+s->index*2u);
            if(s->remaining&0x8000u){
                /*17362 then16c5a..16c66: reset remains a caller boundary. */
                w16(a+0x88,0);w16(a+0x3c,0);a[0]&=0x3fu;
                s->phase=FINISHED;s->continuation=0x14ba8;
                out.finished=1;out.continuation=s->continuation;return out;
            }
        }
        goto getup_render;
    }
    s->phase=EXTERNAL;s->continuation=s->entry;
    out.player.external_entry=s->entry;out.continuation=s->entry;return out;

fall_render:
    /*16b9c..16bbe: D4 survives all callees/yields; signed ADD.W landing. */
    if(r16(a+0x58) && s->height){
        s->height=(uint16_t)(s->height+r16(a+0x9a));
        if(s->height&0x8000u){s->height=0;out.player.sound_count=1;out.player.sound_commands[0]=0x6d;}
        else w16(a+0x9a,(uint16_t)(r16(a+0x9a)-4u));
    }
    if(s->entry==0x16ab2u){w16(a+0x88,16);powergoal_move_and_turn_player(ram,actor,q14);}
    else powergoal_move_field_player(ram,actor,q14);
    w16(a+10,s->height);
    if(s->entry==0x16cfeu){
        /*16d4a..16d68: signed heading, not facing. 1717c takes a direct
         * pose index; unlike 179c4 it does not add a rounded direction. */
        const uint16_t heading=r16(a+0x5c);
        uint16_t pose=r16(a+0x58);
        if(heading<=0x40u || heading>=0xc0u)pose=(uint16_t)(pose+6u);
        render(&out,a,0x1717c,0x16cf6,pose,r16(a+6),r16(a+8),s->height);
    }else render(&out,a,0x179c4,s->entry==0x16ab2u?0x16aaau:0x16b5eu,(uint16_t)(r16(program+0x16c78+s->index*2u)*8u),
        r16(a+6),r16(a+8),s->height);
    out.shadow_requested=1;out.shadow_offset=0;out.yielded=1;return out;

lying_begin:
    /*16c16..16c2e: D7 is a zero-extended byte, or literal120. */
    w16(a+0x88,0);s->remaining=r16(ram+0x10090)==3u?120u:a[0x46];
    s->phase=LYING_AFTER_YIELD;
lying_render:
    render(&out,a,0x17a3a,0x16c06,0,r16(a+6),r16(a+8),0);
    out.yielded=1;return out;

getup_render: {
    /*17328 stores pre-moveXY in D2/D3;17368 consumes those live words. */
    uint16_t x=r16(a+6),y=r16(a+8),speed=r16(a+0x88);
    if(speed&0x8000u)w16(a+4,(uint16_t)(0u-speed));
    powergoal_move_and_turn_player(ram,actor,q14);
    render(&out,a,0x17368,0x16c0e,r16(a+0xa4),x,y,0);
    out.yielded=1;return out;
}
}
