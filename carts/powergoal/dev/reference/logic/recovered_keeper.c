/* Power Goal2.5O goalkeeper, translated from original MC68020 instructions.
 * See docs/keeper.md for the bounded continuation and evidence contract. */
#include "recovered_keeper.h"
#include "recovered_keeper_animation.h"
#include "recovered_movement.h"
#include "recovered_player.h"
#include "recovered_ball_launch.h"
#include "recovered_contact.h"
#include <stddef.h>

#define BASE UINT32_C(0x400000)
#define BALL UINT32_C(0x413b48)
static uint16_t r16(const uint8_t *p) { return (uint16_t)((uint16_t)p[0]*256u+p[1]); }
static uint32_t r32(const uint8_t *p) { return (uint32_t)r16(p)*65536u+r16(p+2); }
static void w16(uint8_t *p,uint16_t v) { p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v; }
static void w32(uint8_t *p,uint32_t v) { w16(p,(uint16_t)(v>>16));w16(p+2,(uint16_t)v); }
static int32_t s16(uint16_t v) { return v<32768u?(int32_t)v:(int32_t)v-65536; }
static int64_t s32(uint32_t v) { return v<UINT32_C(0x80000000)?(int64_t)v:(int64_t)v-INT64_C(0x100000000); }
static uint32_t asr32(uint32_t v,unsigned n) { return (v>>n)|((v&UINT32_C(0x80000000))?(UINT32_MAX<<(32-n)):0); }
static uint16_t abs16(uint16_t v) { return s16(v)<0?(uint16_t)(0u-v):v; }
static uint16_t addbyte(uint16_t v,uint8_t n) { return (uint16_t)((v&0xff00u)|(uint8_t)(v+n)); }
static uint16_t quantize(uint16_t v) { return (uint16_t)(addbyte(v,16)>>5); }
static uint16_t udiv(uint16_t v,uint16_t d) { return d?(uint16_t)(v/d):v; }
static uint8_t *ptr(uint8_t *ram,uint32_t a) { return ram+a-BASE; }

/* Original0x4dce; the scratch flags also select the distance component. */
static uint16_t direction(uint8_t *ram,uint16_t dx,uint16_t dy,const uint8_t *rom)
{
    uint8_t flags=0;uint16_t x=dx,y=dy,angle;
    if(s16(x)<0){x=(uint16_t)(0u-x);flags|=16;}
    if(s16(y)<0){y=(uint16_t)(0u-y);flags|=8;}
    if(y>x){uint16_t t=x;x=y;y=t;flags|=4;}
    ram[0xfc94]=flags;
    if(!x)return 64;
    if(x<=16){x=(uint16_t)(x*4u);y=(uint16_t)(y*4u);}
    uint32_t numerator=(uint32_t)s16(y)*64u;
    uint32_t ratio=numerator/x;
    if(ratio>65535u)return s16((uint16_t)numerator)<0?192:64;
    angle=rom[0x4e66+ratio];
    switch(flags){
    case 0:return angle;
    case 4:return (uint8_t)(64-angle);
    case 8:return (uint8_t)(0-angle);
    case 12:return (uint8_t)(angle+192);
    case 16:return (uint8_t)(128-angle);
    case 20:return (uint8_t)(angle+64);
    case 24:return (uint8_t)(angle+128);
    default:return (uint8_t)(192-angle);
    }
}
powergoal_keeper_polar powergoal_keeper_geometry(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint16_t dx,uint16_t dy,
    const uint8_t *rom,const int16_t q15[256])
{
    powergoal_keeper_polar p={direction(ram,dx,dy,rom),0};
    int32_t denominator=q15[(uint8_t)(p.angle+((ram[0xfc94]&4)?192:0))];
    if(denominator){
        uint16_t coordinate=(ram[0xfc94]&4)?dy:dx;
        int64_t numerator=s32(asr32((uint32_t)coordinate*65536u,1));
        int64_t quotient=numerator/denominator;
        p.distance=(quotient< -32768||quotient>32767)?0x7fff:(uint16_t)quotient;
    }
    return p;
}
static uint16_t delta(int16_t q,uint16_t speed)
{
    int32_t value=(int32_t)q+1;
    int32_t half=value>=0?value/2:-((-value+1)/2);
    uint32_t product=(uint32_t)(half*s16(speed))*4u;
    return (uint16_t)(product>>16);
}
powergoal_keeper_point powergoal_keeper_target(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint16_t x,uint16_t y,const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *a=ptr(ram,actor_address);uint16_t origin;
    uint16_t magnitude=abs16(x);
    x=(uint16_t)(magnitude-0x1c00);
    /* SUBI/BLE includes the overflow flag, including the8000 magnitude. */
    if(s16(magnitude)>0x1c00)x=0;
    if(s16(y)>=0x1080){origin=0x1080;y=(uint16_t)(y-origin);}
    else if(s16(y)<0xf80){origin=0xf80;y=(uint16_t)(y-origin);}
    else {origin=y;y=0;}
    if(a[0]&1)x=(uint16_t)(0u-x);
    uint16_t angle=direction(ram,x,y,rom);
    powergoal_keeper_point p={delta(q15[(uint8_t)angle],512),delta(q15[(uint8_t)(angle+192)],512)};
    p.x=(uint16_t)(p.x+((a[0]&1)?-0x1c00:0x1c00));p.y=(uint16_t)(p.y+origin);
    return p;
}
static powergoal_keeper_point intercept(uint8_t *ram,const uint8_t *a,const uint8_t *rom,
    const int16_t q15[256],int *ahead)
{
    const uint8_t *b=ptr(ram,BALL);uint8_t angle=(uint8_t)r16(b+0x20);
    int32_t sine=q15[(uint8_t)(angle+192)],cosine=q15[angle];
    powergoal_keeper_point p;
    if(!sine){p.x=r16(a+6);p.y=r16(b+8);}
    else if(!cosine){p.x=r16(b+6);p.y=r16(a+8);}
    else{
        int32_t slope=sine*256/cosine;
        if(slope< -32768||slope>32767){p.x=r16(a+6);p.y=r16(b+8);}
        else if(!slope){p.x=r16(b+6);p.y=r16(a+8);}
        else{
            uint32_t intercept_y=(uint32_t)s16(r16(b+8))*256u-(uint32_t)(s16(r16(b+6))*slope);
            uint32_t numerator=(uint32_t)(s32((uint32_t)r16(a+6)*65536u)/slope);
            numerator+=(uint32_t)s16(r16(a+8))*256u;
            numerator-=intercept_y;
            int32_t divisor=s16((uint16_t)(-(-65536/slope)+slope));
            p.x=(uint16_t)(s32(numerator)/divisor);
            p.y=(uint16_t)asr32((uint32_t)(s16(p.x)*slope)+intercept_y,8);
        }
    }
    uint16_t d=direction(ram,(uint16_t)(p.x-r16(b+6)),(uint16_t)(p.y-r16(b+8)),rom);
    *ahead=(uint8_t)(d-angle+16)<33;return p;
}
/* Original0x23406. Return value represents its N flag: zero horizontal
 * velocity sets D2.w=ffff and leaves N set even though D0.w is zero. */
