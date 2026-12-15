/* Power Goal 2.5O original AI action coroutines. No controller input is
 * fabricated: action choices use the live fields produced by the AI. */
#include "recovered_ai_actions.h"
#include "recovered_ball_launch.h"
#include <string.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint16_t delta(uint16_t angle,uint16_t speed,const int16_t *q14){return (uint16_t)(((uint32_t)((int64_t)q14[(uint8_t)angle]*s16(speed))*4u)>>16);}
static uint8_t *at(uint8_t *ram,uint32_t actor){return ram+((actor-0x400000u)&0x1ffffu);}
enum{START,SEQUENCE,GROUND_RELEASE,PASS_RELEASE,PASS_BONUS_AFTER,TURN,FINISHED};
enum{GROUND_PREP,GROUND_FOLLOW,PASS_PREP,PASS_FOLLOW};

static void render(powergoal_ai_action_events *out,uint8_t *a,uint32_t table,uint16_t pose,uint16_t x,uint16_t y,uint16_t facing)
{
    out->player.rendering=1;out->player.render_table=table;out->player.pose_offset=pose;
    out->player.render_x=x;out->player.render_y=y;out->player.render_facing=facing;
    out->yielded=1;(void)a;
}
static void sequence_begin(powergoal_ai_actions_state *s,uint8_t *a,const uint8_t *rom,uint32_t table,uint32_t counts,uint16_t kind)
{
    s->phase=SEQUENCE;s->table=table;s->counts=counts;s->index=0;s->remaining=r16(rom+counts);s->kind=kind;w16(a+0xa4,0);
}
static void sequence_draw(uint8_t *ram,uint32_t actor,powergoal_ai_actions_state *s,const int16_t *q14,powergoal_ai_action_events *out)
{
    uint8_t *a=at(ram,actor);uint16_t x=r16(a+6),y=r16(a+8);
    if(s16(r16(a+0x88))<0)w16(a+4,(uint16_t)(0u-r16(a+0x88)));
    powergoal_move_and_turn_player(ram,actor,q14);
    render(out,a,s->table,r16(a+0xa4),x,y,r16(a+0x5e));
}
static void finish(powergoal_ai_actions_state *s,powergoal_ai_action_events *out,uint32_t continuation)
{s->phase=FINISHED;out->finished=1;out->continuation=continuation;}

void powergoal_ai_actions_begin(powergoal_ai_actions_state *s,uint32_t entry)
{memset(s,0,sizeof(*s));s->entry=entry;}

powergoal_ai_action_events powergoal_ai_launch_pass(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const int16_t q14[256])
{
    powergoal_ai_action_events out={0};uint8_t *a=at(ram,actor);powergoal_decode_player_direction(ram,actor);
    uint16_t facing=r16(a+0x5e);w16(ram+0x13b4e,(uint16_t)(r16(a+6)+delta(facing,64,q14)));
    w16(ram+0x13b50,(uint16_t)(r16(a+8)+delta((uint16_t)(facing+192u),64,q14)));w16(ram+0x13b52,0);
    uint32_t packed=r32(a+0x8a);out.player.sound_count=1;out.player.sound_commands[0]=packed==0x001e0400u?0x51u:(packed==0x00230900u?0x52u:0x60u);
    uint8_t difference=(uint8_t)(a[0x5f]-a[0x5d]);uint8_t curve=0;
    if((uint8_t)(difference+0x60u)<=0x40u)curve=1;
    else if((uint8_t)(difference+0xe0u)<=0x40u)curve=0xff;
    if(curve)out.fault_entry=powergoal_curved_kick_to_distance(ram,actor,facing,r16(a+0x8c),r16(a+0x8a),curve,q14);
    else out.fault_entry=powergoal_kick_to_distance(ram,actor,facing,r16(a+0x8c),r16(a+0x8a),q14);
    if(out.fault_entry)return out;
    w16(a+0x5c,r16(a+0x5e));a[0xa3]=curve?0xff:0;out.player.kicked=1;return out;
}

