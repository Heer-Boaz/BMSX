/* Power Goal 2.5O original field-player AI decision and movement routines.
 * ROM addresses and boundaries are part of the public header contract. */
#include "recovered_ai.h"
#include "recovered_player.h"

#define BASE UINT32_C(0x400000)
static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s8(uint8_t v){return v<128u?(int32_t)v:(int32_t)v-256;}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint16_t asr(uint16_t v,unsigned n){return (uint16_t)((v>>n)|((v&0x8000u)?(UINT32_C(0xffff)<<(16-n)):0));}
static uint16_t lowadd(uint16_t v,uint16_t d){return (uint16_t)((v&0xff00u)|(uint8_t)(v+d));}
static uint8_t *at(uint8_t *ram,uint32_t p){return ram+((p-BASE)&0x1ffffu);}
static const uint8_t *cat(const uint8_t *ram,uint32_t p){return ram+((p-BASE)&0x1ffffu);}
static const uint8_t *read_at(const uint8_t *ram,const uint8_t *rom,uint32_t p){return p<0x100000u?rom+p:cat(ram,p);}
static uint8_t *team_at(uint8_t *ram,uint32_t actor){return at(ram,r32(at(ram,actor)+0x66));}
static const uint8_t *cteam_at(const uint8_t *ram,uint32_t actor){return cat(ram,r32(cat(ram,actor)+0x66));}
static powergoal_ai_action action(uint32_t entry,uint16_t d0,uint16_t d1,uint16_t d2){powergoal_ai_action a={entry,d0,d1,d2,0};return a;}
static uint16_t delta(uint16_t angle,uint16_t speed,const int16_t *q14){return (uint16_t)(((uint32_t)((int64_t)q14[(uint8_t)angle]*s16(speed))*4u)>>16);}

