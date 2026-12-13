/* Supplied Power Goal2.5O original field/goal code. Cosmetic drawing and task
 * scheduling are explicit events; integer/register behavior is preserved. */
#include "recovered_field.h"
#include "recovered_geometry.h"
#include <string.h>
static uint16_t r16(const uint8_t *p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static uint32_t r32(const uint8_t *p){return ((uint32_t)r16(p)<<16)|r16(p+2);}
static void w16(uint8_t *p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void w32(uint8_t *p,uint32_t v){w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v);}
static int32_t s16(uint16_t v){return v<32768u?(int32_t)v:(int32_t)v-65536;}
static int32_t s8(uint8_t v){return v<128u?(int32_t)v:(int32_t)v-256;}
static int32_t floor_shift(int32_t v,unsigned n){return v>=0?v/(1<<n):-((-v+(1<<n)-1)/(1<<n));}
static uint8_t *at(uint8_t *ram,uint32_t address){return ram+address-0x400000u;}
static void event(powergoal_field_events *e,uint16_t kind,uint16_t id,uint32_t entry)
{e->events[e->count++]=(powergoal_field_event){kind,id,entry};}
static void sound(powergoal_field_events *e,uint16_t id){event(e,POWERGOAL_FIELD_SOUND,id,0x1886);}
static void match(uint8_t *ram,powergoal_field_events *e,uint16_t kind)
{
    if(r16(ram+0x10090))return;
    w16(ram+0x106ea,0);w16(ram+0x10090,kind);e->match_request=kind;
    event(e,POWERGOAL_FIELD_MATCH_WAKE,0x21,0xaee);
}
static void post_bounce(uint8_t *ram,powergoal_field_events *e,uint8_t flag_mask)
{
    uint8_t *b=ram+0x13b48;
    sound(e,0x70);w16(ram+0x10836,(uint16_t)(r16(ram+0x10836)+16u));
    at(ram,r32(ram+0x11b8a))[1]&=(uint8_t)~0x40u;
    b[0]&=flag_mask;b[1]|=4u;w16(ram+0x11b88,0xffff);w16(b+0x3e,0xffff);b[0x82]=0;
    b[0x21]=(uint8_t)(128u-(uint8_t)(b[0x21]+floor_shift(s8(ram[0xe860]),3)));
    w16(b+0x22,(uint16_t)(r16(b+0x22)-floor_shift(s16(r16(b+0x22)),2)));
    w16(b+0x2c,(uint16_t)(r16(b+0x2c)-floor_shift(s16(r16(b+0x2c)),2)));
    sound(e,0x89);
}

powergoal_field_events powergoal_field_boundaries(uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint16_t net_depth[16])
{
    powergoal_field_events e={0};uint8_t *b=ram+0x13b48;
    uint16_t x=r16(b+6),y=r16(b+8),z=r16(b+10),depth;
    uint8_t previous=b[1];b[1]=0;
    if(s16(x)<=0x1c00 && s16(x)>=-0x1c00)goto sideline;
    if(previous&0x20u)goto beyond;
    if(y<0xd00u || y>0x1300u || z>0x280u)goto endline_out;
    if(previous&4u)b[1]|=4u;
    else {
        if(y<0xd30u || y>0x12d0u){
            post_bounce(ram,&e,0x40);w16(b+6,s16(x)<0?0xe400:0x1c00);
            if((s16(x)<0 && !(b[0]&0x40u)) || (s16(x)>=0 && (b[0]&0x40u)))
                event(&e,POWERGOAL_FIELD_TASK,7,0x2b90c);
            return e;
        }
        if(z>0x250u){post_bounce(ram,&e,0x47);w16(b+6,s16(x)<0?0xe400:0x1c00);return e;}
    }
    b[1]|=0xa0;b[0x82]=0;
    if(!r16(ram+0x10090) && r32(ram+0x10158)){match(ram,&e,2);return e;}
    goto zones;
endline_out:
    b[1]|=0x20;
    if(r16(ram+0x10090) || !r32(ram+0x10158))goto zones;
    if((b[0]&0x10u) && y>=0x700u && y<=0x1900u &&
       ((s16(x)<0 && !(b[0]&0x40u)) || (s16(x)>=0 && (b[0]&0x40u))))sound(&e,0x88);
    goto out_request;
beyond:
    b[1]|=0x20;
    if(!(previous&0x80u))goto outside_net;
    b[1]|=0x80;
    depth=net_depth[(z/40u)>15u?15u:z/40u];
    if(s16(x)<s16(depth) && s16(x)>s16((uint16_t)(0u-depth)))goto net_sides;
    if(b[0]&2u)goto special_net;
    if(!(previous&2u) && r16(b+0x22)>=40u){sound(&e,0x75);sound(&e,0x56);}
    b[1]|=2u;depth=(uint16_t)(depth+0xd8u);
    if(s16(x)>=s16(depth)){x=depth;goto net_reflect;}
    depth=(uint16_t)(0u-depth);
    if(s16(x)<=s16(depth)){x=depth;goto net_reflect;}
    if((previous&2u) && r16(b+0x22)<=10u){w16(b+0x22,9);goto net_draw;}
    x=(uint16_t)(r16(b+0x22)>>2);w16(b+0x22,(uint16_t)(r16(b+0x22)-x));
    x=(uint16_t)(x>>2);w16(b+0x22,(uint16_t)(r16(b+0x22)-x));
    if(r16(b+0x22)>18u)goto net_draw;
net_reflect:
    b[0x21]=(uint8_t)(128u-b[0x21]);w32(b+0x2c,0);b[0]&=0x40;w16(ram+0x106c8,0);
    w16(b+0x22,r16(b+0x22)>10u?10u:9u);
net_draw:
    event(&e,POWERGOAL_FIELD_NET_DRAW,0,0x2b752);
net_sides:
    if(y<=0xd00u){w16(b+8,0xd01);b[0x21]=(uint8_t)(0u-b[0x21]);w16(b+0x22,(uint16_t)(r16(b+0x22)>>2));sound(&e,0x75);}
    else if(y>=0x1300u){w16(b+8,0x12ff);b[0x21]=(uint8_t)(0u-b[0x21]);w16(b+0x22,(uint16_t)(r16(b+0x22)>>2));sound(&e,0x75);}
    if(z>=0x280u){
        w16(b+10,0x280);w16(b+0x22,(uint16_t)(r16(b+0x22)>>2));
        x=(uint16_t)(0u-r16(b+0x2c));w16(b+0x2c,(uint16_t)floor_shift(s16(x),1));
    }
    b[1]|=0xa0;return e;
special_net:
    if(!(previous&2u)){sound(&e,0x44);x=(uint16_t)floor_shift(s16(r16(b+0x22)),1);w16(b+0x22,(uint16_t)(r16(b+0x22)-x));}
    b[1]|=2u;
    if(s16(x)>=0x2200)w16(b+6,0x2200);
    else if(s16(x)<=-0x2200)w16(b+6,0xde00);
    else {event(&e,POWERGOAL_FIELD_NET_DRAW,1,0x2b806);return e;}
    w16(b+0x22,0);w16(b,(uint16_t)(r16(b)&0x4020u));w16(ram+0x106c8,0);sound(&e,0x50);return e;
outside_net:
    x=(uint16_t)(x+0x1ce8u);
    if(x>0x39d0u || y<0xd00u || y>0x1300u || z>0x280u)return e;
    if(y<=0xd40u){w16(b+8,0xcff);b[0x21]=(uint8_t)(0u-b[0x21]);w16(b+0x22,(uint16_t)(r16(b+0x22)>>2));}
    else if(y>=0x12c0u){w16(b+8,0x1301);b[0x21]=(uint8_t)(0u-b[0x21]);w16(b+0x22,(uint16_t)(r16(b+0x22)>>2));}
    else {w16(b+10,0x281);x=(uint16_t)(0u-r16(b+0x2c));w16(b+0x2c,(uint16_t)floor_shift(s16(x),1));}
    return e;
sideline:
    y=(uint16_t)(y-0x280u);if(y<=0x1b00u)goto zones;
    b[1]|=0x40;y=(uint16_t)(y+0x280u);
    if(s16(y)<=0)w16(b+8,0);
    else if(s16(y)>=0x2000)w16(b+8,0x2000);
    else goto sideline_request;
    w16(b+0x22,(uint16_t)(r16(b+0x22)>>2));b[0x21]=(uint8_t)(0u-b[0x21]);
sideline_request:
    if(r16(ram+0x10090) || !r32(ram+0x10158))goto zones;
out_request:
    {uint32_t owner=r32(ram+0x11b8e);w32(ram+0x11b8a,owner);
     if(at(ram,owner)[0]&1u)b[0]|=0x40;else b[0]&=(uint8_t)~0x40u;}
    match(ram,&e,4);return e;
zones:
    x=(uint16_t)(r16(b+6)+0x1800u);y=(uint16_t)(r16(b+8)-0xb80u);
    if(x>0x3000u && y<=0x900u)b[1]|=8u;
    x=(uint16_t)(r16(b+6)+0x1400u);y=(uint16_t)(r16(b+8)-0x700u);
    if(x>0x2800u && y<=0x1200u)b[1]|=16u;
    return e;
}

static int eligible(const uint8_t *ram,const uint8_t *actor,uint32_t address)
{
    const uint8_t *b=ram+0x13b48;
    return !(actor[0]&128u) && !(actor[1]&0x60u) &&
        (!((b[0]&0x30u)) || address!=r32(ram+0x11b8a));
}
static void insert_candidate(uint8_t *ram,uint8_t *team,uint8_t *actor,uint32_t address,unsigned pass,uint16_t distance)
{
    for(unsigned rank=0;rank<4;rank++)if(distance<r16(ram+0x11b94+rank*2)){
        for(unsigned n=3;n>rank;n--){
            w16(ram+0x11b94+n*2,r16(ram+0x11b94+(n-1)*2));
            w16(team+0x1c+pass*8+n*2,r16(team+0x1c+pass*8+(n-1)*2));
            w32(team+0x2c+pass*16+n*4,r32(team+0x2c+pass*16+(n-1)*4));
        }
        w16(ram+0x11b94+rank*2,distance);w16(team+0x1c+pass*8+rank*2,r16(actor+0x24));
        w32(team+0x2c+pass*16+rank*4,address);break;
    }
}
void powergoal_update_ball_relations(uint8_t ram[POWERGOAL_WORKRAM_BYTES],const uint8_t atan_table[513],const int16_t q14[256],const int16_t q15[256])
{
    uint8_t *b=ram+0x13b48;
    for(unsigned side=0;side<2;side++){
        uint8_t *team=ram+0x139c8+side*0x80;
        for(unsigned pass=0;pass<2;pass++){
            for(unsigned n=0;n<4;n++)w16(ram+0x11b94+n*2,0x7fff);
            uint16_t x=r16(b+6),y=r16(b+8);
            if(pass){
                if(s16(r16(ram+0x11b88))<0){
                    x=r16(b+0x70);y=r16(b+0x72);
                    if((b[0]&128u) && !r16(b+0x22)){uint8_t *owner=at(ram,r32(ram+0x11b8a));x=r16(owner+6);y=r16(owner+8);}
                }else {
                    x=r16(ram+0x11b84);y=r16(ram+0x11b86);
                    if(r16(b+0x22)>16u && !b[0x82]){
                        uint8_t angle=(uint8_t)r16(b+0x20);
                        x=(uint16_t)(x-floor_shift(q14[angle],6));
                        y=(uint16_t)(y-floor_shift(q14[(uint8_t)(angle+192u)],6));
                    }
                }
                if(s16(x)>0x1c20)x=0x1c20;
                if(s16(x)<-0x1c20)x=0xe3e0;
                if(s16(y)<0x260)y=0x260;
                if(s16(y)>0x1da0)y=0x1da0;
            }
            uint32_t address=r32(team+0x4c);
            for(unsigned n=0;n<11;n++,address+=256){
                uint8_t *a=at(ram,address);if(pass)a[1]&=(uint8_t)~4u;
                if(!(a[1]&1u))continue;
                powergoal_polar p=powergoal_distance_direction((uint16_t)(x-r16(a+6)),(uint16_t)(y-r16(a+8)),atan_table,q15);
                w16(a+0x70+pass*4,p.angle);w16(a+0x72+pass*4,p.distance);
                if(eligible(ram,a,address))insert_candidate(ram,team,a,address,pass,p.distance);
            }
        }
        if(!(b[0]&128u)){
            uint8_t *a=at(ram,r32(team+0x3c));
            uint16_t distance=r16(a+(s16(r16(ram+0x11b88))<0?0x76:0x72));
            if(distance<=0x300u)a[1]|=4u;
        }
    }
}

powergoal_goal_award powergoal_begin_goal_award(uint8_t ram[POWERGOAL_WORKRAM_BYTES])
{
    powergoal_goal_award out={0};ram[0x1015d]=255;w16(ram+0x106de,0);w16(ram+0x106d4,0);
    w32(ram+0x106e2,r32(ram+0x106e0));
    out.actor_address=r32(ram+0x11b8a);uint8_t *actor=at(ram,out.actor_address);
    powergoal_release_ball(ram,out.actor_address);
    unsigned side=actor[0]&1u;ram[0x11b9e]=side?0:255;
    out.own_goal=(uint8_t)((((side?255u:0u)^ram[0x13b4e])&128u)==0);
    if(out.own_goal){
        ram[0x11b9e]=side?255:0;out.team_address=side?0x4139c8:0x413a48;out.continuation=0xcc30;
    }else{
        out.team_address=r32(actor+0x66);out.continuation=0xca22;
        w16(actor+0x2c,(uint16_t)(r16(actor+0x2c)+1u));
        uint32_t controller=r32(actor+0x6a);
        if(controller){uint8_t *c=at(ram,controller);w16(c+0x12,(uint16_t)(r16(c+0x12)+1u));}
    }
    uint8_t *team=at(ram,out.team_address);w16(team+2,(uint16_t)(r16(team+2)+1u));return out;
}
