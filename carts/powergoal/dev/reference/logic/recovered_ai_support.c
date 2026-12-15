/* Power Goal 2.5O formation targets, defensive decisions and formation motion.
 * Source intervals and independent comparison contracts are in the header.
 * Unsigned storage retains original byte/word overflow; signed branches are
 * explicitly decoded. The original actor record owns decision continuations. */
#include "recovered_ai_support.h"
#include "recovered_player.h"

#define BASE UINT32_C(0x400000)
static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t n){p[0]=(uint8_t)(n>>8);p[1]=(uint8_t)n;}
static void w32(uint8_t *p,uint32_t n){w16(p,(uint16_t)(n>>16));w16(p+2,(uint16_t)n);}
static int32_t s16(uint16_t n){return n<0x8000u?(int32_t)n:(int32_t)n-65536;}
static uint16_t asr(uint16_t n,unsigned count){return (uint16_t)((n>>count)|((n&0x8000u)?(UINT32_C(0xffff)<<(16-count)):0));}
static uint8_t *at(uint8_t *ram,uint32_t address){return ram+address-BASE;}
static powergoal_ai_action action(uint32_t entry,uint16_t d0,uint16_t d1,uint16_t d2)
{powergoal_ai_action out={entry,d0,d1,d2,0};return out;}
/* ROM2062: signed Q14 cosine * signed speed, ASL.L #2, SWAP. */
static uint16_t component(uint16_t angle,uint16_t speed,const int16_t q14[256])
{
    uint32_t product=(uint32_t)((int32_t)q14[(uint8_t)angle]*s16(speed));
    return (uint16_t)((product<<2)>>16);
}
static void formation_offset(const uint8_t *a,const uint8_t *team,const uint8_t *rom,uint16_t *x,uint16_t *y)
{
    uint32_t table=r32(rom+0x333c8u+r16(team)*4u);
    unsigned index=r16(a+0x24)*4u;
    *x=r16(rom+table+index);*y=r16(rom+table+index+2u);
    if(team[0x17]){*x=(uint16_t)(0u-*x);*y=(uint16_t)(0u-*y);}
    *x=(uint16_t)(*x+r16(a+0xd0));*y=(uint16_t)(*y+r16(a+0xd2));
}
static uint16_t scale_x(uint16_t x)
{
    x=(uint16_t)(x-asr(x,2));
    if(s16(x)>0x1000)x=0x1000;
    else if(s16(x)<-0x1000)x=0xf000;
    return x;
}
static void scale_xy(uint16_t *x,uint16_t *y)
{
    *y=asr((uint16_t)(*y-0x1000u),1);
    *y=(uint16_t)(*y-asr(*y,2)+0x1000u);
    *x=scale_x(*x);
}
powergoal_ai_anchor powergoal_ai_formation_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,
    const uint8_t *rom,const int16_t q14[256],powergoal_ai_anchor incoming)
{
    uint8_t *a=at(ram,address),*team=at(ram,r32(a+0x66));
    uint16_t state=r16(ram+0x10090),substate=r16(ram+0x106d6),x,y,ox,oy;
    if(a[1]&2u){
        if(state==3){if(!substate)return incoming;}
        else if(!state && !(ram[0x13b48]&128u) && r16(ram+0x13b84)<=32u)return incoming;
        a[1]&=(uint8_t)~2u;return incoming;
    }
    if(state==3){
        x=r16(ram+0x1014c);y=r16(ram+0x1014e);
        if(substate){
            formation_offset(a,team,rom,&ox,&oy);
            uint16_t quarter=asr(x,2);x=(uint16_t)(x-quarter);quarter=asr(quarter,1);
            x=(uint16_t)(x-quarter);if(team[0x18])x=(uint16_t)(x-quarter);
            scale_xy(&x,&y);goto store;
        }
        if(team[0x18]){
            uint16_t angle=r16(ram+(team[0x17]?0x13bcc:0x13bd0));
            uint16_t distance=(uint16_t)(r16(ram+(team[0x17]?0x13bce:0x13bd2))-0x800u);
            if(s16(distance)<0)distance=0;
            else if(distance>=0x500u)goto free_kick_formation;
            else distance=(uint16_t)(distance>>8);
            unsigned count=(uint16_t)(5u-distance)+1u;
            for(unsigned n=0;n<count;n++){
                const uint8_t *p=rom+0x33794u+n*6u;
                if(r16(p)!=r16(a+0x24))continue;
                a[1]|=2u;angle=(uint16_t)(angle+r16(p+2));
                uint16_t span=r16(p+4);
                ox=(uint16_t)(component(angle,span,q14)+x);
                oy=(uint16_t)(component((uint16_t)(angle+192u),span,q14)+y);
                if(s16(ox)>0x1c00 || s16(ox)<-0x1c00)goto free_kick_formation;
                w16(a+0xcc,ox);w16(a+0xce,oy);return (powergoal_ai_anchor){x,y};
            }
        }
free_kick_formation:
        formation_offset(a,team,rom,&ox,&oy);scale_xy(&x,&y);
        ox=(uint16_t)(ox+x);oy=(uint16_t)(oy+y);
        x=(uint16_t)(r16(ram+0x1014c)-ox+0x300u);
        if(x<=0x600u){
            y=(uint16_t)(r16(ram+0x1014e)-oy+0x300u);
            if(y<=0x600u){
                x=(uint16_t)(ox+0x1000u);
                if(x<=0x2000u)
                    ox=(uint16_t)(r16(ram+0x1014c)+(s16(ox)<0?0xfd00u:0x300u));
                else oy=(uint16_t)(r16(ram+0x1014e)+(s16(oy)<0?0xfd00u:0x300u));
            }
        }
        w16(a+0xcc,ox);w16(a+0xce,oy);return (powergoal_ai_anchor){x,y};
    }
    if(state==4 && substate!=2){
        x=r16(ram+0x106e6);y=r16(ram+0x106e8);
        formation_offset(a,team,rom,&ox,&oy);
        if(substate!=1 && (uint16_t)(x+0x1200u)<=0x2400u){
            x=scale_x(x);y=(uint16_t)(asr((uint16_t)(y-0x1000u),2)+0x1000u);
        }else{
            uint16_t eighth=asr(ox,3);ox=(uint16_t)(ox-eighth);eighth=asr(eighth,1);ox=(uint16_t)(ox-eighth);
            x=scale_x(x);y=(uint16_t)(asr((uint16_t)(y-0x1000u),3)+0x1000u);
            x=(uint16_t)(x+asr(x,3));
        }
        goto store;
    }
    if(state==5 || (state==4&&substate==2)){
        x=r16(ram+0x106e6);y=r16(ram+0x106e8);
        formation_offset(a,team,rom,&ox,&oy);oy=(uint16_t)(oy+0x1000u);
        w16(a+0xcc,ox);w16(a+0xce,oy);return (powergoal_ai_anchor){x,y};
    }
    if(s16(r16(ram+0x11b88))>=0){x=r16(ram+0x11b84);y=r16(ram+0x11b86);}
    else if(ram[0x13b48]&128u){uint8_t *owner=at(ram,r32(ram+0x11b8a));x=r16(owner+6);y=r16(owner+8);}
    else{x=r16(ram+0x13b4e);y=r16(ram+0x13b50);}
    if(!r16(team+0x18))x=(uint16_t)(x+(team[0x17]?0x300u:0xfd00u));
    formation_offset(a,team,rom,&ox,&oy);scale_xy(&x,&y);
store:
    w16(a+0xcc,(uint16_t)(ox+x));w16(a+0xce,(uint16_t)(oy+y));
    return (powergoal_ai_anchor){x,y};
}