void powergoal_ai_reset_choices(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor)
{
    uint8_t *a=at(ram,actor);w32(a+0x28,0xffffffffu);w16(a+0xbc,0);w16(a+0xc2,0xffff);
    w16(a+0xd8,r16(a+0x5c));w16(a+0xd0,(uint16_t)(s8(ram[0xe860])*2));w16(a+0xd2,(uint16_t)(s8(ram[0xe861])*2));
    w16(ram+0xe860,(uint16_t)(r16(ram+0xe860)+0x6543u));a[1]&=(uint8_t)~2u;
}
void powergoal_ai_begin(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom)
{
    uint8_t *a=at(ram,actor);uint16_t index=(uint16_t)(r16(team_at(ram,actor))*10u+r16(a+0x24));
    w16(a+0xb8,rom[0x2f7dcu+(int32_t)s16(index)]);powergoal_ai_reset_choices(ram,actor);
}
void powergoal_ai_accelerate(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t limit)
{
    uint8_t *a=at(ram,actor);uint16_t v=r16(a+0x88);
    if(v>=limit){w16(a+0x88,limit);return;}
    if(v<r16(a+0x44)){w16(a+0x88,r16(a+0x44));return;}
    uint16_t step=(uint16_t)((uint16_t)(limit-v)>>4);if(!step)step=1;
    v=(uint16_t)(v+step);w16(a+0x88,v>=limit?limit:v);
}
void powergoal_ai_approach_speed(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint16_t limit)
{
    uint8_t *a=at(ram,actor);uint16_t v=(uint16_t)(limit-r16(a+0x88));
    if(!v){w16(a+0x88,limit);return;}
    v=asr(v,3);if(!v)v=1;v=(uint16_t)(v+r16(a+0x88));
    w16(a+0x88,s16(limit)>s16(v)?limit:v);
}
powergoal_polar powergoal_ai_steer(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor)
{
    const uint8_t *a=cat(ram,actor);uint16_t angle=r16(a+0xd8);
    if(s16(r16(a+8))>=0x380&&s16(r16(a+8))<=0x1c80&&s16(r16(a+6))>=-0x1ac0&&s16(r16(a+6))<=0x1ac0){
        int32_t difference=s8((uint8_t)(angle-a[0x5d]));
        if(difference>14)return (powergoal_polar){lowadd(r16(a+0x5c),14),0};
        if(difference< -14)return (powergoal_polar){lowadd(r16(a+0x5c),(uint16_t)-14),0};
    }
    return (powergoal_polar){angle,0xffff};
}
powergoal_ai_action powergoal_ai_near_action(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom,uint16_t angle,uint16_t distance)
{
    if(distance>=0x400u)return action(0,0xffff,0,0);
    angle=(uint16_t)(lowadd(angle,16)&0xe0u);
    uint16_t index=(uint16_t)((angle>>3)+(distance>>8));uint16_t handler=r16(rom+0x30366u+index*2u);
    if(s16(handler)<0)return action(0,0xffff,0,0);
    w16(at(ram,actor)+0x5c,angle);return action(r32(rom+0x303a6u+handler*4u),angle,distance,handler);
}
uint16_t powergoal_ai_contact(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const int16_t q14[256])
{
    uint8_t *a=at(ram,actor);uint16_t distance=r16(a+0x80);
    if(s16(r16(a+0x78))<0||distance>0xc0u)return 0;
    uint8_t *other=at(ram,r32(a+0x7a));if(other[1]&0x20u)return 0;
    if(!(a[1]&0x40u)&&!(other[1]&0x40u))return 1;
    if(distance>0x80u){if(r16(a+0x88)>20u)w16(a+0x88,20);return 1;}
    if(distance<=0x50u){
        uint16_t angle=r16(a+0x7e);uint8_t difference=(uint8_t)(angle-a[0x5d]);
        if(difference<0x20u)angle=lowadd(lowadd(angle,0x20),(uint16_t)(0u-difference));
        else if(difference>0xe0u)angle=lowadd(lowadd(angle,0xffe0u),(uint16_t)(0u-difference));
        angle=lowadd(angle,0x80);uint16_t speed=(uint16_t)(0x54u-distance);
        w16(a+6,(uint16_t)(r16(a+6)+delta(angle,speed,q14)));
        w16(a+8,(uint16_t)(r16(a+8)+delta((uint16_t)(angle+192u),speed,q14)));
    }
    if(r16(a+0x88)>2u)w16(a+0x88,2);
    if(a[1]&0x40u)return 1;
    uint8_t difference=(uint8_t)(r16(other+0x5c)-r16(a+0x5c)+0xb0u);
    return difference<=0x60u?3:2;
}
powergoal_ai_action powergoal_ai_move(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,powergoal_ai_action in,const int16_t q14[256],const int16_t q15[256],const uint8_t atan[513])
{
    uint8_t *a=at(ram,actor);uint32_t entry=in.entry;uint16_t d0=in.d0,d1=in.d1,d2=in.d2;
    if(entry==0x2f9c6){
        powergoal_polar p=powergoal_distance_direction((uint16_t)(d0-r16(a+6)),(uint16_t)(d1-r16(a+8)),atan,q15);
        d0=p.angle;d1=p.distance;w16(a+0x5c,d0);
        if(d1<=16u)entry=0x2fb0a;
        else if(d1<=256u){d2=r16(a+0x44);entry=0x2fa30;}
        else entry=0x2f9f0;
    }
    if(entry==0x2fa40){
        uint8_t difference=(uint8_t)(r16(ram+0x13b68)-r16(a+0x70)+0xa8u);
        if(r16(ram+0x13b52)<=0x1b0u&&difference<=0x50u&&r16(ram+0x13b6a)>0x20u){
            d2=r16(a+0x44);d0=r16(a+0x70);w16(a+0x5c,d0);powergoal_ai_approach_speed(ram,actor,d2);
        }else{
            d2=(uint16_t)(r16(a+0x40)+5u);d0=r16(a+0x74);w16(a+0x5c,d0);powergoal_ai_accelerate(ram,actor,d2);
        }
        entry=0x2fa86;
    }
    if(entry==0x2f9f0){
        if((a[1]&0x40u)&&a[0x61]&&(uint16_t)(r16(a+6)+0x1980u)<=0x3300u){
            uint16_t which=a[0x61];w16(a+0x60,0);
            static const uint32_t specials[]={0x15cce,0x15dc4,0x15f10};
            if(which<=3u)return action(specials[which-1u],(uint16_t)(which-1u),d1,d2);
            return action(0x2fa18,(uint16_t)(which-1u),d1,d2);
        }
        powergoal_ai_accelerate(ram,actor,d2);entry=0x2fa86;
    }
    if(entry==0x2fa30){
        powergoal_ai_approach_speed(ram,actor,d2);if(!r16(a+0x88))return action(0x14cd4,0,d1,d2);entry=0x2fa86;
    }
    if(entry==0x2fb0a){
        if(r16(ram+0x10090)==3)w16(a+0x5c,powergoal_direction((uint16_t)(r16(ram+0x1014c)-r16(a+6)),(uint16_t)(r16(ram+0x1014e)-r16(a+8)),atan));
        else w16(a+0x5c,r16(a+0x70));
        return action(0x14cd4,r16(a+0x5c),d1,d2);
    }
    if(entry!=0x2fa86)return in;
    d0=r16(a+0x5c);
    if(!(r16(ram+0x8114)&3u))w16(a+0x0c,d0);else d0=r16(a+0x0c);
    powergoal_player_facing(ram,actor,d0);powergoal_move_field_player(ram,actor,q14);
    d0=powergoal_ai_contact(ram,actor,q14);return action(0x17aa4,d0,0,0);
}

