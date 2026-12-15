/* Original Power Goal2.5O ground challenge15b18 and its shared hitboxes.
 * Renderer, sound, effect allocation and scheduler callbacks are events.
 * Every action decision, movement, contact and recovery remains native C. */
#include "recovered_ground_action.h"
#include "recovered_keeper.h"
#include "recovered_ball_launch.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint8_t *at(uint8_t *ram,uint32_t actor){return ram+actor-0x400000u;}
static uint16_t delta(uint16_t angle,uint16_t speed,const int16_t *q14)
{return (uint16_t)(((uint32_t)((int64_t)q14[(uint8_t)angle]*s16(speed))*4u)>>16);}
enum { START,MAIN_AFTER_YIELD,RECOVERY_AFTER_YIELD,FINISHED };

static int rectangle(uint16_t angle,uint16_t distance,uint16_t forward,
    uint16_t half_x,uint16_t half_y,const int16_t *q14)
{
    uint16_t x=delta(angle,distance,q14),y=delta((uint16_t)(angle+192u),distance,q14);
    x=(uint16_t)(x-forward+half_x);half_x=(uint16_t)(half_x*2u);
    if(x>half_x)return 0;
    y=(uint16_t)(y+half_y);half_y=(uint16_t)(half_y*2u);
    return y<=half_y;
}
uint16_t powergoal_ground_action_ball_window(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,uint16_t forward,uint16_t half_x,uint16_t half_y,uint16_t height,
    const int16_t q14[256])
{
    const uint8_t *a=ram+actor-0x400000u;
    uint16_t dz=(uint16_t)(r16(ram+0x13b52)-r16(a+10));
    if(s16(dz)<0 || dz>height)return 0;
    return rectangle((uint16_t)(r16(a+0x70)-r16(a+0x5e)),r16(a+0x72),forward,half_x,half_y,q14)?0xffffu:0;
}
static void callback(powergoal_ground_action_events *out,uint32_t actor,const uint8_t *a)
{
    powergoal_ground_action_callback *event=&out->callbacks[out->callback_count++];
    event->actor=actor;event->id=r16(a+0x22);
}
powergoal_ground_action_events powergoal_ground_action_nearest(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,uint16_t kind,uint16_t forward,uint16_t half_x,uint16_t half_y,const int16_t q14[256])
{
    powergoal_ground_action_events out={0};uint8_t *a=at(ram,actor);
    if(s16(r16(a+0x78))<0 || !rectangle((uint16_t)(r16(a+0x7e)-r16(a+0x5e)),r16(a+0x80),forward,half_x,half_y,q14))return out;
    uint32_t target=r32(a+0x7a);uint8_t *o=at(ram,target);
    if(r16(o+10) || !(o[1]&0x40u) || (o[1]&0x20u))return out;
    if(!(kind&0x8000u)){
        uint16_t facing=r16(a+0x5e);w16(o+0x5c,facing);
        w16(o+0x5e,(uint16_t)((facing&0xff00u)|(uint8_t)(facing+128u)));
    }
    w16(o,(uint16_t)(r16(o)|0xc000u));
    w16(o+0x3c,(uint16_t)(r16(o+0x3c)|(UINT32_C(1)<<((kind&0x7fffu)&31u))));
    w32(o+0x82,actor);callback(&out,target,o);return out;
}

