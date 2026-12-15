/* Supplied Power Goal2.5O front-facing ball actions31810/31818/319ce/319d6.
 * Exact code/data and caller links:front-ball/routine-map.json. */
#include "recovered_front_ball.h"
#include "recovered_ball_launch.h"
#include <string.h>
static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static void event(powergoal_front_ball_events*out,uint16_t kind,uint16_t id,uint32_t entry)
{out->events[out->event_count++]=(powergoal_front_ball_event){kind,id,entry};}
static int decrement(uint8_t*a)
{uint16_t n=(uint16_t)(r16(a+0x58)-1u);w16(a+0x58,n);return (n&0x8000u)!=0;}
static void render(powergoal_front_ball_events*out,const uint8_t*a,int airborne)
{
    out->render_helper=airborne?0x31c32u:0x31c1au;
    out->render_height=airborne?r16(a+10):0;
    out->player.rendering=1;out->player.render_table=0x31c4a;
    out->player.pose_offset=(uint16_t)(r16(a+0x5a)<<3);
    out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);
    out->player.render_facing=r16(a+0x5e);out->shadow_requested=1;
    event(out,POWERGOAL_FRONT_BALL_BODY,0,out->render_helper);
    event(out,POWERGOAL_FRONT_BALL_SHADOW,0,0x177fa);out->yielded=1;
}
/*31bb0..31bf0: unsigned distance, two separately wrapped signed height bounds.
 * Body/shadow have already been requested before this possible ownership write.
 */
static void contact(uint8_t*r,uint8_t*a,uint32_t actor,powergoal_front_ball_events*out)
{
    if((r[0x13b48]&128u)||r16(a+0x72)>0xf0u)return;
    uint16_t h=(uint16_t)(r16(a+10)+0x40u),ball=r16(r+0x13b52);
    if(sw(h)>sw(ball))return;
    h=(uint16_t)(h+0x1e0u);if(sw(h)<sw(ball)||r16(r+0x10090))return;
    event(out,POWERGOAL_FRONT_BALL_CLAIM,0,0x2b22a);out->claimed=1;
    (void)powergoal_claim_ball(r,actor);r[0x13b48]|=8u;w16(r+0x13b6a,0);w32(r+0x13b74,0);
}
/*31bf2..31c18: Q14 displacement, wrapping height accumulator and ASR.W1. */
static void move(uint8_t*a,powergoal_front_ball_state*s,const int16_t*q)
{
    uint8_t angle=(uint8_t)r16(a+0x5e);
    uint16_t dx=(uint16_t)(((uint32_t)((int64_t)q[angle]*sw(s->speed))*4u)>>16);
    uint16_t dy=(uint16_t)(((uint32_t)((int64_t)q[(uint8_t)(angle+192u)]*sw(s->speed))*4u)>>16);
    w16(a+4,s->speed);w16(a+6,(uint16_t)(r16(a+6)+dx));w16(a+8,(uint16_t)(r16(a+8)+dy));
    uint16_t z=(uint16_t)(r16(a+0x9a)+s->impulse);w16(a+0x9a,z);
    w16(a+10,(uint16_t)((z>>1)|(z&0x8000u)));s->impulse=(uint16_t)(s->impulse-3u);
}
/* Two original MOVEM.W tables. ADD.B/LSR.B retain direction's high byte in
 * the signed word index; ground actions do not add actor height to the hold.
 */
