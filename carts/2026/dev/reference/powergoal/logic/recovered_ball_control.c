/* Reconstructed from the supplied Power Goal 2.5O original instructions.
 * Explicit wrapping, original lookup tables and capture-compatible RAM layout. */
#include "recovered_ball_control.h"
#include "recovered_movement.h"
#include <string.h>

static uint16_t r16(const uint8_t *p) { return (uint16_t)((uint16_t)p[0] * 256u + p[1]); }
static uint32_t r32(const uint8_t *p) { return (uint32_t)r16(p) * 65536u + r16(p+2); }
static void w16(uint8_t *p, uint16_t v) { p[0]=(uint8_t)(v>>8); p[1]=(uint8_t)v; }
static void w32(uint8_t *p, uint32_t v) { w16(p,(uint16_t)(v>>16)); w16(p+2,(uint16_t)v); }
static int32_t s16(uint16_t v) { return v<0x8000u ? (int32_t)v : (int32_t)v-65536; }
static uint8_t *record(uint8_t *ram, uint32_t address) { return ram+(address-0x400000u); }
static uint16_t delta(int16_t factor, uint16_t length)
{
    uint32_t product=(uint32_t)((int64_t)factor*s16(length));
    return (uint16_t)((product*4u)>>16);
}
static void vector(uint16_t angle, uint16_t length, const int16_t *table, uint16_t *x, uint16_t *y)
{
    *x=delta(table[(uint8_t)angle],length);
    *y=delta(table[(uint8_t)(angle+192u)],length);
}

uint16_t powergoal_claim_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address)
{
    uint8_t *ball=ram+0x13b48, *actor=record(ram,actor_address);
    uint16_t transferred=0;
    if (ball[0]&0x80u) {
        uint32_t old=r32(ram+0x11b8a);
        if (old==actor_address) return 0;
        transferred=0xffffu;
        record(ram,old)[1]&=(uint8_t)~0x40u;
    }
    ball[0]=(uint8_t)((ball[0]&0x87u)|0x80u);
    if (actor[0]&1u) ball[0]|=0x40u;
    actor[1]|=0x40u;
    w32(ram+0x11b8a,actor_address);
    /* Original helper 0x68c8: shift 31 pointers and insert this actor. */
    memmove(ram+0x100a0,ram+0x1009c,31u*4u);
    w32(ram+0x1009c,actor_address);
    w32(ram+0x11b8e,actor_address);
    w16(ball+0x3e,0xffffu); w16(ram+0x11b88,0xffffu);
    w16(ball+0x3c,0); ball[0x82]=0;
    return transferred;
}

void powergoal_release_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address)
{
    uint8_t *ball=ram+0x13b48;
    if (!(ball[0]&0x80u) || r32(ram+0x11b8a)!=actor_address) return;
    record(ram,actor_address)[1]&=(uint8_t)~0x40u;
    ball[0]&=0x47u;
    w16(ball+0x3c,0); ball[0x82]=0;
}

uint16_t powergoal_ground_kick(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                              uint16_t angle, uint16_t speed, uint32_t vertical_velocity,
                              uint8_t curve, const int16_t cosine_q14[256])
{
    ram[0x13bca]=curve;
    powergoal_apply_ground_kick(ram,actor_address,angle,speed,vertical_velocity,cosine_q14);
    return 0x69u;
}

void powergoal_apply_ground_kick(uint8_t ram[POWERGOAL_WORKRAM_BYTES], uint32_t actor_address,
                                 uint16_t angle, uint16_t speed, uint32_t vertical_velocity,
                                 const int16_t cosine_q14[256])
{
    uint8_t *ball=ram+0x13b48, *actor=record(ram,actor_address);
    uint16_t dx,dy;
    actor[1]&=(uint8_t)~0x40u;
    ball[0]=(uint8_t)((ball[0]&0x47u)|0x10u);
    w16(ram+0x12eb8,angle); w16(ram+0x139b8,angle);
    w16(ball+0x20,angle); w16(ball+0x22,speed); w32(ball+0x2c,vertical_velocity);
    vector(angle,speed,cosine_q14,&dx,&dy);
    w16(ball+0x24,dx); w16(ball+0x28,dy);
    w16(ball+0x3e,(uint16_t)((r16(ram+0xe860)&15u)+24u+actor[0x4a]));
    w16(ball+0x3c,0);
}