powergoal_ai_action_events powergoal_ai_actions_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,
    powergoal_ai_actions_state *s,const uint8_t *rom,const int16_t q14[256],const uint8_t atan[513])
{
    powergoal_ai_action_events out={0};uint8_t *a=at(ram,actor);
    if(s->phase==FINISHED){out.finished=1;out.continuation=s->entry==0x15442?0x2f77e:0x14ba8;return out;}
    if(s->phase==START){
        if(s->entry==0x15442){
            w16(a+0x98,r16(a+0x5e));w16(a+0x5c,r16(a+0x5e));a[0x5d]=(uint8_t)(a[0x5d]-0x80u);
            w16(a+0x88,0);w16(a+0x58,0);s->phase=TURN;s->index=0;s->remaining=2;
        }else if(s->entry==0x159d4||s->entry==0x159ea||s->entry==0x159f4){
            unsigned strength=s->entry==0x159d4?0u:(s->entry==0x159ea?1u:2u);
            static const uint32_t params[]={0x0010003c,0x0020003e,0x002e0040};w32(a+0x8a,params[strength]);w16(a+0x88,8);w16(a+0x5e,r16(a+0x5c));
            if(strength&&a[0x94]==0){sequence_begin(s,a,rom,0x159cc,0x15af8,GROUND_PREP);sequence_draw(ram,actor,s,q14,&out);return out;}
            if(strength)w16(a+0x94,0);
            s->phase=GROUND_RELEASE;
        }else if(s->entry==0x15790||s->entry==0x157a6||s->entry==0x157b0||s->entry==0x157b8){
            if(s->entry==0x15790)w32(a+0x8a,0x001e0400);else if(s->entry==0x157a6)w32(a+0x8a,0x00230900);else if(s->entry==0x157b0)w32(a+0x8a,0x00260e00);
            w16(a+0x88,8);w16(a+0x5e,r16(a+0x5c));
            if(s->entry!=0x15790&&a[0x90]==0){sequence_begin(s,a,rom,0x15788,0x14fda,PASS_PREP);sequence_draw(ram,actor,s,q14,&out);return out;}
            if(s->entry!=0x15790)w16(a+0x90,0);
            s->phase=PASS_RELEASE;
        }else{out.player.external_entry=s->entry;return out;}
    }else if(s->phase==SEQUENCE){
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            s->index++;w16(a+0xa4,(uint16_t)(r16(a+0xa4)+8u));s->remaining=r16(rom+s->counts+s->index*2u);
            if(s16(s->remaining)<0){
                w16(a+0x88,0);
                if(s->kind==GROUND_PREP)s->phase=GROUND_RELEASE;
                else if(s->kind==PASS_PREP)s->phase=PASS_RELEASE;
                else{
                    a[0]&=0xdfu;if(s->kind==GROUND_FOLLOW)w16(a+0x92,0);else w16(a+0x8e,0);
                    finish(s,&out,0x14ba8);return out;
                }
            }
        }
        if(s->phase==SEQUENCE){sequence_draw(ram,actor,s,q14,&out);return out;}
    }else if(s->phase==TURN){
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            s->index++;w16(a+0x58,(uint16_t)(r16(a+0x58)+1u));
            if(a[0x59]&4u){a[0x99]=(uint8_t)(a[0x99]-0x80u);a[0x5f]=a[0x99];w16(a+0x5c,r16(a+0x5e));w16(a+0x98,0);finish(s,&out,0x2f77e);return out;}
            s->remaining=2;
        }
    }
    if(s->phase==TURN){
        uint16_t x=r16(a+6),y=r16(a+8);uint16_t limit=r16(a+((a[1]&0x40u)?0x42:0x40));
        if(s16(limit)>s16(r16(a+0x88))){w16(a+0x88,(uint16_t)(r16(a+0x88)+2u));if(r16(a+0x44)>r16(a+0x88))w16(a+0x88,r16(a+0x44));}
        powergoal_move_and_turn_player(ram,actor,q14);render(&out,a,0x15332,(uint16_t)(s->index*8u),x,y,r16(a+0x98));return out;
    }
    if(s->phase==GROUND_RELEASE){
        w16(ram+0x10836,0x11);a[0]|=0x20;
        if(ram[0x10126]||(a[1]&0x40u))out.player=powergoal_player_launch_ground_shot(ram,actor,q14,atan);
        sequence_begin(s,a,rom,0x159c4,0x15b02,GROUND_FOLLOW);sequence_draw(ram,actor,s,q14,&out);return out;
    }
    if(s->phase==PASS_RELEASE){
        w16(ram+0x10836,0x11);a[0]|=0x20;
        if(ram[0x10126]||(a[1]&0x40u)){
            /* 157f6: original A4 remains live over15824's yield. Selection
             * may change actor+6e before1583e; preserve the original address. */
            s->counts=(uint32_t)(0x411ff6+s16(r16(a+0x6e))*2);
            out=powergoal_ai_launch_pass(ram,actor,q14);if(out.fault_entry)return out;
            if(a[0x8e]&2u){s->phase=PASS_BONUS_AFTER;render(&out,a,0x15780,0,r16(a+6),r16(a+8),r16(a+0x5e));return out;}
        }
        sequence_begin(s,a,rom,0x15780,0x15944,PASS_FOLLOW);sequence_draw(ram,actor,s,q14,&out);return out;
    }
    if(s->phase==PASS_BONUS_AFTER){
        if(s16(r16(a+0x8c))>=0xb00){
            uint16_t mode=r16(ram+((s->counts-0x400000u)&0x1ffffu));
            if(ram[0xf7b5]&8u){
                if(mode==1){out.player.external_entry=0xaef6;return out;}
                if(mode==2){out.player.external_entry=0xaefe;return out;}
            }
            if(!a[0xa3]){out.player.external_entry=0xaf12;return out;}
        }
        sequence_begin(s,a,rom,0x15780,0x15944,PASS_FOLLOW);sequence_draw(ram,actor,s,q14,&out);return out;
    }
    out.player.external_entry=s->entry;return out;
}