uint16_t powergoal_ai_shot_available(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom)
{
    const uint8_t *t=cteam_at(ram,actor);unsigned off=t[0x17]?0x13bd0u:0x13bccu;
    uint16_t angle=lowadd(r16(ram+off),8);return r16(ram+off+2)<=r16(rom+0x2feaeu+(angle>>4)*2u)?0xffffu:0;
}
powergoal_polar powergoal_ai_shot_target(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const int16_t q15[256],const uint8_t atan[513])
{
    const uint8_t *a=cat(ram,actor),*t=cteam_at(ram,actor);uint16_t angle,distance,goalx;uint16_t x=r16(a+6),y=r16(a+8);
    if(s16(y)>=0xd00&&s16(y)<=0x1300){
        angle=t[0x17]?0:0x80;uint8_t facing=(uint8_t)(r16(ram+(t[0x17]?0x12e38u:0x13938u))+0x80u-angle);goalx=t[0x17]?0x1c00u:0xe400u;
        if(facing<=12u||facing>=0xf4u){uint16_t goaly=s8(facing)>=0?0xd08u:0x12f8u;angle=powergoal_direction((uint16_t)(goalx-x),(uint16_t)(goaly-y),atan);distance=2;}
        else{uint16_t dx=(uint16_t)(goalx-x+0x300u);distance=dx<=0x600u?0:((uint16_t)(dx+0x300u)<=0xc00u?1:2);}
    }else{
        goalx=t[0x17]?0x1c00u:0xe400u;uint16_t keeper_y=r16(ram+(t[0x17]?0x12dd0u:0x138d0u));
        uint16_t goaly=s16(keeper_y)<s16(y)?0x11e0u:0xe20u;
        powergoal_polar p=powergoal_distance_direction((uint16_t)(goalx-x),(uint16_t)(goaly-y),atan,q15);
        angle=lowadd(p.angle,asr((uint16_t)s8(ram[0xe861]),5));distance=p.distance<=0x600u?1:2;
    }
    return (powergoal_polar){angle,distance};
}
uint16_t powergoal_ai_wide_cross_available(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor)
{
    const uint8_t *a=cat(ram,actor),*t=cteam_at(ram,actor);uint16_t x=r16(a+6),y=r16(a+8);if(!t[0x17])x=(uint16_t)(0u-x);
    if(s16(x)<0xe00||(s16(x)>0x1000&&s16(x)<0x1400))return 0;
    return s16(y)<=0xa00||s16(y)>=0x1600?0xffffu:0;
}
uint16_t powergoal_ai_cross_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const int16_t q15[256],const uint8_t atan[513])
{
    uint8_t *a=at(ram,actor),*t=team_at(ram,actor);uint16_t x=t[0x17]?0x1700u:0xe900u;
    powergoal_polar p=powergoal_distance_direction((uint16_t)(x-r16(a+6)),(uint16_t)(0x1000u-r16(a+8)),atan,q15);
    uint16_t noise=(uint16_t)(s8(ram[0xe860])*2+s8(ram[0xe861])*4);
    w16(a+0x8a,44);w16(a+0x8c,(uint16_t)(p.distance+noise));return (uint16_t)(lowadd(p.angle,16)&0xe0u);
}
uint16_t powergoal_ai_pass_choice(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom)
{
    uint8_t *a=at(ram,actor),*t=team_at(ram,actor);uint32_t table=r32(rom+0x3055cu+r16(t)*4u);
    uint16_t idx=(uint16_t)(r16(a+0x24)*4u+r16(t+0x58));uint16_t slot=r16(rom+table+(int32_t)s16(idx)*2);
    uint32_t p=table;
    if(s16(slot)>=0){
        p=r32(t+0x4c)+(int32_t)s16(slot);const uint8_t *to=read_at(ram,rom,p);uint16_t flags=r16(to);
        if(s16(flags)>=0&&(flags&1u)&&r16(to+0x72)>=0x300u&&s16(r16(a+0x78))>=0){
            uint8_t diff=(uint8_t)(r16(to+0x70)-r16(a+0x7e)+16u);
            if(diff>32u){w32(a+0xc8,p);return 1;}
        }
    }
    if((ram[0xe860]&31u)>8u)return 0;
    uint32_t second=r32(t+0x2c);const uint8_t *to=read_at(ram,rom,second);uint16_t flags=r16(to);
    if(second!=p&&s16(flags)>=0&&(flags&1u)&&r16(read_at(ram,rom,p)+0x72)>=0x300u){
        uint8_t angle=(uint8_t)(r16(to+0x70)+0x50u+(t[0x17]?0x80u:0));
        if(angle>0xa0u){w32(a+0xc8,second);return 2;}
    }
    return 3;
}
uint16_t powergoal_ai_pass_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor)
{
    uint8_t *a=at(ram,actor),*receiver=at(ram,r32(a+0xc8));uint16_t distance=(uint16_t)((r16(receiver+0x72)+0x100u)&0xff00u);
    if(distance>0xf00u)distance=0xf00;else if(distance<=0x400u)distance=0x400;
    w16(a+0x8a,40);w16(a+0x8c,distance);return (uint16_t)(lowadd(r16(receiver+0x70),0x90)&0xe0u);
}
uint16_t powergoal_ai_ahead_pass_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,uint32_t target,const int16_t q15[256],const uint8_t atan[513])
{
    uint8_t *a=at(ram,actor),*t=team_at(ram,actor),*receiver=at(ram,target);
    uint16_t x=asr((uint16_t)s8(ram[0xe860]),4),y=asr((uint16_t)s8(ram[0xe861]),4);
    x=(uint16_t)(x+(t[0x17]?0x400u:0xfc00u)+r16(receiver+6)-r16(a+6));y=(uint16_t)(y+r16(receiver+8)-r16(a+8));
    powergoal_polar p=powergoal_distance_direction(x,y,atan,q15);uint16_t distance=p.distance;
    if(distance>0xe80u)distance=0xe80;else if(distance<0x340u)distance=0x340;
    w16(a+0x8a,40);w16(a+0x8c,distance);return (uint16_t)(lowadd(p.angle,16)&0xe0u);
}
uint16_t powergoal_ai_avoid_opponents(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom,uint16_t angle)
{
    const uint8_t *a=cat(ram,actor),*t=cteam_at(ram,actor);uint32_t list=t[0x17]?0x139f4u:0x13a74u;
    uint16_t threshold=(uint16_t)((r16(ram+0x11b9c)+r16(t+0x1a))*8u+0x400u);
    const uint8_t *one=cat(ram,r32(ram+list));
    if(threshold>=r16(one+0x72)){
        uint16_t d1=(uint16_t)(lowadd(r16(one+0x70),(uint16_t)(0u-(uint8_t)angle))+0x90u)&0xe0u;
        const uint8_t *two=cat(ram,r32(ram+list+4));uint16_t d2=0;
        if(threshold>=r16(two+0x72))d2=(uint16_t)(lowadd(r16(two+0x70),(uint16_t)(0u-(uint8_t)angle))+0x90u)&0xe0u;
        uint16_t turn=r16(rom+0x30260u+(d1>>1)+(d2>>4));
        if(s16(turn)<0)turn=(ram[0xe860]&1u)?0x40u:0xc0u;
        angle=lowadd(angle,turn);
    }
    angle=(uint16_t)((angle+16u)&0xe0u);uint16_t y=r16(a+8),x=r16(a+6);
    if(s16(y)<=0x500){
        if((uint8_t)angle>0x80u){
            if((uint8_t)angle==0xc0u)angle=t[0x17]?0:0x80;
            else angle=(uint16_t)(lowadd(angle,0x3f)&0xff80u);
        }
    }else if(s16(y)>=0x1b00){
        if((uint8_t)angle<0x80u){
            if((uint8_t)angle==0x40u)angle=t[0x17]?0:0x80;
            else angle=(uint16_t)(lowadd(angle,0x3f)&0x80u);
        }
    }
    int edge=0,goal_side=0;
    if(s16(x)>=0x1980&&((uint8_t)angle<0x40u||(uint8_t)angle>0xc0u)){edge=1;goal_side=t[0x17]!=0;}
    else if(s16(x)<=-0x1980&&(uint8_t)angle>0x40u&&(uint8_t)angle<0xc0u){edge=1;goal_side=t[0x17]==0;}
    if(edge&&(!goal_side||s16(y)<0xd00||s16(y)>0x1300))angle=s16(y)>0x1000?0xc0u:0x40u;
    return angle;
}