powergoal_ball_effect powergoal_dribble_follow(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                               const int16_t cosine_q14[256])
{
    uint8_t *ball=ram+0x13b48, *actor=record(ram,r32(ram+0x11b8a));
    powergoal_ball_effect effect={0};
    uint8_t difference=(uint8_t)(r16(ball+0x20)-actor[0x5f]);
    if (!difference) {
        uint8_t to_ball=(uint8_t)(r16(actor+0x70)-actor[0x5f]);
        if (to_ball>0x18u && to_ball<0xe8u) {
            w16(ball+0x20,r16(actor+0x70)); difference=to_ball;
        } else if (r16(ball+10)<=0x40u) goto straight;
    }
    {
        uint8_t turn=0xf8u;
        if (difference>=0x80u) { turn=8; difference=(uint8_t)(0u-difference); }
        w16(ball+0x22,0);
        if (difference>8u) ball[0x21]=(uint8_t)(ball[0x21]+turn);
        else w16(ball+0x20,r16(actor+0x5e));
        uint16_t radius=(uint16_t)(r16(actor+0x72)-0x18u),dx,dy;
        if (s16(radius)<=0x44) radius=0x44;
        vector(r16(ball+0x20),radius,cosine_q14,&dx,&dy);
        w16(ball+6,(uint16_t)(r16(actor+6)+dx));
        w16(ball+8,(uint16_t)(r16(actor+8)+dy));
        goto bounds;
    }
straight:
    if (r16(actor+0x72)<=0x34u) {
        if (r16(ball+10)<=0x18u) {
            w16(ball+10,0); w32(ball+0x2c,0x60000u);
            uint16_t speed=r16(actor+0x88);
            if (!speed) { w16(ball+0x22,0); goto bounds; }
            speed=(uint16_t)(speed+(speed>>2)+4u);
            if (speed>=0x14u) {
                w16(ball+0x22,speed);
                effect.requested=1; effect.kind=0;
                effect.x=r16(ball+6); effect.y=r16(ball+8); effect.height=r16(ball+10);
                effect.angle=r16(ball+0x20);
                goto bounds;
            }
        }
        w16(ball+0x22,0x14u);
    } else {
        uint16_t speed=r16(actor+0x88);
        if (speed<r16(actor+0x42)) w16(ball+0x22,(uint16_t)(r16(ball+0x22)>>1));
        else if (r16(ball+0x22)!=0 && speed>r16(ball+0x22)) w16(ball+0x22,(uint16_t)(speed-1u));
    }
bounds:
    if (s16(r16(ball+6))>=0x1c00) {
        if (s16(r16(actor+6))>0x1c00) return effect;
        w16(ball+6,0x1c00); w16(ball+0x22,0); w32(ball+0x2c,0);
    } else if (s16(r16(ball+6))<=-0x1c00) {
        if (s16(r16(actor+6))<-0x1c00) return effect;
        w16(ball+6,0xe400); w16(ball+0x22,0); w32(ball+0x2c,0);
    }
    if (s16(r16(ball+8))>=0x1d80) {
        if (s16(r16(actor+8))>0x1d80) return effect;
        w16(ball+8,0x1d80); w16(ball+0x22,0); w32(ball+0x2c,0);
    } else if (s16(r16(ball+8))<=0x280) {
        if (s16(r16(actor+8))<0x280) return effect;
        w16(ball+8,0x280); w16(ball+0x22,0); w32(ball+0x2c,0);
    }
    return effect;
}

uint16_t powergoal_collect_slow_ball(uint8_t ram[POWERGOAL_WORKRAM_BYTES])
{
    uint8_t *ball=ram+0x13b48;
    if (r16(ram+0x10090)!=0 || (ball[0]&0x80u) || r16(ball+0x3c)<8u) return 0;
    for (unsigned team=0;team<2;team++) for (unsigned player=0;player<10;player++) {
        uint32_t address=0x4123c8u+team*0xb00u+player*0x100u;
        uint8_t *actor=record(ram,address);
        if ((r16(actor)&0xa041u)!=1u) continue;
        if ((uint16_t)(r16(ball+10)-r16(actor+10))>0x1c0u) continue;
        uint16_t radius;
        if (ball[0]&1u) radius=0x180;
        else radius=(((ball[0]&0x40u)!=0)!=((actor[0]&1u)!=0)) ? 0x80 : 0xa0;
        if (r16(actor+0x72)>radius) continue;
        w16(ball+0x20,r16(actor+0x5e));
        powergoal_claim_ball(ram,address);
        w16(ball+0x22,0);w32(ball+0x2c,0);
        return 0xffffu;
    }
    return 0;
}

powergoal_ball_effect powergoal_tick_ball_core(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                               const int16_t cosine_q14[256])
{
    uint8_t *ball=ram+0x13b48;powergoal_ball_effect effect={0};
    uint16_t age=(uint16_t)(r16(ball+0x3c)+1u);
    w16(ball+0x3c,age>=0x4000u ? 0x4000u : age);
    if (!(r16(ball+0x3e)&0x8000u)) w16(ball+0x3e,(uint16_t)(r16(ball+0x3e)-1u));
    if (ball[0]&0x80u) {
        if (ball[0]&8u) return effect;
        effect=powergoal_dribble_follow(ram,cosine_q14);
    } else if (ball[0]&0x20u) {
        uint16_t timer=r16(ram+0x11b88);
        if (timer&0x8000u) ball[0]&=(uint8_t)~0x20u;
        else { timer=(uint16_t)(timer-1u);w16(ram+0x11b88,(timer&0x8000u) ? 0 : timer); }
    } else if ((ball[0]&0x10u) && r16(ball+0x22)<0x20u) ball[0]&=(uint8_t)~0x10u;
    uint16_t global_word=r16(ram+0x11b88);
    powergoal_update_ball(ball,&global_word,cosine_q14);
    w16(ram+0x11b88,global_word);
    return effect;
}
