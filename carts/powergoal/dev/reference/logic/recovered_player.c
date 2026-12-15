/* Power Goal 2.5O controlled field-player path. Source entries and bounded
 * contracts are documented in recovered_player.h and docs/player-control.md. */
#include "recovered_player.h"
#include "recovered_geometry.h"
#include <stddef.h>

#define RAM_BASE UINT32_C(0x400000)
static uint16_t r16(const uint8_t *p) { return (uint16_t)(((uint16_t)p[0] << 8) | p[1]); }
static uint32_t r32(const uint8_t *p) { return ((uint32_t)r16(p) << 16) | r16(p+2); }
static void w16(uint8_t *p,uint16_t v) { p[0]=(uint8_t)(v>>8); p[1]=(uint8_t)v; }
static void w32(uint8_t *p,uint32_t v) { w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v); }
static int32_t s8(uint8_t v) { return v<0x80u ? (int32_t)v : (int32_t)v-0x100; }
static int32_t s16(uint16_t v) { return v<0x8000u ? (int32_t)v : (int32_t)v-0x10000; }
static int64_t s32(uint32_t v) { return v<0x80000000u ? (int64_t)v : (int64_t)v-INT64_C(0x100000000); }
static uint32_t asr32(uint32_t v,unsigned n) { return (v>>n) | ((v&0x80000000u) ? (~UINT32_C(0)<<(32-n)) : 0); }
static uint16_t asr16(uint16_t v,unsigned n) { return (uint16_t)((v>>n) | ((v&0x8000u) ? (UINT32_C(0xffff)<<(16-n)) : 0)); }
static uint8_t *actor_at(uint8_t *ram,uint32_t address) { return ram+(address-RAM_BASE); }
static const uint8_t *const_actor_at(const uint8_t *ram,uint32_t address) { return ram+(address-RAM_BASE); }
static uint16_t delta(uint16_t angle,uint16_t speed,const int16_t *q14) {
    const int64_t p=(int64_t)q14[(uint8_t)angle]*s16(speed);
    return (uint16_t)(((uint32_t)p*UINT32_C(4))>>16);
}
/* Original words at 0x14cf4; opposing/invalid combinations retain the table's
 * zero entries rather than inventing a normalization of simultaneous keys. */
static const uint16_t input_angles[16]={0,0,0,0,0,0xa0,0x60,0x80,0,0xe0,0x20,0,0,0xc0,0x40,0};
static const uint16_t ground_charge_counts[4]={1,1,1,2}; /* ROM 0x15af8 */
static const uint16_t ground_follow_counts[6]={2,6,4,4,4,4}; /* ROM 0x15b02 */

uint32_t powergoal_latch_player_inputs(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t controller_address) {
    uint8_t *controller=actor_at(ram,controller_address);
    const uint32_t address=r32(controller+8);
    uint8_t *a=actor_at(ram,address);
    for(unsigned i=0;i<4;i++) a[0x28+i]=controller[i];
    return address;
}
void powergoal_decode_player_direction(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address) {
    uint8_t *a=actor_at(ram,address); const unsigned index=r16(a+0x28)&15u;
    if(index!=15u) w16(a+0x5c,input_angles[index]);
}
void powergoal_player_facing(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,uint16_t desired) {
    uint8_t *a=actor_at(ram,address);
    const uint16_t target=(uint16_t)(desired&0xf8u), old=r16(a+0x5e);
    const uint16_t difference=(uint16_t)(target-old);
    if(difference==0) return;
    const int increase=target<old ? s16(difference)<-128 : difference<128u;
    w16(a+0x5e,(uint16_t)((old+(increase?8u:0xfff8u))&0xf8u));
}

/* Exact visibility decision made by 0x4580 and 0x16f7c..0x16f92. The output
 * pixel coordinates are not part of this API; only the bounds gate is used. */
