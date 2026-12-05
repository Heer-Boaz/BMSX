/* Supplied Power Goal2.5O four high-ball coroutine entries and shared tails.
 * Semantic names describe observed state; no unproved football move is named.
 */
#include "recovered_high_ball.h"
#include "recovered_aerial.h"
#include <string.h>

static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint16_t addbyte(uint16_t w,uint8_t v){return (uint16_t)((w&0xff00u)|(uint8_t)(w+v));}
static void event(powergoal_high_ball_events*out,uint16_t kind,uint16_t id,uint32_t entry)
{out->events[out->event_count++]=(powergoal_high_ball_event){kind,id,entry};}
static void sound(powergoal_high_ball_events*out,uint16_t id)
{out->player.sound_commands[out->player.sound_count++]=id;event(out,POWERGOAL_HIGH_BALL_SOUND,id,0x1886);}
static int decrement(uint8_t*a)
{uint16_t v=(uint16_t)(r16(a+0x58)-1u);w16(a+0x58,v);return (v&0x8000u)!=0;}
static void integrate(uint8_t*a,powergoal_high_ball_state*s)
{
    uint16_t h=(uint16_t)(r16(a+0x9a)+s->impulse);w16(a+0x9a,h);
    w16(a+10,(uint16_t)((h>>1)|(h&0x8000u)));s->impulse=(uint16_t)(s->impulse-3u);
}
static void render(powergoal_high_ball_events*out,const uint8_t*a,uint32_t helper,
                   uint16_t base,uint16_t pose)
{
    out->render_helper=helper;out->render_base=base;
    out->player.rendering=1;out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);
    out->player.render_facing=r16(a+0x5e);out->player.pose_offset=pose;
    if(helper!=0x1796e){out->render_height=r16(a+10);out->player.render_table=helper==0x31e82?0x31ef2:0x32252;out->shadow_requested=1;}
    event(out,POWERGOAL_HIGH_BALL_BODY,0,helper);
    if(out->shadow_requested)event(out,POWERGOAL_HIGH_BALL_SHADOW,0,0x177fa);
    out->yielded=1;
}
static void contact(uint8_t*r,uint8_t*a,uint32_t actor,int second,powergoal_high_ball_events*out)
{
    if((r[0x13b48]&128u)||r16(a+0x72)>0xf0u)return;
    uint16_t h=(uint16_t)(r16(a+10)+(second?0x20u:0));
    if(sw(h)>sw(r16(r+0x13b52)))return;
    h=(uint16_t)(h+(second?0x220u:0x260u));
    if(sw(h)<sw(r16(r+0x13b52))||r16(r+0x10090))return;
    event(out,POWERGOAL_HIGH_BALL_CLAIM,0,0x2b22a);out->claimed=1;
    (void)powergoal_claim_ball(r,actor);r[0x13b48]|=8u;w16(r+0x13b6a,0);w32(r+0x13b74,0);
}
static void hold_position(uint8_t*r,const uint8_t*a,const uint8_t*p,int second,int release)
{
    uint16_t angle=r16(a+0x5e),x=r16(a+6),y=r16(a+8),h=r16(a+10);
    const uint8_t*t;
    if(!second){
        angle=addbyte(angle,0x90);angle=(uint16_t)((angle&0xff00u)|((uint8_t)angle>>5));
        t=p+0x31e22+sw(angle)*4;x=(uint16_t)(x+r16(t));y=(uint16_t)(y+r16(t+2));h=(uint16_t)(h+0x180u);
    }else{
        if(!release)angle=addbyte(angle,16);
        angle>>=5;
        uint16_t offset=(uint16_t)((uint16_t)(angle*2u)+angle);
        t=p+(release?0x320f8:0x32026)+(uint32_t)offset*2u;
        x=(uint16_t)(x+r16(t));y=(uint16_t)(y+r16(t+2));h=(uint16_t)(h+r16(t+4));
    }
    w16(r+0x13b4e,x);w16(r+0x13b50,y);w16(r+0x13b52,h);
}
static void launch(uint8_t*r,uint8_t*a,uint32_t actor,const uint8_t*p,
                   const int16_t*q,const uint8_t*atan,powergoal_high_ball_events*out)
{
    uint16_t angle=r16(a+0x5c);powergoal_aerial_events release;
    uint32_t clear;
    if(r16(a+0x8a)){
        angle=powergoal_player_shot_angle(r,actor,angle,atan);int low=(a[0x29]&16u)!=0;
        release=powergoal_aerial_shot(r,actor,angle,low?64u:66u,low?0xffe60000u:0x000c0000u,p,q);clear=0x2afb4;
    }else{
        int short_pass=(a[0x29]&32u)!=0;
        release=powergoal_aerial_pass(r,actor,angle,short_pass?0x500u:0x900u,short_pass?34u:42u,p,q);clear=0x2b0f0;
    }
    for(unsigned i=0;i<release.player.sound_count;i++)sound(out,release.player.sound_commands[i]);
    event(out,POWERGOAL_HIGH_BALL_RELEASE,0,clear);out->player.kicked=release.player.kicked;out->fault_entry=release.fault_entry;
}
void powergoal_high_ball_begin(powergoal_high_ball_state*s,uint32_t entry)
{memset(s,0,sizeof(*s));s->entry=entry;s->continuation=entry;}

