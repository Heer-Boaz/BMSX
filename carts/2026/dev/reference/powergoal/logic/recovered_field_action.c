/* Supplied Power Goal2.5O moving field-contact action3271a/32722.
 * Names follow observed RAM, movement and possession rather than a guessed
 * football move. All code/data ranges are recorded in field-action/routine-map.
 */
#include "recovered_field_action.h"
#include "recovered_ball_launch.h"
#include <string.h>

static uint16_t r16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static void w16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t*p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t sw(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static void event(powergoal_field_action_events*out,uint16_t kind,uint16_t id,uint32_t entry)
{out->events[out->event_count++]=(powergoal_field_action_event){kind,id,entry};}
static int decrement(uint8_t*a)
{uint16_t n=(uint16_t)(r16(a+0x58)-1u);w16(a+0x58,n);return (n&0x8000u)!=0;}

/*32906 decrement with signed word clamp, or3290c unchanged live D6 speed.
 *2062 performs MULS.W/ASL.L2/SWAP; low word additions wrap in game RAM. */
static void move(uint8_t*a,powergoal_field_action_state*s,const int16_t*q,int slow)
{
    if(slow){s->speed=(uint16_t)(s->speed-1u);if(s->speed&0x8000u)s->speed=0;}
    uint8_t angle=(uint8_t)r16(a+0x5e);
    uint16_t dx=(uint16_t)(((uint32_t)((int64_t)q[angle]*sw(s->speed))*4u)>>16);
    uint16_t dy=(uint16_t)(((uint32_t)((int64_t)q[(uint8_t)(angle+192u)]*sw(s->speed))*4u)>>16);
    w16(a+4,s->speed);w16(a+6,(uint16_t)(r16(a+6)+dx));w16(a+8,(uint16_t)(r16(a+8)+dy));
}
static void render(powergoal_field_action_events*out,const uint8_t*a,uint32_t helper,
                   uint16_t base,uint16_t pose)
{
    out->render_helper=helper;out->render_base=base;
    out->player.rendering=1;out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);
    out->player.render_facing=r16(a+0x5e);out->player.pose_offset=pose;
    if(helper==0x32924){out->render_height=r16(a+10);out->player.render_table=0x329a6;out->shadow_requested=1;}
    event(out,POWERGOAL_FIELD_ACTION_BODY,0,helper);
    if(out->shadow_requested)event(out,POWERGOAL_FIELD_ACTION_SHADOW,0,0x177fa);
    out->yielded=1;
}
/*328b4 uses a signed HEIGHT comparison, then unsigned table-distance test.
 * SUB.B/ADD.B/LSR.B preserve actor+70's high byte in the signed word index.
 *31bd6 owns the matchstate gate and the common claim/ball-stop writes. */
static void contact(uint8_t*r,uint8_t*a,uint32_t actor,const uint8_t*p,
                    powergoal_field_action_events*out)
{
    if((r[0x13b48]&128u)||sw(r16(r+0x13b52))>0x180)return;
    uint16_t index=r16(a+0x70);
    index=(uint16_t)((index&0xff00u)|((uint8_t)(index-a[0x5f]+8u)>>4));
    uint16_t distance=r16(p+((int32_t)0x328e6+sw(index)*2));
    if(distance<r16(a+0x72)||r16(r+0x10090))return;
    event(out,POWERGOAL_FIELD_ACTION_CLAIM,0,0x2b22a);out->claimed=1;
    (void)powergoal_claim_ball(r,actor);r[0x13b48]|=8u;w16(r+0x13b6a,0);w32(r+0x13b74,0);
}
/*327c2..327ea: byte-rounded direction, signed indexed MOVEM.W offsets;
 * actor world height is retained and the original0x120 hold offset is added. */
static void hold_position(uint8_t*r,const uint8_t*a,const uint8_t*p)
{
    uint16_t direction=r16(a+0x5e);
    direction=(uint16_t)((direction&0xff00u)|((uint8_t)(direction+16u)>>5));
    const uint8_t*t=p+((int32_t)0x32894+sw(direction)*4);
    w16(r+0x13b4e,(uint16_t)(r16(a+6)+r16(t)));
    w16(r+0x13b50,(uint16_t)(r16(a+8)+r16(t+2)));
    w16(r+0x13b52,(uint16_t)(r16(a+10)+0x120u));
}
/*327f6..32848 directly call the UNCURVED release entries, not32f42/32f92. */
static void launch(uint8_t*r,uint8_t*a,uint32_t actor,const int16_t*q,
                   const uint8_t*atan,powergoal_field_action_events*out)
{
    uint16_t angle=r16(a+0x5c);int shot=r16(a+0x8a)!=0;
    uint16_t sound=shot?0x69u:0x68u;
    if(shot)angle=powergoal_player_shot_angle(r,actor,angle,atan);
    r[0x13bca]=0;out->player.sound_commands[0]=sound;out->player.sound_count=1;
    event(out,POWERGOAL_FIELD_ACTION_SOUND,sound,0x1886);
    event(out,POWERGOAL_FIELD_ACTION_RELEASE,0,shot?0x2afb4:0x2b0f0);
    if(shot){
        int low=(a[0x29]&16u)!=0;
        (void)powergoal_ground_kick(r,actor,angle,low?64u:66u,
                                  low?0xfff40000u:0x00170000u,0,q);
    }else{
        int short_pass=(a[0x29]&32u)!=0;
        out->fault_entry=powergoal_throw_to_distance(r,actor,angle,
                                  short_pass?0x500u:0x900u,short_pass?34u:42u,q);
    }
    out->player.kicked=out->fault_entry?0u:1u;
}

