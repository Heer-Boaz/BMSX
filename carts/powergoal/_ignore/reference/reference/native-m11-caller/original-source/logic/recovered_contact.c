/* Original Power Goal2.5O contact and deflection instructions, reconstructed
 * as explicit C arithmetic and capture-compatible Work RAM accesses. */
#include "recovered_contact.h"
#include "recovered_movement.h"
#include "recovered_geometry.h"
#include <stdint.h>

static uint16_t r16(const uint8_t *p) { return (uint16_t)(((uint16_t)p[0]<<8)|p[1]); }
static uint32_t r32(const uint8_t *p) { return ((uint32_t)r16(p)<<16)|r16(p+2); }
static void w16(uint8_t *p,uint16_t v) { p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v; }
static void w32(uint8_t *p,uint32_t v) { w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v); }
static int32_t s16(uint16_t v) { return v<0x8000u ? (int32_t)v : (int32_t)v-65536; }
static int64_t s32(uint32_t v) { return v<0x80000000u ? (int64_t)v : (int64_t)v-4294967296LL; }
static uint16_t component(int16_t factor,uint16_t length) {
    uint32_t product=(uint32_t)((int64_t)factor*s16(length));
    return (uint16_t)((product*4u)>>16);
}
static void vector(uint16_t angle,uint16_t distance,const int16_t *q14,uint16_t *x,uint16_t *y) {
    *x=component(q14[(uint8_t)angle],distance);
    *y=component(q14[(uint8_t)(angle+192u)],distance);
}
static uint16_t reverse(uint16_t angle) {
    return (uint16_t)((angle&0xff00u)|(uint8_t)(angle+128u));
}

uint32_t powergoal_deflect_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint16_t angle,uint16_t distance,uint16_t speed,const int16_t q14[256]) {
    uint8_t *b=ram+0x13b48;uint16_t dx,dy;
    b[0]=(uint8_t)((b[0]&0x47u)|0x20u);
    w16(b+0x20,angle);w16(b+0x22,speed);
    vector(angle,distance,q14,&dx,&dy);
    w16(ram+0x11b84,(uint16_t)(r16(b+6)+dx));
    w16(ram+0x11b86,(uint16_t)(r16(b+8)+dy));
    vector(angle,speed,q14,&dx,&dy);
    w16(b+0x24,dx);w16(b+0x28,dy);
    /* DIVU receives distance in D2.l, then EXT.L sign-extends its quotient. */
    uint16_t ticks=(uint16_t)(distance/speed);
    w16(ram+0x11b88,ticks);
    if(ticks==0) return 0x2b20au;
    uint32_t vertical=(uint32_t)(uint16_t)(0u-r16(b+10))<<16;
    vertical=(uint32_t)(s32(vertical)/s16(ticks));
    vertical+=(uint32_t)ticks*0xe000u;
    w32(b+0x2c,vertical);w16(b+0x3e,0xffffu);w16(b+0x3c,0);b[0x82]=0;
    return 0;
}

static void event(powergoal_contact_result *result,uint16_t kind,uint16_t id,uint32_t actor) {
    result->events[result->event_count++]=(powergoal_contact_event){kind,id,actor};
}

