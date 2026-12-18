/* Original Power Goal2.5O four standing aerial-action continuations, with
 * exact RAM counters, source sound requests and explicit render boundaries. */
#include "recovered_aerial.h"
#include "recovered_ball_launch.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint8_t *at(uint8_t *ram,uint32_t actor){return ram+actor-0x400000u;}
static uint16_t delta(uint16_t angle,uint16_t speed,const int16_t *q14)
{return (uint16_t)(((uint32_t)((int64_t)q14[(uint8_t)angle]*s16(speed))*4u)>>16);}
enum { START,WAIT_BALL,HOLD_BALL,RELEASE_FOLLOW,MOVE_RECOVERY,STAND_RECOVERY,FINISHED };

static uint8_t curve_for(const uint8_t *a,uint16_t angle,const uint8_t *rom)
{
    uint16_t input=r16(rom+0x32fe2u+(a[0x29]&15u)*2u);
    if(input&0x8000u)return 0;
    uint8_t difference=(uint8_t)(input-angle);
    if(!difference || difference==128u)return 0;
    return difference<128u?1u:0xffu;
}
powergoal_aerial_events powergoal_aerial_pass(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,uint16_t angle,uint16_t distance,uint16_t speed,
    const uint8_t *rom,const int16_t q14[256])
{
    powergoal_aerial_events out={0};uint8_t curve=curve_for(at(ram,actor),angle,rom);
    out.player.sound_commands[0]=0x68;out.player.sound_count=1;
    if(curve){out.player.sound_commands[1]=0x68;out.player.sound_count=2;}
    ram[0x13bca]=curve;
    out.fault_entry=powergoal_throw_to_distance(ram,actor,angle,distance,speed,q14);
    out.player.kicked=out.fault_entry?0u:1u;return out;
}
powergoal_aerial_events powergoal_aerial_shot(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,uint16_t angle,uint16_t speed,uint32_t vertical_velocity,
    const uint8_t *rom,const int16_t q14[256])
{
    powergoal_aerial_events out={0};uint8_t curve=curve_for(at(ram,actor),angle,rom);
    out.player.sound_commands[0]=0x69;out.player.sound_count=1;
    if(curve){out.player.sound_commands[1]=0x69;out.player.sound_count=2;}
    (void)powergoal_ground_kick(ram,actor,angle,speed,vertical_velocity,curve,q14);
    out.player.kicked=1;return out;
}
uint16_t powergoal_aerial_contact(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor)
{
    uint8_t *a=at(ram,actor),*b=ram+0x13b48;
    if((b[0]&0x80u) || r16(a+0x72)>0xf0u || s16(r16(b+10))>0x220 || r16(ram+0x10090))return 0;
    (void)powergoal_claim_ball(ram,actor);b[0]|=8u;w16(b+0x22,0);w32(b+0x2c,0);return 1;
}
void powergoal_aerial_attack_return(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor)
{uint8_t *a=at(ram,actor);w32(a+0x28,0xffffff00u);w16(a+0xc2,0xffffu);}
static int decrement(uint8_t *a)
{uint16_t n=(uint16_t)(r16(a+0x58)-1u);w16(a+0x58,n);return (n&0x8000u)!=0;}
static void render(powergoal_aerial_events *out,const uint8_t *a)
{
    out->player.rendering=1;out->player.render_table=(a[0x8a]&2u)?0x32472u:0x3247au;
    out->player.pose_offset=(uint16_t)(r16(a+0x5a)<<3);
    out->player.render_x=r16(a+6);out->player.render_y=r16(a+8);out->player.render_facing=r16(a+0x5e);
    out->shadow=1;out->yielded=1;
}
static void move_recovery(uint8_t *a,const int16_t *q14)
{
    uint16_t angle=r16(a+0x5e);w16(a+4,10);
    w16(a+6,(uint16_t)(r16(a+6)+delta(angle,10,q14)));
    w16(a+8,(uint16_t)(r16(a+8)+delta((uint16_t)(angle+192u),10,q14)));
}
static void hold_position(uint8_t *ram,const uint8_t *a,const uint8_t *rom)
{
    uint8_t angle=(uint8_t)(((a[0x8a]&2u)?0xc0u:0x40u)+a[0x5f]+16u);
    const uint8_t *offset=rom+0x323f6u+(angle>>5)*4u;
    w16(ram+0x13b4e,(uint16_t)(r16(a+6)+r16(offset)));
    w16(ram+0x13b50,(uint16_t)(r16(a+8)+r16(offset+2)));w16(ram+0x13b52,0xc0);
}
void powergoal_aerial_begin(powergoal_aerial_state *state,uint32_t entry)
{memset(state,0,sizeof(*state));state->entry=entry;}

