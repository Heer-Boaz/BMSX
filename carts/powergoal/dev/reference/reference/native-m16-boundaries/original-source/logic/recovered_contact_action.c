/* Original Power Goal2.5O contact leap32bd8..32d26. */
#include "recovered_contact_action.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint16_t delta(uint16_t angle,uint16_t speed,const int16_t *q14)
{return (uint16_t)(((uint32_t)((int64_t)q14[(uint8_t)angle]*sw(speed))*4u)>>16);}
enum { START,PREPARATION,AIRBORNE,RECOVERY,FINISHED,EXTERNAL };

void powergoal_contact_action_begin(powergoal_contact_action_state *s,uint32_t entry)
{memset(s,0,sizeof(*s));s->entry=entry;}

static void move(uint8_t *a,powergoal_contact_action_state *s,const int16_t *q14)
{
    /*32cd8: both ADD.W and ASR.W retain wrapping signed-word behavior. */
    uint16_t facing=r16(a+0x5e);w16(a+4,s->velocity);
    w16(a+6,(uint16_t)(r16(a+6)+delta(facing,s->velocity,q14)));
    w16(a+8,(uint16_t)(r16(a+8)+delta((uint16_t)(facing+192u),s->velocity,q14)));
    uint16_t accumulator=(uint16_t)(r16(a+0x9a)+s->impulse);
    w16(a+0x9a,accumulator);w16(a+10,(uint16_t)((accumulator>>1)|(accumulator&0x8000u)));
    s->velocity=(uint16_t)(s->velocity-2u);s->impulse=(uint16_t)(s->impulse-3u);
}
static void render(powergoal_contact_action_events *out,const uint8_t *a)
{
    uint16_t pose=r16(a+0x5a);
    out->player.rendering=1;out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);
    out->player.render_facing=r16(a+0x5e);
    if(!pose){out->render_helper=0x17960;out->render_base=0x13d1;
        out->render_height=r16(a+10);out->shadow_requested=1;}
    else{out->render_helper=0x1796e;out->render_base=(uint16_t)((pose<<3)+0x0f7cu);}
    out->yielded=1;
}
static int decrement(uint8_t *a)
{uint16_t value=(uint16_t)(r16(a+0x58)-1u);w16(a+0x58,value);return (value&0x8000u)!=0;}

powergoal_contact_action_events powergoal_contact_action_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_contact_action_state *s,const int16_t q14[256])
{
    powergoal_contact_action_events out={0};uint8_t *a=ram+actor-0x400000u;
    if(s->phase==FINISHED){out.finished=1;out.continuation=s->continuation;return out;}
    if(s->phase==EXTERNAL){out.player.external_entry=s->continuation;out.continuation=s->continuation;return out;}
    if(s->phase==START){
        if(s->entry!=0x32bd8u){s->phase=EXTERNAL;s->continuation=s->entry;
            out.player.external_entry=s->entry;out.continuation=s->entry;return out;}
        a[0]|=0x20u;w16(a+0x88,0);w16(a+0x5e,r16(a+0x5c));w16(a+10,0);w16(a+0x9a,0);
        s->velocity=20;s->impulse=14;
        uint32_t victim=r32(a+0x7a);uint8_t *v=ram+victim-0x400000u;
        if(!(v[1]&0x20u) && !r16(ram+0x10090)){
            w16(v+0x5e,r16(a+0x5e));w16(v+0x5c,r16(a+0x5e));v[0]|=0xc0u;
            v[0x3d]|=0x40u;w32(v+0x82,actor);
            out.callback.actor=victim;out.callback.id=r16(v+0x22);out.callback_requested=1;
            out.player.sound_commands[0]=0x6a;out.player.sound_count=1;
            if(v[1]&0x40u){
                out.claim_called=1;(void)powergoal_claim_ball(ram,actor);
                w16(ram+0x13b68,r16(a+0x5c));w16(ram+0x13b4e,r16(a+6));w16(ram+0x13b50,r16(a+8));
            }
        }
        w16(a+0x58,4);w16(a+0x5a,3);s->phase=PREPARATION;
    }
    if(s->phase==PREPARATION){
        if(!decrement(a)){render(&out,a);return out;}
        w16(a+0x5a,0);w16(ram+0x10836,6);s->phase=AIRBORNE;
    }
    if(s->phase==AIRBORNE){
        move(a,s,q14);
        if(!(r16(a+10)&0x8000u)){render(&out,a);return out;}
        w16(a+4,0);w16(a+10,0);a[0]&=0xdfu;
        w16(a+0x58,6);w16(a+0x5a,3);s->phase=RECOVERY;
    }
    if(s->phase==RECOVERY){
        if(!decrement(a)){render(&out,a);return out;}
        if(a[1]&0x40u)ram[0x13b48]&=0xf7u;
        s->phase=FINISHED;s->continuation=0x32cd6;
        out.finished=1;out.continuation=s->continuation;return out;
    }
    s->phase=EXTERNAL;s->continuation=s->entry;
    out.player.external_entry=s->entry;out.continuation=s->entry;return out;
}