static int visible_for_bounds(const uint8_t *ram,uint16_t x,uint16_t y) {
    uint16_t v=(uint16_t)(r16(ram+0x8144)-r16(ram+0xfc4c));
    const uint16_t relative_x=(uint16_t)(x-(uint16_t)(v<<4));
    v=(uint16_t)(r16(ram+0x813c)-r16(ram+0xfc4e)+16u);
    const uint16_t relative_y=(uint16_t)(y-(uint16_t)(v<<4));
    const uint32_t numerator=(uint32_t)((int64_t)s16(r16(ram+0xfc20))*s16(relative_y));
    const uint32_t product=(uint32_t)((int64_t)s16(relative_y)*s16(r16(ram+0xfc24)));
    uint16_t denominator=asr16((uint16_t)(product>>16),3);
    denominator=(uint16_t)(denominator+r16(ram+0xfc2c));
    if(s16(denominator)<=0) return 0;
    const uint32_t quotient=(uint32_t)(s32(numerator)/s16(denominator));
    const uint32_t row=asr32(quotient,4);
    const uint16_t row_word=(uint16_t)row;
    uint32_t scale;
    if(s16(row_word)>=0) {
        if(s32(row)<0) return 0;
        if(row_word<224u) scale=r32(ram+0xf820+row_word*4u);
        else scale=(uint32_t)((int64_t)s16(row_word)*s16(r16(ram+0xfc28)))+r32(ram+0xf820);
    } else scale=(uint32_t)((int64_t)s16(row_word)*s16(r16(ram+0xfc28)))+r32(ram+0xf820);
    const int64_t projected=(int64_t)s16(relative_x)*s32(scale);
    if(projected<INT64_C(-2147483648) || projected>INT64_C(2147483647)) return 0;
    const uint16_t px=(uint16_t)(asr32((uint32_t)projected,4)>>16);
    const uint16_t py=(uint16_t)(row_word+16u);
    return (uint16_t)(px+224u)<448u && (uint16_t)(py+128u)<384u;
}
void powergoal_bound_field_player(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address) {
    uint8_t *a=actor_at(ram,address);
    if(!visible_for_bounds(ram,r16(a+6),r16(a+8))) return;
    const uint16_t raw_x=r16(a+6); uint16_t absolute_x=raw_x;
    if(s16(raw_x)<0) absolute_x=(uint16_t)(0u-raw_x);
    const int32_t x=s16(absolute_x), y=s16(r16(a+8));
    if(y<0x100) { w16(a+8,0x100); w16(a+4,0); return; }
    if(y>0x1fc0) { w16(a+8,0x1fc0); w16(a+4,0); return; }
    if(y<=0xd00) {
        if(x>=0x1c04 && x<=0x1d20 && y>0xcc0) { w16(a+8,0xcc0); w16(a+4,0); }
        return;
    }
    if(y>=0x1300) {
        if(x>=0x1c04 && x<=0x1d20 && y<0x1340) { w16(a+8,0x1340); w16(a+4,0); }
        return;
    }
    if(x<0x1c04) return;
    if(x>0x1ca0) {
        uint16_t new_x;
        if(x<=0x1d00) new_x=0x1ca0;
        else if(x>=0x1d40) return;
        else {
            new_x=0x1d40;
            w16(a+6,s16(raw_x)<0?(uint16_t)(0u-new_x):new_x);w16(a+4,0);return;
        }
        w16(a+6,s16(raw_x)<0?(uint16_t)(0u-new_x):new_x);w16(a+4,0);
    }
    if(y<0xd40) { w16(a+8,0xd40);w16(a+4,0); }
    else if(y>0x12c0) { w16(a+8,0x12c0);w16(a+4,0); }
}
void powergoal_move_field_player(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,const int16_t q14[256]) {
    uint8_t *a=actor_at(ram,address);const uint16_t speed=r16(a+0x88), angle=r16(a+0x5c);
    w16(a+4,speed);
    w16(a+6,(uint16_t)(r16(a+6)+delta(angle,speed,q14)));
    w16(a+8,(uint16_t)(r16(a+8)+delta((uint16_t)(angle+192u),speed,q14)));
    if(ram[0x10126]==0 && r16(ram+0xfc4a)==0) powergoal_bound_field_player(ram,address);
}
void powergoal_move_and_turn_player(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,const int16_t q14[256]) {
    powergoal_move_field_player(ram,address,q14);
    powergoal_player_facing(ram,address,r16(actor_at(ram,address)+0x5c));
}
static void speed_limit(uint8_t *ram,uint8_t *a,powergoal_ball_effect *effect) {
    const uint16_t index=r16(a+0x6e);
    if(s16(index)<0) return;
    if(r16(ram+0x11ff6+index*2u)!=5 && (ram[0xf7b5]&8u)!=0) return;
    if((a[0x29]&15u)==15u) return;
    uint16_t limit=r16(a+((a[1]&0x40u)?0x42:0x40));
    if((a[0x2a]&0x40u)==0 && r16(a+0x62)!=0) {
        w16(a+0x62,(uint16_t)(r16(a+0x62)-1u));
        w16(a+0x88,(uint16_t)(r16(a+0x88)+8u));
        effect->requested=1;effect->kind=0;
        effect->x=r16(a+6);effect->y=r16(a+8);effect->height=r16(a+10);effect->angle=r16(a+0x5c);
        limit=(uint16_t)(limit+12u);
        if(s16(limit)<s16(r16(a+0x88))) w16(a+0x88,limit);
    } else if(s16(limit)<s16(r16(a+0x88))) w16(a+0x88,(uint16_t)(r16(a+0x88)-1u));
}
uint16_t powergoal_update_player_speed(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,powergoal_ball_effect *effect) {
    uint8_t *a=actor_at(ram,address); effect->requested=0;
    if((a[0x29]&15u)==15u) {
        if(r16(a+0x88)==0) return 0;
        const uint16_t speed=(uint16_t)(r16(a+0x88)-2u);
        w16(a+0x88,s16(speed)>s16(r16(a+0x44))?speed:0);
    } else {
        const uint16_t limit=r16(a+((a[1]&0x40u)?0x42:0x40));
        if(s16(limit)>s16(r16(a+0x88))) {
            uint16_t speed=(uint16_t)(r16(a+0x88)+2u);w16(a+0x88,speed);
            if(r16(a+0x44)<=speed) return 1;
            w16(a+0x88,r16(a+0x44));
        }
        speed_limit(ram,a,effect);
    }
    return 1;
}