static void hold_position(uint8_t*r,const uint8_t*a,const uint8_t*p,int second,int airborne)
{
    uint16_t direction=r16(a+0x5e);
    direction=(uint16_t)((direction&0xff00u)|((uint8_t)(direction+16u)>>5));
    const uint8_t*t=p+(int32_t)(second?0x319ae:0x3198e)+sw(direction)*4;
    w16(r+0x13b4e,(uint16_t)(r16(a+6)+r16(t)));
    w16(r+0x13b50,(uint16_t)(r16(a+8)+r16(t+2)));
    w16(r+0x13b52,(uint16_t)((airborne?r16(a+10):0)+(second?0x1a0u:0x200u)));
}
static void sound(powergoal_front_ball_events*out,uint16_t command)
{
    out->player.sound_commands[out->player.sound_count++]=command;
    event(out,POWERGOAL_FRONT_BALL_SOUND,command,0x1886);
}
/*318f8..31944 and31af8..31b44: direct uncurved release; no aerial wrapper. */
static void launch(uint8_t*r,uint8_t*a,uint32_t actor,const int16_t*q,
                   const uint8_t*atan,powergoal_front_ball_events*out,int airborne)
{
    uint16_t angle=r16(a+0x5c);int shot=r16(a+0x8a)!=0;
    if(shot)angle=powergoal_player_shot_angle(r,actor,angle,atan);
    r[0x13bca]=0;sound(out,shot?0x69u:0x68u);
    event(out,POWERGOAL_FRONT_BALL_RELEASE,0,shot?0x2afb4u:0x2b0f0u);
    if(shot){
        int low=(a[0x29]&16u)!=0;
        uint32_t z=airborne?(low?0xffdf0000u:0x000b8000u):(low?0xffe00000u:0x000d8000u);
        (void)powergoal_ground_kick(r,actor,angle,low?63u:65u,z,0,q);
    }else{
        int short_pass=(a[0x29]&32u)!=0;
        out->fault_entry=powergoal_throw_to_distance(r,actor,angle,
                                short_pass?0x500u:0x900u,short_pass?34u:42u,q);
    }
    out->player.kicked=out->fault_entry?0u:1u;
}
void powergoal_front_ball_begin(powergoal_front_ball_state*s,uint32_t entry,
                               uint16_t incoming_d6,uint16_t incoming_d7)
{memset(s,0,sizeof(*s));s->entry=entry;s->continuation=entry;s->speed=incoming_d6;s->impulse=incoming_d7;}