static int extend_goal(const uint8_t *b,powergoal_keeper_point *p)
{
    uint16_t dx=r16(b+0x24),dy=r16(b+0x28),test=dx;
    if(s16(r16(b+6))<0)test=(uint16_t)(0u-test);
    if(s16(test)<0){p->x=test;return -1;}
    if(!test){p->x=0;return -1;}
    p->x=r16(b+6);p->y=r16(b+8);
    for(;;){uint16_t x=(uint16_t)(p->x+dx);if(abs16(x)>0x1c00)return 0;p->x=x;p->y=(uint16_t)(p->y+dy);}
}
static uint16_t predict_height(const uint8_t *b,uint16_t ticks)
{
    uint32_t vertical=r32(b+0x2c)*(uint32_t)ticks;
    uint32_t gravity=UINT32_C(0xffff2000)*(uint32_t)ticks*(uint32_t)ticks;
    return (uint16_t)(((vertical+gravity)>>16)+r16(b+10));
}
static int near_goal(uint16_t x,uint16_t y)
{ return abs16(x)>=0x1864&&abs16(x)<=0x1c00&&s16(y)>=0xc9c&&s16(y)<=0x1364; }
static powergoal_keeper_point reverse_curve(const uint8_t *b,powergoal_keeper_point p,
    uint16_t total,uint32_t steps,const int16_t q15[256])
{
    uint16_t angle=addbyte(r16(b+0x20),(uint8_t)((b[0x82]&0x80)?-(int)(total>>2):(int)(total>>2)));
    unsigned phase=0;
    for(unsigned n=0;n<steps;n++){
        p.x=(uint16_t)(p.x-delta(q15[(uint8_t)angle],r16(b+0x22)));
        p.y=(uint16_t)(p.y-delta(q15[(uint8_t)(angle+192)],r16(b+0x22)));
        phase=(phase+1)&3u;if(!phase)angle=addbyte(angle,(b[0x82]&0x80)?1:255);
    }
    return p;
}
powergoal_keeper_point powergoal_keeper_lofted_plan(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint32_t context_address,const int16_t q15[256])
{
    uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    const uint16_t total=r16(ram+0x11b88);
    const powergoal_keeper_point end={r16(ram+0x11b84),r16(ram+0x11b86)};
    powergoal_keeper_point p=end;uint16_t ticks;
    if(abs16(end.x)>0x1c00){
        if(s16(abs16(r16(b+6)))>0x1c00||s16(end.y)<0xbd4||s16(end.y)>0x142c)goto rejected;
        ticks=total;
        if(b[0x82]){
            uint16_t angle=addbyte(r16(b+0x20),(uint8_t)((b[0x82]&0x80)?-(int)(total>>2):(int)(total>>2)));
            unsigned phase=0;
            for(;;){
                p.x=(uint16_t)(p.x-delta(q15[(uint8_t)angle],r16(b+0x22)));
                p.y=(uint16_t)(p.y-delta(q15[(uint8_t)(angle+192)],r16(b+0x22)));
                if(abs16(p.x)<0x1bd0)break;
                ticks=(uint16_t)(ticks-1);if(!ticks)break;
                phase=(phase+1)&3u;if(!phase)angle=addbyte(angle,(b[0x82]&0x80)?1:255);
            }
        }else{
            for(;;){
                ticks=(uint16_t)(ticks-1);if(!ticks)break;
                p.x=(uint16_t)(p.x-r16(b+0x24));p.y=(uint16_t)(p.y-r16(b+0x28));
                if(abs16(p.x)<0x1bd0)break;
            }
        }
        w16(c+0x16,p.x);w16(c+0x18,p.y);w16(c+0x1e,ticks);
        uint16_t height=predict_height(b,ticks);w16(c+0x1a,height);c[3]=0x10;
        powergoal_keeper_point result={height,p.x};return result;
    }
    if(!near_goal(end.x,end.y))goto rejected;
    if(((b[0]>>6)&1)==(a[0]&1)){c[3]=0;return end;}
    ticks=total;
    do{ticks=(uint16_t)(ticks-1);}while(ticks&&s16(predict_height(b,ticks))<0x3d0);
    if(s16(ticks)>=12){
        w16(c+4,ticks);uint16_t steps=(uint16_t)(total-ticks);
        if(b[0x82])p=reverse_curve(b,end,total,steps?steps:0x10000u,q15);
        else{p.x=(uint16_t)(end.x-(uint32_t)r16(b+0x24)*(steps?steps:0x10000u));p.y=(uint16_t)(end.y-(uint32_t)r16(b+0x28)*(steps?steps:0x10000u));}
        if(near_goal(p.x,p.y)){c[3]=2;return p;}
    }
    ticks=total;
    do{ticks=(uint16_t)(ticks-1);}while(ticks&&s16(predict_height(b,ticks))<0x1c0);
    w16(c+4,ticks);
    uint16_t steps=(uint16_t)(total-ticks);
    if(b[0x82])p=reverse_curve(b,end,total,steps?steps:0x10000u,q15);
    else{p.x=(uint16_t)(end.x-(uint32_t)r16(b+0x24)*(steps?steps:0x10000u));p.y=(uint16_t)(end.y-(uint32_t)r16(b+0x28)*(steps?steps:0x10000u));}
    if(near_goal(p.x,p.y)){c[3]=1;return p;}
    w16(c+4,total);c[3]=0;return end;
rejected:
    c[3]=0xff;w16(c+4,total);return end;
}
static void curve_target(uint8_t *ram,uint8_t *a,uint8_t *c,const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *b=ptr(ram,BALL);uint16_t ticks=r16(c+0x1e);
    if(s16(ticks)>60){ticks=60;w16(c+0x1e,ticks);}
    uint16_t x=r16(b+6),y=r16(b+8),angle=r16(b+0x20);unsigned phase=0;
    for(unsigned n=0;n<=(unsigned)ticks;n++){
        x=(uint16_t)(x+delta(q15[(uint8_t)angle],r16(b+0x22)));
        y=(uint16_t)(y+delta(q15[(uint8_t)(angle+192)],r16(b+0x22)));
        phase=(phase+1)&3u;if(!phase)angle=addbyte(angle,b[0x82]<128?1:255);
    }
    w16(c+0x16,x);w16(c+0x18,y);
    powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(x-r16(a+6)),(uint16_t)(y-r16(a+8)),rom,q15);
    w16(a+0x5e,p.angle);w16(c+0x1c,p.distance);
}
/* Shared original23056..23138. Its incoming D0 differs between22eea's
 * predicted height and231ce's signed timing deficit; do not recompute it. */
static void fallback_intercept_plan(uint8_t *a,uint8_t *c,const uint8_t *rom,uint16_t incoming)
{
    uint16_t height=(uint16_t)(incoming-0x180u),jump=0,move;
    if(s16(incoming)>0x180 && s16(height)<=0xef){jump=1;while(s16(height)>=s16(r16(rom+0x22820+(jump-1u)*2u)))jump++;}
    w16(c+0x24,jump);
    uint16_t remainder=(uint16_t)(r16(c+0x1c)-(uint16_t)(jump*r16(a+0xfa)));
    if(s16(remainder)>=0){
        move=udiv(remainder,r16(a+0x40));w16(c+0x20,move);
        uint16_t wait=(uint16_t)(r16(c+0x1e)-(uint16_t)(move+jump));
        if(s16(wait)>=0){w16(c+0x22,wait);c[3]=0x41;return;}
    }else{
        w16(c+0x20,0);uint16_t wait=(uint16_t)(r16(c+0x1e)-jump);
        if(s16(wait)>=0){w16(c+0x22,wait);w16(c+0x26,udiv(r16(c+0x1c),jump));c[3]=0x42;return;}
    }
    move=(uint16_t)(udiv(r16(c+0x1c),r16(a+0xfa))-jump);
    if(s16(move)>=0){
        w16(c+0x20,move);uint16_t wait=(uint16_t)(r16(c+0x1e)-(uint16_t)(move+jump));
        if(s16(wait)>=0){w16(c+0x22,wait);c[3]=0x43;return;}
    }
    w16(c+0x22,0);uint16_t ticks=r16(c+0x1e);w16(c+0x20,s16(ticks)>=30?(uint16_t)(ticks-30):0);c[3]=0x44;
}
void powergoal_keeper_plan(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,uint32_t context_address,
    const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    c[0x37]=c[0x33]=c[0x36]=0;int ahead;
    powergoal_keeper_point p=intercept(ram,a,rom,q15,&ahead);
    if(!ahead&&extend_goal(b,&p)<0){c[3]=0x48;return;}
    w16(c+0x16,p.x);w16(c+0x18,p.y);
    if(s16(r16(b+0x2c))<16)c[0x36]=1;
    if(s16(r16(b+10))>=0x150)c[0x36]=0;
    uint16_t ax=abs16(p.x);
    if(ax<0x1800){c[3]=0x48;return;}
    if(ax>=0x1c00){extend_goal(b,&p);w16(c+0x16,p.x);w16(c+0x18,p.y);}
    if(p.y>=0x1580||p.y<0xa80){c[3]=0x48;return;}
    powergoal_keeper_polar polar=powergoal_keeper_geometry(ram,(uint16_t)(p.x-r16(a+6)),(uint16_t)(p.y-r16(a+8)),rom,q15);
    w16(a+0x5e,polar.angle);w16(c+0x1c,polar.distance);
    polar=powergoal_keeper_geometry(ram,(uint16_t)(p.x-r16(b+6)),(uint16_t)(p.y-r16(b+8)),rom,q15);
    uint16_t ticks=udiv(polar.distance,r16(b+0x22));w16(c+0x1e,ticks);
    if(b[0x82]&&!c[0x36]){
        curve_target(ram,a,c,rom,q15);
        if(!near_goal(r16(c+0x16),r16(c+0x18))){c[3]=0x48;return;}
        ticks=r16(c+0x1e);
    }
    uint16_t move=udiv(r16(c+0x1c),r16(a+0x40)),jump=0,height;
    w16(c+0x20,move);
    if(s16(ticks)>=s16(move)){
        height=predict_height(b,ticks);w16(c+0x1a,height);
        if(s16(height)>0x1a0){
            height=(uint16_t)(height-0x220);
            if(s16(height)<=0x1f0){jump=1;while(s16(height)>=s16(r16(rom+0x227e6+(jump-1u)*2u)))jump++;}
        }
        w16(c+0x24,jump);
        uint16_t need=(uint16_t)(jump+move);
        if(s16(ticks)>=s16(need)){w16(c+0x22,(uint16_t)(ticks-need));c[3]=0x40;return;}
    }
    height=predict_height(b,r16(c+0x1e));w16(c+0x1a,height);
    fallback_intercept_plan(a,c,rom,height);
}
void powergoal_keeper_lofted_intercept_plan(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint32_t context_address,const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    c[0x37]=0;c[0x33]=1;
    powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(c+0x16)-r16(a+6)),(uint16_t)(r16(c+0x18)-r16(a+8)),rom,q15);
    w16(a+0x5e,p.angle);w16(c+0x1c,p.distance);
    p=powergoal_keeper_geometry(ram,(uint16_t)(r16(c+0x16)-r16(b+6)),(uint16_t)(r16(c+0x18)-r16(b+8)),rom,q15);
    uint16_t ticks=udiv(p.distance,r16(b+0x22));w16(c+0x1e,ticks);
    uint16_t move=udiv(r16(c+0x1c),r16(a+0x40)),height=r16(c+0x1a),jump=0;
    w16(c+0x20,move);
    if(s16(height)>0x180){
        height=(uint16_t)(height-0x180);
        if(s16(height)<=0x220){jump=1;while(s16(height)>=s16(r16(rom+0x227e6+(jump-1u)*2u)))jump++;}
    }
    w16(c+0x24,jump);uint16_t need=(uint16_t)(jump+move),remaining=(uint16_t)(ticks-need);
    if(s16(ticks)<s16(need)){fallback_intercept_plan(a,c,rom,remaining);return;}
    w16(c+0x22,remaining);c[3]=0x40;
}

