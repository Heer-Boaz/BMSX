/* Power Goal 2.5O task 0x20, ROM 0x2bef6..0x2c508. */
#include "recovered_selection.h"
#include "recovered_geometry.h"

static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static uint8_t *at(uint8_t *ram,uint32_t address){return ram+address-0x400000u;}
static const uint8_t *cat(const uint8_t *ram,uint32_t address){return ram+address-0x400000u;}

uint32_t powergoal_selection_candidate(const uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t team_address,uint32_t controller_address,const uint8_t *program)
{
    const uint8_t *team=cat(ram,team_address),*controller=cat(ram,controller_address);
    unsigned mask=0;
    for(unsigned i=0;i<4;i++){
        const uint8_t *a=cat(ram,r32(team+0x2c+i*4));
        uint16_t dx=(uint16_t)(r16(a+6)-r16(ram+0x13b4e));
        uint16_t dy=(uint16_t)(r16(a+8)-r16(ram+0x13b50));
        dx=(uint16_t)(dx+(team[0x17]?64u:65472u));
        if(s16(dx)>=-1120 && s16(dx)<=1120 && s16(dy)>=-672 && s16(dy)<=1184)mask|=1u<<i;
    }
    if(!mask)return 0;
    unsigned first=0;while(!(mask&(1u<<first)))first++;
    uint16_t direction=r16(program+0x2c29eu+(r16(controller)&15u)*2u);
    if(!(direction&0x8000u))for(unsigned i=first;i<4;i++)if(mask&(1u<<i)){
        uint32_t address=r32(team+0x2c+i*4);const uint8_t *a=cat(ram,address);
        uint8_t delta=(uint8_t)((uint8_t)(r16(a+0x70)-direction)+32u);
        if(delta<=64u)return address;
    }
    return r32(team+0x2c+first*4);
}

static void detach_actor(uint8_t *a)
{w16(a+0x6e,0xffff);a[1]&=0x7fu;}
static void bind_actor(uint8_t *ram,uint32_t controller_address,uint32_t actor_address,int set_human)
{
    uint8_t *a=at(ram,actor_address),*c=at(ram,controller_address);
    if(set_human)a[1]|=0x80u;
    w32(c+8,actor_address);w16(c+6,r16(a+0x24));
    w16(a+0x6e,r16(c+4));w32(a+0x6a,controller_address);
}
/* ROM 0x2c4f8, used only by the multiple-controller paths. */
static void latch_multiple(uint8_t *ram,uint8_t *c,uint8_t *a)
{
    (void)ram;w32(a+0x28,r32(c));
    uint16_t timer=r16(c+0x2c);if(!(timer&0x8000u))w16(c+0x2c,(uint16_t)(timer-1u));
}
static void bind_multiple(uint8_t *ram,uint32_t c,uint32_t a,int set_human)
{
    bind_actor(ram,c,a,set_human);w16(at(ram,c)+0x2c,36);
    latch_multiple(ram,at(ram,c),at(ram,a));
}

static int force_keeper(const uint8_t *ram,const uint8_t *team)
{
    if(r16(ram+0x10090)==3u && r16(ram+0x106d6))return 1;
    return (ram[0xf7b5]&0x40u) && r16(cat(ram,r32(team+0x4c))+0xa72)<=0x580u;
}

/* ROM 0x2c092..0x2c200. These paths deliberately differ from multiplayer:
 * the free-ball binding at0x2c1a8 does not set actor bit7 or reset its timer. */