powergoal_front_ball_events powergoal_front_ball_tick(
    uint8_t r[POWERGOAL_WORKRAM_BYTES],uint32_t actor,powergoal_front_ball_state*s,
    const uint8_t*p,const int16_t q[256],const uint8_t atan[513])
{
    powergoal_front_ball_events out={0};uint8_t*a=r+actor-0x400000u;
    if(s->finished){out.finished=1;out.continuation=s->continuation;return out;}
    for(;;)switch(s->continuation){
    case 0x31810:case 0x31818:
        w16(a+0x8a,s->continuation==0x31810?0xffffu:0);
        w16(r+0x10836,0x11);a[0]|=0x20;w16(a+0x88,0);w16(a+4,0);
        w16(a+0x5e,r16(a+0x70));w16(a+0x58,16);w16(a+0x5a,0);s->continuation=0x31840;break;
    case 0x31840:
        if(r[0x13b48]&128u){s->continuation=0x31862;break;}
        if(decrement(a)){s->continuation=0x31944;break;}
        render(&out,a,0);contact(r,a,actor,&out);goto yielded;
    case 0x31862:
        w16(a+0x58,3);w16(a+0x5a,1);s->continuation=0x3186e;break;
    case 0x3186e:
        if(!(a[1]&64u)){s->continuation=0x31944;break;}
        if(decrement(a)){s->continuation=0x318b2;break;}
        render(&out,a,0);hold_position(r,a,p,0,0);goto yielded;
    case 0x318b2:
        if(!r16(a+0x8a)){launch(r,a,actor,q,atan,&out,0);if(out.fault_entry)return out;s->continuation=0x31944;break;}
        w16(a+0x5a,2);render(&out,a,0);hold_position(r,a,p,1,0);s->continuation=0x318f0;goto yielded;
    case 0x318f0:
        if(a[1]&64u){launch(r,a,actor,q,atan,&out,0);if(out.fault_entry)return out;}
        s->continuation=0x31944;break;
    case 0x31944:
        w16(a+0x58,12);w16(a+0x5a,2);s->continuation=0x31950;break;
    case 0x31950:
        if(decrement(a)){w16(a+0x58,6);w16(a+0x5a,3);a[0]&=0xdfu;s->continuation=0x31976;break;}
        render(&out,a,0);goto yielded;
    case 0x31976:
        if(decrement(a)){s->continuation=0x3198c;goto finished;}
        render(&out,a,0);goto yielded;
    case 0x319ce:case 0x319d6:
        w16(a+0x8a,s->continuation==0x319ce?0xffffu:0);
        w16(r+0x10836,0x11);a[0]|=0x20;w16(a+0x88,0);w16(a+0x5e,r16(a+0x70));
        s->speed=(uint16_t)(r16(a+0x72)>>5);if(s->speed>20u)s->speed=20;
        w16(a+10,0);w16(a+0x9a,0);s->impulse=56;
        w16(a+0x58,4);w16(a+0x5a,3);s->continuation=0x31a12;break;
    case 0x31a12:
        if(decrement(a)){w16(a+0x5a,0);s->continuation=0x31a2e;break;}
        render(&out,a,0);goto yielded;
    case 0x31a2e:
        if(r[0x13b48]&128u){w16(a+0x58,3);w16(a+0x5a,1);s->continuation=0x31a5e;break;}
        if(s->impulse&0x8000u){s->continuation=0x31b44;break;}
        move(a,s,q);render(&out,a,1);contact(r,a,actor,&out);goto yielded;
    case 0x31a5e:
        if(!(a[1]&64u)){s->continuation=0x31b44;break;}
        if(decrement(a)){s->continuation=0x31aaa;break;}
        move(a,s,q);render(&out,a,1);hold_position(r,a,p,0,1);goto yielded;
    case 0x31aaa:
        if(!r16(a+0x8a)){launch(r,a,actor,q,atan,&out,1);if(out.fault_entry)return out;s->continuation=0x31b44;break;}
        w16(a+0x5a,2);move(a,s,q);render(&out,a,1);hold_position(r,a,p,1,1);s->continuation=0x31af0;goto yielded;
    case 0x31af0:
        if(a[1]&64u){launch(r,a,actor,q,atan,&out,1);if(out.fault_entry)return out;}
        s->continuation=0x31b44;break;
    case 0x31b44:
        s->speed=(uint16_t)(s->speed-(s->speed>>2));w16(a+0x5a,r16(a+0x8a)?2u:1u);s->continuation=0x31b5c;break;
    case 0x31b5c:
        move(a,s,q);
        if(r16(a+10)&0x8000u){
            w16(a+0x58,16);w16(a+0x5a,3);a[0]&=0xdfu;w16(a+10,0);w16(a+4,0);
            sound(&out,0x74);s->continuation=0x31b98;break;
        }
        render(&out,a,1);goto yielded;
    case 0x31b98:
        if(decrement(a)){s->continuation=0x31bae;goto finished;}
        render(&out,a,0);goto yielded;
    default:out.player.external_entry=s->continuation;out.continuation=s->continuation;return out;
    }
finished:s->finished=1;out.finished=1;
yielded:out.continuation=s->continuation;return out;
}
powergoal_ai_high_ball_image_result powergoal_front_ball_images(
    const uint8_t a[256],const uint8_t*p,uint16_t lod,uint32_t scale,uint16_t x,uint16_t y)
{
    powergoal_ai_high_ball_image_result out={0};
    if(lod>2){out.external_entry=0x179da;return out;}
    out.shadow_requested=1;out.shadow_graphic_id=0x3d5;
    if((uint16_t)(x+224u)>=448u||(uint16_t)(y+128u)>=384u)return out;
    int enlarged=lod&&scale<0x20000u;uint16_t index=enlarged?3u:lod;
    uint16_t facing=r16(a+0x5e);facing=(uint16_t)((facing&0xff00u)|(uint8_t)(facing+16u));
    out.scale_for_conversion=enlarged?scale*2u:scale;
    out.body_graphic_id=(uint16_t)(r16(p+0x31c4a+(uint32_t)index*2u)+(uint16_t)(r16(a+0x5a)<<3)+(facing>>5));
    out.body_render_word=r16(a+0x20);out.body_visible=1;return out;
}