static void emit(powergoal_keeper_result *out,uint16_t kind,uint16_t id)
{
    powergoal_keeper_event *e=&out->events[out->event_count++];
    e->kind=kind;e->id=id;
}
static void render(powergoal_keeper_result *out,powergoal_keeper_render event)
{
    if(!event.requested)return;
    powergoal_keeper_event *e=&out->events[out->event_count++];
    e->kind=POWERGOAL_KEEPER_RENDER;e->id=event.graphic_id;e->p1=event.render_word;
    e->p2=event.projected_x;e->p3=event.projected_y;e->p4=event.draw_word_50;e->address=event.sort_word_52;
}
static void body_render(powergoal_keeper_result *out,const uint8_t *a,
    powergoal_keeper_render image,uint32_t source)
{
    if(image.requested&&(out->reserved&POWERGOAL_KEEPER_BODY_STATE_ENABLED)){
        if(out->event_count+2u<=sizeof(out->events)/sizeof(out->events[0])){
            unsigned index=out->event_count++;
            powergoal_keeper_event *e=&out->events[index];e->kind=POWERGOAL_KEEPER_RENDER_STATE;
            e->id=(uint16_t)(index+1u);e->p1=r16(a+6);e->p2=r16(a+8);e->p3=r16(a+10);e->address=source;
        }else out->reserved|=POWERGOAL_KEEPER_BODY_STATE_TRUNCATED;
    }
    render(out,image);
}
static void animation(powergoal_keeper_result *out,uint8_t *a,const uint8_t *rom)
{ body_render(out,a,powergoal_keeper_animation_tick(a,rom),0x228e2); }
static void reset_animation(uint8_t *a) { w16(a+0x58,0xffff);w16(a+0x5a,0); }
static void sequence(uint8_t *ram,uint8_t *a,uint32_t near,uint32_t middle,uint32_t far)
{ uint16_t lod=r16(ram+0xfc48);w32(a+0xe6,lod==0?near:(lod==1?middle:far)); }
static void standing(uint8_t *ram,uint8_t *a) { sequence(ram,a,0x218ac,0x218bc,0x218cc); }
static void publish_match5(uint8_t *ram,powergoal_keeper_result *out)
{
    if(!r16(ram+0x10090)){
        w16(ram+0x106ea,0);w16(ram+0x10090,5);emit(out,POWERGOAL_KEEPER_MATCH_WAKE,0x21);
    }
}
static void match5(uint8_t *ram,powergoal_keeper_result *out)
{ emit(out,POWERGOAL_KEEPER_TASK_STOP,0x1f);publish_match5(ram,out); }
static int human_team(uint8_t *ram,const uint8_t *a) { return ptr(ram,r32(a+0x66))[0x16]!=0; }
static void keeper_stats(uint8_t *ram,uint8_t *a,const uint8_t *rom)
{
    uint16_t index;
    if(ram[0x139de]&&ram[0x13a5e])index=7;
    else if(human_team(ram,a)){
        w16(a+0x40,26);w16(a+0xfa,31);a[0x47]=88;a[0xfc]=72;return;
    }else index=r16(ram+0x11b9c)&31u;
    const uint8_t *t=rom+0x1fb1e +index*8u;
    w16(a+0x40,r16(t));w16(a+0xfa,r16(t+2));a[0x47]=(uint8_t)r16(t+4);a[0xfc]=(uint8_t)r16(t+6);
}
powergoal_keeper_result powergoal_keeper_release(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint32_t context_address,uint32_t entry,const uint8_t *rom)
{
    powergoal_keeper_result out={0};uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address);
    if(entry!=0x1f978&&entry!=0x1f9cc){out.external_entry=entry;return out;}
    ram[0x1033b]=0xff;emit(&out,POWERGOAL_KEEPER_SOUND_STOP,0xa8);
    emit(&out,POWERGOAL_KEEPER_TASK_RESUME,0x1f);emit(&out,POWERGOAL_KEEPER_SOUND,entry==0x1f978?0x5b:0x7c);
    uint16_t distance=r16(c+0x2c),speed=0x30;
    if(human_team(ram,a)){ram[0x1079c]=0;distance=entry==0x1f978?0x1000:0x1800;if(entry==0x1f9cc)speed=0x40;}
    int16_t q14[256];for(unsigned i=0;i<256;i++)q14[i]=(int16_t)s16(r16(rom+0x228a+i*2u));
    out.external_entry=entry==0x1f978?
        powergoal_throw_to_distance(ram,actor_address,r16(a+0x5e),distance,speed,q14):
        powergoal_kick_to_distance(ram,actor_address,r16(a+0x5e),distance,speed,q14);
    out.next_entry=r32(a+0xde);return out;
}
static int release_call(uint8_t *ram,uint32_t actor_address,uint32_t context_address,
    uint32_t entry,const uint8_t *rom,powergoal_keeper_result *out)
{
    powergoal_keeper_result r=powergoal_keeper_release(ram,actor_address,context_address,entry,rom);
    for(unsigned i=0;i<r.event_count;i++)out->events[out->event_count++]=r.events[i];
    out->external_entry=r.external_entry;return r.external_entry!=0;
}
static void select_animation(uint8_t *ram,uint8_t *a,uint32_t entry)
{ (void)powergoal_keeper_select_animation(a,entry,r16(ram+0xfc48)); }
static int plain_animation(powergoal_keeper_result *out,uint8_t *a,const uint8_t *rom)
{
    uint16_t before=r16(a+0x5a);
    body_render(out,a,powergoal_keeper_animation_plain_tick(a,rom),0x22996);
    /* Return N of0x22996, which callers test directly. A zero terminator
     * ends with MOVE.W #ffff,+58; other exits leave the countdown's N. */
    return (!before&&r16(a+0x58)==0xffff)||s16(r16(a+0x5a))<0;
}
static void held_control(uint8_t *ram,uint8_t *a,uint8_t *c)
{
    w16(ram+0x1077a,r16(a+0x5e)&0xfeu);
    uint8_t buttons=a[0x28],target=a[0x5f];
    if(!(buttons&1))target=(a[0]&1)?0x10:0x70;
    else if(!(buttons&2))target=(a[0]&1)?0xf0:0x90;
    else if(!(buttons&4))target=0;
    else if(!(buttons&8))target=128;
    if(target!=a[0x5f])a[0x5f]=(uint8_t)(a[0x5f]+(((uint8_t)(a[0x5f]-target)&0x80)?1:-1));
    if(a[0]&1){if(a[0x5f]<128){if(a[0x5f]>64)a[0x5f]=64;}else if(a[0x5f]<192)a[0x5f]=192;}
    else{if(a[0x5f]<128){if(a[0x5f]<64)a[0x5f]=64;}else if(a[0x5f]>192)a[0x5f]=192;}
    if(!(buttons&16))c[0x34]=1;else if(!(buttons&32))c[0x34]=2;
}
static void aim_ui(uint8_t *ram,uint8_t *a,uint8_t *c,powergoal_keeper_result *out)
{
    w16(ram+0x1077a,r16(a+0x5e)&0xfeu);w16(ram+0x10778,r16(c+0x14));
    w16(ram+0x1078e,r16(a+6));w16(ram+0x10790,r16(a+8));
    uint16_t count=(uint16_t)(r16(ram+0x10778)/12u);
    w16(ram+0x1079a,count);w16(ram+0x10796,count);w16(ram+0x10798,12);
    ram[0x1079d]=0xff;ram[0x1079c]=0xff;w16(ram+0x10794,0);
    emit(out,POWERGOAL_KEEPER_TASK_CREATE,7);out->events[out->event_count-1].address=0x1091a;
}
/* Shared original213de..214f2 contact body. The two real entry prefixes
 * select distinct rectangle/height contracts before these common guards. */
static powergoal_keeper_result contact_window(uint8_t *ram,uint32_t actor_address,
    uint32_t context_address,const uint8_t *rect,uint16_t height_limit)
{
    powergoal_keeper_result out={0};uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    w16(a+0xf2,height_limit);
    c[0x35]=0;
    if(r16(ram+0x10090)||(b[0]&1)||(a[0]&0x20)||ram[0x10126]||(b[0]&0x80)||(a[1]&0x40))return out;
    uint16_t height=(uint16_t)(r16(b+10)-r16(a+10));
    if(s16(height)>=s16(r16(a+0xf2)))return out;
    uint16_t x=(uint16_t)(r16(b+6)-r16(a+6)+r16(rect));
    uint16_t y=(uint16_t)(r16(b+8)-r16(a+8)+r16(rect+4));
    if(x>=r16(rect+2)||y>=r16(rect+6))return out;
    if(((b[0]>>6)&1)!=(a[0]&1)){out.original_result=0xffff;return out;}
    if(s16(r16(b+10))>0x60||s16(r16(b+0x22))>=0x38){
        emit(&out,POWERGOAL_KEEPER_SOUND,0x6b);w32(ram+0x11b8e,actor_address);
        a[1]&=0xbf;b[0]&=0x7f;a[0]|=0x20;
        out.external_entry=0x2b0f0;out.external_d0=addbyte(r16(b+0x20),128);out.external_d1=0x100;out.external_d2=16;
    }else{
        c[0x35]=1;w32(ram+0x11b8e,actor_address);ptr(ram,r32(ram+0x11b8a))[1]&=0xbf;
        a[1]&=0xbf;b[0]&=0x7f;a[0]|=0x20;
        emit(&out,POWERGOAL_KEEPER_SOUND,0x7c);
        out.external_entry=0x2b01e;out.external_d0=(a[0]&1)?0:128;out.external_d1=0x1800;out.external_d2=0x40;
    }
    return out;
}
powergoal_keeper_result powergoal_keeper_contact(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint32_t context_address,const uint8_t *rom)
{
    const uint8_t *b=ptr(ram,BALL),*rect=rom+0x214f4;
    if(!(b[0]&0x80)){rect+=8;if(r16(b+0x22)>40)rect+=8;}
    return contact_window(ram,actor_address,context_address,rect,0x220);
}
static int contact_result(powergoal_keeper_result c,powergoal_keeper_result *out)
{
    for(unsigned i=0;i<c.event_count;i++)out->events[out->event_count++]=c.events[i];
    out->original_result=c.original_result;
    if(c.external_entry){out->external_entry=c.external_entry;out->external_d0=c.external_d0;out->external_d1=c.external_d1;out->external_d2=c.external_d2;return -1;}
    return c.original_result!=0;
}
static int contact(uint8_t *ram,uint32_t actor_address,uint32_t context_address,const uint8_t *rom,
    powergoal_keeper_result *out)
{ return contact_result(powergoal_keeper_contact(ram,actor_address,context_address,rom),out); }
/* Original213ce: fixed dive rectangle2150c and height200, then213de. */
static int diving_contact(uint8_t *ram,uint32_t actor_address,uint32_t context_address,
    const uint8_t *rom,powergoal_keeper_result *out)
{ return contact_result(contact_window(ram,actor_address,context_address,rom+0x2150c,0x200),out); }
powergoal_keeper_result powergoal_keeper_deflect(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,uint32_t context_address,const uint8_t *rom)
{
    powergoal_keeper_result out={0};uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    uint16_t angle,distance,speed;const uint8_t seed=ram[0x8115];
    emit(&out,POWERGOAL_KEEPER_SOUND,0x89);a[1]&=0xbf;w32(ram+0x11b8e,actor_address);a[0]|=0x20;
    if(c[0x32]){
        angle=addbyte(addbyte(r16(a+0xf0),(uint8_t)-15),(uint8_t)(seed&31u));
        distance=0xa00;speed=(uint16_t)(24+(seed&15u));
    }else{
        w16(ram+0x10836,16);
        if(c[3]<0x41u){
            w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+0x300u));
            const uint8_t spread=seed&63u;
            uint8_t direction_byte=(uint8_t)(((a[0]&1)?0:64)-31+spread);
            if(!(a[0]&1)){
                if((int8_t)direction_byte>=0&&(int8_t)direction_byte<64)direction_byte=(uint8_t)(64+spread);
                else if((int8_t)direction_byte> -64)direction_byte=(uint8_t)(192-spread);
            }else{
                if((int8_t)direction_byte>=0&&(int8_t)direction_byte>64)direction_byte=(uint8_t)(64-spread);
                else if((int8_t)direction_byte< -64)direction_byte=(uint8_t)(192+spread);
            }
            angle=direction_byte;distance=0x700;speed=(uint16_t)(32+(seed&7u));
        }else{
            angle=(uint8_t)(((a[0]&1)?0:128)-31+(seed&63u));
            distance=s16(r16(b+0x22))>24?0x600:0x400;speed=(uint16_t)(24+(seed&7u));
        }
    }
    emit(&out,POWERGOAL_KEEPER_SOUND,0x6b);w32(ram+0x11b8e,actor_address);
    int16_t q14[256];for(unsigned i=0;i<256;i++)q14[i]=(int16_t)s16(r16(rom+0x228a+i*2u));
    out.external_entry=powergoal_deflect_ball(ram,angle,distance,speed,q14);
    out.next_entry=r32(a+0xde);return out;
}
/* Original21770: the deflection recovery places the free ball once at the
 * facing offset, preserving the original symmetric signed-X clamp. */