void powergoal_field_action_begin(powergoal_field_action_state*s,uint32_t entry)
{memset(s,0,sizeof(*s));s->entry=entry;s->continuation=entry;}

powergoal_field_action_events powergoal_field_action_tick(
    uint8_t r[POWERGOAL_WORKRAM_BYTES],uint32_t actor,powergoal_field_action_state*s,
    const uint8_t*p,const int16_t q[256],const uint8_t atan[513])
{
    powergoal_field_action_events out={0};uint8_t*a=r+actor-0x400000u;
    if(s->finished){out.finished=1;out.continuation=s->continuation;return out;}
    for(;;)switch(s->continuation){
    case 0x3271a:case 0x32722:
        w16(a+0x8a,s->continuation==0x3271a?0xffffu:0);
        w16(r+0x10836,0x11);a[0]|=0x20;w16(a+0x88,0);w16(a+4,0);
        w16(a+0x5e,r16(a+0x5c));s->speed=32;
        w16(a+0x58,4);w16(a+0x5a,0);s->continuation=0x3274c;break;
    case 0x3274c:
        if(decrement(a)){w16(a+0x58,12);w16(a+0x5a,1);s->continuation=0x32778;break;}
        if(r[0x13b48]&128u){s->continuation=0x3279e;break;}
        render(&out,a,0x32924,0,r16(a+0x5a));contact(r,a,actor,p,&out);goto yielded;
    case 0x32778:
        if(r[0x13b48]&128u){s->continuation=0x3279e;break;}
        if(decrement(a)){s->continuation=0x32848;break;}
        move(a,s,q,0);render(&out,a,0x32924,0,r16(a+0x5a));contact(r,a,actor,p,&out);goto yielded;
    case 0x3279e:
        w16(a+0x58,3);w16(a+0x5a,1);s->continuation=0x327aa;break;
    case 0x327aa:
        if(!(a[1]&64u)){s->continuation=0x32848;break;}
        if(decrement(a)){
            launch(r,a,actor,q,atan,&out);if(out.fault_entry)return out;
            s->continuation=0x32848;break;
        }
        move(a,s,q,1);render(&out,a,0x32924,0,r16(a+0x5a));hold_position(r,a,p);goto yielded;
    case 0x32848:
        w16(a+0x58,4);s->continuation=0x3284e;break;
    case 0x3284e:
        if(decrement(a)){w16(a+0x58,8);w16(a+0x5a,2);w16(a+4,0);a[0]|=128u;s->continuation=0x3287c;break;}
        move(a,s,q,1);render(&out,a,0x32924,0,r16(a+0x5a));goto yielded;
    case 0x3287c:
        if(decrement(a)){s->continuation=0x32ee8;break;}
        render(&out,a,0x32924,0,r16(a+0x5a));goto yielded;
    case 0x32ee8:
        w16(a+0x58,0);s->sequence=0x32f30;s->pose=0;s->continuation=0x32ef2;break;
    case 0x32ef2:
        if(decrement(a)){
            uint16_t count=r16(p+s->sequence);s->sequence+=2;w16(a+0x58,count);
            if(count&0x8000u){a[0]&=0x5f;s->continuation=0x32f2e;s->finished=1;out.finished=1;out.continuation=s->continuation;return out;}
            s->pose=r16(p+s->sequence);s->sequence+=2;
        }
        {uint16_t base=(uint16_t)((uint16_t)(s->pose<<3)+(s->pose<2u?0x1044u:0xf7cu));
         render(&out,a,0x1796e,base,s->pose);goto yielded;}
    default:out.player.external_entry=s->continuation;out.continuation=s->continuation;return out;
    }
yielded:out.continuation=s->continuation;return out;
}

powergoal_ai_high_ball_image_result powergoal_field_action_images(
    const uint8_t a[256],const uint8_t*p,uint16_t lod,uint32_t scale,
    uint16_t x,uint16_t y)
{
    powergoal_ai_high_ball_image_result out={0};
    if(lod>2){out.external_entry=0x32924;return out;}
    if((uint16_t)(x+224u)>=448u||(uint16_t)(y+128u)>=384u)return out;
    uint16_t slot=(uint16_t)(lod+(scale<0x20000u?3u:0u));
    uint16_t direction=r16(p+0x32996+(uint32_t)(r16(a+0x5e)>>5)*2u);
    out.scale_for_conversion=scale<0x20000u?scale*2u:scale;
    out.body_graphic_id=(uint16_t)(r16(p+0x329a6+(uint32_t)slot*2u)+direction+r16(a+0x5a));
    out.body_render_word=r16(a+0x20);out.body_visible=1;out.shadow_requested=1;out.shadow_graphic_id=0x3d5;
    return out;
}