uint16_t powergoal_player_shot_angle(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,uint16_t original,
                                    const uint8_t atan_table[513]) {
    const uint8_t *a=const_actor_at(ram,address);
    const uint8_t *team=const_actor_at(ram,r32(a+0x66));
    const int reflected=team[0x17]!=0;
    uint16_t x=r16(a+6);uint16_t angle=original;
    if(reflected) angle=(uint16_t)((angle&0xff00u)|(uint8_t)(128u-(uint8_t)angle));
    else x=(uint16_t)(0u-x);
    if((uint8_t)angle<0x50u || (uint8_t)angle>0xb0u) return original;
    x=(uint16_t)(x+0xe400u);
    if(s16(x)>=0 || s16(x)<-0xa00) return original;
    const uint16_t octant=s16(x)<0?asr16(x,8):x>>8;
    uint16_t target=powergoal_direction(x,(uint16_t)(0xd0au-r16(a+8)),atan_table);
    const uint8_t difference=(uint8_t)(angle-target);
    uint8_t adjustment;
    if(difference<=(uint8_t)(octant+0x1bu)) adjustment=(uint8_t)(0u-(ram[0xe860]&3u));
    else {
        target=powergoal_direction(x,(uint16_t)(0x12f6u-r16(a+8)),atan_table);
        if((uint8_t)(angle-target)<(uint8_t)(0u-(uint8_t)octant-0x1bu)) return original;
        adjustment=ram[0xe860]&3u;
    }
    target=(uint16_t)((target&0xff00u)|(uint8_t)(target+adjustment));
    if(reflected) target=(uint16_t)((target&0xff00u)|(uint8_t)(128u-(uint8_t)target));
    return target;
}