/*15bea. The two skill sums are ADD.B, not unbounded integer additions. */
static void opponent_request(uint8_t *ram,uint8_t *a)
{
    uint8_t *o=at(ram,r32(ram+0x11b8a));
    if(!r16(o+0x88))return;
    uint16_t controller=r16(o+0x6e);
    if(!(controller&0x8000u) && r16(ram+0x11ff6+controller*2u)==3)goto challenged;
    uint16_t defence=(uint8_t)(o[0x47]+o[0x48])>>1;
    uint16_t attack=(uint8_t)((ram[0xe861]&15u)+a[0x4b]+a[0x48])>>1;
    if(at(ram,r32(o+0x66))[0x16])defence=(uint16_t)(defence+3u);
    if(at(ram,r32(a+0x66))[0x16])attack=(uint16_t)(attack+5u);
    if((uint8_t)defence<(uint8_t)attack || (ram[0xe861]&1u)){w16(o+0x60,0x2000);return;}
challenged:
    if((uint8_t)(o[0x5f]-a[0x5f]+0x98u)<=0x30u)w16(o+0x60,3);
    else {
        uint16_t random=(uint16_t)((r16(ram+0xe860)^0x9630u)-0x6553u);
        random=(uint16_t)((random<<2)|(random>>14));w16(ram+0xe860,random);w16(o+0x60,(uint16_t)((random&1u)+1u));
    }
    a[0x97]=0xff;
}
void powergoal_ground_action_opponent(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *a=at(ram,actor),*o=at(ram,r32(ram+0x11b8a));
    if(r16(a+0x96) || !((r16(a)^r16(o))&0x100u))return;
    powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(o+6)-r16(a+6)),(uint16_t)(r16(o+8)-r16(a+8)),rom,q15);
    if((uint8_t)(p.angle-a[0x5f]+0x18u)>0x30u || s16(p.distance)>0x180)return;
    opponent_request(ram,a);
}
static void effect(powergoal_ground_action_events *out,const uint8_t *a)
{
    out->player.effect.requested=1;out->player.effect.kind=0;
    out->player.effect.x=r16(a+6);out->player.effect.y=r16(a+8);
    out->player.effect.height=r16(a+10);out->player.effect.angle=r16(a+0x5e);
}
/* Original2c7ba: writes the opposite team's low-byte reaction timer. */
static void team_contact(uint8_t *ram,const uint8_t *a)
{
    uint8_t *team=ram+((a[0]&1u)?0x139c8u:0x13a48u);
    uint16_t n=(uint16_t)((r16(ram+0x11b9c)>>1)+r16(team+0x1a));team[0x6c]=(uint8_t)(0x2au-n);
}
static void main_contact(uint8_t *ram,uint32_t actor,powergoal_ground_action_state *s,
    powergoal_ground_action_events *out,const int16_t *q14)
{
    uint8_t *a=at(ram,actor);
    if((a[1]&0x40u) || r16(a+0x96))return;
    uint32_t owner=r32(ram+0x11b8a);uint8_t *o=at(ram,owner);
    if(!(o[1]&0x40u)){
        if(!powergoal_ground_action_ball_window(ram,actor,0x80,0xa0,0x90,0xa0,q14))return;
    }else{
        if(!((r16(a)^r16(o))&0x100u) || (o[0]&0x80u) || (o[1]&0x20u))return;
        if(!powergoal_ground_action_ball_window(ram,actor,0x70,0x80,0x60,0x80,q14)){
            powergoal_ground_action_events near=powergoal_ground_action_nearest(ram,actor,s->hit_kind,0x80,0xa0,0xa0,q14);
            if(!near.callback_count)return;
            out->callbacks[out->callback_count++]=near.callbacks[0];owner=near.callbacks[0].actor;o=at(ram,owner);
            if(!(o[1]&0x40u))return;
        }
        o[0]|=0x20u;s->hit_kind&=15u;w16(o+0x3c,(uint16_t)(UINT32_C(1)<<s->hit_kind));
        w32(o+0x82,actor);callback(out,owner,o);team_contact(ram,a);
    }
    if(r16(ram+0x10090))return;
    a[0x96]=0xff;(void)powergoal_claim_ball(ram,actor);out->claimed=1;
    uint16_t facing=r16(a+0x5e);w16(ram+0x13b4e,(uint16_t)(r16(a+6)+delta(facing,0x100,q14)));
    w16(ram+0x13b50,(uint16_t)(r16(a+8)+delta((uint16_t)(facing+192u),0x100,q14)));w16(ram+0x13b52,0);
    out->fault_entry=powergoal_kick_to_distance(ram,actor,facing,0x200,20,q14);
    if(out->fault_entry)return;
    out->player.kicked=1;out->player.sound_commands[out->player.sound_count++]=0x89;
    w16(ram+0x10836,0x11);
}
static void render(powergoal_ground_action_events *out,const uint8_t *a,uint32_t table,uint16_t pose,uint16_t x,uint16_t y)
{
    out->player.rendering=1;out->player.render_table=table;out->player.pose_offset=pose;
    out->player.render_x=x;out->player.render_y=y;out->player.render_facing=r16(a+0x5e);out->yielded=1;
}
static void main_draw(uint8_t *ram,uint32_t actor,powergoal_ground_action_events *out,
    const uint8_t *rom,const int16_t *q14,const int16_t *q15)
{
    uint8_t *a=at(ram,actor);uint16_t speed=r16(a+0x88);
    if(speed){
        if(s16(r16(a+0x58))>=2){speed=(uint16_t)(speed-3u);w16(a+0x88,speed);if(s16(speed)<0){w16(a+0x88,0);goto stationary;}}
        uint16_t angle=r16(a+0x5c);w16(a+6,(uint16_t)(r16(a+6)+delta(angle,speed,q14)));
        w16(a+8,(uint16_t)(r16(a+8)+delta((uint16_t)(angle+192u),speed,q14)));
        powergoal_bound_field_player(ram,actor);
    }
stationary:
    powergoal_ground_action_opponent(ram,actor,rom,q15);w16(a+4,r16(a+0x88));
    render(out,a,0x15b10,(uint16_t)(r16(a+0x58)*8u),r16(a+6),r16(a+8));
}
static void recovery_draw(uint8_t *ram,uint32_t actor,powergoal_ground_action_events *out,const int16_t *q14)
{
    uint8_t *a=at(ram,actor);uint16_t x=r16(a+6),y=r16(a+8);
    if(s16(r16(a+0x88))<0)w16(a+4,(uint16_t)(0u-r16(a+0x88)));
    powergoal_move_and_turn_player(ram,actor,q14);render(out,a,0x15caa,r16(a+0xa4),x,y);
}
void powergoal_ground_action_begin(powergoal_ground_action_state *s,uint32_t entry)
{memset(s,0,sizeof(*s));s->entry=entry;}
powergoal_ground_action_events powergoal_ground_action_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_ground_action_state *s,const uint8_t *rom,const int16_t q14[256],const int16_t q15[256])
{
    powergoal_ground_action_events out={0};uint8_t *a=at(ram,actor);
    if(s->phase==FINISHED){out.finished=1;out.continuation=s->continuation;return out;}
    if(s->phase==START){
        if(s->entry!=0x15b18){out.player.external_entry=s->entry;return out;}
        if(ram[0x10126])w16(a+10,1);
        out.player.sound_commands[out.player.sound_count++]=0x67;a[0]|=0xa0u;
        w16(a+0x88,0);w16(a+0x96,0);w16(a+0x5e,r16(a+0x5c));effect(&out,a);
        const uint8_t *o=at(ram,r32(ram+0x11b8a));s->hit_kind=(uint8_t)(o[0x5f]-a[0x5f]+32u)<=64u?0x8002u:0x8006u;
        w16(a+0x88,16);w16(a+0x58,0);a[0xa2]=0;a[0xb6]=4;
        uint16_t controller=r16(a+0x6e);
        if(ram[0x123c4] || (!(controller&0x8000u) && r16(ram+0x11ff6+controller*2u)==4))a[0xa2]=0xff;
        s->index=0;s->remaining=r16(rom+0x15b96);s->phase=MAIN_AFTER_YIELD;
        main_draw(ram,actor,&out,rom,q14,q15);return out;
    }
    if(s->phase==MAIN_AFTER_YIELD){
        main_contact(ram,actor,s,&out,q14);if(out.fault_entry)return out;
        if(s16(r16(a+0x58))<4){a[0xb6]=(uint8_t)(a[0xb6]-1u);if(!a[0xb6]){a[0xb6]=4;effect(&out,a);}}
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            s->index++;s->remaining=r16(rom+0x15b96+s->index*2u);
            if(s16(s->remaining)<0){
                w16(a+0xa4,0);s->index=0;s->remaining=r16(rom+0x15cc0);s->phase=RECOVERY_AFTER_YIELD;
                recovery_draw(ram,actor,&out,q14);return out;
            }
            w16(a+0x58,(uint16_t)(r16(a+0x58)+1u));
            if(r16(a+0x58)==2){w16(a+0x88,a[0xa2]?80u:60u);if(a[0xa2])a[0xa2]=0xff;}
        }
        main_draw(ram,actor,&out,rom,q14,q15);return out;
    }
    if(s->phase==RECOVERY_AFTER_YIELD){
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            s->index++;w16(a+0xa4,(uint16_t)(r16(a+0xa4)+8u));s->remaining=r16(rom+0x15cc0+s->index*2u);
            if(s16(s->remaining)<0){
                w16(a+0x88,0);w16(a+10,0);a[0]&=0x5fu;
                s->continuation=a[0x9e]?0x14ba8u:0x15b94u;s->phase=FINISHED;
                out.finished=1;out.continuation=s->continuation;return out;
            }
        }
        recovery_draw(ram,actor,&out,q14);return out;
    }
    out.player.external_entry=s->entry;return out;
}