static void single_controller(uint8_t *ram,uint32_t team_address,const uint8_t *program,unsigned index)
{
    uint8_t *team=at(ram,team_address),*c=ram+0x13c48+index*128u,*a=0;
    uint32_t ca=0x413c48u+index*128u,aa=0;
    if(r16(team+0x24)&0x8000u)goto finish;
    if(!team[0x18]){
        if(ram[0x13b48]&0x80u){
            if(ram[0x13b48]&1u){
                if(!(r16(c+6)&0x8000u)){
                    a=at(ram,r32(c+8));w16(c+6,0xffff);w16(c+0x2c,0xffff);detach_actor(a);
                }
                return;
            }
            if(!(r16(c+6)&0x8000u)){
                aa=r32(c+8);a=at(ram,aa);
                if(aa==r32(ram+0x11b8a) && (a[1]&0x80u))goto latch;
                detach_actor(a);
            }
            aa=r32(ram+0x11b8a);goto bind;
        }
        if(!(r16(c+6)&0x8000u)){
            aa=r32(c+8);a=at(ram,aa);if(a[1]&4u)goto latch;
            w16(c+6,0xffff);detach_actor(a);
        }
        aa=r32(team+0x3c);a=at(ram,aa);
        if(!(a[1]&4u))goto finish;
        bind_actor(ram,ca,aa,0);goto latch;
    }
    if(force_keeper(ram,team)){
        if(!(r16(c+6)&0x8000u))detach_actor(at(ram,r32(c+8)));
        aa=r32(team+0x4c)+0xa00u;goto bind;
    }
    if(!(r16(c+6)&0x8000u)){
        aa=r32(c+8);a=at(ram,aa);
        if((r16(a)&0x4081u)==0x81u && r16(a+0x72)<=0x500u &&
           (!(r16(c+0x2c)&0x8000u) || r16(a+0x72)<=0x1e0u))goto latch;
        w16(c+6,0xffff);detach_actor(a);
    }
    aa=powergoal_selection_candidate(ram,team_address,ca,program);
    if(!aa)goto finish;
    w16(c+0x2c,36);
bind:
    bind_actor(ram,ca,aa,1);a=at(ram,aa);
latch:
    w32(a+0x28,r32(c));
finish:
    if(!(r16(c+0x2c)&0x8000u))w16(c+0x2c,team[0x18]?(uint16_t)(r16(c+0x2c)-1u):0xffffu);
}

static unsigned next_controller(unsigned index,unsigned mask,int advance_first)
{
    if(advance_first)index=(index+1u)&3u;
    for(unsigned i=0;i<4;i++){
        if(mask&(1u<<index))return index;
        index=(index+1u)&3u;
    }
    return index; /* Caller supplies a nonzero mask and index0..3. */
}

/* ROM 0x2c2d4..0x2c4d4, common path for every mask with 2..4 humans. */
static void multiple_controllers(uint8_t *ram,uint8_t *team,unsigned mask)
{
    if(r16(team+0x24)&0x8000u)return;
    unsigned index=r16(team+0x50),remaining=4;
    uint32_t ca,aa;uint8_t *c,*a;
    if(!team[0x18]){
        if(ram[0x13b48]&0x80u){
            index=next_controller(index,mask,0);w16(team+0x50,(uint16_t)index);
            ca=0x413c48u+index*128u;c=at(ram,ca);
            if(!(r16(c+6)&0x8000u)){
                aa=r32(c+8);a=at(ram,aa);
                if(aa==r32(ram+0x11b8a)){
                    if(a[1]&0x80u){latch_multiple(ram,c,a);goto remaining_owner;}
                    goto bind_owner;
                }
                w16(c+6,0xffff);detach_actor(a);
            }
            aa=r32(ram+0x11b8a);a=at(ram,aa);
            if(!(r16(a+0x6e)&0x8000u)){
                ca=r32(a+0x6a);c=at(ram,ca);w16(team+0x50,r16(c+4));
            }
bind_owner:
            bind_multiple(ram,ca,aa,1);
remaining_owner:
            index=(r16(team+0x50)+1u)&3u;remaining=3;
        }else{
            index=next_controller(index,mask,1);ca=0x413c48u+index*128u;c=at(ram,ca);
            if(!(r16(c+6)&0x8000u)){
                a=at(ram,r32(c+8));w16(c+6,0xffff);detach_actor(a);
            }
            aa=r32(team+0x3c);bind_multiple(ram,ca,aa,0);
            index=(index+1u)&3u;remaining=3;
        }
    }else if(force_keeper(ram,team)){
        index=next_controller(index,mask,0);w16(team+0x50,(uint16_t)index);
        ca=0x413c48u+index*128u;c=at(ram,ca);
        if(!(r16(c+6)&0x8000u))detach_actor(at(ram,r32(c+8)));
        aa=r32(team+0x4c)+0xa00u;bind_multiple(ram,ca,aa,1);
        index=(r16(team+0x50)+1u)&3u;remaining=3;
    }
    for(unsigned n=0;n<remaining;n++,index=(index+1u)&3u)if(mask&(1u<<index)){
        ca=0x413c48u+index*128u;c=at(ram,ca);
        if(!(r16(c+6)&0x8000u)){
            a=at(ram,r32(c+8));
            if(r16(c+4)==r16(a+0x6e)){
                if((a[1]&0x80u) && (!(r16(c+0x2c)&0x8000u)||r16(a+0x72)<=0x1e0u)){
                    latch_multiple(ram,c,a);continue;
                }
                detach_actor(a);
            }
            w16(c+6,0xffff);
        }
        for(unsigned j=0;j<4;j++){
            aa=r32(team+0x3c+j*4);a=at(ram,aa);
            if(a[0x6e]&0x80u){bind_multiple(ram,ca,aa,1);break;}
        }
    }
}