static void external_state(powergoal_player_state *state,powergoal_player_events *out,uint32_t entry) {
    state->phase=POWERGOAL_PLAYER_EXTERNAL;state->external_entry=entry;out->external_entry=entry;
}
static void render_event(powergoal_player_events *out,const uint8_t *a,uint32_t table,
                         uint16_t pose,uint16_t x,uint16_t y,uint16_t facing) {
    (void)a;out->rendering=1;out->render_table=table;out->pose_offset=pose;
    out->render_x=x;out->render_y=y;out->render_facing=facing;
}
static void move_render(uint8_t *ram,uint32_t address,const int16_t *q14,powergoal_player_events *out,uint32_t table) {
    uint8_t *a=actor_at(ram,address);const uint16_t x=r16(a+6),y=r16(a+8),pose=r16(a+0xa4);
    powergoal_move_and_turn_player(ram,address,q14);
    render_event(out,a,table,pose,x,y,r16(a+0x5e));
}
static void apply_ground_shot(uint8_t *ram,uint32_t address,powergoal_player_events *out,
                               const int16_t *q14,const uint8_t *atan_table) {
    uint8_t *a=actor_at(ram,address);
        powergoal_decode_player_direction(ram,address);
        const uint16_t facing=r16(a+0x5e);
        w16(ram+0x13b4e,(uint16_t)(r16(a+6)+delta(facing,64,q14)));
        w16(ram+0x13b50,(uint16_t)(r16(a+8)+delta((uint16_t)(facing+192u),64,q14)));
        w16(ram+0x13b52,0);
        const uint16_t shot=powergoal_player_shot_angle(ram,address,facing,atan_table);
        const uint32_t vz=(uint32_t)r16(a+0x8a)<<16;
        out->sound_commands[out->sound_count++]=0x69;
        const uint8_t difference=(uint8_t)(a[0x5f]-a[0x5d]);
        if((uint8_t)(difference+0x60u)<=0x40u)
            out->sound_commands[out->sound_count++]=powergoal_ground_kick(ram,address,shot,r16(a+0x8c),vz,1,q14);
        else if((uint8_t)(difference+0xe0u)<=0x40u)
            out->sound_commands[out->sound_count++]=powergoal_ground_kick(ram,address,shot,r16(a+0x8c),vz,0xff,q14);
        else powergoal_apply_ground_kick(ram,address,shot,r16(a+0x8c),vz,q14);
        w16(a+0x5c,r16(a+0x5e));out->kicked=1;
}
powergoal_player_events powergoal_player_launch_ground_shot(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t address,const int16_t q14[256],const uint8_t atan_table[513]) {
    powergoal_player_events out={0};apply_ground_shot(ram,address,&out,q14,atan_table);return out;
}
static void ground_release(uint8_t *ram,uint32_t address,powergoal_player_state *state,
                            powergoal_player_events *out,const int16_t *q14,const uint8_t *atan_table,unsigned strength) {
    uint8_t *a=actor_at(ram,address);
    const uint16_t vertical[3]={0x10,0x20,0x2e}, speed[3]={0x3c,0x3e,0x40};
    w16(a+0x8a,vertical[strength]);w16(a+0x8c,speed[strength]);w16(a+0x88,8);
    w16(a+0x5e,r16(a+0x5c));if(strength!=0) w16(a+0x94,0);
    w16(ram+0x10836,0x11);a[0]|=0x20u;
    if(ram[0x10126]!=0 || (a[1]&0x40u)!=0) {
        apply_ground_shot(ram,address,out,q14,atan_table);
    }
    state->phase=POWERGOAL_PLAYER_GROUND_FOLLOW;state->sequence_index=0;state->remaining=ground_follow_counts[0];
    w16(a+0xa4,0);
    move_render(ram,address,q14,out,0x159c4);
}
static void charge_tick(uint8_t *ram,uint32_t address,powergoal_player_state *state,
                         powergoal_player_events *out,const int16_t *q14) {
    uint8_t *a=actor_at(ram,address);w16(a+0x88,8);w16(a+4,8);
    move_render(ram,address,q14,out,0x159cc);
    state->remaining=(uint16_t)(state->remaining-1u);
    if(state->remaining==0xffffu) {
        w16(a+0xa4,(uint16_t)(r16(a+0xa4)+8u));state->sequence_index++;
        if(state->sequence_index==4) {
            w16(a+0x88,0);state->phase=POWERGOAL_PLAYER_GROUND_RELEASE;return;
        }
        state->remaining=ground_charge_counts[state->sequence_index];
    }
    if(a[0x92]==0) {
        if((a[0x2b]&0x10u)!=0) a[0x92]|=1;
        else if(s8(a[0x94])>=10) a[0x92]|=2;
        else a[0x94]++;
    }
}