static void deflect_offset(uint8_t *ram,const uint8_t *a,const uint8_t *rom)
{
    uint8_t *b=ptr(ram,BALL);const unsigned index=r16(a+0xec)&7u;
    uint16_t x=(uint16_t)(r16(a+6)+r16(rom+0x217be +index*4u));
    uint16_t magnitude=abs16(x);if(magnitude>0x1c00u)magnitude=0x1c00u;
    w16(b+6,s16(x)<0?(uint16_t)(0u-magnitude):magnitude);
    w16(b+8,(uint16_t)(r16(a+8)+r16(rom+0x217c0+index*4u)));w16(b+10,r16(a+10));
}
/* Original21872: another actor's new possession advances the recoil timer
 * three extra updates and reduces the retained reaction speed. */
static void deflect_takeover(uint8_t *ram,uint8_t *c,uint32_t actor_address)
{
    if(!(ram[BALL-BASE]&0x80)||r32(ram+0x11b8a)==actor_address)return;
    if(s16(r16(c+0x26))>=4)w16(c+0x26,(uint16_t)(r16(c+0x26)-4));
    w16(c+0x12,(uint16_t)(r16(c+0x12)+3));
}
/* Original21514..2162c: the jump's body and deflection variant depend
 * on the live ball-angle byte, team, LOD and existing random byte408115.
 * Team0 uses unsigned carry; team1 uses signed BLT after byte wrapping. */
static void jump_select(uint8_t *ram,uint8_t *a,uint8_t *c)
{
    const uint8_t angle=ptr(ram,BALL)[0x21];
    int directed=(a[0]&1)?(int8_t)(uint8_t)(angle-32u)>=64:(uint8_t)(angle+32u)<64u;
    if(ram[0x8115]&7u)directed=0;
    c[0x32]=(uint8_t)directed;
    if(directed)sequence(ram,a,0x21f8c,0x21fac,0x21fac);
    else sequence(ram,a,0x21f74,0x21f80,0x21f80);
}
/* Original1fa78..1fa96. SUB.B selects the signed half-circle, including
 * its exact128 tie; only the facing low byte changes, never the high byte. */
static void approach_turn(uint8_t *a,uint8_t target)
{
    uint8_t current=a[0x5f];if(current==target)return;
    a[0x5f]=(uint8_t)(current+(((uint8_t)(current-target)&128u)?1:-1));
}
/* Original1fcda, including its asymmetric clamp (negative X only). */
static void ball_offset_table(uint8_t *ram,const uint8_t *a,const uint8_t *rom,uint32_t table)
{
    uint8_t *b=ptr(ram,BALL);uint16_t index=r16(a+0xec)&7u;
    uint16_t x=(uint16_t)(r16(a+6)+r16(rom+table+index*4u));
    uint16_t y=(uint16_t)(r16(a+8)+r16(rom+table+2u+index*4u));
    w16(b+6,x);w16(b+8,y);
    if(s16(x)<0){uint16_t mag=abs16(x);if(mag>0x1c00)mag=0x1c00;w16(b+6,(uint16_t)(0u-mag));}
}
static void ball_offset(uint8_t *ram,uint8_t *a,const uint8_t *rom)
{ ball_offset_table(ram,a,rom,0x1e72c); }
/* Original1fa2e predicts33 word additions using the same Q15 rounding as
 *23448. Original22b32 accepts the predicted position with difficulty/team
 * and global-mode-dependent X limits; no actor movement happens here. */
static int dive_position_allowed(uint8_t *ram,const uint8_t *a,const uint8_t *c,const int16_t q15[256])
{
    uint8_t angle=(uint8_t)r16(a+0x5e);uint16_t speed=r16(c+0x26);
    uint16_t x=(uint16_t)(r16(a+6)+33u*delta(q15[angle],speed));
    uint16_t y=(uint16_t)(r16(a+8)+33u*delta(q15[(uint8_t)(angle+192)],speed));
    uint16_t lower=((s16(r16(ram+0x11b9c))>=10&&!human_team(ram,a))||(ram[0xf7b5]&64))?0x1700:0x1800;
    return abs16(x)>=lower&&abs16(x)<=0x1c00&&s16(y)>=0x700&&s16(y)<=0x1900;
}
static void ground_shadow(powergoal_keeper_result *out,const uint8_t *a)
{
    powergoal_keeper_event *e=&out->events[out->event_count++];
    e->kind=POWERGOAL_KEEPER_GROUND_SHADOW;e->id=0x3d5;e->p1=r16(a+6);e->p2=r16(a+8);
}
static void dive_height(uint8_t *ram,uint8_t *a,const uint8_t *c,const uint8_t *rom,powergoal_keeper_result *out)
{
    if(!c[0x36]){
        /* Original22816+10+signed(counter)*2, including the boundary word
         * at2285c when the original saturated counter reaches30. */
        w16(a+10,r16(rom+0x22820+s16(r16(c+0x12))*2));return;
    }
    w16(a+10,0);
    if(ram[0x8115]&1){
        powergoal_keeper_event *e=&out->events[out->event_count++];e->kind=POWERGOAL_KEEPER_EFFECT;
        e->id=0;e->p1=r16(a+6);e->p2=r16(a+8);e->p3=r16(a+10);
    }
}
static void claim(uint8_t *ram,uint32_t actor_address)
{ powergoal_claim_ball(ram,actor_address);ram[0x1015d]=0xff; }
static void clear_ownership(uint8_t *a,uint8_t *b) { a[1]&=0xbf;b[0]&=0x7f; }
static void continuation(uint8_t *a,uint32_t entry) { w32(a+0xde,entry); }
static void change(uint8_t *a,uint16_t state,uint32_t entry) { w16(a+0xe2,state);continuation(a,entry); }
static int extended_inside(uint16_t x) { return abs16((uint16_t)(abs16(x)+0x100))<=0x1c00; }