void powergoal_selection_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t team_address,const uint8_t *program,const int16_t q15[256])
{
    uint8_t *team=at(ram,team_address);
    uint32_t roster=r32(team+0x4c),opponents=team[0x17]?0x4123c8u:0x412ec8u;
    for(unsigned i=0;i<10;i++){
        uint8_t *a=at(ram,roster+i*256u);w16(a+0x78,0xffff);
        if(!(r16(a)&1u) || (uint16_t)(r16(a+0x4c)+208u)>416u ||
           (uint16_t)(r16(a+0x4e)+80u)>304u)continue;
        uint16_t best=0xffff,angle=0;uint32_t chosen=0;
        for(unsigned j=0;j<10;j++){
            uint32_t address=opponents+j*256u;const uint8_t *other=cat(ram,address);
            if((r16(other)&0x8000u) || !(r16(other)&1u))continue;
            uint16_t dx=(uint16_t)(r16(other+6)-r16(a+6));
            uint16_t dy=(uint16_t)(r16(other+8)-r16(a+8));
            if((uint16_t)(dx+0x480u)>0x900u || (uint16_t)(dy+0x480u)>0x900u)continue;
            powergoal_polar p=powergoal_distance_direction(dx,dy,program+0x2bcc2,q15);
            if(best<p.distance)continue;
            best=p.distance;angle=p.angle;chosen=address;
        }
        w16(a+0x80,best);
        if(!(best&0x8000u)){
            w16(a+0x7e,angle);w16(a+0x78,r16(cat(ram,chosen)+0x24));w32(a+0x7a,chosen);
        }
    }
    uint8_t side=(ram[0x13b48]&0x40u)?255:0;
    if(side!=team[0x17])team[0x18]=255;
    else if(team[0x18]){team[0x18]=0;w16(team+0x58,(uint16_t)((r16(team+0x58)+1u)&3u));}
    uint8_t *opponent_team=ram+(team[0x17]?0x139c8:0x13a48);
    uint16_t score=r16(opponent_team+2);if(score>6u)score=6;
    w16(team+0x1a,(uint16_t)(score*2u));
    if(team[0x18] && !r16(ram+0x10090)){
        if(!team[0x19]){
            uint16_t timer=(uint16_t)(r16(team+0x56)+1u);w16(team+0x56,timer);
            if(timer>=0x32au){team[0x19]=255;team[0x6d]++;w16(team+0x56,0x384);}
        }
    }else{w16(team+0x56,0);team[0x19]=0;}
    if(!(team[0x6c]&0x80u))team[0x6c]--;
    unsigned mask=team[0x16];
    if(mask && ram[0x106eb] && !ram[0x106ea])for(int i=3;i>=0;i--)if(mask&(1u<<(unsigned)i)){
        if((ram[0x13c4a+(unsigned)i*128u]&0x70u)!=0x70u){ram[0x106ea]=255;break;}
    }
    if(!mask)return;
    if(!(mask&(mask-1u))){unsigned i=0;while(!(mask&(1u<<i)))i++;single_controller(ram,team_address,program,i);}
    else multiple_controllers(ram,team,mask);
}