/* Return 1 when an action consumed this tick or left this recovered path. */
static int ground_action(uint8_t *ram,uint32_t address,powergoal_player_state *state,
                          powergoal_player_events *out,const int16_t *q14,const uint8_t *atan_table) {
    uint8_t *a=actor_at(ram,address);
    if((a[1]&0x40u)==0) {
        w16(a+0x90,0);w16(a+0x94,0);
        if((a[0x2a]&0x10u)==0) { external_state(state,out,0x15b18);return 1; }
        if((a[0x2a]&0x20u)==0) { external_state(state,out,0x14d52);return 1; }
        return 0;
    }
    if(a[0x94]==0) {
        if(a[0x90]!=0) { external_state(state,out,0x14f10);return 1; }
        w16(a+0x92,0);
        if((a[0x29]&0x10u)==0) w16(a+0x8a,r16(a+0x5c));
        else {
            w16(a+0x94,0);w16(a+0x8e,0);
            if((a[0x29]&0x20u)==0) { external_state(state,out,0x14f0a);return 1; }
            w16(a+0x90,0);return 0;
        }
    }
    w16(a+0x5c,r16(a+0x8a));a[0x94]++;
    if(s8(a[0x94])<=5) {
        if((a[0x2b]&0x10u)==0) return 0;
        w16(a+0x94,0);ground_release(ram,address,state,out,q14,atan_table,0);return 1;
    }
    w16(a+0xa4,0);state->phase=POWERGOAL_PLAYER_GROUND_CHARGE;
    state->sequence_index=0;state->remaining=ground_charge_counts[0];
    charge_tick(ram,address,state,out,q14);return 1;
}

static int reset_after_ground(uint8_t *ram,uint32_t address,powergoal_player_state *state,powergoal_player_events *out) {
    uint8_t *a=actor_at(ram,address);
    a[0]&=0xdfu;w16(a+0x92,0);w32(a+0x28,0xffffffffu);w16(a+0xb0,0x200);
    w16(a+0x88,0);w16(a+0x90,0);w16(a+0x94,0);w16(a+4,0);
    if((r16(a+0x3c)&1u)==0) w16(a+0x3e,0);
    if(r16(a+0x3c)!=0) { external_state(state,out,0x168d6);return 0; }
    a[0]&=0x1fu;w16(a+0x60,0);w16(a+10,0);state->phase=POWERGOAL_PLAYER_NORMAL;
    return 1;
}

static void turn_tick(uint8_t *ram,uint32_t address,powergoal_player_state *state,
                       powergoal_player_events *out,const int16_t *q14,const uint8_t *atan_table) {
    uint8_t *a=actor_at(ram,address);
    const unsigned nibble=a[0x29]&15u;
    if(nibble==15u || input_angles[nibble]!=r16(a+0x5c)) {
        if(r16(a+0x88)!=0) {
            const uint16_t speed=(uint16_t)(r16(a+0x88)-2u);
            w16(a+0x88,s16(speed)>s16(r16(a+0x44))?speed:0);
        }
    } else (void)powergoal_update_player_speed(ram,address,&out->effect);
    const uint16_t x=r16(a+6),y=r16(a+8);
    if(a[0x9e]!=0) {
        if(ground_action(ram,address,state,out,q14,atan_table)) return;
        powergoal_move_and_turn_player(ram,address,q14);
    }
    a[0x9e]=0xff;w16(a+4,r16(a+0x88));
    render_event(out,a,0x15332,(uint16_t)(state->sequence_index*8u),x,y,r16(a+0x98));
}

/* Stationary state selection at 0x14cdc, followed by 0x15510/0x1556c/0x155cc.
 * These counters belong to the controller continuation, not the sprite driver. */
static void idle_render(uint8_t *a,powergoal_player_events *out) {
    uint32_t table;uint16_t pose=0;
    w16(a+0x88,0);w16(a+4,0);
    if((a[1]&0x80u)!=0 || s16(r16(a+0x72))>0x580) {
        uint16_t timer=r16(a+0xb0);
        if((a[0xb0]&0x80u)!=0 || s16(timer)<0xe0) {
            a[0xb0]&=0x7fu;timer=(uint16_t)(r16(a+0xb0)+1u);
            w16(a+0xb0,timer);if(s16(timer)<0x160) a[0xb0]|=0x80u;
            if(a[0xab]!=0) a[0xab]--;
            else { a[0xab]=0x12;a[0xaa]=(uint8_t)((a[0xaa]+8u)&8u); }
            table=0x15564;pose=a[0xaa];
        } else {
            if(s16(timer)<=0x180) w16(a+0xb0,(uint16_t)(timer+1u));
            const uint16_t identity=r16(a+0x22);
            table=(identity==0x13 || identity==0x1e)?0x15508:0x15500;
        }
    } else {
        if(a[0xad]==0) {
            a[0xad]=0x11;a[0xac]++;
            if(s8(a[0xac])>=3) a[0xac]=0;
        }
        a[0xad]--;table=0x155c4;pose=(uint16_t)(a[0xac]*8u);
    }
    render_event(out,a,table,pose,r16(a+6),r16(a+8),r16(a+0x5e));
}