powergoal_aerial_events powergoal_aerial_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor,powergoal_aerial_state *state,const uint8_t *rom,
    const int16_t q14[256],const uint8_t atan[513])
{
    powergoal_aerial_events out={0};uint8_t *a=at(ram,actor);
    if(state->phase==START){
        uint8_t variant;
        switch(state->entry){case 0x3225e:variant=0;break;case 0x32266:variant=1;break;
            case 0x3226e:variant=2;break;case 0x32276:variant=3;break;
            default:out.player.external_entry=state->entry;return out;}
        a[0x8a]=variant;w16(ram+0x10836,0x11);a[0]|=0x20u;
        w16(a+0x88,0);w16(a+4,0);w16(a+0x5e,r16(a+0x5c));w16(a+0x58,14);w16(a+0x5a,0);
        state->phase=WAIT_BALL;
    }
    for(;;){
        if(state->phase==WAIT_BALL){
            if(!(ram[0x13b48]&0x80u) && !decrement(a)){
                render(&out,a);out.claimed=(uint8_t)powergoal_aerial_contact(ram,actor);return out;
            }
            w16(a+0x58,3);w16(a+0x5a,1);state->phase=HOLD_BALL;
        }
        if(state->phase==HOLD_BALL){
            if(!decrement(a)){render(&out,a);if(a[1]&0x40u)hold_position(ram,a,rom);return out;}
            w16(a+0x58,2);
            if(a[1]&0x40u){
                uint16_t angle=r16(a+0x5c);
                if(a[0x8a]&1u){
                    unsigned short_pass=(a[0x29]&0x20u)!=0;
                    out=powergoal_aerial_pass(ram,actor,angle,short_pass?0x580u:0x980u,short_pass?34u:42u,rom,q14);
                }else{
                    angle=powergoal_player_shot_angle(ram,actor,angle,atan);
                    unsigned low=(a[0x29]&0x10u)!=0;
                    out=powergoal_aerial_shot(ram,actor,angle,low?64u:66u,low?0x10000u:0x1c0000u,rom,q14);
                }
                if(out.fault_entry)return out;
            }
            state->phase=RELEASE_FOLLOW;
        }
        if(state->phase==RELEASE_FOLLOW){
            if(!decrement(a)){render(&out,a);return out;}
            w16(a+0x5a,2);w16(a+0x58,7);state->phase=MOVE_RECOVERY;
        }
        if(state->phase==MOVE_RECOVERY){
            if(decrement(a)){
                uint16_t pose=(uint16_t)(r16(a+0x5a)+1u);w16(a+0x5a,pose);
                if(pose>=5u){w16(a+0x5a,5);w16(a+0x58,12);a[0]&=0xdfu;state->phase=STAND_RECOVERY;continue;}
                w16(a+0x58,4);
            }
            move_recovery(a,q14);render(&out,a);return out;
        }
        if(state->phase==STAND_RECOVERY){
            if(!decrement(a)){render(&out,a);return out;}
            state->phase=FINISHED;
        }
        if(state->phase==FINISHED){out.finished=1;out.continuation=0x323f4;return out;}
        out.player.external_entry=state->entry;return out;
    }
}