powergoal_ai_action powergoal_ai_special(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom,powergoal_ai_action in)
{
    uint8_t *a=at(ram,actor),*t=team_at(ram,actor);uint16_t angle=in.d0;uint8_t buttons=(uint8_t)in.d1;
    if(in.entry==0x2fb9a){
        if(!t[0x16]||!(a[1]&4u)||(ram[0x13b48]&0x80u))return action(0,0,0,0);
        buttons=a[0x29];if((buttons&0x30u)==0x30u)return action(0,0,0,0);
        angle=r16(rom+0x2fb76u+(buttons&15u)*2u);if(s16(angle)<0)return action(0,0,0,0);
    }else if(in.entry==0x2fb6a){if(!(a[1]&4u))return action(0,0,0,0);}
    else return in;
    if(s16(r16(ram+0x11b88))<0&&s16(r16(ram+0x13b74))>0)return action(0,0,0,0);
    int nearby=t[0x18]||r16(a+0x76)<=0xa0u;int32_t height=s16(r16(ram+0x13bbc));
    uint8_t difference=(uint8_t)(r16(a+0x70)-angle);uint32_t entry=0;unsigned button=(buttons&0x10u)?1u:0u;
    if(nearby&&height>=0x50&&height<=0x210&&(uint8_t)(difference+0x20u)<=0x40u)entry=button?0x31818u:0x31810u;
    else if(nearby&&height>=0xa0&&height<=0x250&&(uint8_t)(difference+0x20u)<=0x40u)entry=button?0x319d6u:0x319ceu;
    else if(nearby&&height>=0x50&&height<=0x250&&(uint8_t)(difference+0xa0u)<=0x40u)entry=(a[0]&2u)?(button?0x324a2u:0x3249au):(button?0x31c5au:0x31c52u);
    else if(nearby&&height>=0x180&&height<=0x250&&((difference>=0x20u&&difference<=0x60u)||(difference>=0xa0u&&difference<=0xe0u)))entry=button?0x31f1eu:0x31f16u;
    else if(nearby&&height>=0x30&&height<=0x210){
        if(difference>=0x20u&&difference<=0x60u)entry=button?0x32266u:0x3225eu;
        else if(difference>=0xa0u&&difference<=0xe0u)entry=button?0x32276u:0x3226eu;
    }
    if(!entry){
        uint8_t ball_difference=(uint8_t)(r16(ram+0x13b68)-(uint8_t)angle+12u);
        uint8_t facing=(uint8_t)angle;
        if(ball_difference<24u||(facing>0x20u&&facing<0x60u)||(facing>0xa0u&&facing<0xe0u)||height>0x170||height<8||r16(a+0x76)<0xa0u)return action(0,0,0,0);
        uint16_t index=(uint16_t)((uint8_t)(r16(a+0x74)-(uint8_t)angle)>>4);
        if(r16(rom+0x2fe5au+index*2u)<r16(a+0x76))return action(0,0,0,0);
        entry=(a[0]&2u)?(button?0x329bau:0x329b2u):(button?0x32722u:0x3271au);
    }
    w16(a+0x5c,angle);return action(entry,angle,buttons,0);
}