uint32_t powergoal_player_select_special(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t address,const uint8_t *rom)
{
    uint8_t *a=actor_at(ram,address);
    const uint16_t index=(uint16_t)(a[0x61]-1u);
    w16(a+0x60,0);
    return (uint32_t)(0x14c3e + s16(r16(rom + 0x14c3e + 2*s16(index))));
}

powergoal_player_events powergoal_player_special_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t address,powergoal_special_state *s,const uint8_t *rom,const int16_t q14[256])
{
    uint8_t *a=actor_at(ram,address),*ball=ram+0x13b48;
    powergoal_player_events out={0};
    if(s->pc==0x15dc4u){
        out.sound_commands[0]=0x7f;out.sound_commands[1]=0x89;out.sound_count=2;
        a[0]|=0x80u;ball[0]|=8u;
        w16(a+0x9a,40);w16(a+0x9c,58);w16(ball+10,1);
        s->height=1;w16(a+0x58,0);w16(a+0x5e,r16(a+0x5c));
        s->remaining=r16(rom+0x15ec8);s->next_count=0x15eca;
    }else{
        /*15eb4..15ec4: DBRA consumes the inclusive count before the next
         * table entry is fetched. The sentinel branches directly to16042. */
        s->remaining=(uint16_t)(s->remaining-1u);
        if(s->remaining==0xffffu){
            w16(a+0x58,(uint16_t)(r16(a+0x58)+1u));
            s->remaining=r16(rom+s->next_count);s->next_count+=2;
            if(s->remaining&0x8000u){
                w16(ball+10,0);ball[0]&=0xf7u;a[0]&=0x7fu;
                w16(a+10,0);w16(a+0x60,0);w16(a+0x90,0);w16(a+0x94,0);
                s->pc=0x14c10;return out;
            }
        }
    }
    const uint16_t ball_dz=(uint16_t)(r16(a+0x9c)-3u);
    w16(a+0x9c,ball_dz);
    if(ball[0]&0x80u){
        const uint16_t z=(uint16_t)(r16(ball+10)+ball_dz);
        w16(ball+10,(z&0x8000u)?0:z);
    }
    const uint16_t phase=r16(a+0x58);
    if(s16(phase)>=2 && s->height){
        s->height=(uint16_t)(s->height+r16(a+0x9a));
        if(s->height&0x8000u){s->height=0;out.sound_commands[out.sound_count++]=0x74;}
        else w16(a+0x9a,(uint16_t)(r16(a+0x9a)-3u));
    }
    w16(a+0x88,24);powergoal_move_and_turn_player(ram,address,q14);
    const uint16_t x=r16(a+6),y=r16(a+8),facing=r16(a+0x5e);
    if(ball[0]&0x80u){
        const unsigned dir=(((facing&0xff00u)|(uint8_t)(facing+16u))>>5)&15u;
        const uint8_t *delta=rom+0x15da4+dir*4;
        w16(ball+6,(uint16_t)(x+r16(delta)));w16(ball+8,(uint16_t)(y+r16(delta+2)));
    }
    w16(a+10,s->height);
    render_event(&out,a,0x15d9c,(uint16_t)(phase*8u),x,y,facing);
    s->pc=0x15eb4;return out;
}