powergoal_ai_action powergoal_ai_formation_move(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,
    const int16_t q14[256],const int16_t q15[256],const uint8_t atan_table[513])
{
    uint8_t *a=at(ram,address);
    powergoal_polar p=powergoal_distance_direction((uint16_t)(r16(a+0xcc)-r16(a+6)),
        (uint16_t)(r16(a+0xce)-r16(a+8)),atan_table,q15);
    w16(a+0x5c,p.angle);uint16_t distance=(uint16_t)(p.distance>>4),threshold=3;
    if(!r16(a+0x88)){
        uint16_t phase=(uint16_t)(r16(a+0x58)+1u);w16(a+0x58,phase);
        if(phase<30u)goto stop;
        threshold=(uint16_t)(20u-(r16(a+0x72)>>8));
        if(s16(threshold)<6)threshold=6;
    }
    if(distance<=threshold)goto stop;
    if(distance<=16u){w16(a+0x5a,8);goto slow;}
    if(ram[0x13b48]&128u)distance=(uint16_t)(distance>>1);
    if(s16(r16(a+0x5a))>=0){
        uint16_t timer=(uint16_t)(r16(a+0x5a)-1u);w16(a+0x5a,timer);
        if(s16(timer)>=0)goto slow;
    }
    {
        uint16_t maximum=(uint16_t)(r16(a+0x40)+3u);
        if((uint16_t)(r16(a+0x4c)+0xb0u)>0x160u)maximum=(uint16_t)(maximum+4u);
        if(maximum<distance)distance=maximum;
        uint16_t change=asr((uint16_t)(distance-r16(a+0x88)),4);if(!change)change=1;
        uint16_t speed=(uint16_t)(r16(a+0x88)+change);if(maximum<speed)speed=maximum;w16(a+0x88,speed);
        uint16_t facing=r16(a+0x5c);
        if(!(r16(ram+0x8114)&3u))w16(a+0x0c,facing);else facing=r16(a+0x0c);
        powergoal_player_facing(ram,address,facing);powergoal_move_field_player(ram,address,q14);
        uint16_t selector=powergoal_ai_contact(ram,address,q14);if(selector>1u)selector=1;
        return action(0x17aa4,selector,0,0);
    }
slow:
    {
        uint16_t change=asr((uint16_t)((distance>>1)-r16(a+0x88)),4);if(!change)change=1;
        w16(a+0x88,(uint16_t)(r16(a+0x88)+change));
        uint16_t facing=r16(a+0x5c);
        if(!(r16(ram+0x8114)&3u))w16(a+0x0c,facing);else facing=r16(a+0x0c);
        powergoal_player_facing(ram,address,facing);powergoal_move_field_player(ram,address,q14);
        (void)powergoal_ai_contact(ram,address,q14);
        return action(a[0x60]?0x2fb0a:0x32ddc,0,0,0);
    }
stop:
    w16(a+0x5a,0);
    if(!(a[1]&2u))return action(0x2fb0a,0,0,0);
    /*170ac sets both facing and direction before the original smoothing. */
    w16(a+0x5c,r16(a+0x70));powergoal_player_facing(ram,address,r16(a+0x70));
    return action(0x32e78,0,0,0);
}