powergoal_contact_result powergoal_contact_fielder_ball(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint8_t initial_d1_low,const int16_t q14[256]) {
    powergoal_contact_result out={0};uint8_t *b=ram+0x13b48;
    if(r16(ram+0x10090)!=0 || (b[0]&0x80u)!=0 || r16(b+0x3c)<8u) return out;
    const uint16_t height=r16(b+10),speed=r16(b+0x22);const uint8_t flags=b[0];
    uint8_t side=initial_d1_low;
    for(unsigned team=0;team<2;team++) for(unsigned index=0;index<10;index++) {
        uint32_t address=0x4123c8u+team*0xb00u+index*0x100u;
        uint8_t *a=ram+(address-0x400000u);
        if((r16(a)&0xa041u)!=1u || (uint16_t)(height-r16(a+10))>0x1c0u) continue;
        uint16_t radius;
        if((flags&1u)!=0) radius=0x180;
        else {
            side=(((flags&0x40u)!=0)!=((a[0]&1u)!=0))?0xff:0;
            radius=side?0x80u:(speed>0x28u?0xb0u:0xa0u);
        }
        if(r16(a+0x72)>radius) continue;
        if(speed<=0x10u) {
            w16(b+0x20,r16(a+0x5e));
        } else if((b[0]&1u)!=0) {
            /* This original branch exits the current team scan on zero D1.b;
             * the caller then still scans the second team. */
            if(side==0) break;
            a[0x3d]|=4u;w16(a+0x5e,reverse(r16(b+0x20)));
            event(&out,POWERGOAL_CONTACT_CALLBACK,r16(a+0x22),address);
            event(&out,POWERGOAL_CONTACT_SOUND,0x6f,address);
            out.contact_count++;out.contacted_actor=address;
            continue;
        } else {
            const uint16_t timer=r16(b+0x3e);
            const uint16_t threshold=(uint8_t)((r16(ram+0xe860)&15u)+a[0x47]);
            if(side!=0 && (timer&0x8000u)==0 && threshold<timer && speed>0x22u && (ram[0xe860]&1u)==0) {
                a[0x3d]|=4u;w16(a+0x5e,reverse(r16(b+0x20)));
                event(&out,POWERGOAL_CONTACT_CALLBACK,r16(a+0x22),address);
                event(&out,POWERGOAL_CONTACT_SOUND,0x6f,address);
                w32(ram+0x11b8e,address);
                uint16_t distance=(uint16_t)(ram[0xe861]+0x1a0u),rebound=(uint16_t)(speed>>2);
                if(rebound<=0x0cu) { rebound=0x0c;distance=(uint16_t)(distance-0x60u); }
                out.contact_count++;out.contacted_actor=address;
                out.fault_entry=powergoal_deflect_ball(ram,ram[0xe860],distance,rebound,q14);
                if(out.fault_entry) return out;
                w16(ram+0x10836,8);out.original_result=0xffffu;return out;
            }
            a[0x3d]|=2u;
            if((r16(ram+0x11b88)&0x8000u)==0 || speed>0x24u) {
                const uint16_t facing=reverse(r16(b+0x20));
                w16(a+0x5e,facing);w16(a+0x5c,facing);
            }
            event(&out,POWERGOAL_CONTACT_CALLBACK,r16(a+0x22),address);
        }
        (void)powergoal_claim_ball(ram,address);
        w16(b+0x22,0);w32(b+0x2c,0);
        out.contact_count++;out.contacted_actor=address;out.original_result=0xffffu;return out;
    }
    return out;
}

powergoal_contact_result powergoal_contact_object_413ac8(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint8_t callback_carry,
    const uint8_t atan_table[513],const int16_t q15[256],const int16_t q14[256]) {
    powergoal_contact_result out={0};uint8_t *b=ram+0x13b48,*a=ram+0x13ac8;
    if(r16(ram+0x10090)!=0 || (a[0]&0x60u)!=0 || r16(b+0x22)<=8u ||
       (uint16_t)(r16(b+10)-r16(a+10))>0x180u) return out;
    powergoal_polar p=powergoal_distance_direction(
        (uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),atan_table,q15);
    if(p.distance>0x48u) return out;
    event(&out,POWERGOAL_CONTACT_CALLBACK,0x24,0x413ac8);
    if(callback_carry) return out;
    w16(a+0x24,r16(b+0x20));w16(a+0x26,r16(b+0x22));
    out.contact_count=1;out.contacted_actor=0x413ac8;
    if(b[0]&0x80u) a[0]|=0x40u;
    else if((b[0]&1u) || (ram[0xe860]&3u)) a[0]|=0x20u;
    else {
        event(&out,POWERGOAL_CONTACT_SOUND,0x6f,0x413ac8);a[0]|=0x40u;
        uint16_t distance=(uint16_t)(ram[0xe861]+0x1c0u),speed=(uint16_t)(r16(b+0x22)>>2);
        if(speed<=0x0cu) { speed=0x0c;distance=(uint16_t)(distance-0x60u); }
        out.fault_entry=powergoal_deflect_ball(ram,ram[0xe860],distance,speed,q14);
        if(out.fault_entry) return out;
    }
    out.original_result=0xffffu;return out;
}

void powergoal_receive_ball_step(uint8_t ram[POWERGOAL_WORKRAM_BYTES],const int16_t q14[256]) {
    uint8_t *b=ram+0x13b48;
    powergoal_ball_step_state step={
        .vertical_velocity=r32(b+0x2c),.x=r16(b+6),.y=r16(b+8),.height=r16(b+10),
        .angle=r16(b+0x20),.speed=r16(b+0x22),.age=r16(b+0x3c),.curve=b[0x82],
        .dx=0,.dy=0,.flags0=b[0],.flags1=b[1]
    };
    powergoal_step_ball(&step,q14);
    w16(b+0x24,step.dx);w16(b+0x28,step.dy);w32(b+0x2c,step.vertical_velocity);
    w16(b+6,step.x);w16(b+8,step.y);w16(b+10,step.height);
    w16(b+0x20,step.angle);w16(b+0x22,step.speed);
    for(unsigned i=0;i<11;i++) {
        w16(b+0x40+i*6,step.x);w16(b+0x42+i*6,step.y);w16(b+0x44+i*6,step.height);
    }
}