static powergoal_player_events player_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,
    const powergoal_input_state *input,powergoal_player_state *state,
    const int16_t q14[256],const uint8_t atan_table[513],int stop_at_dispatch) {
    powergoal_player_events out={0};uint8_t *a=actor_at(ram,address);
    a[0x28]=input->previous;a[0x29]=input->current;
    a[0x2a]=input->pressed_edges_active_low;a[0x2b]=input->released_edges;
    if(state->phase==POWERGOAL_PLAYER_EXTERNAL) { out.external_entry=state->external_entry;return out; }
    if(state->phase==POWERGOAL_PLAYER_GROUND_CHARGE) { charge_tick(ram,address,state,&out,q14);return out; }
    if(state->phase==POWERGOAL_PLAYER_GROUND_RELEASE) {
        ground_release(ram,address,state,&out,q14,atan_table,(a[0x92]&2u)?2:1);return out;
    }
    if(state->phase==POWERGOAL_PLAYER_GROUND_FOLLOW) {
        state->remaining=(uint16_t)(state->remaining-1u);
        if(state->remaining==0xffffu) {
            state->sequence_index++;w16(a+0xa4,(uint16_t)(r16(a+0xa4)+8u));
            if(state->sequence_index==6) {
                w16(a+0x88,0);
                if(stop_at_dispatch){a[0]&=0xdfu;w16(a+0x92,0);external_state(state,&out,0x14ba8);return out;}
                if(!reset_after_ground(ram,address,state,&out)) return out;
            }
            else state->remaining=ground_follow_counts[state->sequence_index];
        }
        if(state->phase==POWERGOAL_PLAYER_GROUND_FOLLOW) { move_render(ram,address,q14,&out,0x159c4);return out; }
    }
    if(state->phase==POWERGOAL_PLAYER_TURN) {
        state->remaining=(uint16_t)(state->remaining-1u);
        if(state->remaining==0xffffu) {
            state->sequence_index++;w16(a+0x58,(uint16_t)(r16(a+0x58)+1u));
            if((a[0x59]&4u)!=0) {
                a[0x99]=(uint8_t)(a[0x99]-0x78u);a[0x5f]=a[0x99];w16(a+0x98,0);w16(a+0x9e,0);
                state->phase=POWERGOAL_PLAYER_NORMAL;
                if(stop_at_dispatch){external_state(state,&out,0x14bf0);return out;}
            } else state->remaining=2;
        }
        if(state->phase==POWERGOAL_PLAYER_TURN) { turn_tick(ram,address,state,&out,q14,atan_table);return out; }
    }
    if((a[1]&0x40u)!=0 && a[0x61]!=0) { external_state(state,&out,0x14c26);return out; }
    powergoal_decode_player_direction(ram,address);
    if(ground_action(ram,address,state,&out,q14,atan_table)) return out;
    const uint16_t moving=powergoal_update_player_speed(ram,address,&out.effect);
    if(moving) {
        powergoal_move_and_turn_player(ram,address,q14);
        if(r16(a+0x90)==0 && (uint8_t)(a[0x5f]-a[0x5d]+0x88u)<=0x10u) {
            w16(a+0x9e,0);w16(a+0x58,0);w16(a+0x98,r16(a+0x5e));w16(a+0x88,0);
            state->phase=POWERGOAL_PLAYER_TURN;state->sequence_index=0;state->remaining=2;
            turn_tick(ram,address,state,&out,q14,atan_table);return out;
        }
        /* Nearby-player contacts continue through 0x50f0 and its state
         * dispatch. The isolated native situation supplies no nearby opponent.
         * Do not silently substitute an invented interaction. */
        if(s16(r16(a+0x78))>=0 && r16(a+0x80)<=0xc0u) { external_state(state,&out,0x50f0);return out; }
        if(a[0xfd]!=0) { external_state(state,&out,0x17ac0);return out; }
        if(a[0x60]!=0) { external_state(state,&out,0x17ad4);return out; }
        if((a[1]&0x80u)!=0 && r16(a+0xb0)!=0) w16(a+0xb0,(uint16_t)(r16(a+0xb0)-1u));
    } else {
        powergoal_player_facing(ram,address,r16(a+0x5c));
        idle_render(a,&out);return out;
    }
    render_event(&out,a,0,0,r16(a+6),r16(a+8),r16(a+0x5e));
    return out;
}

powergoal_player_events powergoal_player_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,
    const powergoal_input_state *input,powergoal_player_state *state,
    const int16_t q14[256],const uint8_t atan_table[513]) {
    return player_tick(ram,address,input,state,q14,atan_table,0);
}
powergoal_player_events powergoal_player_tick_to_dispatch(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,
    const powergoal_input_state *input,powergoal_player_state *state,
    const int16_t q14[256],const uint8_t atan_table[513]) {
    return player_tick(ram,address,input,state,q14,atan_table,1);
}
powergoal_player_events powergoal_player_idle(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address) {
    powergoal_player_events out={0};uint8_t *a=actor_at(ram,address);
    powergoal_player_facing(ram,address,r16(a+0x5c));idle_render(a,&out);return out;
}