powergoal_high_ball_events powergoal_high_ball_tick(
    uint8_t r[POWERGOAL_WORKRAM_BYTES],uint32_t actor,powergoal_high_ball_state*s,
    const uint8_t*p,const int16_t q[256],const uint8_t atan[513])
{
    powergoal_high_ball_events out={0};uint8_t*a=r+actor-0x400000u;
    const int second=s->entry==0x31f16u||s->entry==0x31f1eu;
    const uint32_t helper=second?0x321d0:0x31e82;
    if(s->finished){out.finished=1;out.continuation=s->continuation;return out;}
    for(;;)switch(s->continuation){
    case 0x31c52:case 0x31c5a:case 0x31f16:case 0x31f1e:{
        w16(a+0x8a,(s->entry==0x31c52u||s->entry==0x31f16u)?0xffffu:0);
        w16(r+0x10836,0x11);a[0]|=0x20;w16(a+0x88,0);w16(a+4,0);
        uint16_t direction=addbyte(r16(a+0x5c),16);
        w16(a+0x5e,second?(direction&0xc0u):r16(p+0x31e12+(uint32_t)(direction>>5)*2u));
        w16(a+10,0);w16(a+0x9a,0);s->impulse=42;w16(a+0x58,4);w16(a+0x5a,0);
        s->continuation=second?0x31f5a:0x31c98;break;}
    case 0x31c98:case 0x31f5a:
        if(!decrement(a)){render(&out,a,helper,0,r16(a+0x5a));goto yielded;}
        w16(a+0x58,second?8:14);w16(a+0x5a,1);s->continuation=second?0x31f7c:0x31cba;break;
    case 0x31cba:case 0x31f7c:case 0x31fac:
        if(!(r[0x13b48]&128u)&&!decrement(a)){
            integrate(a,s);render(&out,a,helper,0,r16(a+0x5a));contact(r,a,actor,second,&out);goto yielded;
        }
        if(second&&s->continuation==0x31f7c&&!(r[0x13b48]&128u)){
            w16(a+0x58,8);w16(a+0x5a,2);s->continuation=0x31fac;break;
        }
        w16(a+0x58,3);w16(a+0x5a,2);s->continuation=second?0x31fdc:0x31cea;break;
    case 0x31cea:case 0x31fdc:
        if(!decrement(a)){
            integrate(a,s);render(&out,a,helper,0,r16(a+0x5a));
            if(a[1]&64u)hold_position(r,a,p,second,0);
            goto yielded;
        }
        w16(a+0x58,second?6:10);if(second)w16(a+0x5a,3);
        if(a[1]&64u){if(second)hold_position(r,a,p,1,1);launch(r,a,actor,p,q,atan,&out);if(out.fault_entry)return out;}
        s->continuation=second?0x320de:0x31d92;break;
    case 0x31d92:case 0x320de:
        if(!decrement(a)){integrate(a,s);render(&out,a,helper,0,r16(a+0x5a));goto yielded;}
        w16(a+0x5a,second?4:3);s->continuation=second?0x3212e:0x31db2;break;
    case 0x31db2:case 0x3212e:
        integrate(a,s);
        if(sw(r16(a+10))>=0){render(&out,a,helper,0,r16(a+0x5a));goto yielded;}
        sound(&out,0x74);w16(a+10,0);a[0]|=128u;
        if(second){w16(a+0x58,6);w16(a+0x5a,5);s->continuation=0x32166;}
        else{w16(a+0x58,0);s->sequence=0x31e08;s->continuation=0x31de6;}break;
    case 0x31de6:
        if(decrement(a)){
            uint16_t count=r16(p+s->sequence);s->sequence+=2;w16(a+0x58,count);
            if(count&0x8000u){s->continuation=0x32e9a;break;}
            w16(a+0x5a,r16(p+s->sequence));s->sequence+=2;
        }
        render(&out,a,helper,0,r16(a+0x5a));goto yielded;
    case 0x32166:
        if(!decrement(a)){render(&out,a,helper,0,r16(a+0x5a));goto yielded;}
        w16(a+0x5e,r16(p+0x3218eu+(uint32_t)(r16(a+0x5e)>>5)*2u));s->continuation=0x32ee8;break;
    case 0x32e9a:case 0x32ee8:
        w16(a+0x58,0);s->sequence=s->continuation==0x32e9a?0x32ed6:0x32f30;s->pose=0;
        s->continuation=s->continuation==0x32e9a?0x32ea4:0x32ef2;break;
    case 0x32ea4:case 0x32ef2:
        if(decrement(a)){
            uint16_t count=r16(p+s->sequence);s->sequence+=2;w16(a+0x58,count);
            if(count&0x8000u){a[0]&=0x5f;s->continuation=s->continuation==0x32ea4?0x32ed4:0x32f2e;s->finished=1;out.finished=1;out.continuation=s->continuation;return out;}
            s->pose=r16(p+s->sequence);s->sequence+=2;
        }
        {uint16_t base=(uint16_t)(s->pose<<3);base=(uint16_t)(base+((s->continuation==0x32ef2&&s->pose<2u)?0x1044u:0xf7cu));render(&out,a,0x1796e,base,s->pose);goto yielded;}
    default:out.player.external_entry=s->continuation;out.continuation=s->continuation;return out;
    }
yielded:out.continuation=s->continuation;return out;
}