static uint32_t highest_reaction(const uint8_t *program,uint16_t flags) {
    for(unsigned bit=16;bit>0;bit--) if(flags&(1u<<(bit-1))) return r32(program+0x168feu+(bit-1)*4);
    return 0;
}
static void receive_external(powergoal_receive_state *state,powergoal_receive_events *out,uint32_t entry) {
    state->phase=POWERGOAL_RECEIVE_EXTERNAL;state->external_entry=entry;out->external_entry=entry;
}
static void receive_finish(uint8_t *ram,uint8_t *a,powergoal_receive_state *state,
    powergoal_receive_events *out,const uint8_t *program) {
    w32(a+0x28,0xffffffffu);w16(a+0xb0,0x200);w16(a+0x88,0);w16(a+0x90,0);w16(a+0x94,0);w16(a+4,0);
    const uint16_t flags=r16(a+0x3c);
    if((flags&1u)==0) w16(a+0x3e,0);
    if(flags!=0) { a[0]|=0xc0u;receive_external(state,out,highest_reaction(program,flags));return; }
    out->callback_count++;a[0]&=0x1fu;w16(a+0x60,0);w16(a+10,0);
    state->phase=POWERGOAL_RECEIVE_COMPLETE;out->completed=1;
    (void)ram;
}

powergoal_receive_events powergoal_receive_player_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    powergoal_receive_state *state,const uint8_t *program,const int16_t q14[256]) {
    powergoal_receive_events out={0};uint8_t *a=ram+(actor_address-0x400000u),*b=ram+0x13b48;
    if(state->phase==POWERGOAL_RECEIVE_EXTERNAL) { out.external_entry=state->external_entry;return out; }
    if(state->phase==POWERGOAL_RECEIVE_COMPLETE) { out.completed=1;return out; }
    if(state->phase==POWERGOAL_RECEIVE_BEGIN) {
        a[0]|=0xc0u;
        uint32_t target=highest_reaction(program,r16(a+0x3c));
        if(target!=0x16994u) { receive_external(state,&out,target?target:0x168d6u);return out; }
        out.callback_count++;a[0]&=0x7fu;a[0x3d]&=(uint8_t)~2u;
        w16(a+0x88,0);w16(a+4,0);w16(b+0x20,r16(a+0x5e));w16(b+0x2c,0xfffc);w16(b+0x22,2);
        const uint16_t facing=(uint16_t)((r16(a+0x5e)&0xff00u)|(uint8_t)(a[0x5f]+16u));
        const unsigned direction=(facing>>5)&15u;
        w16(b+6,(uint16_t)(r16(a+6)+r16(program+0x16974+direction*4)));
        w16(b+8,(uint16_t)(r16(a+8)+r16(program+0x16976+direction*4)));
        if((a[0x29]&0x30u)!=0x30u && (a[0x29]&15u)!=15u) {
            receive_finish(ram,a,state,&out,program);return out;
        }
        b[0]|=8u;out.sound_command=0x6b;state->high_ball=s16(r16(b+10))>=0xc0;
        state->sequence_index=0;state->remaining=2;state->phase=POWERGOAL_RECEIVE_ACTIVE;
    } else {
        state->remaining=(uint16_t)(state->remaining-1u);
        if(state->remaining==0xffffu) {
            state->sequence_index++;
            if(state->sequence_index==3) {
                w16(a+0x88,0);b[0]&=(uint8_t)~8u;
                receive_finish(ram,a,state,&out,program);return out;
            }
            state->remaining=state->sequence_index==1?3:2;
        }
    }
    out.rendering=1;out.render_table=0x1696c;
    const uint16_t pose=state->sequence_index==1?1:0;
    out.pose_offset=(uint16_t)((pose+(state->high_ball?0:5))*8u);
    out.render_x=r16(a+6);out.render_y=r16(a+8);out.render_facing=r16(a+0x5e);
    if(r16(b+10)!=0) powergoal_receive_ball_step(ram,q14);
    return out;
}
