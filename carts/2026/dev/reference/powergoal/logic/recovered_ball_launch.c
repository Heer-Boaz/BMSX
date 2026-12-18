/* Original Power Goal2.5O distance-based ball launches and restart target.
 * No host trigonometry or new receiver-selection heuristic is used. */
#include "recovered_ball_launch.h"
#include <limits.h>

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int64_t s32(uint32_t v){return v<UINT32_C(0x80000000)?(int64_t)v:(int64_t)v-INT64_C(0x100000000);}
static int32_t s8(uint8_t v){return v<128u?(int32_t)v:(int32_t)v-256;}
static int32_t floor_shift(int32_t v,unsigned n){return v>=0?v/(1<<n):-((-v+(1<<n)-1)/(1<<n));}
static uint16_t addbyte(uint16_t v,uint8_t n){return (uint16_t)((v&0xff00u)|(uint8_t)(v+n));}
static uint16_t component(int16_t q,uint16_t length)
{return (uint16_t)(((uint32_t)((int64_t)q*s16(length))*4u)>>16);}
static void vector(uint16_t angle,uint16_t length,const int16_t *q14,uint16_t *x,uint16_t *y)
{*x=component(q14[(uint8_t)angle],length);*y=component(q14[(uint8_t)(angle+192u)],length);}

static uint32_t launch(uint8_t *ram,uint32_t actor_address,uint16_t angle,
    uint16_t distance,uint16_t speed,const int16_t *q14,int height_corrected,int clear_curve)
{
    uint8_t *a=ram+(actor_address-0x400000u),*b=ram+0x13b48;
    if(clear_curve)b[0x82]=0;
    a[1]&=(uint8_t)~0x40u;
    if(height_corrected){ram[0x12dc9]|=16;ram[0x138c9]|=16;}
    b[0]=(uint8_t)((b[0]&0x47u)|0x20u);
    if(!height_corrected){w16(ram+0x12eb8,angle);w16(ram+0x139b8,angle);}
    w16(b+0x20,angle);w16(b+0x22,speed);
    if(!speed)return height_corrected?0x2b11c:0x2b04a;
    uint16_t ticks=(uint16_t)(distance/speed);
    w16(ram+0x11b88,ticks);
    uint32_t vertical=(uint32_t)ticks*UINT32_C(0xe000);
    if(height_corrected){
        uint32_t numerator=(uint32_t)(uint16_t)(0u-r16(b+10))<<16;
        if(!ticks)return 0x2b12c;
        int64_t quotient=s32(numerator)/s16(ticks);
        /* On signed long-division overflow, the original dividend register
         * remains unchanged. CPU condition flags are outside the C contract. */
        vertical+=(quotient<INT32_MIN||quotient>INT32_MAX)?numerator:(uint32_t)quotient;
    }
    w32(b+0x2c,vertical);
    uint16_t x,y;vector(angle,speed,q14,&x,&y);w16(b+0x24,x);w16(b+0x28,y);
    if(b[0x82]){
        uint16_t change=(uint16_t)(ticks>>3);
        if(b[0x82]&0x80u)change=(uint16_t)((change&0xff00u)|(uint8_t)(0u-change));
        angle=(uint16_t)(angle+change);
        distance=(uint16_t)(distance-floor_shift(s16(distance),6));
    }
    vector(angle,distance,q14,&x,&y);
    w16(ram+0x11b84,(uint16_t)(r16(b+6)+x));
    w16(ram+0x11b86,(uint16_t)(r16(b+8)+y));
    w16(b+0x3e,(uint16_t)((r16(ram+0xe860)&15u)+(height_corrected?18u:16u)+a[0x4a]));
    w16(b+0x3c,0);return 0;
}
uint32_t powergoal_kick_to_distance(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint16_t angle,uint16_t distance,uint16_t speed,const int16_t q14[256])
{return launch(ram,actor_address,angle,distance,speed,q14,0,1);}
uint32_t powergoal_curved_kick_to_distance(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint16_t angle,uint16_t distance,uint16_t speed,uint8_t curve,const int16_t q14[256])
{ram[0x13bca]=curve;return launch(ram,actor_address,angle,distance,speed,q14,0,0);}
uint32_t powergoal_throw_to_distance(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint16_t angle,uint16_t distance,uint16_t speed,const int16_t q14[256])
{return launch(ram,actor_address,angle,distance,speed,q14,1,0);}

powergoal_polar powergoal_release_target(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    const uint8_t *program,const int16_t q15[256])
{
    const uint8_t *a=ram+(actor_address-0x400000u);
    uint16_t state=r16(ram+0x10090);powergoal_polar p;
    uint8_t jitter=(uint8_t)floor_shift(s8(ram[0xe860]),4);
    if(state==3){
        const uint8_t *source=ram+((a[0]&1u)?0x13bd0:0x13bcc);
        p.angle=addbyte(r16(source),jitter);p.distance=r16(source+2);
        if(p.distance>0x1200u)p.distance=0x1200;
        p.distance=(uint16_t)(p.distance+s8(ram[0xe861])*2);return p;
    }
    if(state==4){
        uint16_t subtype=r16(ram+0x106d6);
        if(subtype==2)state=5;
        else if(subtype==1 && (r16(ram+0x8114)&3u)){
            unsigned index=s16(r16(ram+0x13b4e))<0?1u:0u;
            if(s16(r16(ram+0x13b50))<=0x1000)index+=2;
            p.angle=addbyte(program[0x304fa+index],jitter);
            p.distance=(uint16_t)(s8(ram[0xe861])*8+0xf00);return p;
        }
    }
    if(state==5 && (r16(ram+0x8114)&3u)){
        p.angle=(a[0]&1u)?jitter:(uint8_t)(jitter+128u);
        p.distance=(uint16_t)(s8(ram[0xe861])*8+0x1200);return p;
    }
    const uint8_t *team=ram+(r32(a+0x66)-0x400000u);
    const uint8_t *receiver=ram+(r32(team+0x2c+((ram[0xe860]&1u)?4:0))-0x400000u);
    return powergoal_distance_direction((uint16_t)(r16(receiver+6)-r16(a+6)),
        (uint16_t)(r16(receiver+8)-r16(a+8)),program+0x2bcc2,q15);
}