powergoal_keeper_result powergoal_keeper_continue(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,uint32_t entry,const uint8_t *rom,const int16_t q15[256])
{
    powergoal_keeper_result out={0};uint8_t *a=ptr(ram,actor_address),*c=ptr(ram,context_address),*b=ptr(ram,BALL);
    int hit,deflect_immediate=0;uint16_t state;
    switch(entry){
    case 0x1bf5c:goto initial;
    case 0x1bf86:goto normal_init;
    case 0x1bfa8:goto normal;
    case 0x1c04c:goto n04c;
    case 0x1c06c:change(a,4,0x1c07c);goto done;
    case 0x1c07c:goto n07c;
    case 0x1c09a:goto n09a;
    case 0x1c0c2:goto n0c2;
    case 0x1c120:change(a,2,0x1c130);goto done;
    case 0x1c130:goto n130;
    case 0x1c1ae:change(a,13,0x1c1be);goto done;
    case 0x1c1be:goto n1be;
    case 0x1c23a:goto n23a;
    case 0x1c29c:goto n29c;
    case 0x1c2e6:goto tracking;
    case 0x1c366:continuation(a,0x1bfa8);goto done;
    case 0x1c370:goto reaction_init;
    case 0x1c3d4:goto moving;
    case 0x1c43a:goto m43a;
    case 0x1c45a:goto m45a;
    case 0x1c4d8:goto m4d8;
    case 0x1c54e:goto m54e;
    case 0x1c582:goto move_end;
    case 0x1c598:goto waiting;
    case 0x1c652:goto w652;
    case 0x1c6ce:goto m54e;
    case 0x1c706:goto wait_end;
    case 0x1c714:goto ready_init;
    case 0x1c7ae:goto ready;
    case 0x1c7e6:goto ready_jump;
    case 0x1c814:goto r814;
    case 0x1c82a:goto r82a;
    case 0x1c89e:goto r89e;
    case 0x1c8ba:goto catch_init;
    case 0x1c956:goto ready_end;
    case 0x1c964:goto catch_init;
    case 0x1ca34:goto catching;
    case 0x1cace:goto outside_catch_init;
    case 0x1cb66:goto outside_catch;
    case 0x1cbbc:goto outside_catch_end;
    case 0x1cc36:goto dive_guard_upper;
    case 0x1cc52:goto dive_guard_lower;
    case 0x1cc6e:goto dive_guard_team;
    case 0x1cc90:goto dive_init;
    case 0x1cce6:goto diving_catch;
    case 0x1cddc:goto dive_held;
    case 0x1ce02:goto dive_held_match;
    case 0x1ce38:goto dive_held_position;
    case 0x1ce72:goto dive_counter;
    case 0x1ceb0:goto dive_held_getup_init;
    case 0x1cecc:goto dive_held_getup;
    case 0x1cee4:goto dive_held_getup_end;
    case 0x1cf08:goto diving_deflect_init;
    case 0x1cf1a:goto diving_deflect;
    case 0x1cfc6:goto jump_init;
    case 0x1cfd4:goto jumping;
    case 0x1d018:goto jump_move;
    case 0x1d02a:goto jump_timer;
    case 0x1d032:goto jump_end;
    case 0x1d04c:goto deflect_getup_init;
    case 0x1d050:goto jump_draw;
    case 0x1cbd0:goto deflect_init;
    case 0x1cbea:goto deflect_moving;
    case 0x1cd94:goto deflect_getup_init;
    case 0x1cdb4:goto deflect_getup;
    case 0x1cdc8:goto deflect_getup_end;
    case 0x1de34:goto after_deflect_init;
    case 0x1de46:goto after_deflect;
    case 0x1deaa:goto after_deflect_shot;
    case 0x1deda:goto after_deflect_lofted;
    case 0x1df32:goto after_deflect_owned;
    case 0x1df4a:goto after_deflect_target;
    case 0x1df94:goto after_deflect_flight_target;
    case 0x1dfcc:goto after_deflect_human;
    case 0x1dfe4:change(a,20,0x1dff4);goto done;
    case 0x1e18e:goto return_init;
    case 0x1e1a0:goto returning;
    case 0x1e234:goto return_shot;
    case 0x1e266:goto return_lofted;
    case 0x1e296:goto return_plan;
    case 0x1e2d0:goto return_chase;
    case 0x1e312:goto return_target;
    case 0x1e364:goto approach_init;
    case 0x1e384:goto approaching;
    case 0x1e3f6:goto approach_contact_end;
    case 0x1e40c:goto approach_stopped;
    case 0x1e42a:goto approach_owned;
    case 0x1e48c:goto approach_claimed;
    case 0x1e4a8:goto approach_other_owner;
    case 0x1e4c0:goto approach_target;
    case 0x1e516:continuation(a,0x1e384);goto done;
    case 0x1e520:goto approach_catch_init;
    case 0x1e5ac:goto approach_catching;
    case 0x1e5f6:continuation(a,0x1e60a);goto done;
    case 0x1e600:emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);goto held_init;
    case 0x1e60a:goto held_init;
    case 0x1e66c:publish_match5(ram,&out);goto held_setup;
    case 0x1e674:goto held_setup;
    case 0x1e74c:goto held_a_init;
    case 0x1e760:goto held_a;
    case 0x1e7e0:goto held_b_init;
    case 0x1e7ea:goto held_b;
    case 0x1e86a:goto bounce_init;
    case 0x1e878:goto bouncing;
    case 0x1e93c:goto held_plain;
    case 0x1e9e8:goto throw_init;
    case 0x1ea2a:goto throwing;
    case 0x1eab0:goto throw_recovery;
    case 0x1eac2:goto throw_recovering;
    case 0x1eb16:goto kick_init;
    case 0x1eb5c:goto kicking;
    case 0x1ec00:goto kick_recovery;
    case 0x1ec0e:goto kick_recovering;
    default:out.external_entry=entry;goto done;
    }
initial:
    reset_animation(a);a[1]|=0x20;w16(c+0x2c,0x1200);w16(a+4,0);change(a,1,0x1bf86);goto done;
normal_init:
    reset_animation(a);a[0]&=0x7f;keeper_stats(ram,a,rom);
    if(!r16(ram+0x10090))w16(c+0x2e,0);
    c[0]=0;a[0]&=0xdf;
normal:
    if(c[0])sequence(ram,a,0x218dc,0x218f8,0x21914);else standing(ram,a);
    w16(a+0xec,quantize(r16(a+0x70)));animation(&out,a,rom);
    if(r16(ram+0x10090))w16(c+0x2e,r16(ram+0xe860)&(s16(r16(ram+0x11b9c))>15?31:63));
    if(r16(ram+0x10090)==2){change(a,10,0x1c04c);goto done;}
n04c:
    if(b[0]&1){change(a,(b[0]&2)?3:4,(b[0]&2)?0x1c06c:0x1c07c);goto done;}
n07c:
    if(r16(ram+0x10090)==3&&ram[0x107a2]){change(a,14,0x1c09a);goto done;}
n09a:
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;if(hit)claim(ram,actor_address);
    if(c[0x35]){change(a,7,0x1c0c2);goto done;}
n0c2:
    if(b[6]&&((b[6]>=128)!=(a[0]&1)))goto tracking;
    if(!r16(ram+0x10090)&&r16(c+0x2e)){w16(c+0x2e,(uint16_t)(r16(c+0x2e)-1));goto tracking;}
    if((b[0]&16)&&abs16(r16(b+6))<=0x1c00){
        powergoal_keeper_plan(ram,actor_address,context_address,rom,q15);
        if(c[3]==0x48)change(a,10,0x1c120);else change(a,2,0x1c130);goto done;
    }
n130:
    if(b[0]&32){
        powergoal_keeper_point target=powergoal_keeper_lofted_plan(ram,actor_address,context_address,q15);
        w16(c+6,target.x);w16(c+8,target.y);
        if(c[3]==0xff){change(a,12,0x1c15c);goto done;}
        if(c[3]>=16u && c[3]<128u){
            powergoal_keeper_lofted_intercept_plan(ram,actor_address,context_address,rom,q15);
            change(a,2,0x1c178);goto done;
        }
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(target.x-r16(a+6)),(uint16_t)(target.y-r16(a+8)),rom,q15);
        uint16_t ticks=r16(c+4);if(c[3]==2u)ticks=(uint16_t)(ticks-12u);
        uint16_t distance=(uint16_t)(s16(r16(a+0x40))*s16(ticks));
        if(p.distance>distance)change(a,12,0x1c1ae);
        else change(a,13,0x1c1be);
        goto done;
    }
n1be:
    if(a[1]&0x40){
        if(!r16(ram+0x10090)){match5(ram,&out);continuation(a,0x0d01e600);goto done;}
        reset_animation(a);standing(ram,a);animation(&out,a,rom);clear_ownership(a,b);w16(a+0xe2,1);
    }
n23a:
    if(r16(ram+0x10090))goto tracking;
    if((b[0]&0x80)||r16(b+0x22)){
        if(!near_goal(r16(b+6),r16(b+8)))goto tracking;
    }else{
        uint16_t min=0x1800;
        if((s16(r16(ram+0x11b9c))>=10&&!human_team(ram,a))||(ram[0xf7b5]&0x40))min=0x1700;
        if(abs16(r16(b+6))<min||abs16(r16(b+6))>0x1c00||s16(r16(b+8))<0x700||s16(r16(b+8))>0x1900)goto tracking;
    }
    {
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        if(s16(p.distance)>0x600)goto tracking;
    }
    if(!(b[0]&0x80)){change(a,5,0x1c29c);goto done;}
n29c:
    {
        uint8_t *owner=ptr(ram,r32(ram+0x11b8a));
        if((owner[0]&1)==(a[0]&1))goto tracking;
        if(r16(ram+0x10122)==1&&!human_team(ram,a)){
            powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(owner+6)-r16(a+6)),(uint16_t)(r16(owner+8)-r16(a+8)),rom,q15);
            if(s16(p.distance)>0x180)goto tracking;
        }
        change(a,6,0x1c2e6);goto done;
    }
tracking:
    {
        uint8_t *source=(b[0]&0x80)?ptr(ram,r32(ram+0x11b8a)):b;
        powergoal_keeper_point target=powergoal_keeper_target(ram,actor_address,r16(source+6),r16(source+8),rom,q15);
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(target.x-r16(a+6)),(uint16_t)(target.y-r16(a+8)),rom,q15);
        if(p.distance>0x100)c[0]=1;
        if(p.distance<0x20){c[0]=0;w16(a+4,0);}
        if(c[0])powergoal_move_actor(a,p.angle,r16(a+0x40),q15);
        if(c[1]!=c[0])reset_animation(a);
        c[1]=c[0];
        if(human_team(ram,a)&&(ram[0xf7b5]&0x40)){change(a,20,0x1c366);goto done;}
        continuation(a,0x1bfa8);goto done;
    }
reaction_init:
    reset_animation(a);a[0]&=0x5f;w16(c+0x12,r16(c+0x20));
    if(c[0x37]){w16(c+0x12,0);w16(ram+0x10870,r16(c+0x24));if(c[3]==0x40&&!c[0x38])c[3]=0x44;}
    w16(c+10,addbyte(r16(a+0xf0),128));c[0x34]=0;
    if(c[3]!=0x42)w16(c+0x26,(int8_t)c[3]>0x42?r16(a+0xfa):r16(a+0x40));
moving:
    if(!r16(c+0x12)){w16(c+0x12,r16(c+0x22));reset_animation(a);goto waiting;}
    w16(c+0x12,(uint16_t)(r16(c+0x12)-1));sequence(ram,a,0x21930,0x2195c,0x21988);animation(&out,a,rom);
    if(r16(ram+0x10090)==2){change(a,1,0x1c43a);goto done;}
m43a:
    if(!(b[0]&0x30)){change(a,1,0x1c45a);goto done;}
m45a:
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;
    if(hit){
        if(c[0x37]||(!c[0x33]&&(int32_t)((ram[0xe860]&15)+24)<s16(r16(b+0x3e))))goto deflect;
        claim(ram,actor_address);
    }
    if(c[0x35]){change(a,7,0x1c4d8);goto done;}
m4d8:
    if(b[0]&0x30)goto move_end;
    if(!(a[1]&0x40)){change(a,1,0x1c582);goto done;}
    if(r16(ram+0x10090)){
        reset_animation(a);standing(ram,a);animation(&out,a,rom);clear_ownership(a,b);change(a,1,0x1c54e);goto done;
    }