/* The original attacking state machine stores its persistent control point
 * in actor+bc/+be and waits in actor+ba. The C wrapper stops only at a shared
 * movement entry, renderer-independent action entry, or actual RTS. */
powergoal_ai_action powergoal_ai_attack(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor,const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *a=at(ram,actor),*t=team_at(ram,actor);const uint8_t *atan=rom+0x2bcc2;uint32_t pc=0x30c48;uint16_t d0=0,d1=0;
    for(;;){
        switch(pc){
        case 0x30c48:
            if(!t[0x16]&&s16(r16(a+0xc2))>=0){
                if(r16(a+0xc2)==0){pc=0x310d6;continue;}
                return action(0x310cc,r16(a+0xc2),0,0);
            }
            if(ram[0x13b48]&0x80u){pc=0x30cd0;continue;}
            if(r16(a+0x24)!=r16(t+0x24)){pc=0x3111e;continue;}
            if(t[0x16]){pc=0x31160;continue;}
            d1=(uint16_t)((r16(ram+0x10122)-1u)*2u);
            {uint16_t stats=(uint16_t)(a[0x4a]>>1);stats=lowadd(stats,a[0x47]);stats>>=1;d1=(uint16_t)(d1+stats);}
            d0=r16(ram+0x8114)&0x3fu;
            if(d0<=d1){
                if(powergoal_ai_wide_cross_available(ram,actor)){pc=0x3120c;continue;}
                if((uint16_t)(r16(a+6)+0x1380u)<=0x2700u){d0=powergoal_ai_pass_choice(ram,actor,rom);if(d0){pc=0x31220;continue;}}
            }else if((d0&0x1fu)>d1){pc=0x31160;continue;}
            if(powergoal_ai_shot_available(ram,actor,rom)){pc=0x311ec;continue;}
            pc=0x31160;continue;
        case 0x30cd0:
            if(!(a[1]&0x40u)){pc=0x3111e;continue;}
            if(t[0x16])return action(0x2fb0a,0,0,0);
            if(r16(a+0xbc)==0x40){pc=r32(a+0xbe);continue;}
            w16(a+0xbc,0x40);w32(a+0xbe,0x30d04);w16(a+0xba,0);pc=0x30d04;continue;
        case 0x30d04:
            if(r16(a+0xba)){pc=0x31014;continue;}
            if(!powergoal_ai_shot_available(ram,actor,rom)){pc=0x30dd2;continue;}
            w32(a+0xbe,0x30d6e);
            d0=(uint16_t)((uint8_t)(a[0x48]+a[0x4a])>>3);d0=(uint16_t)(12u-d0-r16(t+0x1a));w16(a+0xba,d0);
            {powergoal_polar p=powergoal_ai_shot_target(ram,actor,q15,atan);d0=p.angle;w16(a+0xd8,d0);w16(a+0x8a,p.distance);}
            if((uint8_t)(d0-r16(a+0x5c)+0x98u)<=0x30u){w16(a+0xba,0);pc=0x15442;continue;}
            pc=0x30d6e;continue;
        case 0x30d6e:
            w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
            if(s16(r16(a+0xba))>=0){pc=0x310b8;continue;}
            w16(a+0x5c,r16(a+0xd8));d1=r16(ram+0xe860)&3u;
            if(d1<=1u){d0=(uint16_t)(r16(a+0x5c)>>5);if(d1)d0=(uint16_t)(d0+8u);a[0x29]=rom[0x31004u+(int32_t)s16(d0)];}
            d0=r16(a+0x8a);return action(r32(rom+0x30dc6u+(int32_t)s16(d0)*4),d0,d1,0);
        case 0x30dd2:
            if(!powergoal_ai_wide_cross_available(ram,actor)){pc=0x30e9a;continue;}
            w32(a+0xbe,0x30e2c);d0=(uint16_t)(18u-(a[0x48]>>2)-r16(t+0x1a));w16(a+0xba,d0);
            d0=powergoal_ai_cross_target(ram,actor,q15,atan);w16(a+0xd8,d0);
            if((uint8_t)(d0-r16(a+0x5c)+0x98u)<=0x30u){w16(a+0xba,(uint16_t)(r16(a+0xba)-8u));pc=0x15442;continue;}
            pc=0x30e2c;continue;
        case 0x30e2c:
            w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));
            if(s16(r16(a+0xba))>=0){pc=0x310b8;continue;}
            w16(a+0x5c,r16(a+0xd8));d1=r16(ram+0xe860)&3u;
            if(d1<=1u){d0=(uint16_t)(r16(a+0x5c)>>5);if(d1)d0=(uint16_t)(d0+8u);a[0x29]=rom[0x31004u+(int32_t)s16(d0)];}
            return action(0x157b8,0,d1,0);
        case 0x30e9a:
            d0=(uint16_t)(0xf0u-(r16(ram+0x11b9c)+r16(t+0x1a))*2u);
            if(d0>r16(ram+0x13b84)){
                if(s16(r16(a+0x78))<0){pc=0x31014;continue;}
                uint16_t index=lowadd(r16(a+0x7e),(uint16_t)(0u-a[0x5d]));index=(uint16_t)(lowadd(index,8)>>4);
                d0=r16(rom+0x30fe4u+(int32_t)s16(index)*2);
                if(d0<r16(a+0x80)){pc=0x31014;continue;}
            }
            d0=powergoal_ai_pass_choice(ram,actor,rom);
            if(!d0){pc=0x31014;continue;}
            if(d0==1)d0=powergoal_ai_pass_target(ram,actor);
            else if(d0==2)d0=powergoal_ai_ahead_pass_target(ram,actor,r32(a+0xc8),q15,atan);
            else{
                unsigned off=t[0x17]?0x13bd0u:0x13bccu;d0=r16(ram+off);d1=r16(ram+off+2);
                if(d1<=0x1600u){pc=0x31014;continue;}
                d0=(uint16_t)(lowadd(d0,16)&0xe0u);if(d1>0xe80u)d1=0xe80;w16(a+0x8a,40);w16(a+0x8c,d1);
            }
            w32(a+0xbe,0x30f80);d1=(uint16_t)(20u-(a[0x48]>>2)-r16(t+0x1a));w16(a+0xba,d1);w16(a+0xd8,d0);
            if((uint8_t)(d0-r16(a+0x5c)+0x98u)<=0x30u){w16(a+0xba,(uint16_t)(r16(a+0xba)-8u));pc=0x15442;continue;}
            pc=0x30f80;continue;
        case 0x30f80:
            w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));if(s16(r16(a+0xba))>=0){pc=0x310b8;continue;}
            w16(a+0x5c,r16(a+0xd8));if(r16(a+0x8c)<=0x440u)return action(0x15790,0,0,0);
            d1=r16(ram+0xe860)&7u;if(d1<=1u){d0=(uint16_t)(r16(a+0x5c)>>5);if(d1)d0=(uint16_t)(d0+8u);a[0x29]=rom[0x31004u+(int32_t)s16(d0)];}
            return action(0x157b8,0,d1,0);
        case 0x31014:
            w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));if(s16(r16(a+0xba))>=0){pc=0x310b8;continue;}
            d0=(uint16_t)(40u-a[0x48]-r16(t+0x1a));if(s16(r16(a+0x78))<0)d0=(uint16_t)(d0+12u);if(s16(d0)<8)d0=8;w16(a+0xba,d0);
            if(r16(a+0xb8)==3||r16(a+0xb8)==7){
                uint16_t x=t[0x17]?0x1900u:0xe700u,y=s16(r16(a+8))>0x1000?0x1e00u:0x200u;
                d0=powergoal_direction((uint16_t)(x-r16(a+6)),(uint16_t)(y-r16(a+8)),atan);
            }else d0=r16(ram+(t[0x17]?0x13bd0u:0x13bccu));
            d0=powergoal_ai_avoid_opponents(ram,actor,rom,d0);w16(a+0xd8,d0);
            if((uint8_t)(d0-r16(a+0x5c)+0x98u)<=0x30u){pc=0x15442;continue;}
            pc=0x310b8;continue;
        case 0x310b8:{powergoal_polar p=powergoal_ai_steer(ram,actor);w16(a+0x5c,p.angle);return action(0x2f9f0,p.angle,p.distance,r16(a+0x42));}
        case 0x15442:
            w16(a+0x5c,d0);w16(a+0x5e,lowadd(d0,0x80));return action(0x15442,lowadd(d0,0x80),0,0);
        case 0x310d6:
            if(ram[0x13b48]&0x80u){pc=0x3110e;continue;}
            {powergoal_polar p=powergoal_ai_shot_target(ram,actor,q15,atan);d0=p.angle;w32(a+0x28,d0?0xefefff00u:0xffffff00u);}
            {powergoal_ai_action special=powergoal_ai_special(ram,actor,rom,action(0x2fb6a,d0,0xef,0));if(special.entry)return special;}
            w32(a+0x28,0xffffff00u);pc=0x31160;continue;
        case 0x3110e:
            w32(a+0x28,0xffffff00u);w16(a+0xc2,0xffff);return action(0,0,0,0);
        case 0x3111e:
            if(r16(a+0xbc)==0x50){pc=r32(a+0xbe);continue;}
            w16(a+0xbc,0x50);w32(a+0xbe,0x31140);w16(a+0xba,10);pc=0x31140;continue;
        case 0x31140:
            w16(a+0xba,(uint16_t)(r16(a+0xba)-1u));if(s16(r16(a+0xba))>=0)return action(0x2fa30,0,0,0);
            w32(a+0xbe,0x33236);w16(a+0x88,0);return action(0x33236,0,0,0);
        case 0x31160:
            if(s16(r16(ram+0x11b88))<0){
                if(s8(t[0x6c])>=0){pc=0x3111e;continue;}
                if(r16(a+0xbc)==0x30){pc=r32(a+0xbe);continue;}
                w16(a+0xbc,0x30);w32(a+0xbe,0x2fa40);return action(0x2fa40,0,0,0);
            }
            if(r16(a+0xbc)==0x20){pc=r32(a+0xbe);continue;}
            w16(a+0xbc,0x20);w32(a+0xbe,0x311aa);pc=0x311aa;continue;
        case 0x311aa:
            if(r16(a+0x76)<=10u){w32(a+0xbe,0x2fb0a);return action(0x2fb0a,0,0,0);}
            w16(a+0x5c,r16(a+0x74));
            if(s16(r16(ram+0x11b88))>12&&r16(a+0x76)<=0x100u)return action(0x2fa30,0,0,r16(a+0x44));
            return action(0x2f9f0,0,0,(uint16_t)(r16(a+0x40)+3u));
        case 0x311ec:{powergoal_polar p=powergoal_ai_shot_target(ram,actor,q15,atan);d0=p.angle;w32(a+0x28,d0?0xefefff00u:0xffffff00u);d1=0xef;pc=0x31256;continue;}
        case 0x3120c:d0=powergoal_ai_cross_target(ram,actor,q15,atan);w32(a+0x28,0xdfdfff00u);d1=0xdf;pc=0x31256;continue;
        case 0x31220:
            if(d0==1)d0=powergoal_ai_pass_target(ram,actor);
            else if(d0==2)d0=powergoal_ai_ahead_pass_target(ram,actor,r32(a+0xc8),q15,atan);
            else{pc=0x31270;continue;}
            w32(a+0x28,0xdfdfff00u);d1=0xdf;if(r16(at(ram,r32(a+0xc8))+0x72)<=0x600u)w32(a+0x28,0xffffff00u);
            pc=0x31256;continue;
        case 0x31256:{powergoal_ai_action special=powergoal_ai_special(ram,actor,rom,action(0x2fb6a,d0,d1,0));if(special.entry)return special;pc=0x31270;continue;}
        case 0x31270:w32(a+0x28,0xffffff00u);pc=0x31160;continue;
        case 0x2f9c6:case 0x2f9f0:case 0x2fa30:case 0x2fa40:case 0x2fa86:case 0x2fb0a:case 0x33236:return action(pc,d0,d1,0);
        default:return action(pc,d0,d1,0);
        }
    }
}