powergoal_ai_action powergoal_ai_defend(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t address,
    const uint8_t *rom,const int16_t q14[256],const int16_t q15[256],uint16_t formation_d2)
{
    uint8_t *a=at(ram,address),*team=at(ram,r32(a+0x66));
    uint16_t identity=r16(a+0x24),x=0,y=0,d0=0,d1=0;
    uint32_t saved;
    powergoal_polar p;powergoal_ai_action choice;
    if(s16(r16(ram+0x11b88))<0){
        if(ram[0x13b48]&128u)goto possessed;
        goto free_ball;
    }
    if(r16(a+0xbc)==0x110)goto resume_saved;
    if(team[0x19] && !team[0x16]){
        if(identity==r16(team+0x24))goto intercept;
        if(identity==r16(team+0x26))goto pursue_prediction;
        goto formation;
    }
    if(identity!=r16(team+0x24))goto formation;
    if(team[0x16])goto pursue_prediction;
    d0=(uint16_t)(((a[0x4b]+r16(team+0x1a))<<4)+0x4e0u);
    if(d0<r16(a+0x76))goto formation;
    if((uint16_t)(r16(a+0x4c)+0xa4u)>0x148u)goto formation;
    d0=(uint16_t)(0x28u-((uint16_t)(uint8_t)(a[0x4b]+a[0x48])>>1)-r16(team+0x1a));
    if(s16(d0)>s16(r16(team+0x56)))return action(0x33236,0,0,0);
pursue_prediction:
    w16(a+0xbc,0x110);w32(a+0xbe,0x3132a);
at3132a:
    if(team[0x19] && !team[0x16]){
        if(identity==r16(team+0x24))goto intercept;
        if(identity!=r16(team+0x26))goto disengage;
    }else if(identity!=r16(team+0x24))goto disengage;
    x=r16(ram+0x11b84);y=r16(ram+0x11b86);goto offset_target;
intercept:
    w16(a+0xbc,0x110);w32(a+0xbe,0x31372);w16(a+0xba,0);
at31372:
    if(identity!=r16(team+0x24)&&identity!=r16(team+0x26))goto disengage;
    if(r16(a+0x76)>0x48u){w16(a+0xd8,r16(a+0x74));goto steer;}
    if(s16(r16(a+0x78))<0)return action(0x2fb0a,0,0,0);
    if((uint16_t)(r16(a+6)+0x1400u)>=0x2800u && (ram[0xe860]&127u))
        return action(0x2fb0a,0,0,0);
    choice=powergoal_ai_near_action(ram,address,rom,r16(a+0x7e),r16(a+0x80));
    if(choice.entry)return choice;
    return action(0x2fb0a,0,0,0);
free_ball:
    if(!(team[0x6c]&128u))goto formation;
    if(r16(a+0xbc)==0x120)goto resume_saved;
    if(identity!=r16(team+0x24))goto formation;
    if(team[0x19]||team[0x16])goto pursue_free;
    d0=(uint16_t)(((a[0x4b]+r16(team+0x1a))<<4)+0x1c0u);
    if(d0<r16(a+0x76))goto formation;
    if((uint16_t)(r16(a+0x4c)+0xa4u)>0x148u)goto formation;
    d0=(uint16_t)(0x2bu-((uint16_t)(uint8_t)(a[0x4b]+a[0x48])>>1)-r16(team+0x1a));
    if(s16(d0)>s16(r16(team+0x56)))return action(0x33236,0,0,0);
pursue_free:
    w16(a+0xbc,0x120);w32(a+0xbe,0x31454);
at31454:
    if(identity!=r16(team+0x24))goto disengage;
    if(team[0x19]&&!team[0x16]&&s16(r16(a+0x78))>=0 &&
       ((uint16_t)(r16(a+6)+0x1400u)<0x2800u || !(ram[0xe860]&127u))){
        choice=powergoal_ai_near_action(ram,address,rom,r16(a+0x7e),r16(a+0x80));
        if(choice.entry)return choice;
    }
    if(r16(a+0x76)<=0x48u)return action(0x2fb0a,0,0,0);
    w16(a+0xd8,r16(a+0x74));goto steer;
possessed:
    if(r16(a+0xbc)==0x130)goto resume_saved;
    if(team[0x19]&&!team[0x16]){
        if(identity==r16(team+0x24)||identity==r16(team+0x26))goto challenge;
        goto formation;
    }
    if(identity!=r16(team+0x24))goto formation;
    if(team[0x16])goto track_owner;
    d0=(uint16_t)(((a[0x4b]+r16(team+0x1a))<<4)+0x4b0u);
    if(d0<r16(a+0x76))goto formation;
    if((uint16_t)(r16(a+0x4c)+0xa4u)>0x148u)goto formation;
    d0=(uint16_t)(0x28u-((uint16_t)(uint8_t)(a[0x4b]+a[0x48])>>1)-r16(team+0x1a));
    if(s16(d0)>s16(r16(team+0x56)))return action(0x33236,0,0,0);
track_owner:
    w16(a+0xbc,0x130);w32(a+0xbe,0x31568);
    d0=(uint16_t)(a[0x4b]+r16(team+0x1a));d0=(uint16_t)(d0*2u+r16(ram+0x10124)*2u);
    w16(a+0xba,(uint16_t)(0x3eu-d0));
at31568:
    if(!team[0x16]){
        w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
        if(s16(r16(a+0xba))<0)goto challenge;
        if(team[0x19]){
            if(identity==r16(team+0x24)||identity==r16(team+0x26))goto challenge;
            goto disengage;
        }
    }
    if(identity!=r16(team+0x24))goto disengage;
    {uint8_t *owner=at(ram,r32(ram+0x11b8a));x=r16(owner+6);y=r16(owner+8);}
    goto offset_target;
challenge:
    w16(a+0xbc,0x130);w32(a+0xbe,0x315ba);w16(a+0xba,0);
at315ba:
    if(identity!=r16(team+0x24)){
        if(identity!=r16(team+0x26)||!team[0x19])goto disengage;
    }
    w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
    if(s16(r16(a+0xba))>=0)goto steer;
    if(r16(a+0x76)>0x300u)goto new_challenge_delay;
    d0=ram[0xe861]&63u;d1=(uint16_t)((a[0x4b]>>2)+r16(team+0x1a));
    if(d0<=d1)goto prepare_tackle;
    /*31602 intentionally uses D2 inherited from the preceding33002 call. */
    d1=(uint16_t)(((uint16_t)(formation_d2+0x1400u)<0x2800u)?60u:63u);
    if(d1>d0)goto new_challenge_delay;
    if(r16(a+0x30)&&!(ram[0xe860]&1u))goto new_challenge_delay;
    if(s16(r16(a+0x78))<0)goto new_challenge_delay;
    if(!(at(ram,r32(a+0x7a))[1]&64u))goto new_challenge_delay;
    choice=powergoal_ai_near_action(ram,address,rom,r16(a+0x7e),r16(a+0x80));
    if(choice.entry)return choice;
new_challenge_delay:
    d0=(uint16_t)(0x18u-((uint16_t)(uint8_t)(a[0x4b]+a[0x48])>>2)-r16(team+0x1a));
    w16(a+0xba,d0);
    if(r16(a+0x76)<=0x30u)return action(0x2fb0a,0,0,0);
    d0=r16(a+0x74);d0=(uint16_t)((d0&0xff00u)|((uint8_t)(d0+16u)&0xe0u));w16(a+0xd8,d0);
    d1=(uint16_t)(d0-r16(a+0x5c));
    if((uint8_t)(d1+0x98u)>0x30u)goto steer;
    w16(a+0xba,0);w16(a+0x5c,d0);
    d0=(uint16_t)((d0&0xff00u)|(uint8_t)(d0+128u));w16(a+0x5e,d0);
    return action(0x15442,d0,0,0);
prepare_tackle:
    w32(a+0xbe,0x316d2);w32(a+0xd8,r32(a+0x74));
    d0=(uint16_t)(uint8_t)(a[0x4b]+a[0x48]);d0=(uint16_t)((d0>>3)+(r16(team+0x1a)>>1));
    w16(a+0xba,(uint16_t)(10u-d0));
at316d2:
    w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
    if(s16(r16(a+0xba))<0){w16(a+0x5c,r16(a+0xd8));w16(a+0xbc,0xffff);return action(0x15b18,0,0,0);}
    p=powergoal_ai_steer(ram,address);w16(a+0x5c,p.angle);
    return action(0x2f9f0,p.angle,p.distance,(uint16_t)(r16(a+0x40)-3u));
disengage:
    w32(a+0xbe,0x3170e);w16(a+0xba,8);
at3170e:
    w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
    if(s16(r16(a+0xba))>=0)return action(0x2fa30,0,0,0);
    w32(a+0xbe,0x31742);w16(a+0x88,0);
    d0=(uint16_t)(0x26u-((uint16_t)(uint8_t)(a[0x4b]+a[0x48])>>1)-r16(team+0x1a));w16(a+0xba,d0);
at31742:
    w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
    if(s16(r16(a+0xba))<0){w16(a+0xbc,0x150);w32(a+0xbe,0x33236);}
    return action(0x33236,0,0,0);
formation:
    if(r16(a+0xbc)==0x150)goto resume_saved;
    w16(a+0xbc,0x150);w16(a+0xba,8);w32(a+0xbe,0x3177e);
at3177e:
    w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
    if(s16(r16(a+0xba))>=0)return action(0x2fa30,0,0,0);
    w32(a+0xbe,0x33236);w16(a+0x88,0);return action(0x33236,0,0,0);
offset_target:
    d0=r16(ram+(team[0x17]?0x13bcc:0x13bd0));
    d1=(uint16_t)(0x220u-((uint16_t)(a[0x4b]+r16(team+0x1a))<<2));
    p=powergoal_distance_direction((uint16_t)(component(d0,d1,q14)+x-r16(a+6)),
        (uint16_t)(component((uint16_t)(d0+192u),d1,q14)+y-r16(a+8)),rom+0x2bcc2,q15);
    if(p.distance<=0x48u)return action(0x2fb0a,0,0,0);
    w16(a+0xd8,(uint16_t)((uint8_t)(p.angle+16u)&0xe0u));
steer:
    p=powergoal_ai_steer(ram,address);w16(a+0x5c,p.angle);
    d1=r16(a+0x40);if(p.distance)d1=(uint16_t)(d1-3u);else if(team[0x19])d1=(uint16_t)(d1+6u);
    return action(0x2f9f0,p.angle,p.distance,d1);
resume_saved:
    saved=r32(a+0xbe);
    switch(saved){
        case 0x3132a:goto at3132a;case 0x31372:goto at31372;
        case 0x31454:goto at31454;case 0x31568:goto at31568;
        case 0x315ba:goto at315ba;case 0x316d2:goto at316d2;
        case 0x3170e:goto at3170e;case 0x31742:goto at31742;case 0x3177e:goto at3177e;
        default:return action(saved,0,0,0);
    }
}