m54e:
    emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);w16(c+0x24,0);match5(ram,&out);goto catch_init;
move_end:
    powergoal_move_actor(a,r16(a+0x5e),r16(c+0x26),q15);continuation(a,0x1c3d4);goto done;
waiting:
    if(!r16(c+0x12)){reset_animation(a);goto ready_init;}
    w16(c+0x12,(uint16_t)(r16(c+0x12)-1));standing(ram,a);
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;
    if(hit){
        if(c[0x37]||(!c[0x33]&&(int32_t)((ram[0xe860]&15)+24)<s16(r16(b+0x3e)))){deflect_immediate=1;goto deflect;}
        claim(ram,actor_address);
    }
    if(c[0x35]){change(a,7,0x1c652);goto done;}
w652:
    if(b[0]&0x30)goto wait_end;
    if(!(a[1]&0x40)){animation(&out,a,rom);change(a,1,0x1c706);goto done;}
    if(!r16(ram+0x10090))goto m54e;
    animation(&out,a,rom);reset_animation(a);standing(ram,a);animation(&out,a,rom);clear_ownership(a,b);change(a,1,0x1c6ce);goto done;
wait_end:
    animation(&out,a,rom);continuation(a,0x1c598);goto done;
ready_init:
    a[0]|=0x80;reset_animation(a);
    if((int8_t)c[3]>0x40)goto dive_guard_upper;
    w16(c+0x26,0);
    if(((b[0]>>6)&1)==(a[0]&1))w16(c+0x24,0);
    if(r16(c+0x24)&&!c[0x33]&&ram[0xe860]>a[0x47])goto jump_init;
    w32(a+0xf6,0x226f2);sequence(ram,a,0x21f34,0x21f44,0x21f44);
ready:
    if(r16(c+0x24))goto ready_jump;
    w16(a+10,0);standing(ram,a);
    goto r814;
ready_jump:
    /* Original227dc+10+signed(counter)*2. Counter24 really reads the
     * following header WORD000e at22816 before the later unsigned timer
     * comparison. The shadow precedes overlay/body/contact and movement;
     * this prefix has no separate yield or stored continuation. */
    out.reserved|=POWERGOAL_KEEPER_BODY_STATE_ENABLED;
    w16(a+10,r16(rom+0x227e6+s16(r16(c+0x12))*2));ground_shadow(&out,a);
    goto r82a;
r814:
    if(c[0x35]){change(a,7,0x1c82a);goto done;}
r82a:
    if(a[1]&0x40)render(&out,powergoal_keeper_ball_overlay(a,rom));
    animation(&out,a,rom);
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;
    if(hit){if(c[0x37])goto deflect;claim(ram,actor_address);}
    powergoal_move_actor(a,r16(a+0x5e),r16(c+0x26),q15);powergoal_bound_field_player(ram,actor_address);
    if(r16(c+0x12)>=24){
        if(c[0x35]){change(a,7,0x1c89e);goto done;}
        goto r89e;
    }
    if(!(a[1]&0x40))goto ready_end;
    if(r16(ram+0x10090)!=0&&r16(ram+0x10090)!=5){clear_ownership(a,b);goto ready_end;}
    if(!c[0x34]){emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);c[0x34]++;w16(b+0x22,0);match5(ram,&out);}
    w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+0x300));w16(b+0x20,r16(a+0x5e));
    w16(a+0xec,quantize(r16(c+10)));ball_offset(ram,a,rom);
    if(!r16(c+0x24)){emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);goto catch_init;}
ready_end:
    w16(c+0x12,(uint16_t)(r16(c+0x12)+1));continuation(a,0x1c7ae);goto done;
r89e:
    if(!(a[1]&0x40)){w16(a+10,0);change(a,12,0x1c8ba);goto done;}
catch_init:
    if(c[0x37]){deflect_immediate=1;goto deflect;}
    a[0]&=0x7f;
    if(c[0x33]||!extended_inside(r16(a+6)))goto outside_catch_init;
    reset_animation(a);w32(a+0xf6,0x226f0);sequence(ram,a,0x21f24,0x21f2c,0x21f2c);
    if(!r16(c+0x24))w16(c+0x12,20);else{w16(c+0x12,0);emit(&out,POWERGOAL_KEEPER_SOUND,0x74);}
    state=addbyte(r16(a+0xf0),128);w16(a+0x5e,state);w16(c+10,state);w16(a+0xec,quantize(state));
catching:
    w16(b+0x22,0);w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+0x100));
    ball_offset(ram,a,rom);render(&out,powergoal_keeper_ball_overlay(a,rom));animation(&out,a,rom);
    if(extended_inside(r16(a+6)))powergoal_move_actor(a,r16(a+0xf0),4,q15);
    if(r16(c+0x12)){
        w16(c+0x12,(uint16_t)(r16(c+0x12)-1));
        powergoal_keeper_event *e=&out.events[out.event_count++];e->kind=POWERGOAL_KEEPER_EFFECT;e->id=0;e->p1=r16(a+6);e->p2=r16(a+8);e->p3=r16(a+10);
        continuation(a,0x1ca34);goto done;
    }
    if(c[0x37])continuation(a,0x1cace);else{w16(a+10,0);continuation(a,0x0d01e60a);}goto done;
outside_catch_init:
    a[0]&=0x7f;reset_animation(a);w32(a+0xf6,0x22780);sequence(ram,a,0x219b4,0x219e0,0x21a0c);
    if(r16(c+0x24))emit(&out,POWERGOAL_KEEPER_SOUND,0x74);
    w16(c+0x12,20);state=(a[0]&1)?0:128;w16(a+0x5e,state);w16(c+10,state);w16(a+0xec,quantize(state));
outside_catch:
    w16(b+0x22,0);w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+0x100));
    ball_offset(ram,a,rom);render(&out,powergoal_keeper_ball_overlay(a,rom));animation(&out,a,rom);
    powergoal_move_actor(a,r16(a+0x5e),16,q15);
    if(!r16(c+0x12))goto outside_catch_end;
    w16(c+0x12,(uint16_t)(r16(c+0x12)-1));continuation(a,0x1cb66);goto done;
outside_catch_end:
    w16(a+10,0);continuation(a,0x0d01e60a);goto done;
dive_guard_upper:
    if(s16(r16(c+0x18))>0x1480){animation(&out,a,rom);change(a,10,0x1cc52);goto done;}
dive_guard_lower:
    if(s16(r16(c+0x18))<0xb80){animation(&out,a,rom);change(a,10,0x1cc6e);goto done;}
dive_guard_team:
    if(((b[0]>>6)&1)==(a[0]&1)){animation(&out,a,rom);change(a,10,0x1cc90);goto done;}
dive_init:
    if(c[3]!=0x42)w16(c+0x26,r16(a+0xfa));
    c[0x31]=0;if(!dive_position_allowed(ram,a,c,q15))c[0x31]++;
    w16(a+0xec,quantize(r16(a+0x5e)));a[0]|=0x80;
    if(ram[0xe860]>a[0xfc]||c[0x31])goto diving_deflect_init;
    reset_animation(a);select_animation(ram,a,0x20312);
diving_catch:
    dive_height(ram,a,c,rom,&out);
    if(a[1]&64)render(&out,powergoal_keeper_ball_plain_overlay(a,rom));
    (void)plain_animation(&out,a,rom);ground_shadow(&out,a);
    hit=diving_contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;if(hit)claim(ram,actor_address);
    deflect_takeover(ram,c,actor_address);
    powergoal_move_actor(a,r16(a+0x5e),r16(c+0x26),q15);powergoal_bound_field_player(ram,actor_address);
    if(r16(c+0x12)<30)goto dive_held;
    if(!(a[1]&64)){w16(a+10,0);continuation(a,0x1cd94);goto done;}
    a[0]&=0x7f;goto dive_held_getup_init;
dive_held:
    if(!(a[1]&64))goto dive_counter;
    if(r16(ram+0x10090)!=0&&r16(ram+0x10090)!=5){clear_ownership(a,b);goto dive_counter;}
dive_held_match:
    if(!c[0x34]){
        emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);emit(&out,POWERGOAL_KEEPER_SOUND,0x89);
        c[0x34]++;w16(b+0x22,0);match5(ram,&out);
    }
dive_held_position:
    ball_offset_table(ram,a,rom,0x1ce90);w16(b+10,(uint16_t)(r16(a+10)+0x80));w16(b+0x20,r16(a+0x5e));
    w16(b+8,(uint16_t)(r16(b+8)+((uint16_t)(r16(c+10)-1u)<=125u?1:-1)));
    if(!r16(c+0x24))goto dive_held_getup_init;
dive_counter:
    w16(c+0x12,s16(r16(c+0x12))<30?(uint16_t)(r16(c+0x12)+1):30);continuation(a,0x1cce6);goto done;
dive_held_getup_init:
    emit(&out,POWERGOAL_KEEPER_SOUND,0x6d);w16(a+10,0);reset_animation(a);select_animation(ram,a,0x20d2c);
dive_held_getup:
    w16(a+4,0);render(&out,powergoal_keeper_ball_plain_overlay(a,rom));
    if(plain_animation(&out,a,rom))goto dive_held_getup_end;
    continuation(a,0x1cecc);goto done;
dive_held_getup_end:
    if(!extended_inside(r16(a+6)))goto outside_catch_init;
    continuation(a,0x0d01e60a);goto done;
diving_deflect_init:
    reset_animation(a);select_animation(ram,a,0x20800);c[0x32]=0;
diving_deflect:
    dive_height(ram,a,c,rom,&out);ground_shadow(&out,a);
    hit=diving_contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;
    if(hit){
        emit(&out,POWERGOAL_KEEPER_SOUND,0x6f);deflect_offset(ram,a,rom);
        powergoal_keeper_result d=powergoal_keeper_deflect(ram,actor_address,context_address,rom);
        for(unsigned i=0;i<d.event_count;i++)out.events[out.event_count++]=d.events[i];
        if(d.external_entry){out.external_entry=d.external_entry;goto done;}
    }
    deflect_takeover(ram,c,actor_address);
    powergoal_move_actor(a,r16(a+0x5e),r16(c+0x26),q15);powergoal_bound_field_player(ram,actor_address);
    if(r16(c+0x12)>=30)goto deflect_getup_init;
    (void)plain_animation(&out,a,rom);
    w16(c+0x12,s16(r16(c+0x12))<30?(uint16_t)(r16(c+0x12)+1):30);continuation(a,0x1cf1a);goto done;
jump_init:
    jump_select(ram,a,c);reset_animation(a);
jumping:
    /* Original227dc+10+signed(counter)*2. Counter24 reads the following
     *22816 header word000e before the original end-of-jump test. */
    w16(a+10,r16(rom+0x227e6+s16(r16(c+0x12))*2));ground_shadow(&out,a);
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;
    if(hit){
        emit(&out,POWERGOAL_KEEPER_SOUND,0x6f);deflect_offset(ram,a,rom);
        powergoal_keeper_result d=powergoal_keeper_deflect(ram,actor_address,context_address,rom);
        for(unsigned i=0;i<d.event_count;i++)out.events[out.event_count++]=d.events[i];
        if(d.external_entry){out.external_entry=d.external_entry;goto done;}
    }
jump_move:
    powergoal_move_actor(a,r16(a+0x5e),r16(c+0x26),q15);powergoal_bound_field_player(ram,actor_address);
jump_timer:
    if(r16(c+0x12)<24)goto jump_draw;
jump_end:
    w16(a+10,0);
    if(r16(ram+0x10090)){change(a,1,0x1d04c);goto done;}
    goto deflect_getup_init;
jump_draw:
    animation(&out,a,rom);w16(c+0x12,(uint16_t)(r16(c+0x12)+1));continuation(a,0x1cfd4);goto done;
approach_init:
    a[0]&=0x5f;
    if(c[3]==2){out.external_entry=0x1ec66;goto done;}
    reset_animation(a);c[2]=0;
approaching:
    if(c[2])sequence(ram,a,0x21894,0x2189c,0x218a4);
    else sequence(ram,a,0x21930,0x2195c,0x21988);
    animation(&out,a,rom);
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;if(hit)claim(ram,actor_address);
approach_contact_end:
    if(c[0x35]){change(a,7,0x1e40c);goto done;}
approach_stopped:
    if(!(b[0]&0x80)&&!r16(b+0x22)){change(a,1,0x1e42a);goto done;}
approach_owned:
    if(!(a[1]&0x40))goto approach_other_owner;
    if(r16(ram+0x10090)){
        reset_animation(a);standing(ram,a);animation(&out,a,rom);clear_ownership(a,b);change(a,1,0x1e48c);goto done;
    }
approach_claimed:
    match5(ram,&out);continuation(a,0x1e520);goto done;
approach_other_owner:
    if(b[0]&0x80){change(a,1,0x1e4c0);goto done;}
approach_target:
    w16(c+10,r16(a+0x70));
    {
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(c+6)-r16(a+6)),(uint16_t)(r16(c+8)-r16(a+8)),rom,q15);
        if(p.distance<0x40){c[2]=1;reset_animation(a);w16(a+0xec,quantize(r16(a+0x70)));}
        else{w16(a+0x5e,p.angle);w16(a+0xec,quantize(p.angle));powergoal_move_actor(a,p.angle,r16(a+0x40),q15);}
        continuation(a,0x1e384);goto done;
    }
approach_catch_init:
    w16(a+4,0);emit(&out,POWERGOAL_KEEPER_SOUND,0x6e);w16(c+0x12,30);reset_animation(a);
    sequence(ram,a,0x21f24,0x21f2c,0x21f2c);w32(a+0xf6,0x226f0);
    state=addbyte(r16(b+0x20),128);w16(a+0x5e,state);w16(b+0x20,state);w16(a+0xec,quantize(state));
approach_catching:
    w16(c+0x12,(uint16_t)(r16(c+0x12)-1));
    if(!r16(c+0x12)){continuation(a,0x1e60a);goto done;}
    w16(b+0x22,0);w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,(uint16_t)(r16(a+10)+0x100));
    approach_turn(a,(a[0]&1)?0:128);
    render(&out,powergoal_keeper_ball_overlay(a,rom));animation(&out,a,rom);continuation(a,0x1e5ac);goto done;
held_init:
    if(r16(ram+0x10090)!=5){
        if(r16(ram+0x10090)){
            reset_animation(a);standing(ram,a);animation(&out,a,rom);
            clear_ownership(a,b);change(a,1,0x1e66c);goto done;
        }
        publish_match5(ram,&out);
    }
held_setup:
    ram[0x1033b]=0;if(ram[0xf7b5]&16)emit(&out,POWERGOAL_KEEPER_SOUND,0xa8);
    w16(c+0x14,240);b[0]|=8;w16(a+4,0);reset_animation(a);
    w16(a+0x5e,(a[0]&1)?0:128);
    w16(b+6,r16(a+6));w16(b+8,r16(a+8));w16(b+10,0x100);w16(b+0x20,r16(a+0x5e));
    w16(c+0x12,20);c[0x34]=0;
    if(human_team(ram,a))aim_ui(ram,a,c,&out);
    else{w16(a+0x5e,(a[0]&1)?0:128);w16(c+0x14,(uint16_t)(60+(r16(ram+0x8114)&63u)));}
    if(!(ram[0x8115]&1))goto held_plain;
held_a_init:
    if(ram[0x8115]&2)goto held_b_init;
    reset_animation(a);
held_a:
    select_animation(ram,a,0x20ab8);b[0]|=8;w16(b+10,0x100);w16(a+0xec,quantize(r16(a+0x5e)));ball_offset(ram,a,rom);
    if(human_team(ram,a)){
        w16(ram+0x1077a,r16(a+0x5e)&0xfeu);
        if(s16(r16(c+0x14))<=180){held_control(ram,a,c);if(c[0x34]==1)goto throw_init;if(c[0x34]==2)goto kick_init;}
    }
    w16(c+0x14,(uint16_t)(r16(c+0x14)-1));if(!r16(c+0x14))goto kick_init;
    render(&out,powergoal_keeper_ball_plain_overlay(a,rom));(void)plain_animation(&out,a,rom);
    continuation(a,0x1e760);goto done;
held_b_init:
    reset_animation(a);
held_b:
    select_animation(ram,a,0x20b6a);b[0]|=8;w16(b+10,0x100);w16(a+0xec,quantize(r16(a+0x5e)));ball_offset(ram,a,rom);
    if(human_team(ram,a)){
        w16(ram+0x1077a,r16(a+0x5e)&0xfeu);
        if(s16(r16(c+0x14))<=180){held_control(ram,a,c);if(c[0x34]==1)goto throw_init;if(c[0x34]==2)goto kick_init;}
    }
    w16(c+0x14,(uint16_t)(r16(c+0x14)-1));if(!r16(c+0x14))goto kick_init;
    render(&out,powergoal_keeper_ball_plain_overlay(a,rom));(void)plain_animation(&out,a,rom);
    continuation(a,0x1e7ea);goto done;
bounce_init:
    reset_animation(a);select_animation(ram,a,0x20cce);
bouncing:
    w16(b+6,(uint16_t)(r16(a+6)+((a[0]&1)?128:-128)));w16(b+8,r16(a+8));
    if(s16(r16(b+10))<=0){w32(b+0x2c,0u-r32(b+0x2c));emit(&out,POWERGOAL_KEEPER_SOUND,0x7e);}
    w16(b+10,(uint16_t)(r16(b+10)+r16(b+0x2c)));if(s16(r16(b+10))<0)w16(b+10,0);
    w16(b+0x2c,(uint16_t)(r16(b+0x2c)-1));
    if(!r16(b+0x2c)||s16(r16(b+10))>=0x100){w16(c+0x12,30);emit(&out,POWERGOAL_KEEPER_TASK_STOP,0x1f);goto held_plain;}
    (void)plain_animation(&out,a,rom);
    if(s16(r16(c+0x14))>10)w16(c+0x14,(uint16_t)(r16(c+0x14)-1));
    if(human_team(ram,a))held_control(ram,a,c);
    continuation(a,0x1e878);goto done;
held_plain:
    reset_animation(a);select_animation(ram,a,0x20c1c);w16(a+4,0);b[0]|=8;w16(b+10,0x100);
    w16(a+0xec,quantize(r16(a+0x5e)));ball_offset(ram,a,rom);
    if(!r16(c+0x12)){
        w16(b+0x2c,0xfff0);emit(&out,POWERGOAL_KEEPER_TASK_RESUME,0x1f);goto bounce_init;
    }
    w16(c+0x12,(uint16_t)(r16(c+0x12)-1));
    if(human_team(ram,a)){
        w16(ram+0x1077a,r16(a+0x5e)&0xfeu);
        if(s16(r16(c+0x14))<=180){held_control(ram,a,c);if(c[0x34]==1)goto throw_init;if(c[0x34]==2)goto kick_init;}
    }
    w16(c+0x14,(uint16_t)(r16(c+0x14)-1));if(!r16(c+0x14))goto throw_init;
    render(&out,powergoal_keeper_ball_plain_overlay(a,rom));(void)plain_animation(&out,a,rom);
    continuation(a,0x1e93c);goto done;
throw_init:
    b[0]&=0xf7;
    if(!human_team(ram,a)){
        powergoal_polar p=powergoal_release_target(ram,actor_address,rom,q15);
        if(s16(p.distance)>0x1300)goto kick_init;
        w16(a+0x5e,p.angle);w16(c+0x2c,p.distance);
    }
    w16(b+0x20,r16(a+0x5e));w16(a+0xec,quantize(r16(a+0x5e)));reset_animation(a);c[0x34]=0;
throwing:
    a[0]|=0x20;select_animation(ram,a,0x1fd42);
    if(r16(a+0x58)<4)w16(b+10,0x100);
    if(!c[0x34]&&r16(a+0x58)==4){
        if(release_call(ram,actor_address,context_address,0x1f978,rom,&out))goto done;
        w16(b+6,(uint16_t)(r16(a+6)+((a[0]&1)?48:-48)));w16(b+8,r16(a+8));
        ram[0x1015d]=0;w16(ram+0x10090,0);c[0x34]++;
    }
    render(&out,powergoal_keeper_ball_plain_overlay(a,rom));
    if(plain_animation(&out,a,rom)){continuation(a,0x1eab0);goto done;}
    powergoal_move_actor(a,r16(a+0x5e),(uint16_t)(r16(a+0x40)>>2),q15);continuation(a,0x1ea2a);goto done;
throw_recovery:
    a[0]&=0xdf;w16(c+0x12,0);reset_animation(a);
throw_recovering:
    sequence(ram,a,0x21894,0x2189c,0x218a4);animation(&out,a,rom);
    if(r16(c+0x12)>60){change(a,12,0x1eb16);goto done;}
    w16(c+0x12,(uint16_t)(r16(c+0x12)+1));continuation(a,0x1eac2);goto done;
kick_init:
    b[0]|=8;w16(b+0x2c,0);
    if(!human_team(ram,a)){
        powergoal_polar p=powergoal_release_target(ram,actor_address,rom,q15);
        if(s16(p.distance)<=0x1300)goto throw_init;
        w16(a+0x5e,p.angle);w16(c+0x2c,p.distance);
    }
    w16(b+0x20,r16(a+0x5e));w16(a+0xec,quantize(r16(a+0x5e)));reset_animation(a);c[0x34]=0;
kicking:
    a[0]|=0x20;select_animation(ram,a,0x2002a);
    if(r16(a+0x58)<6){
        ball_offset(ram,a,rom);
        if(r16(b+10)){
            if(s16(r16(b+10))<0)w16(b+10,0);
            else{w16(b+10,(uint16_t)(r16(b+10)+r16(b+0x2c)));w16(b+0x2c,(uint16_t)(r16(b+0x2c)-1));}
        }
    }
    if(!c[0x34]&&r16(a+0x58)==6){
        b[0]&=0xf7;if(release_call(ram,actor_address,context_address,0x1f9cc,rom,&out))goto done;
        ram[0x1015d]=0;w16(ram+0x10090,0);c[0x34]++;
    }
    render(&out,powergoal_keeper_ball_plain_overlay(a,rom));
    if(plain_animation(&out,a,rom)){continuation(a,0x1ec00);goto done;}
    state=r16(a+0x58);
    if(state>=3&&(state<=6||state==8))powergoal_move_actor(a,r16(a+0x5e),r16(a+0x40),q15);
    continuation(a,0x1eb5c);goto done;
kick_recovery:
    w16(c+0x12,0);reset_animation(a);
kick_recovering:
    sequence(ram,a,0x21894,0x2189c,0x218a4);animation(&out,a,rom);
    if(r16(c+0x12)>60){a[0]&=0xdf;change(a,12,0x1ec66);goto done;}
    w16(c+0x12,(uint16_t)(r16(c+0x12)+1));continuation(a,0x1ec0e);goto done;
return_init:
    reset_animation(a);a[0]&=0x5f;
returning:
    if(c[0])sequence(ram,a,0x218dc,0x218f8,0x21914);else standing(ram,a);
    w16(a+0xec,quantize(r16(a+0x70)));animation(&out,a,rom);
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;if(hit)claim(ram,actor_address);
    if(c[0x35]){change(a,7,0x1e234);goto done;}
return_shot:
    if((b[0]&16)&&abs16(r16(b+6))<=0x1c00){
        powergoal_keeper_plan(ram,actor_address,context_address,rom,q15);
        if(c[3]==0x48)goto return_target;
        change(a,2,0x1e266);goto done;
    }
return_lofted:
    if(!(b[0]&32)){
        if(a[1]&64){continuation(a,0x0501d914);goto done;}
        change(a,1,0x1e296);goto done;
    }
return_plan:
    {
        powergoal_keeper_point p=powergoal_keeper_lofted_plan(ram,actor_address,context_address,q15);
        w16(c+6,p.x);w16(c+8,p.y);
        if(c[3]!=0xff&&(int8_t)c[3]>=16&&abs16(r16(b+6))<=0x1c00){
            powergoal_keeper_lofted_intercept_plan(ram,actor_address,context_address,rom,q15);
            change(a,2,0x1e2d0);goto done;
        }
    }
return_chase:
    if(s16(r16(b+0x22))<32&&s16(r16(ram+0x11b88))<0&&near_goal(r16(b+6),r16(b+8))){
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        if(s16(p.distance)<=0x600){change(a,5,0x1e312);goto done;}
    }
return_target:
    {
        powergoal_keeper_point target=powergoal_keeper_target(ram,actor_address,r16(ram+0x11b84),r16(ram+0x11b86),rom,q15);
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(target.x-r16(a+6)),(uint16_t)(target.y-r16(a+8)),rom,q15);
        if(p.distance<64){c[0]=0;w16(a+4,0);}else{powergoal_move_actor(a,p.angle,r16(a+0x40),q15);c[0]=1;}
        if(c[1]!=c[0])reset_animation(a);
        c[1]=c[0];continuation(a,0x1e1a0);goto done;
    }
deflect:
    emit(&out,POWERGOAL_KEEPER_SOUND,0x6f);c[0x32]=0;
    {
        powergoal_keeper_result d=powergoal_keeper_deflect(ram,actor_address,context_address,rom);
        for(unsigned i=0;i<d.event_count;i++)out.events[out.event_count++]=d.events[i];
        if(d.external_entry){out.external_entry=d.external_entry;goto done;}
    }
    if(!deflect_immediate){continuation(a,0x1cbd0);goto done;}
deflect_init:
    reset_animation(a);w16(c+0x12,0);select_animation(ram,a,0x20800);deflect_offset(ram,a,rom);w16(a+10,0);
deflect_moving:
    if(s16(r16(c+0x12))>=30)goto deflect_getup_init;
    (void)plain_animation(&out,a,rom);
    ground_shadow(&out,a);
    powergoal_move_actor(a,r16(a+0x5e),16,q15);powergoal_bound_field_player(ram,actor_address);
    deflect_takeover(ram,c,actor_address);w16(c+0x12,(uint16_t)(r16(c+0x12)+1));
    continuation(a,0x1cbea);goto done;
deflect_getup_init:
    a[0]|=0x80;emit(&out,POWERGOAL_KEEPER_SOUND,0x6d);w16(a+10,0);reset_animation(a);select_animation(ram,a,0x20ec8);
deflect_getup:
    w16(a+4,0);if(plain_animation(&out,a,rom))goto deflect_getup_end;
    continuation(a,0x1cdb4);goto done;
deflect_getup_end:
    a[0]&=0x7f;change(a,9,0x1cddc);goto done;
after_deflect_init:
    reset_animation(a);a[0]&=0x5f;
after_deflect:
    sequence(ram,a,0x21930,0x2195c,0x21988);w16(a+0xec,quantize(r16(a+0x5e)));animation(&out,a,rom);
    hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;if(hit)claim(ram,actor_address);
    if(c[0x35]){change(a,7,0x1deaa);goto done;}
after_deflect_shot:
    if((b[0]&16)&&abs16(r16(b+6))<=0x1c00){
        powergoal_keeper_plan(ram,actor_address,context_address,rom,q15);
        if(c[3]==0x48)goto after_deflect_owned;
        change(a,2,0x1deda);goto done;
    }
after_deflect_lofted:
    if((b[0]&32)&&(!human_team(ram,a)||!(ram[0xf7b5]&64))&&
       s16(r16(b+0x22))<32&&s16(r16(ram+0x11b88))<0&&near_goal(r16(b+6),r16(b+8))){
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(r16(b+6)-r16(a+6)),(uint16_t)(r16(b+8)-r16(a+8)),rom,q15);
        if(s16(p.distance)<=0x600){change(a,5,0x1df32);goto done;}
    }
after_deflect_owned:
    if(a[1]&64){continuation(a,0x0501d914);goto done;}
after_deflect_target:
    if(!(b[0]&32)){
        if(near_goal(r16(b+6),r16(b+8))&&
           (!(b[0]&128)||((b[0]>>6)&1)!=(a[0]&1))){change(a,5,0x1df94);goto done;}
        state=0;
    }else{
after_deflect_flight_target:
        state=1;
    }
    {
        powergoal_keeper_point target=powergoal_keeper_target(ram,actor_address,
            r16(state?ram+0x11b84:b+6),r16(state?ram+0x11b86:b+8),rom,q15);
        powergoal_keeper_polar p=powergoal_keeper_geometry(ram,(uint16_t)(target.x-r16(a+6)),(uint16_t)(target.y-r16(a+8)),rom,q15);
        w16(a+0x5e,p.angle);if(s16(p.distance)>64)goto after_deflect_move;
    }
    if(!human_team(ram,a)){change(a,1,0x1dfcc);goto done;}
after_deflect_human:
    if(!(ram[0xf7b5]&64)){change(a,1,0x1dfe4);goto done;}
    change(a,20,0x1dff4);goto done;
after_deflect_move:
    /*1dff4 consumes D0.w from the immediately preceding4ea8 geometry call.
     * That caller also stored the same value at+5e. Direct arbitrary entry
     * at1dff4 is deliberately not exposed without its live D0 contract. */
    powergoal_move_actor(a,r16(a+0x5e),r16(a+0xfa),q15);continuation(a,0x1de46);goto done;
done:
    out.next_entry=r32(a+0xde);return out;
}

powergoal_keeper_result powergoal_keeper_tick(uint8_t ram[POWERGOAL_WORKRAM_BYTES],uint32_t actor_address,
    uint32_t context_address,const uint8_t *rom,const int16_t q15[256])
{
    uint8_t *a=ptr(ram,actor_address);uint16_t state;
    /* Dispatch0x1be9a..0x1bece, after the outer projection/facing copy. */
    if(a[0xde]){
        state=(uint16_t)(a[0xde]<128?(int)a[0xde]:(int)a[0xde]-256);
        a[0xde]=0;w16(a+0xe2,state);w16(a+0xe4,state);
    }else if(r16(a+0xe2)!=r16(a+0xe4)){
        state=r16(a+0xe2);w16(a+0xe4,state);
        continuation(a,r32(rom+0x1bef0+state*4u));
    }
    return powergoal_keeper_continue(ram,actor_address,context_address,r32(a+0xde)&0xffffffu,rom,q15);
}
